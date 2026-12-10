'use strict';
// Fix BIOS — /staff/bios (kỹ thuật viên + quản lý): kiểm tra file, so sánh 2 file, chép vùng từ donor, tìm chuỗi.
// Web nhận upload (ghi tạm ra đĩa) -> lưu theo sha1 -> chuyển sang dịch vụ Python 127.0.0.1:8765 -> ghi nhật ký bios_jobs.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const db = require('../../db');
const bios = require('../../services/biosService');

const router = express.Router();
const nav = (req, res, next) => { res.locals.nav = 'bios'; next(); };

const upload = multer({
  storage: multer.diskStorage({
    destination: bios.TMP,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.part`),
  }),
  limits: { fileSize: bios.MAX_MB * 1024 * 1024, files: 2, fields: 10 },
});
// Lỗi upload (quá 64 MB...) -> JSON; luôn dọn file tạm còn sót
const withUpload = fields => (req, res, next) => upload.fields(fields)(req, res, err => {
  if (!err) return next();
  cleanup(req);
  res.status(413).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `File quá lớn (tối đa ${bios.MAX_MB} MB)` : 'Tải file lên lỗi: ' + err.message });
});
function cleanup(req) {
  for (const list of Object.values(req.files || {})) for (const f of list) fs.unlink(f.path, () => {});
}
const fileOf = (req, name) => (req.files && req.files[name] && req.files[name][0]) || null;
// tên gốc tiếng Việt: multer đọc latin1 -> đổi lại utf8
const origName = f => Buffer.from(f.originalname || '', 'latin1').toString('utf8');

function taskIdOf(req) {
  const id = Number(req.body.task_id);
  if (!Number.isInteger(id) || id <= 0) return null;
  return db.prepare('SELECT id FROM tasks WHERE id = ?').get(id) ? id : null;
}

// Chạy 1 thao tác: lưu file -> gọi dịch vụ -> ghi nhật ký (cả khi lỗi). fn trả về { result, output_id }
function handler(action, fields, fn) {
  return [withUpload(fields), async (req, res) => {
    const need = fields.filter(x => !fileOf(req, x.name));
    if (need.length) { cleanup(req); return res.status(422).json({ error: 'Chưa chọn đủ file .bin' }); }
    const job = { action, task_id: taskIdOf(req), user_id: req.user.id, staff_name: req.user.full_name };
    const files = {};
    try {
      // lưu file gốc trước (kể cả khi xử lý lỗi vẫn giữ bản dump)
      for (const [i, x] of fields.entries()) {
        const up = fileOf(req, x.name);
        const row = await bios.store(up.path, origName(up), 'upload');
        files[x.name] = { ...row, name: origName(up) };
        job[`file${i + 1}_id`] = row.id; job[`file${i + 1}_name`] = origName(up).slice(0, 200);
      }
      const out = await fn(req, files, job);
      const id = bios.logJob({ ...job, ...out.log, result: JSON.stringify(out.result).slice(0, 200000) });
      res.json({ ok: true, job_id: id, task_id: job.task_id, ...out.result, ...(out.extra || {}) });
    } catch (e) {
      cleanup(req);
      if (job.file1_id) bios.logJob({ ...job, error: String(e.message).slice(0, 500) });
      if (!e.status) console.error('[bios]', e);
      res.status(e.status || 500).json({ error: e.status ? e.message : 'Lỗi xử lý file: ' + e.message });
    }
  }];
}

// ---------- Trang ----------
router.get('/bios', nav, async (req, res) => {
  const task = /^\d+$/.test(req.query.task || '') ? db.prepare('SELECT id, ticket_code, device_model, customer_name FROM tasks WHERE id = ?').get(req.query.task) : null;
  res.render('staff/bios', {
    title: 'Fix BIOS', tab: ['analyze', 'compare', 'transplant', 'find'].includes(req.query.tab) ? req.query.tab : 'analyze',
    jobs: bios.recentJobs(30), online: await bios.health(), regions: bios.REGIONS, maxMb: bios.MAX_MB, task,
    scripts: ['/js/bios.js'],
  });
});

// Chọn phiếu nhận máy: gõ mã phiếu / SĐT / model / tên khách
router.get('/api/bios/tasks', (req, res) => {
  const s = String(req.query.q || '').trim();
  if (!s) return res.json({ items: [] });
  const items = db.prepare(`SELECT id, ticket_code, device_model, customer_name, customer_phone, status FROM tasks
      WHERE ticket_code LIKE @like OR customer_phone LIKE @like OR vn(device_model) LIKE @v OR vn(customer_name) LIKE @v
      ORDER BY created_at DESC LIMIT 12`).all({ like: `%${s}%`, v: `%${db.vn(s)}%` });
  res.json({ items });
});

// ---------- 4 thao tác ----------
router.post('/bios/analyze', ...handler('analyze', [{ name: 'file', maxCount: 1 }], async (req, files) => {
  const r = await bios.call('/analyze', { rawPath: bios.pathOf(files.file) });
  return { result: r.data };
}));

router.post('/bios/compare', ...handler('compare', [{ name: 'a', maxCount: 1 }, { name: 'b', maxCount: 1 }], async (req, files) => {
  const r = await bios.call('/compare', { parts: [{ name: 'a', path: bios.pathOf(files.a) }, { name: 'b', path: bios.pathOf(files.b) }] });
  return { result: r.data };
}));

router.post('/bios/transplant', ...handler('transplant', [{ name: 'target', maxCount: 1 }, { name: 'donor', maxCount: 1 }], async (req, files, job) => {
  const region = bios.REGIONS.find(x => x.toLowerCase() === String(req.body.region || '').toLowerCase());
  if (!region) throw bios.httpErr('Chọn vùng cần chép');
  job.region = region; // ghi vào nhật ký cả khi chép lỗi
  const tmp = path.join(bios.TMP, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.out`);
  try {
    await bios.call('/transplant?region=' + encodeURIComponent(region), { parts: [{ name: 'target', path: bios.pathOf(files.target) }, { name: 'donor', path: bios.pathOf(files.donor) }], toFile: tmp });
  } catch (e) { fs.unlink(tmp, () => {}); throw e; }
  const name = bios.fixedName(files.target.name, region);
  const out = await bios.store(tmp, name, 'result');
  const result = { region, output: { id: out.id, sha1: out.sha1, size: out.size, name }, same_as_target: out.id === files.target.id };
  return { result, log: { region, output_id: out.id }, extra: { download: `/staff/bios/file/${out.id}?name=${encodeURIComponent(name)}` } };
}));

router.post('/bios/find', ...handler('find', [{ name: 'file', maxCount: 1 }], async (req, files, job) => {
  const text = String(req.body.text || '').trim().slice(0, 200);
  if (!text) throw bios.httpErr('Nhập chuỗi cần tìm');
  job.query = text;
  const r = await bios.call('/find?text=' + encodeURIComponent(text), { rawPath: bios.pathOf(files.file) });
  return { result: { text, hits: r.data.hits || [] }, log: { query: text } };
}));

// Tải file (gốc / kết quả). name: tên tải về (mặc định tên lúc lưu)
router.get('/bios/file/:id', (req, res, next) => {
  const f = bios.getFile(req.params.id);
  if (!f) return next();
  const p = bios.pathOf(f);
  if (!fs.existsSync(p)) return res.status(404).send('File không còn trên máy chủ');
  const name = String(req.query.name || f.orig_name || f.sha1 + '.bin').replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 200);
  res.download(p, name);
});

module.exports = router;

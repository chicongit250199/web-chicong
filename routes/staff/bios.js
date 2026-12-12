'use strict';
// Fix BIOS — /staff/bios (kỹ thuật viên + quản lý): kiểm tra file, so sánh 2 file, NVRAM, thay ME, BIOS VGA…
// Web nhận upload (ghi tạm ra đĩa) -> lưu theo sha1 -> chuyển sang dịch vụ Python 127.0.0.1:8765 -> ghi nhật ký bios_jobs.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const db = require('../../db');
const bios = require('../../services/biosService');
const lib = require('../../services/dataLibrary');
const vendor = require('../../services/vendorBios');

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

// Hủy giữa chừng: trình duyệt ngắt kết nối (bấm "Xóa file đang làm") → ngắt luôn yêu cầu tới dịch vụ BIOS.
// Đặt SAU withUpload để mọi lệnh bios.call trong thao tác nằm trong phạm vi hủy này.
function abortable(req, res, next) {
  req.abort = new AbortController();
  res.on('close', () => { if (!res.writableFinished) req.abort.abort(); });
  return bios.withAbort(req.abort.signal, next);
}

// Chạy 1 thao tác: lưu file -> gọi dịch vụ -> ghi nhật ký (cả khi lỗi). fn trả về { result, output_id }
function handler(action, fields, fn) {
  return [withUpload(fields), abortable, async (req, res) => {
    const job = { action, user_id: req.user.id, staff_name: req.user.full_name };
    const files = {};
    try {
      // mỗi file: tải lên mới (<tên>) hoặc file đã tải trước đó (<tên>_id) — lưu trước, lỗi xử lý vẫn giữ bản dump
      for (const [i, x] of fields.entries()) {
        const f = await inputFile(req, x.name);
        if (!f) throw bios.httpErr('Chưa chọn đủ file .bin', 422);
        files[x.name] = f;
        job[`file${i + 1}_id`] = f.id; job[`file${i + 1}_name`] = f.name.slice(0, 200);
      }
      const out = await fn(req, files, job);
      if (req.abort.signal.aborted) return;
      const id = bios.logJob({ ...job, ...out.log, result: JSON.stringify(out.result).slice(0, 200000) });
      const fileList = Object.entries(files).map(([role, f]) => ({ id: f.id, name: f.name, size: f.size, role }));
      res.json({ ok: true, job_id: id, ...out.result, ...(out.extra || {}), files: fileList });
    } catch (e) {
      cleanup(req);
      if (req.abort.signal.aborted) return; // người dùng đã hủy (Xóa file đang làm) — bỏ, không ghi nhật ký
      if (job.file1_id) bios.logJob({ ...job, error: String(e.message).slice(0, 500) });
      if (!e.status) console.error('[bios]', e);
      res.status(e.status || 500).json({ error: e.status ? e.message : 'Lỗi xử lý file: ' + e.message });
    }
  }];
}

// ---------- Trang ----------
router.get('/bios', nav, async (req, res) => {
  res.render('staff/bios', {
    title: 'Fix BIOS', tab: ['analyze', 'uefi', 'fit', 'nvram', 'pass', 'compare', 'me', 'info', 'vga', 'vendor'].includes(req.query.tab) ? req.query.tab : 'analyze',
    jobs: bios.recentJobs(30), online: await bios.health(), maxMb: bios.MAX_MB, ttlText: bios.TTL_TEXT,
    scripts: ['/js/bios.js'],
  });
});

// ---------- Tìm BIOS chính hãng (ASUS: danh sách file; VGA: TechPowerUp; hãng khác: link trang hỗ trợ) ----------
router.get('/bios/vendor', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q.length < 2) return res.status(422).json({ error: 'Nhập tên máy / mã main / mã VGA (ít nhất 2 ký tự)' });
  res.json(await vendor.search(q, req.query.kind === 'vga' ? 'vga' : 'laptop'));
});
// Lấy gói BIOS từ CDN chính hãng (ASUS) về máy chủ → bóc zip / capsule → thành "file đang làm"
router.post('/bios/vendor/fetch', abortable, async (req, res) => {
  const url = String((req.body && req.body.url) || '');
  if (!vendor.ASUS_CDN.test(url)) return res.status(422).json({ error: 'Chỉ lấy được gói BIOS từ máy chủ tải của ASUS' });
  const tmp = tmpOut();
  try {
    const r = await fetch(url, { signal: AbortSignal.any([req.abort.signal, AbortSignal.timeout(180000)]) });
    if (!r.ok || !r.body) throw bios.httpErr('Máy chủ ASUS báo lỗi ' + r.status, 502);
    const cap = 100 * 1048576;
    if (Number(r.headers.get('content-length')) > cap) throw bios.httpErr('Gói BIOS quá lớn', 413);
    let n = 0;
    const { Readable, Transform } = require('stream');
    const limit = new Transform({ transform(c, _e, cb) { n += c.length; cb(n > cap ? bios.httpErr('Gói BIOS quá lớn', 413) : null, c); } });
    await require('stream/promises').pipeline(Readable.fromWeb(r.body), limit, fs.createWriteStream(tmp, { mode: 0o600 }));
    const pkg = decodeURIComponent(new URL(url).pathname.split('/').pop());
    const out = await callToFile('/vendor_unpack?name=' + encodeURIComponent(pkg), { rawPath: tmp });
    if (req.abort.signal.aborted) return;
    const member = (out.meta && out.meta.member) || pkg;
    const name = /\.(bin|rom)$/i.test(member) ? member : baseName(member.replace(/\./g, '_')) + '.bin';
    const f = await bios.store(out.file, name, 'upload');
    res.json({ ok: true, file: { id: f.id, name, size: f.size, sha1: f.sha1 }, note: out.meta && out.meta.note, member: out.meta && out.meta.member, pkg });
  } catch (e) {
    if (req.abort.signal.aborted) return;
    if (!e.status) console.error('[bios] lấy BIOS hãng', e);
    res.status(e.status || 502).json({ error: e.status ? e.message : (e.name === 'TimeoutError' ? 'Tải từ ASUS quá lâu' : 'Không tải được: ' + e.message) });
  } finally {
    fs.unlink(tmp, () => {});
  }
});

// ---------- Chọn file đang làm: tải lên 1 lần, các chức năng dùng lại theo id ----------
// Chọn thẳng file trên Data Server, thư mục BIOS (cả BIOS BACKUP): xem thư mục / tìm theo tên
const biosRoot = () => lib.roots().find(r => /^bios$/i.test(r)) || 'BIOS';
const inBios = rel => { const r = biosRoot(); return rel === r || String(rel).startsWith(r + '/'); };
router.get('/bios/lib', async (req, res) => {
  try {
    const root = biosRoot(), q = String(req.query.q || '').trim().slice(0, 100);
    if (q) {
      const r = await lib.search(q, { under: root, withSkipped: true, limit: 500 });
      return res.json({ root, q, total: r.total, items: r.items.map(it => ({ dir: !!it.dir, rel: it.rel, name: it.name, size: it.size, n: it.n, mtime: it.mtime, folder: it.folder })) });
    }
    const dir = String(req.query.dir || root);
    if (!inBios(dir)) return res.status(400).json({ error: 'Chỉ xem được thư mục ' + root });
    const d = await lib.listDir(dir);
    if (!d) return res.status(404).json({ error: 'Không thấy thư mục trên Data Server' });
    res.json({ root, dir: d.rel, items: d.items.map(it => ({ dir: !!it.dir, rel: it.rel, name: it.name, size: it.size, mtime: it.mtime })) });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Không đọc được Data Server: ' + e.message });
  }
});
router.post('/bios/lib/use', async (req, res) => {
  const r = inBios(req.body.p) ? lib.resolve(req.body.p) : null;
  let st; try { st = r && fs.statSync(r.abs); } catch { st = null; }
  if (!st || !st.isFile()) return res.status(404).json({ error: 'Không thấy file trên Data Server' });
  if (st.size > bios.MAX_MB * 1048576) return res.status(413).json({ error: `File quá lớn (tối đa ${bios.MAX_MB} MB)` });
  // chép sang thư mục tạm rồi lưu như file tải lên — file gốc trên Data Server không bị đụng tới
  const tmp = path.join(bios.TMP, 'lib-' + crypto.randomBytes(8).toString('hex'));
  try {
    await fs.promises.copyFile(r.abs, tmp);
    const name = path.basename(r.abs);
    const f = await bios.store(tmp, name, 'upload');
    res.json({ ok: true, file: { id: f.id, name, size: f.size, sha1: f.sha1, src: r.rel } });
  } catch (e) {
    fs.promises.unlink(tmp).catch(() => {});
    console.error('[bios] mở file Data Server', e);
    res.status(500).json({ error: 'Không mở được file: ' + e.message });
  }
});
router.post('/bios/upload', withUpload([{ name: 'file', maxCount: 1 }]), async (req, res) => {
  const up = fileOf(req, 'file');
  if (!up) return res.status(422).json({ error: 'Chưa chọn file' });
  try {
    const f = await bios.store(up.path, origName(up), 'upload');
    res.json({ ok: true, file: { id: f.id, name: origName(up), size: f.size, sha1: f.sha1 } });
  } catch (e) {
    cleanup(req);
    if (!e.status) console.error('[bios]', e);
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Lỗi lưu file: ' + e.message });
  }
});

// ---------- 4 thao tác ----------
router.post('/bios/analyze', ...handler('analyze', [{ name: 'file', maxCount: 1 }], async (req, files) => {
  const r = await bios.call('/analyze', { rawPath: bios.pathOf(files.file) });
  // phân tích sâu Intel (ME 11+, thế hệ, Boot Guard, khóa descriptor, 2 chip) — lỗi phần này không làm hỏng kết quả chính
  let intel = null;
  try { intel = (await bios.call('/intel', { rawPath: bios.pathOf(files.file) })).data; } catch (e) { intel = { error: e.message }; }
  // không có descriptor Intel → thử đọc cấu trúc AMD (PSP / AGESA)
  let amd = null;
  if (!r.data.regions || !r.data.regions.length) {
    try { amd = (await bios.call('/amd', { rawPath: bios.pathOf(files.file) })).data; } catch (e) { amd = { error: e.message }; }
    if (amd && amd.amd) r.data.warnings = (r.data.warnings || []).filter(w => !/Không thấy Flash Descriptor/.test(w));
    // không phải Intel / AMD → có thể là file BIOS VGA (dump chip card màn hình): báo rõ để chuyển sang tab BIOS VGA
    else {
      try {
        const v = (await bios.call('/vga_info', { rawPath: bios.pathOf(files.file) })).data;
        if (v.roms && v.roms.length && !v.embedded) {
          const g = v.roms[0];
          r.data.vga = v;
          r.data.warnings = (r.data.warnings || []).filter(w => !/Flash Descriptor|không khớp chip/.test(w));
          r.data.warnings.push(`Đây là BIOS VGA (${[g.vendor_name, g.family || (g.device && 'chip ' + g.device)].filter(Boolean).join(' ') || 'card màn hình'}), không phải BIOS main — mở tab BIOS VGA để đọc / sửa / so sánh.`);
        }
      } catch (e) { /* không đọc được VGA: giữ cảnh báo cũ */ }
    }
  }
  return { result: { ...r.data, intel, amd } };
}));

// ---------- Thay ME sạch (file ME region hoặc dump đầy đủ chứa ME sạch) ----------
const tmpOut = () => path.join(bios.TMP, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.out`);
async function callToFile(endpoint, opts) {
  const tmp = tmpOut();
  try { return await bios.call(endpoint, { ...opts, toFile: tmp }); } catch (e) { fs.unlink(tmp, () => {}); throw e; }
}
const baseName = n => String(n || 'bios').replace(/\.[^.\\/]+$/, '').replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 120) || 'bios';
const dl = (f, name) => `/staff/bios/file/${f.id}?name=${encodeURIComponent(name)}`;

router.post('/bios/me-replace', ...handler('me_replace', [{ name: 'target', maxCount: 1 }, { name: 'me', maxCount: 1 }], async (req, files, job) => {
  job.region = 'ME';
  const r = await callToFile('/me_replace', { parts: [{ name: 'target', path: bios.pathOf(files.target) }, { name: 'me', path: bios.pathOf(files.me) }] });
  const name = `${baseName(files.target.name)}_ME_clean.bin`;
  const out = await bios.store(r.file, name, 'result');
  const result = { ...r.meta, output: { id: out.id, sha1: out.sha1, size: out.size, name } };
  if (out.sha1 === files.target.sha1) result.warnings = [...(result.warnings || []), 'Vùng ME sạch giống hệt vùng ME đang có — file kết quả không thay đổi gì so với file cần sửa.'];
  return { result, log: { region: 'ME', output_id: out.id }, extra: { download: dl(out, name) } };
}));

// ---------- BIOS VGA ----------
router.post('/bios/vga/read', ...handler('vga', [{ name: 'file', maxCount: 1 }], async (req, files) => {
  const r = await bios.call('/vga_info', { rawPath: bios.pathOf(files.file) });
  if (!r.data.roms.length) throw bios.httpErr('Không thấy BIOS VGA (NVIDIA/AMD) trong file này. BIOS laptop nén ROM VGA bên trong thì không tách được');
  return { result: r.data, extra: { file: { id: files.file.id, name: files.file.name } } };
}));

// So sánh ROM VGA đang có (file đang làm, ROM ở offset) với ROM định nạp: chip, hãng card, RAM hỗ trợ, checksum, GOP, dung lượng
router.post('/bios/vga/compare', ...handler('vga', [{ name: 'file', maxCount: 1 }, { name: 'rom', maxCount: 1 }], async (req, files) => {
  const off = Number(req.body.offset);
  const q = Number.isInteger(off) && off >= 0 ? '?offset=' + off : '';
  const r = await bios.call('/vga_compare' + q, { parts: [{ name: 'old', path: bios.pathOf(files.file) }, { name: 'new', path: bios.pathOf(files.rom) }] });
  return { result: { compare: r.data, rom_name: files.rom.name } };
}));

// Thao tác trên file đã tải lên (không tải lại): sửa / tách / thay. Ghi nhật ký.
function vgaJob(action, fn) {
  return [abortable, async (req, res) => {
    const b = req.body || {};
    const src = bios.getFile(b.file_id);
    const job = { action, user_id: req.user.id, staff_name: req.user.full_name };
    try {
      bios.liveFile(b.file_id); // còn trên máy chủ (chưa hết hạn)
      const offset = Number(b.offset);
      if (!Number.isInteger(offset) || offset < 0) throw bios.httpErr('Vị trí ROM không hợp lệ');
      Object.assign(job, { file1_id: src.id, file1_name: String(b.name || src.orig_name || 'vga.rom').slice(0, 200) });
      const out = await fn(req, { ...src, name: job.file1_name }, offset, job);
      const id = bios.logJob({ ...job, output_id: out.file.id, result: JSON.stringify(out.result).slice(0, 200000) });
      res.json({ ok: true, job_id: id, ...out.result, output: { id: out.file.id, sha1: out.file.sha1, size: out.file.size, name: out.name }, download: dl(out.file, out.name) });
    } catch (e) {
      cleanup(req);
      if (req.abort.signal.aborted) return; // người dùng đã hủy (Xóa file đang làm) — bỏ, không ghi nhật ký
      if (job.file1_id) bios.logJob({ ...job, error: String(e.message).slice(0, 500) });
      if (!e.status) console.error('[bios]', e);
      res.status(e.status || 500).json({ error: e.status ? e.message : 'Lỗi xử lý file: ' + e.message });
    }
  }];
}
const isRom = n => /\.rom$/i.test(n || '');

router.post('/bios/vga/edit', vgaJob('vga_edit', async (req, src, offset, job) => {
  const ch = req.body.changes || {};
  const num = x => (x === '' || x == null || !Number.isFinite(Number(x)) ? null : Math.round(Number(x)));
  const changes = {};
  for (const k of ['tdp', 'tdc', 'max_power', 'power_limit_pct', 'tjmax', 'shutdown_temp']) changes[k] = num(ch[k]);
  for (const k of ['sclk', 'mclk', 'vddc']) changes[k] = (Array.isArray(ch[k]) ? ch[k] : []).slice(0, 32).map(num);
  const r = await callToFile('/vga_edit?offset=' + offset, { parts: [{ name: 'file', path: bios.pathOf(src) }, { name: 'spec', data: JSON.stringify(changes) }] });
  const name = `${baseName(src.name)}_mod.${isRom(src.name) ? 'rom' : 'bin'}`;
  job.query = (r.meta.changes || []).filter(c => !/Checksum/.test(c.field)).map(c => `${c.field}: ${c.after}`).join(', ').slice(0, 300);
  return { file: await bios.store(r.file, name, 'result'), name, result: { offset, changes: r.meta.changes || [] } };
}));

router.post('/bios/vga/extract', vgaJob('vga_extract', async (req, src, offset) => {
  const r = await callToFile('/vga_extract?offset=' + offset, { rawPath: bios.pathOf(src) });
  const name = `${baseName(src.name)}_vga_${offset.toString(16).toUpperCase()}.rom`;
  return { file: await bios.store(r.file, name, 'result'), name, result: { offset } };
}));

// Thay ROM VGA trong BIOS laptop: file ROM mới tải lên (rom) hoặc đã có (rom_id) + file_id, offset, name
router.post('/bios/vga/replace', withUpload([{ name: 'rom', maxCount: 1 }]), vgaJob('vga_replace', async (req, src, offset, job) => {
  const rom = await inputFile(req, 'rom'); // tải lên hoặc rom_id (đã chọn từ Data Server)
  if (!rom) throw bios.httpErr('Chưa chọn file ROM VGA mới');
  Object.assign(job, { file2_id: rom.id, file2_name: rom.name.slice(0, 200) });
  const r = await callToFile('/vga_replace?offset=' + offset, { parts: [{ name: 'bios', path: bios.pathOf(src) }, { name: 'rom', path: bios.pathOf(rom) }] });
  const name = `${baseName(src.name)}_vga_fixed.bin`;
  return { file: await bios.store(r.file, name, 'result'), name, result: { offset, warnings: r.meta.warnings || [] } };
}));

router.post('/bios/compare', ...handler('compare', [{ name: 'a', maxCount: 1 }, { name: 'b', maxCount: 1 }], async (req, files) => {
  const r = await bios.call('/compare', { parts: [{ name: 'a', path: bios.pathOf(files.a) }, { name: 'b', path: bios.pathOf(files.b) }] });
  return { result: r.data };
}));

// ---------- 5. Chuyển thông tin máy (SN, MAC, key OEM) từ dump lỗi sang file chạy ok ----------
const infoParts = (oldF, newF, spec) => [{ name: 'old', path: bios.pathOf(oldF) }, { name: 'new', path: bios.pathOf(newF) }, { name: 'spec', data: JSON.stringify(spec) }];

// Bước 0 — chỉ có file dump: đọc thông tin máy trong dump (MAC, key OEM, SN gõ vào nằm ở đâu). Ghi nhật ký.
router.post('/bios/info/read', withUpload([{ name: 'old', maxCount: 1 }]), abortable, async (req, res) => {
  const job = { action: 'info', user_id: req.user.id, staff_name: req.user.full_name };
  try {
    const f = await inputFile(req, 'old');
    if (!f) throw bios.httpErr('Chưa chọn file dump', 422);
    let spec = {};
    try { spec = JSON.parse(req.body.spec || '{}'); } catch { /* rỗng */ }
    const strings = (Array.isArray(spec.strings) ? spec.strings : []).slice(0, 8)
      .map(s => ({ label: String(s.label || 'Chuỗi').slice(0, 40), value: String(s.value || '').trim().slice(0, 64) })).filter(s => s.value);
    Object.assign(job, { file1_id: f.id, file1_name: f.name.slice(0, 200) });
    const info = (await bios.call('/info', { rawPath: bios.pathOf(f) })).data;
    for (const s of strings) s.hits = (await bios.call('/find?text=' + encodeURIComponent(s.value), { rawPath: bios.pathOf(f) })).data.hits || [];
    const result = { read: true, mac: info.mac, key: info.key, msdm: info.msdm, loose_keys: info.loose_keys, strings };
    const id = bios.logJob({ ...job, query: strings.map(s => `${s.label}: ${s.value}`).join(', ').slice(0, 300) || null, result: JSON.stringify(result) });
    res.json({ ok: true, job_id: id, ...result, old_file: { id: f.id, name: f.name }, files: [{ id: f.id, name: f.name, size: f.size, role: 'dump' }] });
  } catch (e) {
    cleanup(req);
    if (req.abort.signal.aborted) return;
    if (job.file1_id) bios.logJob({ ...job, error: String(e.message).slice(0, 500) });
    if (!e.status) console.error('[bios]', e);
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Lỗi xử lý file: ' + e.message });
  }
});

// Bước 1 — xem trước: tải 2 file lên (lưu theo sha1), trả về danh sách sẽ thay đổi. Chưa ghi gì, chưa ghi nhật ký.
router.post('/bios/info/preview', withUpload([{ name: 'old', maxCount: 1 }, { name: 'new', maxCount: 1 }]), abortable, async (req, res) => {
  try {
    let spec = {};
    try { spec = JSON.parse(req.body.spec || '{}'); } catch { /* rỗng */ }
    spec = bios.infoSpec(spec);
    const f = {};
    for (const k of ['old', 'new']) { f[k] = await inputFile(req, k); if (!f[k]) throw bios.httpErr('Chưa chọn đủ 2 file .bin', 422); }
    if (f.old.id === f.new.id) throw bios.httpErr('Hai file giống hệt nhau');
    const r = await bios.call('/transfer_info', { parts: infoParts(f.old, f.new, spec) });
    res.json({ ok: true, ...r.data, old_file: { id: f.old.id, name: f.old.name }, new_file: { id: f.new.id, name: f.new.name },
      files: [{ id: f.old.id, name: f.old.name, size: f.old.size, role: 'dump lỗi' }, { id: f.new.id, name: f.new.name, size: f.new.size, role: 'file ok' }] });
  } catch (e) {
    cleanup(req);
    if (!e.status) console.error('[bios]', e);
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Lỗi xử lý file: ' + e.message });
  }
});

// Bước 2 — ghi: dùng lại 2 file đã lưu (không tải lại), tạo <tên file ok>_info_fixed.bin, ghi nhật ký
router.post('/bios/info/apply', abortable, async (req, res) => {
  const b = req.body || {};
  const oldF = bios.getFile(b.old_id), newF = bios.getFile(b.new_id);
  const job = { action: 'info', user_id: req.user.id, staff_name: req.user.full_name };
  try {
    bios.liveFile(b.old_id); bios.liveFile(b.new_id); // còn trên máy chủ (chưa hết hạn)
    const oldName = String(b.old_name || oldF.orig_name || 'dump_loi.bin').slice(0, 200), newName = String(b.new_name || newF.orig_name || 'file_ok.bin').slice(0, 200);
    Object.assign(job, { file1_id: oldF.id, file1_name: oldName, file2_id: newF.id, file2_name: newName });
    const spec = bios.infoSpec(b);
    const plan = (await bios.call('/transfer_info', { parts: infoParts(oldF, newF, spec) })).data;
    if (!plan.changed) throw bios.httpErr('Không có gì để thay đổi — file chạy ok đã mang đúng thông tin này');
    const tmp = path.join(bios.TMP, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.out`);
    try { await bios.call('/transfer_info?apply=1', { parts: infoParts(oldF, newF, spec), toFile: tmp }); } catch (e) { fs.unlink(tmp, () => {}); throw e; }
    const name = bios.fixedName(newName, 'info');
    const out = await bios.store(tmp, name, 'result');
    const result = { spec, changes: plan.changes, warnings: plan.warnings, new_info: plan.new_info, output: { id: out.id, sha1: out.sha1, size: out.size, name } };
    const id = bios.logJob({ ...job, output_id: out.id, query: spec.strings.map(s => `${s.label}: ${s.value}`).join(', ').slice(0, 300) || null, result: JSON.stringify(result).slice(0, 200000) });
    res.json({ ok: true, job_id: id, ...result, download: `/staff/bios/file/${out.id}?name=${encodeURIComponent(name)}` });
  } catch (e) {
    if (req.abort.signal.aborted) return;
    if (job.file1_id) bios.logJob({ ...job, error: String(e.message).slice(0, 500) });
    if (!e.status) console.error('[bios]', e);
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Lỗi xử lý file: ' + e.message });
  }
});

// Tải file (gốc / kết quả). name: tên tải về (mặc định tên lúc lưu)
router.get('/bios/file/:id', (req, res, next) => {
  const f = bios.getFile(req.params.id);
  if (!f) return next();
  const p = bios.pathOf(f);
  if (f.deleted_at || !fs.existsSync(p)) return res.status(410).send(`File đã tự xóa — file BIOS chỉ lưu ${bios.TTL_TEXT} trên máy chủ.`);
  const name = String(req.query.name || f.orig_name || f.sha1 + '.bin').replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 200);
  res.download(p, name);
});

// ---------- Công cụ kiểu UEFITool / FIT: cây UEFI, NVRAM, descriptor ----------
// Mỗi file: tải lên mới (multipart <tên>) hoặc dùng file đã tải trong phiên (<tên>_id). Tên kết thúc "?" = không bắt buộc.
async function inputFile(req, name) {
  const up = fileOf(req, name);
  if (up) return { ...(await bios.store(up.path, origName(up), 'upload')), name: origName(up) };
  const id = req.body && req.body[name + '_id'];
  if (id) { const f = bios.liveFile(id); return { ...f, name: f.orig_name || f.sha1 + '.bin' }; }
  return null;
}
function flexJob(action, names, fn) {
  const fields = names.map(n => ({ name: n.replace('?', ''), maxCount: 1 }));
  return [withUpload(fields), abortable, async (req, res) => {
    const job = { action, user_id: req.user.id, staff_name: req.user.full_name };
    try {
      const files = {};
      for (const n of names) {
        const k = n.replace('?', '');
        files[k] = await inputFile(req, k);
        if (!files[k] && !n.endsWith('?')) throw bios.httpErr('Chọn file .bin (tải lên hoặc chọn file đã tải)');
      }
      const list = Object.values(files).filter(Boolean);
      if (list[0]) Object.assign(job, { file1_id: list[0].id, file1_name: list[0].name.slice(0, 200) });
      if (list[1]) Object.assign(job, { file2_id: list[1].id, file2_name: list[1].name.slice(0, 200) });
      const out = await fn(req, files, job);
      if (req.abort.signal.aborted) return;
      let output = null;
      if (out.file) output = { id: out.file.id, sha1: out.file.sha1, size: out.file.size, name: out.name };
      const id = bios.logJob({ ...job, output_id: output ? output.id : null, result: JSON.stringify(out.log || out.result).slice(0, 200000) });
      const fileList = Object.entries(files).filter(([, f]) => f).map(([role, f]) => ({ id: f.id, name: f.name, size: f.size, role }));
      res.json({ ok: true, job_id: id, ...out.result, files: fileList, ...(output ? { output, download: dl(out.file, out.name) } : {}) });
    } catch (e) {
      cleanup(req);
      if (req.abort.signal.aborted) return; // người dùng đã hủy (Xóa file đang làm) — bỏ, không ghi nhật ký
      if (job.file1_id) bios.logJob({ ...job, error: String(e.message).slice(0, 500) });
      if (!e.status) console.error('[bios]', e);
      res.status(e.status || 500).json({ error: e.status ? e.message : 'Lỗi xử lý file: ' + e.message });
    }
  }];
}
const safe = s => String(s || '').replace(/[^\w.-]+/g, '_').slice(0, 60);
const spec = req => { try { return typeof req.body.spec === 'string' ? JSON.parse(req.body.spec) : (req.body.spec || {}); } catch { return {}; } };

// Cây UEFI
router.post('/bios/uefi', ...flexJob('uefi', ['file'], async (req, f) => {
  const r = (await bios.call('/uefi', { rawPath: bios.pathOf(f.file) })).data;
  return { result: r, log: { vendor: r.vendor, stats: r.stats, problems: r.problems.slice(0, 30), microcode: r.microcode } };
}));
router.post('/bios/uefi/extract', ...flexJob('uefi_extract', ['file'], async (req, f, job) => {
  const id = Number(req.body.id), what = req.body.what === 'body' ? 'body' : 'raw';
  if (!Number.isInteger(id) || id < 0) throw bios.httpErr('Chọn module');
  const r = await callToFile(`/uefi_extract?id=${id}&what=${what}`, { rawPath: bios.pathOf(f.file) });
  const name = `${baseName(f.file.name)}_${safe(req.body.label) || 'module_' + id}.${r.meta.ext || 'bin'}`;
  job.query = String(req.body.label || id).slice(0, 200);
  return { file: await bios.store(r.file, name, 'result'), name, result: { id, what } };
}));
router.post('/bios/uefi/compare', ...flexJob('uefi_compare', ['target', 'clean'], async (req, f) => {
  const r = (await bios.call('/uefi_compare', { parts: [{ name: 'a', path: bios.pathOf(f.target) }, { name: 'b', path: bios.pathOf(f.clean) }] })).data;
  return { result: r, log: { modules: r.diff.length, problems: r.problems_a.slice(0, 20) } };
}));
router.post('/bios/uefi/copy', ...flexJob('uefi_copy', ['target', 'clean'], async (req, f) => {
  const keys = (Array.isArray(spec(req).keys) ? spec(req).keys : []).slice(0, 300).map(String);
  const r = await callToFile('/uefi_copy', { parts: [{ name: 'target', path: bios.pathOf(f.target) }, { name: 'clean', path: bios.pathOf(f.clean) }, { name: 'spec', data: JSON.stringify({ keys }) }] });
  const name = `${baseName(f.target.name)}_modules_fixed.bin`;
  return { file: await bios.store(r.file, name, 'result'), name, result: { changes: r.meta.changes || [] } };
}));
// NVRAM
router.post('/bios/nvram', ...flexJob('nvram', ['file'], async (req, f) => {
  const r = (await bios.call('/nvram', { rawPath: bios.pathOf(f.file) })).data;
  return { result: r, log: { stores: r.stores.map(s => ({ kind: s.kind, off: s.off, count: s.vars.length })) } };
}));
router.post('/bios/nvram/reset', ...flexJob('nvram_reset', ['target', 'clean?'], async (req, f) => {
  const parts = [{ name: 'target', path: bios.pathOf(f.target) }];
  if (f.clean) parts.push({ name: 'clean', path: bios.pathOf(f.clean) });
  const r = await callToFile('/nvram_reset', { parts });
  const name = `${baseName(f.target.name)}_nvram_reset.bin`;
  return { file: await bios.store(r.file, name, 'result'), name, result: { changes: r.meta.changes || [], from_clean: !!f.clean } };
}));
// Xóa mật khẩu BIOS (Supervisor / Power-on, loại lưu trong biến NVRAM): quét xem trước, rồi vô hiệu biến mật khẩu
router.post('/bios/pass', ...flexJob('pass', ['file'], async (req, f) => {
  const r = (await bios.call('/pass_scan', { rawPath: bios.pathOf(f.file) })).data;
  return { result: r, log: { vendor: r.vendor, found: r.found } };
}));
router.post('/bios/pass/clear', ...flexJob('pass_clear', ['file'], async (req, f) => {
  const r = await callToFile('/pass_clear', { rawPath: bios.pathOf(f.file) });
  const name = `${baseName(f.file.name)}_nopass.bin`;
  return { file: await bios.store(r.file, name, 'result'), name, result: { changes: r.meta.changes || [] } };
}));

// Descriptor (kiểu FIT)
router.post('/bios/fit', ...flexJob('fit', ['file'], async (req, f) => {
  const r = (await bios.call('/fit', { rawPath: bios.pathOf(f.file) })).data;
  return { result: r, log: { ifd: r.ifd, chips: r.chips, masters: r.masters.map(m => m.value), hap: r.hap } };
}));
router.post('/bios/fit/apply', ...flexJob('fit_apply', ['file'], async (req, f, job) => {
  const s = spec(req), clean = {};
  if (['unlock', 'lock'].includes(s.preset)) clean.preset = s.preset;
  if (s.masters && typeof s.masters === 'object') clean.masters = s.masters;
  if (typeof s.hap === 'boolean') clean.hap = s.hap;
  if (s.mac) clean.mac = String(s.mac).slice(0, 20);
  const r = await callToFile('/fit_apply', { parts: [{ name: 'file', path: bios.pathOf(f.file) }, { name: 'spec', data: JSON.stringify(clean) }] });
  const name = `${baseName(f.file.name)}_fit.bin`;
  job.query = (r.meta.changes || []).map(c => `${c.field}: ${c.after}`).join(', ').slice(0, 300);
  return { file: await bios.store(r.file, name, 'result'), name, result: { changes: r.meta.changes || [] } };
}));

// ---------- Khung xem hex (kiểu HxD) ----------
// Đọc 1 đoạn byte của file: ?offset=&length= (tối đa 64 KB) -> nhị phân
router.get('/bios/file/:id/hex', (req, res) => {
  let f;
  try { f = bios.liveFile(req.params.id); } catch (e) { return res.status(e.status || 404).json({ error: e.message }); }
  const offset = Math.max(0, Math.min(Number(req.query.offset) || 0, f.size));
  const length = Math.max(0, Math.min(Number(req.query.length) || 16384, 65536, f.size - offset));
  const buf = Buffer.alloc(length), fd = fs.openSync(bios.pathOf(f), 'r');
  try { fs.readSync(fd, buf, 0, length, offset); } finally { fs.closeSync(fd); }
  res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, max-age=3600', 'X-File-Size': String(f.size) });
  res.send(buf);
});

// Tìm tiếp trong file: q (chữ: ASCII + UTF-16, hoặc hex "AA BB ..") từ vị trí from -> { offset, length } (null: hết)
router.get('/bios/file/:id/search', (req, res) => {
  let f;
  try { f = bios.liveFile(req.params.id); } catch (e) { return res.status(e.status || 404).json({ error: e.message }); }
  const q = String(req.query.q || '').slice(0, 200), from = Math.max(0, Number(req.query.from) || 0);
  let needles;
  if (req.query.mode === 'hex') {
    const h = q.replace(/[^0-9a-f]/gi, '');
    if (!h || h.length % 2) return res.status(400).json({ error: 'Chuỗi hex không hợp lệ (VD: 24 46 50 54)' });
    needles = [Buffer.from(h, 'hex')];
  } else {
    if (!q) return res.status(400).json({ error: 'Nhập chữ cần tìm' });
    needles = [Buffer.from(q, 'latin1'), Buffer.from(q, 'utf16le')];
  }
  const data = fs.readFileSync(bios.pathOf(f));
  let best = null;
  for (const n of needles) {
    let i = data.indexOf(n, from);
    if (i === -1 && from > 0) i = data.indexOf(n, 0); // hết file: tìm lại từ đầu
    if (i !== -1 && (best === null || ((i - from + data.length) % data.length) < ((best.offset - from + data.length) % data.length))) best = { offset: i, length: n.length };
  }
  res.json(best ? { ...best, wrapped: best.offset < from } : { offset: null });
});

// Log dịch vụ BIOS (Python, PM2)
router.get('/api/bios/log', (req, res) => {
  res.json({ lines: bios.serviceLog({ lines: Math.min(Number(req.query.lines) || 300, 1000), hideHealth: req.query.health !== '1' }) });
});

module.exports = router;

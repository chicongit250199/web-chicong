'use strict';
// Fix BIOS: lưu file tạm theo sha1 (KHÔNG ghi đè; tự xóa sau 30 ngày kể từ lần tải lên / dùng gần nhất), gửi sang dịch vụ Python bios_service/server.py (chỉ nghe 127.0.0.1:8765),
// ghi nhật ký từng lần xử lý (bios_jobs). Trình duyệt không gọi thẳng dịch vụ — web nhận upload rồi chuyển tiếp.
// File đọc/ghi qua đĩa (stream), không giữ cả file 64 MB trong RAM của web (PM2 tự restart web khi vượt 400 MB).
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const db = require('../db');
const config = require('../config');

const DIR = path.join(path.dirname(config.dbPath), 'bios');   // data/bios/<2 ký tự đầu sha1>/<sha1>.bin
const TMP = path.join(DIR, 'tmp');                             // file đang tải lên / đang nhận kết quả
const SERVICE = new URL(process.env.BIOS_SERVICE_URL || 'http://127.0.0.1:8765');
const MAX_MB = 64;
const TTL_HOURS = 30 * 24;                                     // file tải lên + file kết quả lưu 30 ngày trên Data Server (HDD) rồi tự xóa
const TTL_TEXT = TTL_HOURS % 24 ? `${TTL_HOURS} giờ` : `${TTL_HOURS / 24} ngày`;
const LOG_DIR = path.join(__dirname, '..', 'logs');            // log PM2 của chicong-bios: logs/bios-out[-N].log, bios-error[-N].log
const REGIONS = ['ME', 'GbE', 'BIOS', 'Descriptor', 'PDR', 'EC', 'DevExp', 'BIOS2', 'IE', 'PTT'];

// data/bios có thể là liên kết sang HDD (/srv/kho/he-thong/bios-web): ổ chưa gắn thì không làm sập web, chỉ báo lỗi khi tải file
try { fs.mkdirSync(TMP, { recursive: true, mode: 0o700 }); } catch (e) { console.error('[bios] không tạo được thư mục file BIOS:', e.message); }

const httpErr = (msg, status = 400) => Object.assign(new Error(msg), { status });
const filePath = sha1 => path.join(DIR, sha1.slice(0, 2), sha1 + '.bin');

function sha1File(p) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    fs.createReadStream(p).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

// Cất file tạm vào kho theo sha1. Đã có (cùng nội dung) thì giữ bản cũ, bỏ file tạm. Trả về dòng bios_files.
async function store(tmpPath, origName, kind = 'upload') {
  const sha1 = await sha1File(tmpPath);
  const size = fs.statSync(tmpPath).size;
  const dest = filePath(sha1);
  if (fs.existsSync(dest)) fs.unlinkSync(tmpPath);
  else {
    fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
    fs.renameSync(tmpPath, dest);
    fs.chmodSync(dest, 0o400); // chỉ đọc: không ai ghi đè được bản dump gốc
  }
  db.prepare('INSERT OR IGNORE INTO bios_files (sha1, size, orig_name, kind) VALUES (?, ?, ?, ?)').run(sha1, size, String(origName || '').slice(0, 200) || null, kind);
  // tải lại file đã hết hạn / đang lưu: tính lại thời hạn từ bây giờ
  db.prepare(`UPDATE bios_files SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+${TTL_HOURS} hours'), deleted_at = NULL WHERE sha1 = ?`).run(sha1);
  return db.prepare('SELECT * FROM bios_files WHERE sha1 = ?').get(sha1);
}

const getFile = id => db.prepare('SELECT * FROM bios_files WHERE id = ?').get(id);
// File còn trên máy chủ (chưa hết hạn) — dùng cho các thao tác trên file đã tải lên trước đó
function liveFile(id) {
  const f = getFile(id);
  if (!f) throw httpErr('Không thấy file đã tải lên — chọn lại file', 404);
  if (f.deleted_at || !fs.existsSync(filePath(f.sha1))) throw httpErr(`File "${f.orig_name || f.sha1}" đã tự xóa (chỉ lưu ${TTL_TEXT}) — tải file lên lại`, 410);
  // dùng lại file -> tính lại thời hạn từ bây giờ
  db.prepare(`UPDATE bios_files SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+${TTL_HOURS} hours') WHERE id = ?`).run(f.id);
  return f;
}

// Xóa file hết hạn (giữ dòng bios_files / nhật ký để còn xem lịch sử) + file tạm bỏ dở quá 2 giờ
function purgeExpired() {
  const rows = db.prepare(`SELECT id, sha1 FROM bios_files WHERE deleted_at IS NULL AND expires_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`).all();
  const mark = db.prepare(`UPDATE bios_files SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`);
  let n = 0;
  for (const r of rows) {
    try { fs.unlinkSync(filePath(r.sha1)); n++; } catch (e) { if (e.code !== 'ENOENT') { console.error('[bios] xóa file', r.sha1, e.message); continue; } }
    mark.run(r.id);
  }
  try {
    for (const f of fs.readdirSync(TMP)) {
      const p = path.join(TMP, f);
      if (Date.now() - fs.statSync(p).mtimeMs > 2 * 3600e3) fs.unlinkSync(p);
    }
  } catch (e) { console.error('[bios] dọn tmp', e.message); }
  if (n) console.log(`[bios] đã xóa ${n} file BIOS quá ${TTL_TEXT}`);
  return n;
}
setTimeout(purgeExpired, 20e3).unref();
setInterval(purgeExpired, 15 * 60e3).unref();

// Log dịch vụ Python (PM2): ghép log thường + log lỗi (request của http.server ghi ra stderr), lấy phần cuối
function serviceLog({ lines = 300, hideHealth = true } = {}) {
  let names = [];
  try { names = fs.readdirSync(LOG_DIR).filter(f => /^bios-(out|error)(-\d+)?\.log$/.test(f)); } catch { /* chưa có log */ }
  // mỗi loại lấy file mới sửa gần nhất (PM2 thêm số tiến trình vào tên)
  const pick = kind => names.filter(f => f.startsWith(`bios-${kind}`)).map(f => ({ f, t: fs.statSync(path.join(LOG_DIR, f)).mtimeMs })).sort((a, b) => b.t - a.t)[0];
  const out = [];
  for (const kind of ['out', 'error']) {
    const x = pick(kind);
    if (!x) continue;
    const p = path.join(LOG_DIR, x.f), size = fs.statSync(p).size, len = Math.min(size, 256 * 1024);
    const buf = Buffer.alloc(len), fd = fs.openSync(p, 'r');
    try { fs.readSync(fd, buf, 0, len, size - len); } finally { fs.closeSync(fd); }
    const ls = buf.toString('utf8').split('\n');
    if (size > len) ls.shift(); // dòng đầu có thể bị cắt
    ls.forEach((l, i) => { if (l.trim()) out.push({ kind, i, line: l }); });
  }
  const ts = l => (l.match(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)/) || [])[1] || '';
  // dòng không có giờ (traceback nhiều dòng) dùng giờ của dòng trước trong cùng file
  let last = { out: '', error: '' };
  for (const x of out) { x.t = ts(x.line) || last[x.kind]; last[x.kind] = x.t; }
  out.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : a.kind === b.kind ? a.i - b.i : 0));
  const res = out.filter(x => !(hideHealth && /"GET \/health /.test(x.line)));
  return res.slice(-lines).map(x => ({ kind: x.kind, t: x.t, line: x.line.replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d:\s?/, '') }));
}
const pathOf = f => filePath(f.sha1);

// ---------- Gọi dịch vụ Python ----------
// parts: null (gửi thô 1 file: rawPath) hoặc [{ name, path, filename }] (multipart). toFile: ghi kết quả nhị phân ra file tạm.
// Hủy thao tác: người dùng bấm "Xóa file đang làm" / đóng trang → trình duyệt ngắt kết nối → ngắt luôn yêu cầu tới dịch vụ BIOS
const { AsyncLocalStorage } = require('async_hooks');
const abortScope = new AsyncLocalStorage();
const withAbort = (signal, fn) => abortScope.run(signal, fn);

function call(endpoint, { rawPath, parts, toFile } = {}) {
  const signal = abortScope.getStore();
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(httpErr('Đã hủy', 499));
    let pieces, length, ctype;
    if (parts) {
      const boundary = '----chicongbios' + crypto.randomBytes(12).toString('hex');
      pieces = [];
      for (const p of parts) {
        pieces.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${p.name}"; filename="${p.name}.bin"\r\nContent-Type: application/octet-stream\r\n\r\n`));
        pieces.push(p.data ? Buffer.from(p.data) : { path: p.path }); // data: phần nhỏ (JSON) gửi kèm
        pieces.push(Buffer.from('\r\n'));
      }
      pieces.push(Buffer.from(`--${boundary}--\r\n`));
      ctype = `multipart/form-data; boundary=${boundary}`;
    } else {
      pieces = [{ path: rawPath }];
      ctype = 'application/octet-stream';
    }
    length = pieces.reduce((s, x) => s + (Buffer.isBuffer(x) ? x.length : fs.statSync(x.path).size), 0);
    const req = http.request({ hostname: SERVICE.hostname, port: SERVICE.port, path: endpoint, method: 'POST', timeout: 180000,
      headers: { 'Content-Type': ctype, 'Content-Length': length } }, res => {
      const binary = (res.headers['content-type'] || '').startsWith('application/octet-stream');
      if (binary && res.statusCode === 200 && toFile) {
        const out = fs.createWriteStream(toFile, { mode: 0o600 });
        res.pipe(out);
        let meta = {};
        try { meta = JSON.parse(Buffer.from(res.headers['x-result'] || '', 'base64').toString('utf8') || '{}'); } catch { /* không có */ }
        out.on('finish', () => resolve({ status: 200, file: toFile, meta }));
        out.on('error', reject);
        return;
      }
      const chunks = [];
      res.on('data', d => chunks.push(d));
      res.on('end', () => {
        let data = {};
        try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* không phải JSON */ }
        if (res.statusCode !== 200) return reject(httpErr(data.error || `Dịch vụ BIOS báo lỗi ${res.statusCode}`, res.statusCode === 404 ? 502 : 422));
        resolve({ status: 200, data });
      });
    });
    req.on('timeout', () => req.destroy(httpErr('Dịch vụ BIOS xử lý quá lâu (quá 3 phút)', 504)));
    if (signal) signal.addEventListener('abort', () => req.destroy(httpErr('Đã hủy', 499)), { once: true });
    req.on('error', e => {
      if (e.status) return reject(e);
      if (e.code === 'ECONNREFUSED') return reject(httpErr('Dịch vụ BIOS chưa chạy — báo quản lý kiểm tra (pm2 status chicong-bios)', 503));
      // Python gặp lỗi ngoài ValueError/KeyError (VD file hỏng làm struct.error) thì đóng kết nối không trả lời
      reject(httpErr('File không đọc được — dịch vụ BIOS gặp lỗi khi xử lý file này', 422));
    });
    // gửi lần lượt từng phần (file đọc bằng stream)
    let i = 0;
    const next = () => {
      if (i >= pieces.length) return req.end();
      const x = pieces[i++];
      if (Buffer.isBuffer(x)) { req.write(x); return next(); }
      const rs = fs.createReadStream(x.path);
      rs.on('error', e => req.destroy(e));
      rs.on('end', next);
      rs.pipe(req, { end: false });
    };
    next();
  });
}

function health() {
  return new Promise(resolve => {
    const req = http.get({ hostname: SERVICE.hostname, port: SERVICE.port, path: '/health', timeout: 2000 }, res => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

// ---------- Nhật ký ----------
function logJob(j) {
  return db.prepare(`INSERT INTO bios_jobs (action, task_id, user_id, staff_name, file1_id, file1_name, file2_id, file2_name, output_id, region, query, result, error)
      VALUES (@action, @task_id, @user_id, @staff_name, @file1_id, @file1_name, @file2_id, @file2_name, @output_id, @region, @query, @result, @error)`)
    .run({ task_id: null, file2_id: null, file2_name: null, output_id: null, region: null, query: null, result: null, error: null, ...j }).lastInsertRowid;
}

const JOB_SQL = `SELECT j.*, f1.size f1_size, f1.deleted_at f1_del, f2.size f2_size, f2.deleted_at f2_del, o.orig_name out_name, o.size out_size, o.deleted_at out_del
  FROM bios_jobs j LEFT JOIN bios_files f1 ON f1.id = j.file1_id LEFT JOIN bios_files f2 ON f2.id = j.file2_id LEFT JOIN bios_files o ON o.id = j.output_id`;
const recentJobs = (limit = 30) => db.prepare(`${JOB_SQL} ORDER BY j.id DESC LIMIT ?`).all(limit);

// Chuyển thông tin máy: chuẩn hóa yêu cầu từ trình duyệt -> spec cho bios_info.transfer
function infoSpec(b) {
  const strings = (Array.isArray(b.strings) ? b.strings : []).slice(0, 8)
    .map(s => ({ label: String(s.label || 'Chuỗi').trim().slice(0, 40), value: String(s.value || '').trim().slice(0, 64), donor: String(s.donor || '').trim().slice(0, 64) }))
    .filter(s => s.value);
  const spec = { mac: !!b.mac, mac_value: String(b.mac_value || '').trim().slice(0, 20), key: !!b.key, strings };
  if (!spec.mac && !spec.key && !strings.length) throw httpErr('Chọn ít nhất 1 thông tin cần chuyển (MAC, key, hoặc nhập SN...)');
  return spec;
}

// Tên file kết quả chép vùng: <tên gốc>_<vùng>_fixed.bin
function fixedName(orig, region) {
  const base = String(orig || 'bios').replace(/\.[^.\\/]+$/, '').replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 120) || 'bios';
  return `${base}_${region}_fixed.bin`;
}

module.exports = { withAbort, DIR, TMP, MAX_MB, TTL_HOURS, TTL_TEXT, liveFile, purgeExpired, serviceLog, filePath, REGIONS, store, getFile, pathOf, call, health, logJob, recentJobs, fixedName, infoSpec, httpErr };

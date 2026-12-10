'use strict';
// Data Server (HDD USB gắn ở /srv/data): tình trạng ổ, SMART, dung lượng thư mục, tài khoản chia sẻ Samba.
// Thao tác cần root đi qua /usr/local/sbin/data-admin (sudo -n), mật khẩu gửi qua stdin — không qua tham số dòng lệnh.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const db = require('../db');

const MOUNT = process.env.DATA_MOUNT || '/srv/data';
const SHARE_DIR = path.join(MOUNT, 'chia-se');
const HELPER = process.env.DATA_ADMIN || '/usr/local/sbin/data-admin';
const SHARE_PATH = '\\\\192.168.1.199\\Data';
const ENV = { PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LANG: 'C.UTF-8' };

const httpErr = (msg, status = 400) => Object.assign(new Error(msg), { status });

function exec(cmd, args, { input, timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = execFile(cmd, args, { env: ENV, timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && !stdout) return reject(Object.assign(err, { stderr }));
      resolve(stdout);
    });
    if (input != null) p.stdin.end(input); else p.stdin.end();
  });
}

async function helper(cmd, name, data) {
  let out;
  try {
    out = await exec('sudo', ['-n', HELPER, cmd, ...(name ? [name] : [])], { input: JSON.stringify(data || {}), timeout: 60000 });
  } catch (e) {
    if (/password is required|not allowed|no such file/i.test(e.stderr || e.message)) throw httpErr('Web chưa có quyền chạy ' + HELPER + ' (sudo)', 500);
    throw httpErr('Lỗi gọi data-admin: ' + (e.stderr || e.message).slice(0, 200), 500);
  }
  let r;
  try { r = JSON.parse(out); } catch { throw httpErr('data-admin trả kết quả lạ', 500); }
  if (r.error) throw httpErr(r.error);
  return r;
}

function mounted() {
  try {
    const line = fs.readFileSync('/proc/self/mounts', 'utf8').split('\n').find(l => l.split(' ')[1] === MOUNT);
    return line ? { dev: line.split(' ')[0], fs: line.split(' ')[2], ro: /(^|,)ro(,|$)/.test(line.split(' ')[3]) } : null;
  } catch { return null; }
}

// du chạy lâu với ổ lớn -> lưu đệm 10 phút
let duCache = null;
async function folders(force) {
  if (!force && duCache && Date.now() - duCache.at < 10 * 60e3) return duCache;
  const sizes = {};
  for (const dir of [SHARE_DIR, path.join(MOUNT, 'he-thong')]) {
    try {
      const out = await exec('du', ['-b', '--max-depth=1', dir], { timeout: 120000 });
      for (const l of out.trim().split('\n')) {
        const [n, p] = l.split('\t');
        if (p) sizes[path.relative(MOUNT, p) || '.'] = Number(n);
      }
    } catch { /* thư mục chưa có / ổ chưa gắn */ }
  }
  duCache = { at: Date.now(), sizes };
  return duCache;
}

// SMART: lưu đệm 10 phút (đánh thức ổ quay nên không đọc liên tục)
let smartCache = null;
const ATTR = { 5: 'reallocated', 197: 'pending', 198: 'uncorrectable', 199: 'crc', 191: 'gsense', 4: 'start_stop', 193: 'load_cycle' };
async function smart(force) {
  if (!force && smartCache && Date.now() - smartCache.at < 10 * 60e3) return smartCache.data;
  const j = await helper('smart');
  const a = {};
  for (const x of (j.ata_smart_attributes && j.ata_smart_attributes.table) || []) if (ATTR[x.id]) a[ATTR[x.id]] = x.raw && x.raw.value;
  const st = j.ata_smart_data && j.ata_smart_data.self_test && j.ata_smart_data.self_test.status;
  const log = ((j.ata_smart_self_test_log && j.ata_smart_self_test_log.standard && j.ata_smart_self_test_log.standard.table) || []).slice(0, 5)
    .map(t => ({ type: t.type && t.type.string, status: t.status && t.status.string, passed: t.status && t.status.passed, hours: t.lifetime_hours }));
  const data = {
    model: j.model_name, serial: j.serial_number, firmware: j.firmware_version, capacity: j.user_capacity && j.user_capacity.bytes,
    rpm: j.rotation_rate, passed: j.smart_status ? j.smart_status.passed : null,
    temp: j.temperature && j.temperature.current, hours: j.power_on_time && j.power_on_time.hours, power_cycles: j.power_cycle_count,
    attrs: a, testing: st && st.remaining_percent != null ? st.remaining_percent : null, test_status: st && st.string, log,
  };
  const bad = (a.reallocated || 0) + (a.pending || 0) + (a.uncorrectable || 0);
  data.level = data.passed === false || bad > 50 ? 'bad' : bad > 0 || (data.temp || 0) >= 55 ? 'warn' : 'ok';
  smartCache = { at: Date.now(), data };
  return data;
}

async function status({ force } = {}) {
  const m = mounted();
  const out = { mount: MOUNT, share_path: SHARE_PATH, mounted: !!m, dev: m && m.dev, readonly_fs: m && m.ro };
  if (m) {
    try { const s = fs.statfsSync(MOUNT); out.space = { total: s.blocks * s.bsize, free: s.bavail * s.bsize }; } catch { /* */ }
    const [f, sm] = await Promise.all([folders(force), smart(force).catch(e => ({ error: e.message }))]);
    out.folders = f.sizes; out.folders_at = new Date(f.at).toISOString(); out.smart = sm;
    const bdir = process.env.BACKUP_MIRROR_DIR;
    if (bdir) {
      try {
        const files = fs.readdirSync(bdir).filter(x => /^chicong-.*\.db$/.test(x)).sort();
        out.backup = { dir: bdir, count: files.length, last: files.length ? fs.statSync(path.join(bdir, files[files.length - 1])).mtime.toISOString() : null };
      } catch (e) { out.backup = { dir: bdir, error: e.code }; }
    }
  }
  try {
    const r = await helper('list');
    const meta = Object.fromEntries(db.prepare(`SELECT k.*, u.full_name AS staff_name FROM data_accounts k LEFT JOIN users u ON u.id = k.user_id`).all().map(x => [x.name, x]));
    out.accounts = r.accounts.map(a => ({ ...a, ...(meta[a.name] ? { full_name: meta[a.name].full_name, user_id: meta[a.name].user_id, staff_name: meta[a.name].staff_name, note: meta[a.name].note, created_at: meta[a.name].created_at, pw_changed_at: meta[a.name].pw_changed_at } : {}) }));
    out.sessions = r.sessions;
  } catch (e) { out.accounts_error = e.message; out.accounts = []; out.sessions = []; }
  out.log = db.prepare('SELECT * FROM data_log ORDER BY id DESC LIMIT 40').all();
  return out;
}

const log = (by, action, target, detail) => db.prepare('INSERT INTO data_log (by_name, action, target, detail) VALUES (?,?,?,?)').run(by || null, action, target || null, detail || null);

// Mật khẩu ngẫu nhiên dễ đọc (bỏ ký tự dễ nhầm 0/O, 1/l/I)
function genPassword() {
  const A = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (const b of crypto.randomBytes(10)) s += A[b % A.length];
  return 'Kho-' + s;
}

const NAME_RE = /^[a-z][a-z0-9]{1,19}$/;
function cleanName(n) {
  n = String(n || '').trim().toLowerCase();
  if (!NAME_RE.test(n)) throw httpErr('Tên đăng nhập chỉ gồm chữ thường không dấu và số, 2–20 ký tự, bắt đầu bằng chữ');
  return n;
}
function userIdOf(v) {
  const id = Number(v);
  if (!id) return null;
  if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) throw httpErr('Không có nhân viên này');
  return id;
}

async function addAccount({ name, password, readonly, full_name, user_id, note }, by) {
  name = cleanName(name);
  const pw = password ? String(password) : genPassword();
  const uid = userIdOf(user_id);
  await helper('add', name, { password: pw, readonly: !!readonly });
  db.prepare(`INSERT INTO data_accounts (name, full_name, user_id, note, created_by, pw_changed_at) VALUES (?,?,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(name) DO UPDATE SET full_name = excluded.full_name, user_id = excluded.user_id, note = excluded.note, pw_changed_at = excluded.pw_changed_at`)
    .run(name, String(full_name || '').slice(0, 100) || null, uid, String(note || '').slice(0, 200) || null, by);
  log(by, 'Tạo tài khoản', name, readonly ? 'chỉ đọc' : 'đọc & ghi');
  return { name, password: password ? null : pw };
}
async function setPassword(name, password, by) {
  name = cleanName(name);
  const pw = password ? String(password) : genPassword();
  await helper('passwd', name, { password: pw });
  db.prepare(`INSERT INTO data_accounts (name, pw_changed_at) VALUES (?, strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(name) DO UPDATE SET pw_changed_at = excluded.pw_changed_at`).run(name);
  log(by, 'Đổi mật khẩu', name);
  return { name, password: password ? null : pw };
}
async function setFlags(name, { enabled, readonly }, by) {
  name = cleanName(name);
  const data = {};
  if (typeof enabled === 'boolean') data.enabled = enabled;
  if (typeof readonly === 'boolean') data.readonly = readonly;
  await helper('set', name, data);
  if ('enabled' in data) log(by, data.enabled ? 'Mở khóa' : 'Khóa', name);
  if ('readonly' in data) log(by, 'Đổi quyền', name, data.readonly ? 'chỉ đọc' : 'đọc & ghi');
}
function setInfo(name, { full_name, user_id, note }, by) {
  name = cleanName(name);
  db.prepare(`INSERT INTO data_accounts (name, full_name, user_id, note) VALUES (?,?,?,?)
    ON CONFLICT(name) DO UPDATE SET full_name = excluded.full_name, user_id = excluded.user_id, note = excluded.note`)
    .run(name, String(full_name || '').slice(0, 100) || null, userIdOf(user_id), String(note || '').slice(0, 200) || null);
  log(by, 'Sửa thông tin', name);
}
async function removeAccount(name, by) {
  name = cleanName(name);
  await helper('delete', name);
  db.prepare('DELETE FROM data_accounts WHERE name = ?').run(name);
  log(by, 'Xóa tài khoản', name);
}
async function selfTest(by) {
  await helper('selftest');
  smartCache = null;
  log(by, 'Tự kiểm tra SMART', null, 'ngắn (~2 phút)');
}
async function mount(by) {
  await helper('mount');
  log(by, 'Gắn ổ', MOUNT);
}

module.exports = { status, addAccount, setPassword, setFlags, setInfo, removeAccount, selfTest, mount, MOUNT };

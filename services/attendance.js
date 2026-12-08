'use strict';
// Chấm công theo hoạt động trên web: tài khoản có mở trang / gửi thao tác trong ngày (giờ VN) = có đi làm.
// Không tính các lệnh tự động của trình duyệt (ping giữ kết nối, SSE, làm mới ngầm, gọi JSON định kỳ).
const db = require('../db');

const vnDay = (t = Date.now()) => new Date(t + 7 * 3600e3).toISOString().slice(0, 10);
const upsert = db.prepare(`INSERT INTO user_activity (user_id, day, first_at, last_at, hits) VALUES (@u, @d, @t, @t, @n)
  ON CONFLICT(user_id, day) DO UPDATE SET last_at = @t, hits = hits + @n`);

// Gộp ghi: mỗi người mỗi ngày tối đa 1 lần ghi / phút (đếm dồn số thao tác)
const pending = new Map(); // key user:day -> { n, lastWrite }
function record(userId, now = Date.now()) {
  const d = vnDay(now); const k = userId + ':' + d;
  const p = pending.get(k) || { n: 0, lastWrite: 0 };
  p.n++;
  if (now - p.lastWrite >= 60e3) {
    upsert.run({ u: userId, d, t: new Date(now).toISOString(), n: p.n });
    p.n = 0; p.lastWrite = now;
  }
  pending.set(k, p);
  if (pending.size > 500) for (const key of pending.keys()) if (!key.endsWith(':' + d)) pending.delete(key);
}

function isUserAction(req) {
  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE') return !/^\/(perf-beacon|logout)/.test(req.path);
  if (req.method !== 'GET' || req.get('X-Live-Refresh')) return false;
  if (/\/events$|^\/ping$/.test(req.path)) return false;
  return (req.get('accept') || '').includes('text/html'); // mở trang (không tính gọi JSON định kỳ)
}

function track(req, res, next) {
  if (req.user && isUserAction(req)) {
    try { record(req.user.id); } catch (e) { console.warn('[attendance]', e.message); }
  }
  next();
}

// Bảng chấm công 1 tháng (ym = 'YYYY-MM')
function month(ym) {
  const [y, m] = ym.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const from = `${ym}-01`, to = `${ym}-${String(days).padStart(2, '0')}`;
  const rows = db.prepare('SELECT user_id, day, first_at, last_at, hits FROM user_activity WHERE day BETWEEN ? AND ?').all(from, to);
  const users = db.prepare(`SELECT id, username, full_name, role, is_active FROM users u
    WHERE trainee = 0 AND (is_active = 1 OR EXISTS (SELECT 1 FROM user_activity a WHERE a.user_id = u.id AND a.day BETWEEN ? AND ?))
    ORDER BY role DESC, full_name`).all(from, to);
  const map = new Map(users.map(u => [u.id, { ...u, days: {}, total: 0 }]));
  for (const r of rows) { const u = map.get(r.user_id); if (u) { u.days[Number(r.day.slice(8))] = r; u.total++; } }
  const cols = Array.from({ length: days }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1, i + 1));
    return { d: i + 1, dow: d.getUTCDay(), date: `${ym}-${String(i + 1).padStart(2, '0')}` };
  });
  // Ngày bắt đầu có dữ liệu: trước ngày này không tính là nghỉ
  const since = (db.prepare('SELECT MIN(day) AS d FROM user_activity').get().d) || vnDay();
  return { ym, cols, users: [...map.values()], today: vnDay(), since };
}

module.exports = { track, month, vnDay, isUserAction };

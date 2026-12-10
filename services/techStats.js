'use strict';
// Thống kê kỹ thuật (trang /staff/tech-stats, chỉ quản lý). Nguồn: bảng tasks (phiếu nhận - trả máy).
//  - Kỹ thuật viên = tasks.assigned_to
//  - Mốc thời gian: nhận created_at · bắt đầu started_at · xong done_at · trả completed_at (lọc theo ngày giờ VN)
//  - Doanh thu phiếu = final_price của phiếu đã trả (tổng tiền phiếu, web không tách tiền công / linh kiện)
//  - Hoa hồng = doanh thu × users.commission_pct
//  - Bảo hành quay lại 30 ngày: phiếu đã trả trong kỳ có phiếu bảo hành (warranty_of) mở trong 30 ngày sau ngày trả;
//    tính cho kỹ thuật viên của phiếu gốc
const db = require('../db');
const fmt = require('./format');
const { OVERDUE_WHERE } = require('./taskAlerts');

const VN = col => `date(${col}, '+7 hours')`;
const IN_RANGE = col => `${VN(col)} BETWEEN @from AND @to`;
const AT_SHOP = `t.status IN ('pending','processing','done','unrepairable')`; // máy còn ở tiệm
const HOURS = (a, b) => `((julianday(${b}) - julianday(${a})) * 24)`;
const WARRANTY_BACK = `EXISTS (SELECT 1 FROM tasks w WHERE w.warranty_of = t.id AND julianday(w.created_at) - julianday(t.completed_at) BETWEEN 0 AND 30)`;
const STATUS = { pending: 'Chờ xử lý', processing: 'Đang sửa', done: 'Chờ trả (đã sửa)', unrepairable: 'Chờ trả (không sửa được)', completed: 'Đã trả' };

function addDays(ymd, n) { const d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

// Bộ lọc khoảng ngày: today / week (thứ 2 → hôm nay) / month / custom
function parseFilter(q) {
  const today = fmt.todayYmd();
  const period = ['today', 'week', 'month', 'custom'].includes(q.period) ? q.period : 'month';
  let from = today, to = today;
  if (period === 'week') { const wd = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7; from = addDays(today, -wd); }
  else if (period === 'month') from = today.slice(0, 8) + '01';
  else if (period === 'custom') {
    const ok = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
    from = ok(q.from) ? q.from : today.slice(0, 8) + '01';
    to = ok(q.to) ? q.to : today;
    if (from > to) [from, to] = [to, from];
  }
  const tech = /^\d+$/.test(q.tech || '') ? Number(q.tech) : null;
  return { period, from, to, tech };
}

// Người có thể là kỹ thuật viên: tài khoản đang hoạt động (không phải học viên) + ai từng được giao phiếu
function technicians() {
  return db.prepare(`SELECT id, full_name, role, is_active, commission_pct FROM users
      WHERE (is_active = 1 AND trainee = 0) OR id IN (SELECT DISTINCT assigned_to FROM tasks WHERE assigned_to IS NOT NULL)
      ORDER BY is_active DESC, role = 'manager', full_name`).all();
}

// Số liệu theo từng kỹ thuật viên (+ dòng "Chưa giao" cho phiếu chưa có người nhận)
function perTech(f) {
  const p = { from: f.from, to: f.to };
  const rows = db.prepare(`SELECT t.assigned_to uid,
      SUM(${IN_RANGE('t.created_at')}) received,
      SUM(t.done_at IS NOT NULL AND ${IN_RANGE('t.done_at')}) done,
      SUM(t.done_at IS NOT NULL AND ${IN_RANGE('t.done_at')} AND (t.status = 'unrepairable' OR (t.status = 'completed' AND t.fail_reason IS NOT NULL))) failed,
      SUM(t.status = 'completed' AND ${IN_RANGE('t.completed_at')}) returned,
      SUM(${AT_SHOP}) backlog,
      AVG(CASE WHEN t.done_at IS NOT NULL AND ${IN_RANGE('t.done_at')} THEN ${HOURS('t.created_at', 't.done_at')} END) avg_hours,
      COALESCE(SUM(CASE WHEN t.status = 'completed' AND ${IN_RANGE('t.completed_at')} THEN t.final_price END), 0) revenue,
      SUM(t.status = 'completed' AND ${IN_RANGE('t.completed_at')} AND ${WARRANTY_BACK}) warranty_back,
      SUM(${OVERDUE_WHERE}) overdue
    FROM tasks t GROUP BY t.assigned_to`).all(p);
  const users = new Map(technicians().map(u => [u.id, u]));
  const out = rows.map(r => {
    const u = r.uid ? users.get(r.uid) || { id: r.uid, full_name: `#${r.uid}`, commission_pct: 0 } : null;
    const pct = u ? Number(u.commission_pct) || 0 : 0;
    return { ...r, user: u, name: u ? u.full_name : 'Chưa giao', pct, commission: Math.round(r.revenue * pct / 100),
      warranty_rate: r.returned ? r.warranty_back / r.returned : null };
  });
  // kỹ thuật viên chưa có phiếu nào vẫn hiện (để cài % hoa hồng)
  for (const u of users.values()) if (u.is_active && !out.some(r => r.uid === u.id)) {
    out.push({ uid: u.id, user: u, name: u.full_name, pct: Number(u.commission_pct) || 0, received: 0, done: 0, failed: 0, returned: 0, backlog: 0,
      avg_hours: null, revenue: 0, warranty_back: 0, overdue: 0, commission: 0, warranty_rate: null });
  }
  out.sort((a, b) => (a.uid == null) - (b.uid == null) || b.revenue - a.revenue || b.done - a.done || a.name.localeCompare(b.name));
  return out;
}

function sumRows(rows) {
  const s = { received: 0, done: 0, failed: 0, returned: 0, backlog: 0, revenue: 0, commission: 0, warranty_back: 0, overdue: 0 };
  rows.forEach(r => Object.keys(s).forEach(k => { s[k] += r[k] || 0; }));
  s.warranty_rate = s.returned ? s.warranty_back / s.returned : null;
  return s;
}

const techWhere = f => (f.tech ? ' AND t.assigned_to = @tech' : '');

function summary(f) {
  const ranking = perTech(f);
  const rows = f.tech ? ranking.filter(r => r.uid === f.tech) : ranking;
  const total = sumRows(rows);
  const p = { from: f.from, to: f.to, tech: f.tech };
  const avg = db.prepare(`SELECT AVG(${HOURS('t.created_at', 't.done_at')}) h, COUNT(*) n FROM tasks t
      WHERE t.done_at IS NOT NULL AND ${IN_RANGE('t.done_at')}${techWhere(f)}`).get(p);
  total.avg_hours = avg.h; total.avg_n = avg.n;
  total.oldest = db.prepare(`SELECT t.id, t.ticket_code, t.device_model, t.created_at, t.status, u.full_name assigned_name FROM tasks t
      LEFT JOIN users u ON u.id = t.assigned_to WHERE ${AT_SHOP}${techWhere(f)} ORDER BY t.created_at LIMIT 1`).get(p) || null;
  return { ranking, total };
}

// Số máy nhận / xong theo ngày trong khoảng lọc (đủ mọi ngày, kể cả ngày 0)
function daily(f) {
  const p = { from: f.from, to: f.to, tech: f.tech };
  const rec = new Map(db.prepare(`SELECT ${VN('t.created_at')} d, COUNT(*) n FROM tasks t WHERE ${IN_RANGE('t.created_at')}${techWhere(f)} GROUP BY d`).all(p).map(r => [r.d, r.n]));
  const done = new Map(db.prepare(`SELECT ${VN('t.done_at')} d, COUNT(*) n FROM tasks t WHERE t.done_at IS NOT NULL AND ${IN_RANGE('t.done_at')}${techWhere(f)} GROUP BY d`).all(p).map(r => [r.d, r.n]));
  const out = [];
  for (let d = f.from, i = 0; d <= f.to && i < 400; d = addDays(d, 1), i++) out.push({ day: d, received: rec.get(d) || 0, done: done.get(d) || 0 });
  return out;
}

// Danh sách phiếu: có mốc nhận / xong / trả trong kỳ, hoặc máy còn ở tiệm
function tasks(f) {
  const p = { from: f.from, to: f.to, tech: f.tech };
  return db.prepare(`SELECT t.id, t.ticket_code, t.customer_name, t.customer_phone, t.device_model, t.status, t.created_at, t.started_at, t.done_at, t.completed_at,
        t.final_price, t.warranty_of, t.assigned_to, u.full_name assigned_name, o.ticket_code warranty_of_code,
        ${HOURS('t.created_at', 't.done_at')} repair_hours,
        (SELECT w.ticket_code FROM tasks w WHERE w.warranty_of = t.id ORDER BY w.id LIMIT 1) warranty_child,
        ${OVERDUE_WHERE} overdue
      FROM tasks t LEFT JOIN users u ON u.id = t.assigned_to LEFT JOIN tasks o ON o.id = t.warranty_of
      WHERE (${IN_RANGE('t.created_at')} OR (t.done_at IS NOT NULL AND ${IN_RANGE('t.done_at')}) OR (t.completed_at IS NOT NULL AND ${IN_RANGE('t.completed_at')}) OR ${AT_SHOP})${techWhere(f)}
      ORDER BY t.created_at DESC LIMIT 2000`).all(p)
    .map(t => ({ ...t, status_text: STATUS[t.status] || t.status }));
}

function setCommission(userId, pct) {
  const v = Number(String(pct).replace(',', '.'));
  if (!Number.isFinite(v) || v < 0 || v > 100) throw Object.assign(new Error('% hoa hồng phải từ 0 đến 100'), { status: 422 });
  const r = db.prepare('UPDATE users SET commission_pct = ? WHERE id = ?').run(Math.round(v * 100) / 100, userId);
  if (!r.changes) throw Object.assign(new Error('Không tìm thấy nhân viên'), { status: 404 });
  return Math.round(v * 100) / 100;
}

// "2 ngày 3 giờ" / "5 giờ"
function duration(h) {
  if (h == null || !Number.isFinite(h)) return '—';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} phút`;
  if (h < 24) return `${Math.round(h * 10) / 10} giờ`;
  const t = Math.round(h), d = Math.floor(t / 24), r = t - d * 24;
  return `${d} ngày${r ? ' ' + r + ' giờ' : ''}`;
}

module.exports = { parseFilter, technicians, summary, daily, tasks, setCommission, duration, STATUS };

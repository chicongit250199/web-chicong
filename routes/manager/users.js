'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../../db');
const v = require('../../services/validate');
const attendance = require('../../services/attendance');

const router = express.Router();

const q = {
  list: db.prepare(`SELECT u.*, (SELECT COUNT(*) FROM tasks t WHERE t.assigned_to = u.id AND t.status IN ('pending','processing')) AS open_tasks
                    FROM users u ORDER BY u.trainee, u.role DESC, u.is_active DESC, u.full_name`),
  get: db.prepare('SELECT * FROM users WHERE id = ?'),
  activeManagers: db.prepare(`SELECT COUNT(*) c FROM users WHERE role = 'manager' AND is_active = 1 AND id <> ?`),
};

const createSchema = v.z.object({
  username: v.z.string().trim().regex(/^[a-zA-Z0-9._-]{3,32}$/, 'Tên đăng nhập 3-32 ký tự: chữ không dấu, số, . _ -'),
  full_name: v.reqText('Nhập họ tên', 100),
  password: v.z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự').max(100),
  role: v.oneOf(['staff', 'trainee', 'manager'], 'Chọn vai trò'),
});
// Vai trò trên form -> cột DB: học viên = role 'staff' + trainee = 1 (chỉ vào mục Đào tạo - HTKT)
const roleCols = r => (r === 'trainee' ? { role: 'staff', trainee: 1 } : { role: r, trainee: 0 });

router.get('/users', (req, res) => {
  res.locals.nav = 'm-users'; // tab trong trang Hệ thống
  res.render('manager/users', { title: 'Nhân viên', users: q.list.all() });
});

// ---- Chấm công: ngày có thao tác trên web = có đi làm (services/attendance.js) ----
router.get('/users/attendance', (req, res) => {
  const now = attendance.vnDay().slice(0, 7);
  const ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.m || '') ? req.query.m : now;
  const data = attendance.month(ym);
  if (req.query.format === 'csv') {
    const hm = iso => (iso ? new Date(new Date(iso).getTime() + 7 * 3600e3).toISOString().slice(11, 16) : '');
    const esc = x => `"${String(x).replace(/"/g, '""')}"`;
    const lines = [['Nhân viên', 'Tài khoản', ...data.cols.map(c => c.d), 'Số ngày công'].map(esc).join(',')];
    for (const u of data.users) lines.push([u.full_name, u.username, ...data.cols.map(c => { const r = u.days[c.d]; return r ? `${hm(r.first_at)}-${hm(r.last_at)}` : ''; }), u.total].map(esc).join(','));
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="cham-cong-${ym}.csv"`);
    return res.send('﻿' + lines.join('\r\n'));
  }
  const [y, m] = ym.split('-').map(Number);
  const shift = k => { const d = new Date(Date.UTC(y, m - 1 + k, 1)); return d.toISOString().slice(0, 7); };
  res.locals.nav = 'm-users';
  res.render('manager/attendance', { title: 'Chấm công', ...data, prev: shift(-1), next: ym < now ? shift(1) : null, isNow: ym === now });
});

router.post('/users', (req, res) => {
  const { data, error } = v.parse(createSchema, req.body);
  if (error) { req.flash('error', error); return res.redirect('/manager/users'); }
  try {
    const rc = roleCols(data.role);
    db.prepare('INSERT INTO users (username, password_hash, full_name, role, trainee) VALUES (?, ?, ?, ?, ?)')
      .run(data.username, bcrypt.hashSync(data.password, 10), data.full_name, rc.role, rc.trainee);
    req.flash('success', `Đã tạo tài khoản ${data.username}.`);
  } catch (e) {
    req.flash('error', /UNIQUE/.test(e.message) ? 'Tên đăng nhập đã tồn tại.' : e.message);
  }
  res.redirect('/manager/users');
});

// Một manager luôn phải còn hoạt động; không tự khóa/xóa/hạ quyền chính mình
function guard(req, target, action) {
  if (!target) return 'Không tìm thấy tài khoản.';
  if (target.id === req.user.id && ['lock', 'delete', 'demote'].includes(action)) return 'Không thể thực hiện thao tác này với chính tài khoản của bạn.';
  if (target.role === 'manager' && ['lock', 'delete', 'demote'].includes(action) && q.activeManagers.get(target.id).c === 0) return 'Phải còn ít nhất 1 tài khoản Quản lý đang hoạt động.';
  return null;
}

router.post('/users/:id', (req, res) => {
  const target = q.get.get(req.params.id);
  const { data, error } = v.parse(v.z.object({ full_name: v.reqText('Nhập họ tên', 100), role: v.oneOf(['staff', 'trainee', 'manager']) }), req.body);
  const err = error || guard(req, target, target && target.role === 'manager' && data && data.role !== 'manager' ? 'demote' : 'edit');
  if (err) { req.flash('error', err); return res.redirect('/manager/users'); }
  const rc = roleCols(data.role);
  db.prepare('UPDATE users SET full_name = ?, role = ?, trainee = ? WHERE id = ?').run(data.full_name, rc.role, rc.trainee, target.id);
  req.flash('success', `Đã cập nhật ${target.username}.`);
  res.redirect('/manager/users');
});

router.post('/users/:id/password', (req, res) => {
  const target = q.get.get(req.params.id);
  const pw = String(req.body.password || '');
  if (!target) { req.flash('error', 'Không tìm thấy tài khoản.'); return res.redirect('/manager/users'); }
  if (pw.length < 8) { req.flash('error', 'Mật khẩu tối thiểu 8 ký tự.'); return res.redirect('/manager/users'); }
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(pw, 10), target.id);
    // Đăng xuất mọi phiên của tài khoản đó (trừ phiên hiện tại)
    db.prepare(`DELETE FROM sessions WHERE json_extract(sess, '$.userId') = ? AND sid <> ?`).run(target.id, req.sessionID);
  })();
  req.flash('success', `Đã đổi mật khẩu cho ${target.username}.`);
  res.redirect('/manager/users');
});

router.post('/users/:id/toggle', (req, res) => {
  const target = q.get.get(req.params.id);
  const err = guard(req, target, target && target.is_active ? 'lock' : 'unlock');
  if (err) { req.flash('error', err); return res.redirect('/manager/users'); }
  db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(target.is_active ? 0 : 1, target.id);
  req.flash('success', `${target.is_active ? 'Đã khóa' : 'Đã mở khóa'} ${target.username}.`);
  res.redirect('/manager/users');
});

router.post('/users/:id/delete', (req, res) => {
  const target = q.get.get(req.params.id);
  const err = guard(req, target, 'delete');
  if (err) { req.flash('error', err); return res.redirect('/manager/users'); }
  db.transaction(() => {
    db.prepare(`DELETE FROM sessions WHERE json_extract(sess, '$.userId') = ?`).run(target.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(target.id); // task/sản phẩm giữ nguyên (khóa ngoại SET NULL), tên KTV vẫn lưu trong task
  })();
  req.flash('success', `Đã xóa ${target.username}.`);
  res.redirect('/manager/users');
});

// ---------- Thông báo Zalo ----------
const zalo = require('../../services/zaloBot');
const zj = fn => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { res.json(await fn(req)); } catch (e) { res.status(e.status || 400).json({ error: e.message }); }
};
// Tab Zalo Bot: trạng thái, cài đặt, liên kết tài khoản (nhân viên / quản lý đang hoạt động, không gồm học viên), nhật ký
router.get('/users/zalo', (req, res) => {
  res.locals.nav = 'm-zalo';
  res.render('manager/zalo', {
    title: 'Zalo Bot', scripts: ['/js/zalo.js'],
    users: db.prepare(`SELECT id, full_name, role, zalo_chat_id, zalo_name, zalo_enabled FROM users
                       WHERE is_active = 1 AND trainee = 0 ORDER BY role DESC, full_name`).all(),
    partners: db.prepare('SELECT id FROM partners WHERE zalo_chat_id IS NOT NULL').all(),
  });
});
router.get('/users/zalo/status', zj(() => zalo.status()));
router.get('/users/zalo/log', zj(req => zalo.listLog(req.query)));
router.post('/users/zalo/overdue-at', zj(req => zalo.setOverdueAt(req.body.at)));
router.post('/users/zalo/ai', zj(req => zalo.setAi(req.body.on === true || req.body.on === '1')));
router.post('/users/zalo/overdue-now', zj(() => ({ people: zalo.sendOverdue(), ...zalo.status() })));
require('../../services/zaloRoutes')(router, '/users', 'user');

module.exports = router;

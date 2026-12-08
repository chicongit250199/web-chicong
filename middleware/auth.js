'use strict';
const db = require('../db');

const getUser = db.prepare('SELECT id, username, full_name, role, is_active, trainee, rules_accepted_at FROM users WHERE id = ?');

// Nạp user từ DB mỗi request: khóa tài khoản / đổi quyền có hiệu lực ngay
function loadUser(req, res, next) {
  const id = req.session && req.session.userId;
  if (id) {
    const u = getUser.get(id);
    if (u && u.is_active) req.user = u;
    else req.session.userId = null;
  }
  res.locals.user = req.user || null;
  next();
}

function wantsJson(req) {
  return req.xhr || (req.get('accept') || '').includes('application/json') || req.path.startsWith('/api');
}

function requireAuth(req, res, next) {
  if (req.user) return next();
  if (wantsJson(req)) return res.status(401).json({ error: 'Chưa đăng nhập' });
  res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
}

// Manager có toàn quyền nghiệp vụ của Staff
function requireRole(role) {
  return (req, res, next) => {
    if (!req.user) return requireAuth(req, res, next);
    if (req.user.role === role || (role === 'staff' && req.user.role === 'manager')) return next();
    if (wantsJson(req)) return res.status(403).json({ error: 'Không có quyền' });
    res.status(403).render('error', { title: '403', message: 'Bạn không có quyền truy cập trang này.' });
  };
}

// Học viên (users.trainee = 1): chỉ vào được mục Đào tạo - HTKT (/staff/training...) và trang công khai.
// Chặn mọi trang nhân viên / quản lý khác (kể cả API, SSE thông báo).
function traineeGuard(req, res, next) {
  if (!req.user || !req.user.trainee) return next();
  const p = req.path;
  const internal = p === '/staff' || p.startsWith('/staff/') || p === '/manager' || p.startsWith('/manager/');
  if (!internal || p === '/staff/training' || p.startsWith('/staff/training/')) return next();
  if (wantsJson(req) || req.method !== 'GET') return res.status(403).json({ error: 'Tài khoản học viên chỉ dùng mục Đào tạo - HTKT' });
  res.redirect('/staff/training');
}

module.exports = { loadUser, requireAuth, requireRole, wantsJson, traineeGuard };

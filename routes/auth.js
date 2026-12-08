'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const db = require('../db');

const router = express.Router();
const findUser = db.prepare('SELECT * FROM users WHERE username = ?');

// Chỉ đếm lần đăng nhập SAI (status >= 400): theo IP và theo tên tài khoản (chống dò mật khẩu 1 tài khoản từ nhiều máy)
const tooMany = (req, res) => {
  console.warn(`[auth] chặn đăng nhập tạm thời: user="${String(req.body.username || '').slice(0, 40)}" ip=${req.ip}`);
  res.status(429).render('login', { title: 'Đăng nhập', error: 'Đăng nhập sai quá nhiều lần, thử lại sau 15 phút.', username: String(req.body.username || ''), next: '' });
};
const limitOpts = { windowMs: 15 * 60 * 1000, standardHeaders: 'draft-7', legacyHeaders: false, skipSuccessfulRequests: true, handler: tooMany };
const ipLimiter = rateLimit({ ...limitOpts, limit: 10 });
const userLimiter = rateLimit({
  ...limitOpts, limit: 8,
  keyGenerator: req => 'u:' + String(req.body.username || '').trim().toLowerCase().slice(0, 64),
  validate: { keyGeneratorIpFallback: false },
});
// Băm giả: tên không tồn tại vẫn tốn thời gian như sai mật khẩu (không dò được tên tài khoản)
const DUMMY_HASH = bcrypt.hashSync('dummy-password-not-used', 10);

function homeFor(user) { return user.trainee ? '/staff/training' : user.role === 'manager' ? '/manager' : '/staff'; }
function safeNext(n) { return typeof n === 'string' && /^\/(?!\/)/.test(n) ? n : ''; }

router.get('/login', (req, res) => {
  if (req.user) return res.redirect(homeFor(req.user));
  res.render('login', { title: 'Đăng nhập', error: null, username: '', next: safeNext(req.query.next) });
});

router.post('/login', ipLimiter, userLimiter, async (req, res, next) => {
  const username = String(req.body.username || '').trim().slice(0, 64);
  const password = String(req.body.password || '').slice(0, 200);
  const u = findUser.get(username);
  // Bản bất đồng bộ: băm ~0,3s trên CPU Celeron, không làm đứng các request khác
  let ok = false;
  try { ok = await bcrypt.compare(password, u ? u.password_hash : DUMMY_HASH) && !!u; } catch (e) { return next(e); }
  if (!ok || !u.is_active) {
    console.warn(`[auth] đăng nhập ${ok ? 'tài khoản bị khóa' : 'sai'}: user="${username.slice(0, 40)}" ip=${req.ip}`);
    return res.status(401).render('login', {
      title: 'Đăng nhập', username, next: safeNext(req.body.next),
      error: ok ? 'Tài khoản đã bị khóa.' : 'Sai tên đăng nhập hoặc mật khẩu.',
    });
  }
  // Tạo session mới khi đăng nhập (chống session fixation)
  req.session.regenerate(err => {
    if (err) return next(err);
    req.session.userId = u.id;
    res.redirect(safeNext(req.body.next) || homeFor(u));
  });
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('ccsid');
    res.redirect('/login');
  });
});

module.exports = router;

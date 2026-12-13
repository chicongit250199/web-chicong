'use strict';
// DC Monitor — /staff/dcmon (nhân viên + quản lý). ESP32 kết nối qua WebSocket (services/dcmon.js).
// Nhân viên: xem, Kết nối / Ngắt (bắt đầu / dừng đo), đặt tên / màu / bật tắt kênh, ngưỡng cảnh báo, chu kỳ gửi. Quản lý thêm: gain/offset, hiệu chuẩn, xóa kênh, token.
// `api` (JSON, gọi mỗi giây) đặt TRƯỚC appShell để không tốn query khung trang; `page` đặt sau.
const express = require('express');
const dcmon = require('../../services/dcmon');

const api = express.Router();
const page = express.Router();
const isManager = req => req.user && req.user.role === 'manager';
const managerOnly = (req, res, next) => (isManager(req) ? next() : res.status(403).json({ error: 'Chỉ quản lý được dùng chức năng này' }));
const addr = req => parseInt(req.params.addr, 10);
// gói handler async: lỗi có status -> JSON lỗi
const h = fn => async (req, res) => {
  try { res.json(await fn(req, res)); } catch (e) {
    if (!e.status) console.error('[dcmon]', e);
    res.status(e.status || 500).json({ error: e.status ? e.message : 'Lỗi: ' + e.message });
  }
};

page.get('/dcmon', (req, res) => {
  res.locals.nav = 'dcmon';
  res.render('staff/dcmon', { title: 'DC Monitor', isManager: isManager(req), ranges: Object.keys(dcmon.RANGES), scripts: ['/js/dcmon.js'] });
});

api.get('/dcmon/state.json', h(() => dcmon.state()));
api.get('/dcmon/live.json', h(req => dcmon.liveData(req.query.since)));
api.get('/dcmon/:dev/history.json', h(req => dcmon.history(req.params.dev, req.query.range)));
api.get('/dcmon/:dev/log.json', h(req => ({ items: dcmon.logs(req.params.dev, req.query.limit) })));
api.get('/dcmon/:dev/history.csv', (req, res) => {
  const range = dcmon.RANGES[req.query.range] ? req.query.range : '24h';
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.attachment(`dcmon-${req.params.dev.replace(/[^\w-]/g, '')}-${range}.csv`);
  res.send('﻿' + dcmon.historyCsv(req.params.dev, range)); // BOM: Excel đọc đúng tiếng Việt
});

api.post('/dcmon/:dev/channel/:addr', h(req => {
  const b = req.body || {};
  const patch = {};
  for (const k of ['name', 'enabled', 'alarm_min', 'alarm_max', 'color']) if (b[k] !== undefined) patch[k] = b[k];
  if (b.gain !== undefined || b.offset !== undefined) {
    if (!isManager(req)) throw Object.assign(new Error('Chỉ quản lý được sửa gain / offset'), { status: 403 });
    if (b.gain !== undefined) patch.gain = b.gain;
    if (b.offset !== undefined) patch.offset = b.offset;
  }
  return dcmon.updateChannel(req.params.dev, addr(req), patch, req.user.full_name);
}));
api.post('/dcmon/:dev/channel/:addr/calibrate', managerOnly, h(req => dcmon.calibrate(req.params.dev, addr(req), (req.body || {}).ref, req.user.full_name)));
api.post('/dcmon/:dev/channel/:addr/forget', managerOnly, h(req => dcmon.forgetChannel(req.params.dev, addr(req), req.user.full_name)));
api.post('/dcmon/:dev/device', h(req => dcmon.updateDevice(req.params.dev, req.body || {}, req.user.full_name)));
api.post('/dcmon/:dev/start', h(req => dcmon.startRun(req.params.dev, req.user.full_name)));
api.post('/dcmon/:dev/stop', h(req => dcmon.stopRun(req.params.dev, req.user.full_name)));
api.post('/dcmon/:dev/cmd/:op', h(req => dcmon.simpleCmd(req.params.dev, req.params.op, req.user.full_name)));
api.get('/dcmon-token.json', managerOnly, h(() => ({ token: dcmon.token() })));
api.post('/dcmon-token/rotate', managerOnly, h(() => ({ token: dcmon.rotateToken() })));

module.exports = { api, page };

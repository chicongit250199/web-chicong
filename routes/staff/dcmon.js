'use strict';
// DC Monitor — /staff/dcmon (nhân viên + quản lý). ESP32 kết nối qua WebSocket (services/dcmon.js).
// Nhân viên: chỉ SỬ DỤNG — xem, Kết nối / Ngắt, Bắt đầu / Dừng đo, ghi trình tự nguồn + ghi chú bản ghi, lịch sử / nhật ký / CSV,
//   bật / tắt server DC Monitor.
// Quản lý: thêm mọi cài đặt thiết bị — kênh (tên, màu, bật tắt, ngưỡng, gain/offset, hiệu chuẩn, xóa), tên + chu kỳ gửi,
//   quét lại module, khởi động lại ESP, cập nhật firmware, token, xóa bản ghi.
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

// Nhân viên được bật / tắt, đổi tên, màu, ngưỡng cảnh báo; gain, offset (hiệu chuẩn) là của quản lý.
const STAFF_CH_KEYS = ['enabled', 'name', 'color', 'alarm_min', 'alarm_max'];
api.post('/dcmon/:dev/channel/:addr', (req, res, next) => {
  const keys = Object.keys(req.body || {});
  if (isManager(req) || (keys.length && keys.every(k => STAFF_CH_KEYS.includes(k)))) return next();
  return res.status(403).json({ error: 'Gain / offset (hiệu chuẩn) chỉ quản lý được đổi.' });
}, h(req => {
  const b = req.body || {};
  const patch = {};
  for (const k of ['name', 'enabled', 'alarm_min', 'alarm_max', 'color', 'gain', 'offset']) if (b[k] !== undefined) patch[k] = b[k];
  return dcmon.updateChannel(req.params.dev, addr(req), patch, req.user.full_name);
}));
api.post('/dcmon/:dev/channel/:addr/calibrate', managerOnly, h(req => dcmon.calibrate(req.params.dev, addr(req), (req.body || {}).ref, req.user.full_name)));
api.post('/dcmon/:dev/channel/:addr/forget', managerOnly, h(req => dcmon.forgetChannel(req.params.dev, addr(req), req.user.full_name)));
api.post('/dcmon/:dev/device', managerOnly, h(req => dcmon.updateDevice(req.params.dev, req.body || {}, req.user.full_name)));
api.post('/dcmon/:dev/start', h(req => dcmon.startRun(req.params.dev, req.user.full_name)));
api.post('/dcmon/:dev/stop', h(req => dcmon.stopRun(req.params.dev, req.user.full_name)));
api.post('/dcmon/:dev/measure', h(req => dcmon.measure(req.params.dev, (req.body || {}).on, req.user.full_name)));
api.post('/dcmon/:dev/cmd/:op', managerOnly, h(req => dcmon.simpleCmd(req.params.dev, req.params.op, req.user.full_name)));
// ghi trình tự nguồn
api.post('/dcmon/:dev/rec', h(req => dcmon.startRec(req.params.dev, req.body || {}, req.user.full_name)));
api.post('/dcmon/:dev/rec/cancel', h(req => dcmon.cancelRec(req.params.dev, req.user.full_name)));
api.get('/dcmon/:dev/records.json', h(req => ({ items: dcmon.listRecords(req.params.dev) })));
api.get('/dcmon/record/:id.json', h(req => dcmon.getRecord(req.params.id)));
api.post('/dcmon/record/:id/note', h(req => dcmon.noteRecord(req.params.id, (req.body || {}).note)));
api.post('/dcmon/record/:id/delete', managerOnly, h(req => dcmon.deleteRecord(req.params.id, req.user.full_name)));
// cập nhật firmware: thân request = file .bin (application/octet-stream)
api.post('/dcmon/:dev/firmware', managerOnly, express.raw({ type: 'application/octet-stream', limit: dcmon.FW_MAX + 1024 }),
  h(req => dcmon.updateFirmware(req.params.dev, req.body, req.user.full_name)));
api.post('/dcmon-server', h(req => dcmon.setEnabled((req.body || {}).on, req.user.full_name)));
api.get('/dcmon-token.json', managerOnly, h(() => ({ token: dcmon.token() })));
api.post('/dcmon-token/rotate', managerOnly, h(() => ({ token: dcmon.rotateToken() })));

module.exports = { api, page };

#!/usr/bin/env node
'use strict';
// Giả lập ESP32 DC Monitor để thử trang /staff/dcmon khi chưa có thiết bị thật.
//   node scripts/dcmon-sim.js ws://127.0.0.1:3099/dcmon/ws <token> [--id sim-01] [--ch 40,41,44] [--add 45@60]
// --add 45@60: sau 60 giây "cắm thêm" module 0x45 (gửi hello mới như khi bấm Quét lại module)
// Làm đúng giao thức trong services/dcmon.js: hello -> nhận cấu hình -> gửi số đo, trả ack cho lệnh.
const WebSocket = require('ws');

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const url = args[0], token = args[1];
if (!url || !token) { console.log('Cách dùng: node scripts/dcmon-sim.js <ws-url> <token> [--id sim-01] [--ch 40,41,44] [--add 45@60]'); process.exit(1); }
const id = opt('id', 'sim-01');
const BASE = { 0x40: 12.0, 0x41: 5.0, 0x42: 1.05, 0x43: 19.5, 0x44: 3.3, 0x45: 1.8, 0x46: 24.0, 0x47: 0.9 };
let present = opt('ch', '40,41,44').split(',').map(h => parseInt(h, 16));
const add = opt('add', '');
// cấu hình ESP đang nhớ (NVS): gain cũ của 3 kênh như firmware cũ
const nvs = new Map([[0x40, { n: '', en: 1, g: 0.983, o: 0 }], [0x41, { n: '', en: 1, g: 0.9494, o: 0 }], [0x44, { n: '', en: 1, g: 0.948, o: 0 }]]);
let iv = 500, timer = null, ws = null, running = false; // chế độ chờ: chỉ gửi số đo sau lệnh start
const t0 = Date.now();

function chCfg(a) { if (!nvs.has(a)) nvs.set(a, { n: '', en: 1, g: 1, o: 0 }); return nvs.get(a); }
function hello() { ws.send(JSON.stringify({ t: 'hello', id, fw: 'sim-1.0', iv, ch: present.map(a => ({ a, ...chCfg(a) })) })); }
function sample(a) {
  const c = chCfg(a), base = BASE[a] || 3.3;
  // áp "thật" + gợn nhỏ; kênh 0x41 thỉnh thoảng sụt để thử cảnh báo
  let real = base * (1 + 0.004 * Math.sin(Date.now() / 7000 + a)) + (Math.random() - 0.5) * base * 0.002;
  if (a === 0x41 && Math.floor(Date.now() / 30000) % 4 === 3) real *= 0.85;
  const raw = real / 0.965; // INA226 đọc lệch ~3.5% như module thật
  return Math.round((raw * c.g + c.o) * 1000) / 1000;
}
function start() {
  clearInterval(timer);
  timer = setInterval(() => {
    if (ws.readyState !== 1 || !running) return;
    const ch = present.filter(a => chCfg(a).en).map(a => [a, sample(a), true]);
    ws.send(JSON.stringify({ t: 'd', rssi: -55 - Math.round(Math.random() * 8), up: Math.round((Date.now() - t0) / 1000), ch }));
  }, iv);
}

function connect() {
  ws = new WebSocket(url + (url.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token));
  ws.on('open', () => { running = false; console.log('[sim] đã kết nối (chờ lệnh start)', url); hello(); start(); });
  ws.on('message', buf => {
    const m = JSON.parse(buf.toString());
    if (m.t !== 'cmd') return;
    console.log('[sim] lệnh', m.op, m.op === 'config' ? JSON.stringify(m.ch) : '');
    if (m.op === 'config') {
      if (m.iv) iv = m.iv;
      for (const c of m.ch || []) nvs.set(c.a, { n: c.n, en: c.en, g: c.g, o: c.o });
      ws.send(JSON.stringify({ t: 'ack', id: m.id, ok: true }));
      start();
    } else if (m.op === 'start' || m.op === 'stop') {
      running = m.op === 'start';
      ws.send(JSON.stringify({ t: 'ack', id: m.id, ok: true }));
    } else if (m.op === 'rescan') {
      ws.send(JSON.stringify({ t: 'ack', id: m.id, ok: true }));
      hello();
    } else if (m.op === 'reboot') {
      ws.send(JSON.stringify({ t: 'ack', id: m.id, ok: true }));
      console.log('[sim] khởi động lại...');
      ws.close(4100); // close handler tự kết nối lại sau 3 s
      return;
    } else ws.send(JSON.stringify({ t: 'ack', id: m.id, ok: false, err: 'lệnh lạ' }));
  });
  ws.on('close', code => { clearInterval(timer); console.log('[sim] đóng', code); if (code !== 1000) setTimeout(connect, 3000); });
  ws.on('error', e => console.log('[sim] lỗi', e.message));
  ws.on('unexpected-response', (req, res) => console.log('[sim] máy chủ từ chối:', res.statusCode));
}

if (add) {
  const [h, sec] = add.split('@');
  setTimeout(() => { present.push(parseInt(h, 16)); console.log('[sim] cắm thêm 0x' + h); if (ws && ws.readyState === 1) hello(); }, (Number(sec) || 60) * 1000);
}
connect();

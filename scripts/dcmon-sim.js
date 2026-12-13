#!/usr/bin/env node
'use strict';
// Giả lập ESP32 DC Monitor để thử trang /staff/dcmon khi chưa có thiết bị thật.
//   node scripts/dcmon-sim.js ws://127.0.0.1:3099/dcmon/ws <token> [--id sim-01] [--ch 40,41,44] [--add 45@60] [--boot 10]
// --boot 10: giả lập bấm nút BOOT (bắt đầu / dừng đo) mỗi 10 giây khi web đã Kết nối
// --add 45@60: sau 60 giây "cắm thêm" module 0x45 (gửi hello mới như khi bấm Quét lại module)
// Làm đúng giao thức trong services/dcmon.js: hello -> nhận cấu hình -> gửi số đo, trả ack cho lệnh.
// Có giả lập: min/max mỗi chu kỳ, ghi trình tự nguồn (rec: kích sau 2 s, 12V -> 5V -> 3.3V), cập nhật firmware (ota).
const WebSocket = require('ws');

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const url = args[0], token = args[1];
// --bat MV: giả lập pin (mV), --batdrop MV: tụt mỗi giây (thử cảnh báo pin yếu)
let batMv = Number(opt('bat', 0)); const batDrop = Number(opt('batdrop', 0));
const batPct = mv => Math.max(0, Math.min(100, Math.round((mv - 3300) / 9)));
const bat = () => batMv ? { bat: batMv, batp: batPct(batMv) } : {};
setInterval(() => { if (batMv && batDrop) batMv = Math.max(3300, batMv - batDrop); }, 1000);
if (!url || !token) { console.log('Cách dùng: node scripts/dcmon-sim.js <ws-url> <token> [--id sim-01] [--ch 40,41,44] [--add 45@60]'); process.exit(1); }
const id = opt('id', 'sim-01');
const BASE = { 0x40: 12.0, 0x41: 5.0, 0x42: 1.05, 0x43: 19.5, 0x44: 3.3, 0x45: 1.8, 0x46: 24.0, 0x47: 0.9 };
let present = opt('ch', '40,41,44').split(',').map(h => parseInt(h, 16));
const add = opt('add', '');
// cấu hình ESP đang nhớ (NVS): gain cũ của 3 kênh như firmware cũ
const nvs = new Map([[0x40, { n: '', en: 1, g: 0.983, o: 0 }], [0x41, { n: '', en: 1, g: 0.9494, o: 0 }], [0x44, { n: '', en: 1, g: 0.948, o: 0 }]]);
let iv = 500, timer = null, ws = null, running = false; // chế độ chờ: chỉ gửi số đo sau lệnh start
let fw = 'sim-1.0', recTimer = null, session = false, beat = null;
const http = require('http');
const t0 = Date.now();

function chCfg(a) { if (!nvs.has(a)) nvs.set(a, { n: '', en: 1, g: 1, o: 0 }); return nvs.get(a); }
function hello() { ws.send(JSON.stringify({ t: 'hello', id, fw, iv, ch: present.map(a => ({ a, ...chCfg(a) })), ...bat() })); }

// bản ghi trình tự nguồn giả: kênh thứ k lên sau 20 + 15k ms, mỗi kênh lên trong 3 ms
function recFrame(mode, dur) {
  const chs = present.filter(a => chCfg(a).en), n = chs.length, period = 1, cnt = Math.floor(dur / period) + 1;
  const pre = mode ? Math.floor(cnt / 10) : 0, stride = 4 + 2 * n, hlen = 16 + 12 * n;
  const b = Buffer.alloc(hlen + cnt * stride);
  b.write('DR', 0, 'latin1'); b[2] = 1; b[3] = n;
  b.writeUInt32LE(cnt, 4); b.writeInt32LE(mode ? pre : 0, 8); b.writeUInt32LE(period * 1000, 12);
  chs.forEach((a, j) => { b[16 + 12 * j] = a; b.writeFloatLE(chCfg(a).g, 16 + 12 * j + 4); b.writeFloatLE(chCfg(a).o, 16 + 12 * j + 8); });
  for (let k = 0; k < cnt; k++) {
    const o = hlen + k * stride, tms = (k - pre) * period;
    b.writeUInt32LE(1000000 + k * period * 1000, o);
    chs.forEach((a, j) => {
      const on = 20 + 15 * j, base = BASE[a] || 3.3;
      let v = tms < on ? 0 : tms > on + 3 ? base : base * (tms - on) / 3;
      if (a === 0x41 && tms > 200 && tms < 205) v *= 0.7; // sụt
      const raw = Math.round(v / 0.965 / 0.00125);
      b.writeUInt16LE(Math.min(raw, 0x7fff), o + 4 + 2 * j);
    });
  }
  return b;
}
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
    const ch = present.filter(a => chCfg(a).en).map(a => { const v = sample(a); return [a, v, true, Math.round((v - 0.012) * 1000) / 1000, Math.round((v + 0.009) * 1000) / 1000]; });
    ws.send(JSON.stringify({ t: 'd', rssi: -55 - Math.round(Math.random() * 8), up: Math.round((Date.now() - t0) / 1000), ch, ...bat() }));
  }, iv);
}

function connect() {
  ws = new WebSocket(url + (url.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token));
  ws.on('open', () => { running = false; session = false; console.log('[sim] đã kết nối (chờ lệnh start)', url); hello(); start(); });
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
      session = m.op === 'start'; running = false; // Kết nối xong CHƯA đo
      ws.send(JSON.stringify({ t: 'ack', id: m.id, ok: true }));
    } else if (m.op === 'measure') {
      if (!session) { ws.send(JSON.stringify({ t: 'ack', id: m.id, ok: false, err: 'chua ket noi' })); return; }
      running = !!m.on;
      ws.send(JSON.stringify({ t: 'ack', id: m.id, ok: true }));
    } else if (m.op === 'rec') {
      ws.send(JSON.stringify({ t: 'ack', id: m.id, ok: true, cap: m.dur + 1, pms: 1, n: present.length }));
      running = false; // ESP không gửi số đo thường khi đang ghi
      clearTimeout(recTimer);
      recTimer = setTimeout(() => {
        ws.send(JSON.stringify({ t: 'rec', st: 'rec' }));
        recTimer = setTimeout(() => { ws.send(recFrame(m.mode, m.dur)); running = true; }, m.dur);
      }, m.mode ? 2000 : 0);
    } else if (m.op === 'reccancel') {
      clearTimeout(recTimer);
      ws.send(JSON.stringify({ t: 'ack', id: m.id, ok: true }));
      ws.send(JSON.stringify({ t: 'rec', st: 'cancel' })); running = true;
    } else if (m.op === 'ota') {
      ws.send(JSON.stringify({ t: 'ack', id: m.id, ok: true }));
      const u = new URL(url.replace(/^ws/, 'http'));
      console.log('[sim] tải firmware', m.path.replace(/token=[^&]*/, 'token=***'));
      ws.close(4100);
      http.get({ host: u.hostname, port: u.port, path: m.path }, res => {
        const parts = []; res.on('data', d => parts.push(d)); res.on('end', () => {
          const buf = Buffer.concat(parts), md5 = require('crypto').createHash('md5').update(buf).digest('hex');
          const v = /DCMON-FW:([0-9A-Za-z.-]+)/.exec(buf.toString('latin1'));
          console.log('[sim] firmware', res.statusCode, buf.length, 'B, md5', md5 === res.headers['x-md5'] ? 'khớp' : 'SAI', v && v[1]);
          if (res.statusCode === 200 && v && md5 === res.headers['x-md5']) fw = v[1];
        });
      });
      return;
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
// nhịp 1 s khi đã Kết nối mà chưa đo
beat = setInterval(() => { if (ws && ws.readyState === 1 && session && !running) ws.send(JSON.stringify({ t: 'hb', rssi: -58, up: Math.round((Date.now() - t0) / 1000), ...bat() })); }, 1000);
setInterval(() => { if (ws && ws.readyState === 1 && !session && batMv) ws.send(JSON.stringify({ t: 'bat', ...bat() })); }, 3000);
const boot = Number(opt('boot', 0));
if (boot) setInterval(() => {
  if (!ws || ws.readyState !== 1 || !session) return;
  running = !running;
  console.log('[sim] nút BOOT ->', running ? 'đo' : 'dừng');
  ws.send(JSON.stringify({ t: 'meas', on: running }));
}, boot * 1000);
connect();

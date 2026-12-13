'use strict';
// DC Monitor — ESP32 + nhiều INA226 (địa chỉ I2C 0x40–0x4F) đo áp DC, trang /staff/dcmon.
//
// ESP kết nối WebSocket:  ws://<web>:3000/dcmon/ws?token=<token>   (token: settings dcmon_token, hoặc .env DCMON_TOKEN)
// Mỗi tin là 1 chuỗi JSON:
//   ESP → web  {t:'hello', id, fw, iv, ch:[{a, n, en, g, o}]}   khi vừa kết nối (a = địa chỉ I2C, các module đang thấy)
//              {t:'d', rssi, up, ch:[[a, v, ok, min, max], ...]}   số đo trung bình + thấp/cao nhất trong chu kỳ (đã nhân gain + offset)
//              {t:'hb', rssi, up}                                  nhịp 1 s khi đã Kết nối mà chưa đo
//              {t:'bat', bat, batp}                                pin 18650 (mV, %) mỗi 30 s khi chưa Kết nối; hello/d/hb cũng kèm bat, batp
//                                                                  (không có = chưa hàn dây đo pin)
//              {t:'meas', on}                                       bắt đầu / dừng đo bằng nút BOOT trên ESP
//              {t:'rec', st:'rec'|'timeout'|'cancel'}             ghi trình tự nguồn: đã kích / hết giờ chờ / đã hủy
//              <khung nhị phân 'DR'>                                kết quả ghi trình tự nguồn (decodeRecord)
//              {t:'ack', id, ok, err?}                             trả lời lệnh
//              {t:'log', msg}                                      ghi nhật ký
//   web → ESP  {t:'cmd', id, op:'config', iv, ch:[{a, n, en, g, o}]}   cấu hình đầy đủ (gửi sau hello và mỗi lần sửa)
//              {t:'cmd', id, op:'start'} | {t:'cmd', id, op:'stop'}   Kết nối / Ngắt (mở / khóa điều khiển; Kết nối xong CHƯA đo)
//              {t:'cmd', id, op:'measure', on}                      bắt đầu / dừng đo (nút trên web; nút BOOT trên ESP làm tương tự)
//              {t:'cmd', id, op:'reboot'} | {t:'cmd', id, op:'rescan'}  (rescan: ESP quét lại I2C rồi gửi hello mới)
//              {t:'cmd', id, op:'rec', mode, thr, dur, wait}        ghi trình tự nguồn (mode 0 ngay, 1 chờ nguồn lên, 2 chờ tắt)
//              {t:'cmd', id, op:'reccancel'}
//              {t:'cmd', id, op:'ota', path}                         ESP tải firmware http://<web><path> rồi khởi động lại
// Kênh lần đầu thấy: lấy gain/offset/tên ESP đang lưu; từ đó cấu hình trên web là chuẩn.
//
// Thiết bị chỉ bật khi cần dùng -> tắt/mất kết nối là bình thường: chỉ ghi nhật ký, không thông báo.
// Chế độ chờ: ESP bật lên tự vào WiFi và giữ 1 kết nối nhàn rỗi tới web, KHÔNG đo / gửi gì. Người dùng bấm "Kết nối"
// trên trang -> lệnh start -> ESP đo và gửi; bấm "Ngắt" hoặc không còn ai mở trang (IDLE_STOP_MS) -> lệnh stop.
// Chưa bấm Kết nối = không giao tiếp: web không gửi lệnh / cấu hình nào xuống ESP, mọi thao tác sửa bị chặn
// (requireRun); cấu hình được đẩy xuống lúc bắt đầu phiên đo. Kết nối nhàn rỗi chỉ để biết ESP đang bật và nhận lệnh start.
// Đang đo mà ESP tắt nguồn / rớt WiFi: quá LOST_MS không có số đo -> cắt kết nối, báo trên chuông thông báo
// (và trang hiện khung đỏ); ESP bật lại trong lúc trang còn mở thì tự đo tiếp.
// Công tắc server (settings dcmon_enabled, mặc định bật): tắt = từ chối ESP kết nối (503), cắt các kết nối đang có,
// không bộ đếm giờ nào chạy, API chỉ trả {enabled:false}. Dùng khi lâu không dùng tool.
// Khi không có phiên đo: không ghi DB, không giữ số đo trong RAM; khi không có ESP nào nối: không chạy bộ đếm giờ nào.
// Số đo: RAM giữ 10 phút gần nhất (biểu đồ trực tiếp); data/dcmon.db giữ trung bình/min/max mỗi 10 s trong 30 ngày.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const config = require('../config');
const db = require('../db');
const settings = require('./settings');

const LIVE_MS = 10 * 60 * 1000;   // giữ trong RAM
const BUCKET = 10;                // giây / điểm lưu DB
const KEEP_DAYS = 30;
const ALARM_COUNT = 3;            // số mẫu liên tiếp vượt ngưỡng mới báo / hết báo
const IDLE_STOP_MS = 45 * 1000;   // đang đo mà không trang nào hỏi số đo quá 45 s -> tự ngắt
const DEFAULT_IV = 500;            // chu kỳ gửi mặc định (ms)
const lostMs = iv => Math.max(3000, iv * 4); // đang đo mà quá chừng này không có số đo -> coi là mất kết nối
const DIP_COOLDOWN_MS = 60 * 1000; // sụt áp chớp nhoáng: báo tối đa 1 lần / phút / kênh
const REC_WAIT_MS = 30 * 1000;     // ghi trình tự nguồn: chờ bấm nút nguồn tối đa
const REC_DURS = [1000, 2000, 5000, 10000];
const FW_MAX = 0x1E0000;           // phân vùng app (min_spiffs.csv)
const FW_DIR = path.join(path.dirname(config.dbPath), 'dcmon-fw');
const FW_RE = /DCMON-FW:([0-9A-Za-z.\-]{1,20})/;
const COLOR_RE = /^#[0-9a-f]{6}$/i;
const ADDR_MIN = 0x40, ADDR_MAX = 0x4f;

// ---------- DB số đo (file riêng) ----------
const sdbPath = path.join(path.dirname(config.dbPath), 'dcmon.db');
fs.mkdirSync(path.dirname(sdbPath), { recursive: true });
const sdb = new Database(sdbPath);
sdb.pragma('journal_mode = WAL');
sdb.pragma('synchronous = NORMAL');
sdb.exec(`CREATE TABLE IF NOT EXISTS samples (
  dev TEXT NOT NULL, addr INTEGER NOT NULL, ts INTEGER NOT NULL,
  avg REAL NOT NULL, min REAL NOT NULL, max REAL NOT NULL, n INTEGER NOT NULL,
  PRIMARY KEY (dev, addr, ts)) WITHOUT ROWID`);
sdb.exec(`CREATE TABLE IF NOT EXISTS records (
  id INTEGER PRIMARY KEY, dev TEXT NOT NULL, created_at INTEGER NOT NULL, user_name TEXT,
  mode INTEGER NOT NULL, thr REAL, dur_ms INTEGER, chans TEXT NOT NULL, data BLOB NOT NULL, note TEXT)`);
const sq = {
  // gửi bù có thể rơi vào ô 10 s đã có -> gộp
  put: sdb.prepare(`INSERT INTO samples (dev, addr, ts, avg, min, max, n) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(dev, addr, ts) DO UPDATE SET avg = (avg * n + excluded.avg * excluded.n) / (n + excluded.n),
    min = MIN(min, excluded.min), max = MAX(max, excluded.max), n = n + excluded.n`),
  prune: sdb.prepare('DELETE FROM samples WHERE ts < ?'),
  addRec: sdb.prepare('INSERT INTO records (dev, created_at, user_name, mode, thr, dur_ms, chans, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
  recs: sdb.prepare('SELECT id, dev, created_at, user_name, mode, thr, dur_ms, chans, note, length(data) AS size FROM records WHERE dev = ? ORDER BY id DESC LIMIT 50'),
  rec: sdb.prepare('SELECT * FROM records WHERE id = ?'),
  noteRec: sdb.prepare('UPDATE records SET note = ? WHERE id = ?'),
  delRec: sdb.prepare('DELETE FROM records WHERE id = ?'),
  pruneRec: sdb.prepare('DELETE FROM records WHERE id NOT IN (SELECT id FROM records ORDER BY id DESC LIMIT 500)'),
};

// ---------- DB chính: thiết bị, kênh, nhật ký ----------
const q = {
  devices: db.prepare('SELECT * FROM dcmon_devices ORDER BY created_at'),
  device: db.prepare('SELECT * FROM dcmon_devices WHERE id = ?'),
  upsertDevice: db.prepare(`INSERT INTO dcmon_devices (id, fw, ip, last_seen, interval_ms) VALUES (?, ?, ?, ?, ${DEFAULT_IV})
    ON CONFLICT(id) DO UPDATE SET fw = excluded.fw, ip = excluded.ip, last_seen = excluded.last_seen`),
  seen: db.prepare('UPDATE dcmon_devices SET last_seen = ? WHERE id = ?'),
  setDevice: db.prepare('UPDATE dcmon_devices SET name = ?, interval_ms = ? WHERE id = ?'),
  channels: db.prepare('SELECT * FROM dcmon_channels WHERE device_id = ? ORDER BY addr'),
  channel: db.prepare('SELECT * FROM dcmon_channels WHERE device_id = ? AND addr = ?'),
  insChannel: db.prepare(`INSERT INTO dcmon_channels (device_id, addr, name, enabled, gain, offset) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(device_id, addr) DO UPDATE SET present = 1`),
  notPresent: db.prepare('UPDATE dcmon_channels SET present = 0 WHERE device_id = ?'),
  setChannel: db.prepare(`UPDATE dcmon_channels SET name = ?, enabled = ?, gain = ?, offset = ?, alarm_min = ?, alarm_max = ?, color = ?
    WHERE device_id = ? AND addr = ?`),
  delChannel: db.prepare('DELETE FROM dcmon_channels WHERE device_id = ? AND addr = ? AND present = 0'),
  log: db.prepare('INSERT INTO dcmon_log (device_id, kind, message, user_name) VALUES (?, ?, ?, ?)'),
  logs: db.prepare('SELECT * FROM dcmon_log WHERE device_id = ? ORDER BY id DESC LIMIT ?'),
  pruneLog: db.prepare("DELETE FROM dcmon_log WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-90 days')"),
};

function log(dev, kind, message, user) {
  try { q.log.run(dev || null, kind, String(message).slice(0, 500), user || null); } catch (e) { console.error('[dcmon] log', e.message); }
}
function notify(message) {
  try { require('./events').notify('dcmon', message, '/staff/dcmon', 'DC Monitor', 'all'); } catch (e) { console.error('[dcmon] notify', e.message); }
}

// ---------- Công tắc server ----------
const isEnabled = () => settings.get('dcmon_enabled') !== '0';

async function setEnabled(on, user) {
  on = !!on;
  if (on === isEnabled()) return { ok: true, enabled: on };
  settings.set({ dcmon_enabled: on ? '1' : '0' });
  if (!on) {
    for (const [dev, c] of [...conns]) {
      if (c.running) await stopRun(dev, user, 'Ngắt kết nối (tắt server DC Monitor)').catch(() => {});
      c.ws.close(4003, 'disabled');
    }
    resumeRun.clear(); resumeMeas.clear(); lostAt.clear();
    stopBeat();
    if (runTimer) { clearInterval(runTimer); runTimer = null; }
  }
  for (const d of q.devices.all()) log(d.id, 'server', on ? 'Bật server DC Monitor' : 'Tắt server DC Monitor', user); // nhật ký xem theo thiết bị
  return { ok: true, enabled: on };
}

// ---------- Token ----------
function token() {
  if (process.env.DCMON_TOKEN) return process.env.DCMON_TOKEN;
  let t = settings.get('dcmon_token');
  if (!t) { t = crypto.randomBytes(16).toString('hex'); settings.set({ dcmon_token: t }); }
  return t;
}
function rotateToken() {
  if (process.env.DCMON_TOKEN) throw httpErr('Token đang đặt cố định trong .env (DCMON_TOKEN)', 409);
  const t = crypto.randomBytes(16).toString('hex');
  settings.set({ dcmon_token: t });
  for (const c of conns.values()) c.ws.close(4001, 'token changed');
  return t;
}
function tokenOk(t) {
  const a = Buffer.from(String(t || '')), b = Buffer.from(token());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- Trạng thái trong RAM ----------
const conns = new Map();   // devId -> { ws, ip, since, rssi, up, lastData, running, runSince, pending: Map(cmdId -> {resolve, timer}) }
const live = new Map();    // `${dev}:${addr}` -> { pts: [[ms, v]], last: {v, ok, ms}, acc: {b, sum, n, min, max}, alarm: {state, cnt} }
const viewAt = new Map();  // devId -> lần cuối trang web hỏi số đo (ms) — còn người xem thì giữ phiên đo
const resumeRun = new Set(); // ESP rớt mạng giữa phiên đo -> nối lại thì tự đo tiếp nếu trang vẫn mở
const lostAt = new Map();    // devId -> lúc mất kết nối giữa phiên đo (ms) — trang hiện khung báo đỏ
const resumeMeas = new Set(); // mất kết nối lúc đang đo -> nối lại thì đo tiếp luôn
const otaPending = new Map(); // devId -> { from, to, at } đang cập nhật firmware (ESP sẽ khởi động lại)
const fwKeys = new Map();    // file firmware -> { key, exp } khóa tải dùng 1 lần (không để token lộ trong log URL)
const recLast = new Map();   // devId -> { st:'done'|'timeout'|'cancel'|'lost', id?, at } kết quả lần ghi gần nhất
let cfgVer = 1;            // đổi mỗi lần cấu hình đổi -> trang web tải lại cấu hình
let cmdSeq = 0;

const key = (dev, a) => `${dev}:${a}`;
const httpErr = (msg, status) => Object.assign(new Error(msg), { status: status || 400 });
const round = (v, n = 4) => Math.round(v * 10 ** n) / 10 ** n;
const hex = a => '0x' + Number(a).toString(16).toUpperCase().padStart(2, '0');
// tên hiện: tên đã đặt, chưa đặt thì CH1, CH2... theo thứ tự địa chỉ các module đang cắm (giống màn OLED);
// kênh đã tháo chưa đặt tên thì hiện địa chỉ
function chName(c) {
  if (c.name) return c.name;
  if (!c.present) return hex(c.addr);
  const list = [...chans(c.device_id).values()].filter(x => x.present);
  const i = list.findIndex(x => x.addr === c.addr);
  return i >= 0 ? `CH${i + 1}` : hex(c.addr);
}

function liveOf(dev, a) {
  const k = key(dev, a);
  let l = live.get(k);
  if (!l) { l = { pts: [], last: null, acc: null, alarm: { state: 'ok', cnt: 0 } }; live.set(k, l); }
  return l;
}

// cấu hình kênh trong RAM (tránh query mỗi mẫu): devId -> Map(addr -> row)
const chCache = new Map();
function chans(dev) {
  let m = chCache.get(dev);
  if (!m) { m = new Map(q.channels.all(dev).map(r => [r.addr, r])); chCache.set(dev, m); }
  return m;
}
function cfgChanged(dev) { chCache.delete(dev); cfgVer++; }

// ---------- Nhận số đo ----------
function flushAcc(dev, a, acc) {
  if (!acc || !acc.n) return;
  try { sq.put.run(dev, a, acc.b, round(acc.sum / acc.n), round(acc.min), round(acc.max), acc.n); } catch (e) { console.error('[dcmon] save', e.message); }
}

// mn/mx: thấp / cao nhất ESP đọc được trong chu kỳ (firmware cũ không có -> = v)
function addSample(dev, a, v, ok, ms, mn = v, mx = v) {
  const l = liveOf(dev, a);
  l.last = { v, ok, ms, mn, mx };
  if (!ok) return;
  l.pts.push([ms, v, mn, mx]);
  while (l.pts.length && l.pts[0][0] < ms - LIVE_MS) l.pts.shift();
  const b = Math.floor(ms / 1000 / BUCKET) * BUCKET;
  if (l.acc && l.acc.b !== b) { flushAcc(dev, a, l.acc); l.acc = null; }
  if (!l.acc) l.acc = { b, sum: 0, n: 0, min: mn, max: mx };
  l.acc.sum += v; l.acc.n++; l.acc.min = Math.min(l.acc.min, mn); l.acc.max = Math.max(l.acc.max, mx);
}

// kết thúc phiên đo của 1 thiết bị: lưu nốt ô 10 s đang gộp, bỏ số đo trong RAM, xóa trạng thái cảnh báo
function endLive(dev) {
  for (const [k, l] of live) {
    if (!k.startsWith(dev + ':')) continue;
    flushAcc(dev, Number(k.slice(dev.length + 1)), l.acc);
    live.delete(k);
  }
}

// sụt / vọt áp chớp nhoáng: trung bình vẫn trong ngưỡng nhưng min/max trong chu kỳ vượt ngưỡng
function checkSpike(dev, c, v, mn, mx) {
  const l = liveOf(dev, c.addr);
  if (l.alarm.state !== 'ok') return;
  let msg = null;
  if (c.alarm_min != null && mn < c.alarm_min && v >= c.alarm_min) msg = `sụt chớp nhoáng xuống ${mn.toFixed(3)} V (ngưỡng ${c.alarm_min} V)`;
  else if (c.alarm_max != null && mx > c.alarm_max && v <= c.alarm_max) msg = `vọt chớp nhoáng lên ${mx.toFixed(3)} V (ngưỡng ${c.alarm_max} V)`;
  if (!msg) return;
  l.spikes = (l.spikes || 0) + 1;
  const now = Date.now();
  if (now - (l.spikeAt || 0) < DIP_COOLDOWN_MS) return;
  l.spikeAt = now;
  const d = q.device.get(dev);
  msg = `${d ? d.name + ' · ' : ''}${chName(c)} ${msg}`;
  log(dev, 'alarm', msg);
  notify(msg);
}

function checkAlarm(dev, c, v, ok) {
  const l = liveOf(dev, c.addr);
  const al = l.alarm;
  let want = 'ok';
  if (ok && c.alarm_min != null && v < c.alarm_min) want = 'low';
  else if (ok && c.alarm_max != null && v > c.alarm_max) want = 'high';
  if (want === al.state) { al.cnt = 0; return; }
  if (++al.cnt < ALARM_COUNT) return;
  const prev = al.state;
  al.state = want; al.cnt = 0;
  const d = q.device.get(dev);
  const where = d ? `${d.name} · ${chName(c)}` : chName(c);
  let msg;
  if (want === 'low') msg = `${where} = ${v.toFixed(3)} V, thấp hơn ngưỡng ${c.alarm_min} V`;
  else if (want === 'high') msg = `${where} = ${v.toFixed(3)} V, cao hơn ngưỡng ${c.alarm_max} V`;
  else msg = `${where} trở lại bình thường (${v.toFixed(3)} V)`;
  log(dev, 'alarm', msg);
  if (want !== 'ok' || prev !== 'ok') notify(msg);
}

function onData(dev, m) {
  const c = conns.get(dev);
  if (!c || !c.running) return; // không có phiên đo -> bỏ qua
  const now = Date.now();
  c.lastData = now;
  if (!c.measuring) setMeasuring(dev, c, true); // ESP đang đo mà web chưa biết (VD lỡ tin meas)
  if (Number.isFinite(m.rssi)) c.rssi = m.rssi;
  if (Number.isFinite(m.up)) c.up = m.up;
  const cfg = chans(dev);
  for (const row of Array.isArray(m.ch) ? m.ch : []) {
    if (!Array.isArray(row)) continue;
    const a = Number(row[0]), v = Number(row[1]), ok = row[2] !== false && row[2] !== 0 && Number.isFinite(v);
    if (!(a >= ADDR_MIN && a <= ADDR_MAX)) continue;
    const ch = cfg.get(a);
    if (!ch || !ch.enabled) continue;
    let mn = Number(row[3]), mx = Number(row[4]);
    if (!ok || !Number.isFinite(mn) || !Number.isFinite(mx)) { mn = v; mx = v; }
    addSample(dev, a, ok ? round(v) : 0, ok, now, ok ? round(Math.min(mn, v)) : 0, ok ? round(Math.max(mx, v)) : 0);
    checkAlarm(dev, ch, v, ok);
    if (ok) checkSpike(dev, ch, v, mn, mx);
  }
}

// Pin của tool: cảnh báo 1 lần khi xuống dưới 15%, báo lại sau khi đã sạc lên trên 25%
const BAT_LOW = 15, BAT_REARM = 25;
function onBat(dev, m) {
  const c = conns.get(dev);
  const mv = Number(m.bat), p = Number(m.batp);
  if (!c || !(mv > 2500 && mv < 4700) || !(p >= 0 && p <= 100)) return;
  c.bat = Math.round(mv); c.batp = Math.round(p);
  if (p < BAT_LOW && !c.batWarned) {
    c.batWarned = true;
    const d = q.device.get(dev);
    log(dev, 'alarm', `Pin yếu: ${c.batp}% (${(mv / 1000).toFixed(2)} V) — cắm sạc cho tool`);
    notify(`${d ? d.name : dev}: pin yếu ${c.batp}% — cắm sạc cho tool`);
  } else if (p > BAT_REARM) c.batWarned = false;
}

function onBeat(dev, m) {
  const c = conns.get(dev);
  if (!c || !c.running) return;
  c.lastData = Date.now();
  if (Number.isFinite(m.rssi)) c.rssi = m.rssi;
  if (Number.isFinite(m.up)) c.up = m.up;
}

// bấm nút BOOT trên ESP
function onMeas(dev, m) {
  const c = conns.get(dev);
  if (!c || !c.running) return;
  const on = !!m.on;
  c.lastData = Date.now();
  if (on === c.measuring) return;
  setMeasuring(dev, c, on);
  log(dev, 'session', on ? 'Bắt đầu đo (nút BOOT trên ESP)' : 'Dừng đo (nút BOOT trên ESP)');
}

function setMeasuring(dev, c, on) {
  c.measuring = on;
  c.measSince = on ? Date.now() : null;
  if (!on) { // lưu nốt ô 10 s đang gộp; giữ điểm biểu đồ để xem lại
    for (const [k, l] of live) if (k.startsWith(dev + ':')) { flushAcc(dev, Number(k.slice(dev.length + 1)), l.acc); l.acc = null; l.last = null; l.alarm = { state: 'ok', cnt: 0 }; }
  }
}

async function measure(dev, on, user, reason) {
  requireRun(dev);
  const c = conns.get(dev);
  on = !!on;
  if (on === !!c.measuring) return { ok: true };
  const r = await command(dev, 'measure', { on });
  if (!r.ok) throw httpErr('ESP báo lỗi: ' + (r.err || 'không rõ'), 502);
  c.lastData = Date.now();
  setMeasuring(dev, c, on);
  log(dev, 'session', reason || (on ? 'Bắt đầu đo' : 'Dừng đo'), user);
  return { ok: true };
}

// ---------- Kết nối ESP ----------
function send(dev, obj) {
  const c = conns.get(dev);
  if (!c || c.ws.readyState !== 1) return false;
  c.ws.send(JSON.stringify(obj));
  return true;
}

function command(dev, op, extra, timeoutMs = 5000) {
  const c = conns.get(dev);
  if (!c) return Promise.reject(httpErr('Thiết bị đang offline', 409));
  const id = ++cmdSeq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { c.pending.delete(id); reject(httpErr('Thiết bị không trả lời', 504)); }, timeoutMs);
    c.pending.set(id, { resolve, reject, timer });
    if (!send(dev, { t: 'cmd', id, op, ...extra })) { clearTimeout(timer); c.pending.delete(id); reject(httpErr('Thiết bị đang offline', 409)); }
  });
}

function configMsg(dev) {
  const d = q.device.get(dev);
  return {
    iv: d ? d.interval_ms : DEFAULT_IV,
    name: d ? d.name : '',
    ch: [...chans(dev).values()].map(c => ({ a: c.addr, n: c.name, en: c.enabled ? 1 : 0, g: c.gain, o: c.offset })),
  };
}
// đẩy cấu hình xuống ESP; offline thì thôi (lần kết nối sau ESP nhận cấu hình mới)
function pushConfig(dev) {
  if (!conns.has(dev)) return Promise.resolve({ ok: true, queued: true });
  return command(dev, 'config', configMsg(dev)).then(r => ({ ok: !!r.ok, err: r.err }));
}

function onHello(ws, ip, m) {
  const dev = String(m.id || '').replace(/[^\w:.-]/g, '').slice(0, 40);
  if (!dev) { ws.close(4000, 'missing id'); return null; }
  const old = conns.get(dev);
  if (old && old.ws !== ws) old.ws.close(4002, 'replaced');
  const now = new Date().toISOString();
  db.transaction(() => {
    q.upsertDevice.run(dev, String(m.fw || '').slice(0, 40) || null, ip, now);
    q.notPresent.run(dev);
    for (const c of Array.isArray(m.ch) ? m.ch : []) {
      const a = Number(c.a);
      if (!(a >= ADDR_MIN && a <= ADDR_MAX)) continue;
      const g = Number(c.g), o = Number(c.o);
      q.insChannel.run(dev, a, String(c.n || '').trim().toUpperCase().slice(0, 24),
        c.en === 0 || c.en === false ? 0 : 1, g > 0.5 && g < 2 ? g : 1, Number.isFinite(o) && Math.abs(o) < 5 ? o : 0);
    }
  })();
  cfgChanged(dev);
  if (old && old.ws === ws) { // hello lại sau lệnh rescan: giữ phiên đo
    old.ip = ip;
  } else {
    conns.set(dev, { ws, ip, since: Date.now(), rssi: null, up: null, lastData: 0, running: false, runSince: null, pending: new Map() });
    endLive(dev);
  }
  startBeat();
  const found = (m.ch || []).map(c => hex(c.a)).join(', ') || 'không có';
  log(dev, 'connect', `Kết nối từ ${ip} (fw ${m.fw || '?'}), module: ${found}`);
  const ota = otaPending.get(dev);
  if (ota && !(old && old.ws === ws)) {
    otaPending.delete(dev);
    if (m.fw === ota.to) log(dev, 'ota', `Cập nhật firmware thành công: ${ota.from || '?'} → ${ota.to}`, ota.user);
    else log(dev, 'ota', `Cập nhật firmware KHÔNG thành công — ESP vẫn chạy ${m.fw || '?'} (muốn ${ota.to})`, ota.user);
  }
  const resume = resumeRun.delete(dev) && Date.now() - (viewAt.get(dev) || 0) < IDLE_STOP_MS;
  if (old && old.ws === ws && old.running) pushConfig(dev).catch(e => log(dev, 'config', 'Gửi cấu hình lỗi: ' + e.message)); // quét lại giữa phiên
  else if (resume) {
    const meas = resumeMeas.delete(dev);
    startRun(dev, null, 'Tự kết nối lại sau khi ESP nối lại web')
      .then(() => meas && measure(dev, true, null, 'Tự đo tiếp (lúc mất kết nối đang đo)'))
      .then(() => notify(`${q.device.get(dev).name}: đã kết nối lại${meas ? ', đang đo tiếp' : ''}`))
      .catch(e => log(dev, 'session', 'Tự đo tiếp lỗi: ' + e.message));
  } else { lostAt.delete(dev); resumeMeas.delete(dev); }
  return dev;
}

function attach(server) {
  const { WebSocketServer } = require('ws');
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    let u;
    try { u = new URL(req.url, 'http://x'); } catch { socket.destroy(); return; }
    if (u.pathname !== '/dcmon/ws') { socket.destroy(); return; }
    if (!isEnabled()) { socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n'); return; }
    const t = u.searchParams.get('token') || String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!tokenOk(t)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, ws => onConn(ws, req));
  });

  function onConn(ws, req) {
    const ip = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    let dev = null;
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('message', (buf, isBinary) => {
      if (isBinary) {
        if (dev && conns.get(dev)?.ws === ws) { ws.alive = true; onRecData(dev, buf); }
        return;
      }
      let m;
      try { m = JSON.parse(buf.toString()); } catch { return; }
      if (!m || typeof m !== 'object') return;
      ws.alive = true;
      if (m.t === 'hello') { dev = onHello(ws, ip, m); if (m.bat != null) onBat(dev, m); return; }
      if (!dev || conns.get(dev)?.ws !== ws) return; // phải hello trước
      if (m.bat != null) onBat(dev, m);
      if (m.t === 'd') onData(dev, m);
      else if (m.t === 'hb') onBeat(dev, m);
      else if (m.t === 'meas') onMeas(dev, m);
      else if (m.t === 'ack') {
        const p = conns.get(dev).pending.get(m.id);
        if (p) { clearTimeout(p.timer); conns.get(dev).pending.delete(m.id); p.resolve({ ...m, ok: m.ok !== false, err: m.err }); }
      } else if (m.t === 'log') log(dev, 'esp', String(m.msg || ''));
      else if (m.t === 'rec') onRecStatus(dev, m);
    });
    ws.on('close', (code) => {
      if (!dev) return;
      const c = conns.get(dev);
      if (!c || c.ws !== ws) return; // đã có kết nối mới thay thế
      for (const p of c.pending.values()) { clearTimeout(p.timer); p.reject(httpErr('Thiết bị mất kết nối', 409)); }
      conns.delete(dev);
      endLive(dev);
      q.seen.run(new Date().toISOString(), dev);
      log(dev, 'disconnect', `Mất kết nối (mã ${code})`);
      if (c.rec) { recLast.set(dev, { st: 'lost', at: Date.now() }); c.rec = null; }
      const ota = otaPending.get(dev);
      if (ota) { // đang cập nhật firmware: ESP tự ngắt để tải file rồi khởi động lại — không phải sự cố
        if (c.running && Date.now() - (viewAt.get(dev) || 0) < IDLE_STOP_MS) { resumeRun.add(dev); if (c.measuring) resumeMeas.add(dev); }
      } else if (c.running) {
        prune(); resumeRun.add(dev); lostAt.set(dev, Date.now());
        if (c.measuring) resumeMeas.add(dev);
        const d = q.device.get(dev);
        notify(`${d ? d.name : dev}: mất kết nối khi đang đo — ESP tắt nguồn hoặc rớt WiFi`);
      }
      if (!conns.size) stopBeat();
      syncRunTimer();
    });
    ws.on('error', () => {});
  }

  wssRef = wss;
  setTimeout(prune, 60000).unref(); // dọn dữ liệu cũ 1 lần sau khi khởi động; sau đó mỗi lần kết thúc phiên đo

  const close = () => {
    for (const [k, l] of live) { const i = k.lastIndexOf(':'); flushAcc(k.slice(0, i), Number(k.slice(i + 1)), l.acc); l.acc = null; }
    try { sdb.close(); } catch { /* đã đóng */ }
  };
  server.on('close', close);
  console.log('[dcmon] WebSocket /dcmon/ws sẵn sàng');
  return wss;
}

// ---------- Bộ đếm giờ: chỉ chạy khi có ESP đang nối ----------
let wssRef = null, beatTimer = null;
function startBeat() {
  if (beatTimer || !wssRef) return;
  // ping giữ kết nối, phát hiện ESP chết im lặng (mất điện, rớt WiFi); tự ngắt phiên đo khi không còn ai xem
  beatTimer = setInterval(() => {
    for (const ws of wssRef.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      try { ws.ping(); } catch { /* đã đóng */ }
    }
    const now = Date.now();
    for (const [dev, c] of conns) {
      if (c.lastData) q.seen.run(new Date(c.lastData).toISOString(), dev);
      if (c.running && now - (viewAt.get(dev) || 0) > IDLE_STOP_MS) stopRun(dev, null, 'Tự ngắt: không còn ai mở trang DC Monitor').catch(() => {});
    }
  }, 15000);
  beatTimer.unref();
}
function stopBeat() { clearInterval(beatTimer); beatTimer = null; }

// Theo dõi phiên đo mỗi giây (chỉ chạy khi có phiên đo): mất số đo quá lostMs -> cắt kết nối ngay,
// không chờ ping 15-30 s (ESP tắt nguồn thì không kịp đóng kết nối TCP)
let runTimer = null;
function syncRunTimer() {
  const any = [...conns.values()].some(c => c.running);
  if (any && !runTimer) {
    runTimer = setInterval(() => {
      const now = Date.now();
      for (const [dev, c] of conns) {
        if (!c.running) continue;
        if (c.rec) { // đang ghi trình tự nguồn: ESP không gửi số đo thường
          if (now < c.rec.deadline) continue;
          log(dev, 'rec', 'Ghi trình tự nguồn: ESP không gửi kết quả');
          recLast.set(dev, { st: 'lost', at: now }); c.rec = null; c.lastData = now;
          continue;
        }
        if (otaPending.has(dev)) continue;
        const d = q.device.get(dev);
        if (now - (c.lastData || c.runSince) > (c.measuring ? lostMs(d ? d.interval_ms : DEFAULT_IV) : 4000)) {
          log(dev, 'esp', `Không nhận được số đo ${Math.round((now - (c.lastData || c.runSince)) / 1000)} s`);
          c.ws.terminate(); // -> sự kiện close: ghi nhật ký, báo, chờ đo tiếp
        }
      }
    }, 1000);
    runTimer.unref();
  } else if (!any && runTimer) { clearInterval(runTimer); runTimer = null; }
}

function prune() {
  try {
    sq.prune.run(Math.floor(Date.now() / 1000) - KEEP_DAYS * 86400);
    q.pruneLog.run();
  } catch (e) { console.error('[dcmon] prune', e.message); }
}

// ---------- Phiên đo ----------
async function startRun(dev, user, reason) {
  const c = conns.get(dev);
  if (!c) throw httpErr('ESP chưa bật hoặc chưa vào được WiFi', 409);
  viewAt.set(dev, Date.now());
  if (c.running) return { ok: true };
  endLive(dev);
  const cfg = await pushConfig(dev); // cấu hình mới nhất (tên, bật tắt, gain, chu kỳ) trước khi đo
  if (!cfg.ok) throw httpErr('ESP báo lỗi khi nhận cấu hình: ' + (cfg.err || 'không rõ'), 502);
  const r = await command(dev, 'start', {});
  if (!r.ok) throw httpErr('ESP báo lỗi: ' + (r.err || 'không rõ'), 502);
  c.running = true; c.runSince = Date.now(); c.lastData = 0; c.measuring = false; c.measSince = null;
  lostAt.delete(dev);
  syncRunTimer();
  log(dev, 'session', reason || 'Kết nối (chưa đo)', user);
  return { ok: true };
}

async function stopRun(dev, user, reason) {
  const wasLost = resumeRun.delete(dev);
  resumeMeas.delete(dev);
  lostAt.delete(dev);
  const c = conns.get(dev);
  if (!c || !c.running) {
    if (wasLost) log(dev, 'session', 'Bỏ chờ đo tiếp', user);
    return { ok: true };
  }
  if (c.rec) { recLast.set(dev, { st: 'cancel', at: Date.now() }); c.rec = null; } // ESP tự hủy ghi khi nhận stop
  c.running = false; c.runSince = null; c.measuring = false; c.measSince = null;
  syncRunTimer();
  endLive(dev);
  prune();
  log(dev, 'session', reason || 'Ngắt kết nối', user);
  await command(dev, 'stop', {}).catch(() => {}); // ESP mất kết nối giữa chừng thì thôi
  return { ok: true };
}

// ---------- Dữ liệu cho trang web ----------
function deviceInfo(d) {
  const c = conns.get(d.id);
  return {
    id: d.id, name: d.name, fw: d.fw, ip: c ? c.ip : d.ip, interval_ms: d.interval_ms, last_seen: d.last_seen,
    online: !!c, running: !!(c && c.running), run_since: c ? c.runSince : null, since: c ? c.since : null,
    measuring: !!(c && c.measuring), meas_since: c ? c.measSince : null,
    lost_at: resumeRun.has(d.id) ? lostAt.get(d.id) || null : null,
    ota: otaPending.get(d.id) || null,
    rec: c && c.rec ? { st: c.rec.st, at: c.rec.at, mode: c.rec.mode, wait: c.rec.wait, dur: c.rec.dur, trig_at: c.rec.trigAt || null } : null,
    rec_last: recLast.get(d.id) || null,
    rssi: c ? c.rssi : null, up: c ? c.up : null,
    bat: c && c.bat ? c.bat : null, batp: c && c.bat ? c.batp : null,
    last_data: c && c.lastData ? c.lastData : null,
  };
}

function state() {
  if (!isEnabled()) return { enabled: false, cfgVer, devices: [] };
  return {
    enabled: true,
    cfgVer,
    devices: q.devices.all().map(d => ({
      ...deviceInfo(d),
      channels: [...chans(d.id).values()].map(c => ({
        addr: c.addr, hex: hex(c.addr), name: c.name, label: chName(c), enabled: !!c.enabled, gain: c.gain, offset: c.offset,
        alarm_min: c.alarm_min, alarm_max: c.alarm_max, present: !!c.present, color: c.color || null,
      })),
    })),
  };
}

// số đo trực tiếp: điểm mới hơn `since` (ms) của mọi kênh
function liveData(since) {
  if (!isEnabled()) return { enabled: false, now: Date.now(), cfgVer, devices: [], pts: {} };
  since = Number(since) || 0;
  const now = Date.now();
  const devices = q.devices.all().map(d => {
    viewAt.set(d.id, now); // còn trang đang xem -> giữ phiên đo
    const info = deviceInfo(d);
    info.ch = [...chans(d.id).values()].map(c => {
      const l = live.get(key(d.id, c.addr));
      const fresh = l && l.last && info.online && now - l.last.ms < Math.max(5000, d.interval_ms * 3);
      return { addr: c.addr, v: fresh ? l.last.v : null, ok: fresh ? l.last.ok : null, alarm: l ? l.alarm.state : 'ok', spikes: l ? l.spikes || 0 : 0 };
    });
    return info;
  });
  const pts = {};
  for (const [k, l] of live) {
    const p = since ? l.pts.filter(x => x[0] > since) : l.pts;
    if (p.length) pts[k] = p;
  }
  return { now, cfgVer, devices, pts };
}

const RANGES = { '1h': 3600, '6h': 6 * 3600, '24h': 86400, '7d': 7 * 86400, '30d': 30 * 86400 };
function history(dev, range) {
  const span = RANGES[range] || RANGES['1h'];
  const to = Math.floor(Date.now() / 1000), from = to - span;
  // gộp để mỗi kênh ≤ ~720 điểm
  const step = Math.max(BUCKET, Math.ceil(span / 720 / BUCKET) * BUCKET);
  const rows = sdb.prepare(`SELECT addr, (ts / ?) * ? AS t, SUM(avg * n) / SUM(n) AS avg, MIN(min) AS min, MAX(max) AS max
    FROM samples WHERE dev = ? AND ts >= ? GROUP BY addr, t ORDER BY addr, t`).all(step, step, dev, from);
  const series = {};
  for (const r of rows) (series[r.addr] = series[r.addr] || []).push([r.t * 1000, round(r.avg), round(r.min), round(r.max)]);
  return { from: from * 1000, to: to * 1000, step, series };
}

function historyCsv(dev, range) {
  const span = RANGES[range] || RANGES['24h'];
  const from = Math.floor(Date.now() / 1000) - span;
  const names = new Map([...chans(dev).values()].map(c => [c.addr, chName(c)]));
  const lines = ['thoi_gian,kenh,dia_chi,trung_binh_V,min_V,max_V,so_mau'];
  const it = sdb.prepare('SELECT * FROM samples WHERE dev = ? AND ts >= ? ORDER BY ts, addr').iterate(dev, from);
  const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: config.timezone, dateStyle: 'short', timeStyle: 'medium' });
  for (const r of it) {
    const n = String(names.get(r.addr) || hex(r.addr)).replace(/[",\n]/g, ' ');
    lines.push(`${fmt.format(new Date(r.ts * 1000))},${n},${hex(r.addr)},${r.avg},${r.min},${r.max},${r.n}`);
  }
  return lines.join('\n') + '\n';
}

const logs = (dev, limit = 100) => q.logs.all(dev, Math.min(Number(limit) || 100, 500));

// ---------- Sửa cấu hình (chỉ khi đang Kết nối) ----------
function requireRun(dev) {
  const c = conns.get(dev);
  if (!c || !c.running) throw httpErr('Bấm Kết nối trước khi điều khiển thiết bị', 409);
  if (c.rec) throw httpErr('Đang ghi trình tự nguồn — chờ xong hoặc bấm Hủy', 409);
  if (otaPending.has(dev)) throw httpErr('Đang cập nhật firmware', 409);
}

function num(v, { min, max, allowNull } = {}) {
  if (allowNull && (v === '' || v == null)) return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || (min != null && n < min) || (max != null && n > max)) throw httpErr('Giá trị không hợp lệ: ' + v);
  return n;
}

// patch: { name, enabled, alarm_min, alarm_max, gain?, offset? } — gain/offset chỉ quản lý (route kiểm tra)
async function updateChannel(dev, addr, patch, user) {
  requireRun(dev);
  const c = q.channel.get(dev, addr);
  if (!c) throw httpErr('Không tìm thấy kênh', 404);
  const n = { ...c };
  if (patch.name !== undefined) {
    n.name = String(patch.name || '').trim().toUpperCase().replace(/\s+/g, '_').slice(0, 24);
    if (n.name && !/^[\w.+\-/]+$/.test(n.name)) throw httpErr('Tên kênh chỉ dùng chữ không dấu, số và _ . + - /');
  }
  if (patch.enabled !== undefined) n.enabled = patch.enabled ? 1 : 0;
  if (patch.alarm_min !== undefined) n.alarm_min = num(patch.alarm_min, { min: -1, max: 40, allowNull: true });
  if (patch.alarm_max !== undefined) n.alarm_max = num(patch.alarm_max, { min: -1, max: 40, allowNull: true });
  if (n.alarm_min != null && n.alarm_max != null && n.alarm_min >= n.alarm_max) throw httpErr('Ngưỡng thấp phải nhỏ hơn ngưỡng cao');
  if (patch.gain !== undefined) n.gain = num(patch.gain, { min: 0.5, max: 2 });
  if (patch.offset !== undefined) n.offset = num(patch.offset, { min: -5, max: 5 });
  if (patch.color !== undefined) {
    n.color = patch.color ? String(patch.color).toLowerCase() : null;
    if (n.color && !COLOR_RE.test(n.color)) throw httpErr('Màu không hợp lệ');
  }

  const changes = [];
  if (n.name !== c.name) changes.push(`tên "${chName(c)}" → "${chName(n)}"`);
  if (n.enabled !== c.enabled) changes.push(n.enabled ? 'bật' : 'tắt');
  if (n.alarm_min !== c.alarm_min || n.alarm_max !== c.alarm_max) changes.push(`ngưỡng ${n.alarm_min ?? '–'} … ${n.alarm_max ?? '–'} V`);
  if (n.gain !== c.gain) changes.push(`gain ${c.gain} → ${n.gain}`);
  if (n.offset !== c.offset) changes.push(`offset ${c.offset} → ${n.offset}`);
  if ((n.color || null) !== (c.color || null)) changes.push(`màu ${n.color || 'mặc định'}`);
  if (!changes.length) return { ok: true, unchanged: true };

  q.setChannel.run(n.name, n.enabled, n.gain, n.offset, n.alarm_min, n.alarm_max, n.color || null, dev, addr);
  cfgChanged(dev);
  const l = live.get(key(dev, addr));
  if (l && (n.alarm_min !== c.alarm_min || n.alarm_max !== c.alarm_max || !n.enabled)) l.alarm = { state: 'ok', cnt: 0 };
  if (l && !n.enabled) { flushAcc(dev, addr, l.acc); l.acc = null; l.last = null; }
  log(dev, 'config', `Kênh ${hex(addr)}: ${changes.join(', ')}`, user);
  // chỉ ngưỡng thì ESP không cần biết
  const espNeeds = n.name !== c.name || n.enabled !== c.enabled || n.gain !== c.gain || n.offset !== c.offset;
  return espNeeds ? pushConfig(dev) : { ok: true };
}

// Hiệu chuẩn: đo bằng đồng hồ chuẩn được refV khi web đang hiện v -> gain mới = gain × refV / (v − offset)
async function calibrate(dev, addr, refV, user) {
  const c = q.channel.get(dev, addr);
  if (!c) throw httpErr('Không tìm thấy kênh', 404);
  const ref = num(refV, { min: 0.1, max: 36 });
  const l = live.get(key(dev, addr));
  requireRun(dev);
  if (!l || !l.last || !l.last.ok || Date.now() - l.last.ms > 5000) throw httpErr('Chưa có số đo mới của kênh này — bấm Bắt đầu đo trước');
  // trung bình 5 mẫu gần nhất cho đỡ nhiễu
  const recent = l.pts.slice(-5).map(p => p[1]);
  const v = recent.reduce((s, x) => s + x, 0) / recent.length;
  if (v - c.offset < 0.1) throw httpErr('Điện áp đang đo quá thấp để hiệu chuẩn');
  const gain = round(c.gain * ref / (v - c.offset), 5);
  if (gain < 0.5 || gain > 2) throw httpErr(`Gain tính ra ${gain} bất thường — kiểm tra lại dây đo / số nhập`);
  const r = await updateChannel(dev, addr, { gain }, user);
  return { ...r, gain, measured: round(v), ref };
}

function forgetChannel(dev, addr, user) {
  requireRun(dev);
  const c = q.channel.get(dev, addr);
  if (!c) throw httpErr('Không tìm thấy kênh', 404);
  if (c.present) throw httpErr('Module vẫn đang cắm — chỉ xóa được kênh đã tháo');
  q.delChannel.run(dev, addr);
  live.delete(key(dev, addr));
  cfgChanged(dev);
  log(dev, 'config', `Xóa kênh ${chName(c)} (${hex(addr)})`, user);
  return { ok: true };
}

async function updateDevice(dev, patch, user) {
  requireRun(dev);
  const d = q.device.get(dev);
  if (!d) throw httpErr('Không tìm thấy thiết bị', 404);
  const name = patch.name !== undefined ? String(patch.name || '').trim().slice(0, 40) || 'DC Monitor' : d.name;
  const iv = patch.interval_ms !== undefined ? Math.round(num(patch.interval_ms, { min: 200, max: 60000 })) : d.interval_ms;
  if (name === d.name && iv === d.interval_ms) return { ok: true, unchanged: true };
  q.setDevice.run(name, iv, dev);
  cfgChanged(dev);
  log(dev, 'config', `Thiết bị: tên "${name}", chu kỳ gửi ${iv} ms`, user);
  return pushConfig(dev);
}

async function simpleCmd(dev, op, user) {
  if (!['reboot', 'rescan'].includes(op)) throw httpErr('Lệnh không hợp lệ');
  requireRun(dev);
  log(dev, 'cmd', op === 'reboot' ? 'Khởi động lại ESP' : 'Quét lại module I2C', user);
  return command(dev, op, {});
}

// ---------- Ghi trình tự nguồn ----------
// Khung nhị phân từ ESP (little-endian):
//   'D' 'R' ver(1) n | u32 số mẫu | i32 mẫu kích (-1: không) | u32 chu kỳ µs
//   n × { u8 addr, 3 byte trống, f32 gain, f32 offset }
//   số mẫu × { u32 thời điểm µs, n × u16 giá trị thô thanh ghi bus (0xFFFF = đọc lỗi) }
function decodeRecord(buf) {
  if (buf.length < 16 || buf[0] !== 0x44 || buf[1] !== 0x52 || buf[2] !== 1) throw new Error('Khung ghi không hợp lệ');
  const n = buf[3], count = buf.readUInt32LE(4), trig = buf.readInt32LE(8), periodUs = buf.readUInt32LE(12);
  const hlen = 16 + 12 * n, stride = 4 + 2 * n;
  if (!n || buf.length < hlen + count * stride) throw new Error('Khung ghi thiếu dữ liệu');
  const chs = [];
  for (let j = 0; j < n; j++) {
    const o = 16 + 12 * j;
    chs.push({ addr: buf[o], gain: buf.readFloatLE(o + 4), offset: buf.readFloatLE(o + 8) });
  }
  const t0 = count ? buf.readUInt32LE(hlen + (trig >= 0 ? trig : 0) * stride) : 0;
  const t = new Array(count);
  const v = chs.map(() => new Array(count));
  for (let k = 0; k < count; k++) {
    const o = hlen + k * stride;
    t[k] = round(((buf.readUInt32LE(o) - t0) | 0) / 1000, 2); // ms so với lúc kích (âm = trước kích)
    for (let j = 0; j < n; j++) {
      const raw = buf.readUInt16LE(o + 4 + 2 * j);
      if (raw === 0xffff) { v[j][k] = null; continue; }
      let x = raw * 0.00125 * chs[j].gain + chs[j].offset;
      if (Math.abs(x) < 0.02) x = 0;
      v[j][k] = round(x, 3);
    }
  }
  return { n, count, trig, periodUs, chs, t, v };
}

function onRecStatus(dev, m) {
  const c = conns.get(dev);
  if (!c || !c.rec) return;
  if (m.st === 'rec') { c.rec.st = 'rec'; c.rec.trigAt = Date.now(); return; }
  const st = m.st === 'timeout' ? 'timeout' : 'cancel';
  recLast.set(dev, { st, at: Date.now() });
  log(dev, 'rec', st === 'timeout' ? `Ghi trình tự nguồn: hết ${REC_WAIT_MS / 1000} s không thấy nguồn ${c.rec.mode === 2 ? 'tắt' : 'lên'}` : 'Ghi trình tự nguồn: đã hủy', c.rec.user);
  c.rec = null; c.lastData = Date.now();
}

function onRecData(dev, buf) {
  const c = conns.get(dev);
  const r = c && c.rec;
  if (c) { c.rec = null; c.lastData = Date.now(); }
  let dec;
  try { dec = decodeRecord(buf); } catch (e) { log(dev, 'rec', 'Ghi trình tự nguồn lỗi: ' + e.message); return; }
  const cfg = chans(dev);
  const meta = dec.chs.map(x => { const ch = cfg.get(x.addr); return { addr: x.addr, name: ch ? chName(ch) : hex(x.addr), color: ch ? ch.color : null }; });
  const info = sq.addRec.run(dev, Date.now(), r ? r.user : null, r ? r.mode : 0, r ? r.thr : null, r ? r.dur : null, JSON.stringify(meta), buf);
  try { sq.pruneRec.run(); } catch { /* bỏ qua */ }
  const id = Number(info.lastInsertRowid);
  recLast.set(dev, { st: 'done', id, at: Date.now() });
  log(dev, 'rec', `Ghi trình tự nguồn #${id}: ${dec.count} mẫu, ${dec.n} kênh, mỗi ${dec.periodUs / 1000} ms`, r ? r.user : null);
}

async function startRec(dev, opt, user) {
  requireRun(dev);
  const c = conns.get(dev);
  if (c.rec) throw httpErr('Đang ghi — chờ xong hoặc bấm Hủy', 409);
  if (otaPending.has(dev)) throw httpErr('Đang cập nhật firmware', 409);
  const mode = [0, 1, 2].includes(Number(opt.mode)) ? Number(opt.mode) : 1;
  const thr = num(opt.thr ?? 0.5, { min: 0.05, max: 30 });
  const dur = REC_DURS.includes(Number(opt.dur)) ? Number(opt.dur) : 2000;
  const r = await command(dev, 'rec', { mode, thr, dur, wait: REC_WAIT_MS });
  if (!r.ok) throw httpErr('ESP báo lỗi: ' + (r.err || 'không rõ'), 502);
  const now = Date.now();
  c.rec = { st: 'armed', at: now, mode, thr, dur, wait: REC_WAIT_MS, user, deadline: now + REC_WAIT_MS + dur + 20000 };
  recLast.delete(dev);
  const what = mode === 0 ? 'ghi ngay' : mode === 1 ? `chờ nguồn lên (> ${thr} V)` : `chờ nguồn tắt (< ${thr} V)`;
  log(dev, 'rec', `Ghi trình tự nguồn: ${what}, ${dur / 1000} s, ${r.n} kênh, mỗi ${r.pms} ms`, user);
  return { ok: true, cap: r.cap, pms: r.pms };
}

async function cancelRec(dev, user) {
  const c = conns.get(dev);
  if (!c || !c.rec) return { ok: true };
  await command(dev, 'reccancel', {}).catch(() => {});
  return { ok: true };
}

function listRecords(dev) {
  return sq.recs.all(dev).map(r => ({ ...r, chans: JSON.parse(r.chans) }));
}

function getRecord(id) {
  const r = sq.rec.get(Number(id));
  if (!r) throw httpErr('Không tìm thấy bản ghi', 404);
  const dec = decodeRecord(r.data);
  const meta = JSON.parse(r.chans);
  return {
    id: r.id, dev: r.dev, created_at: r.created_at, user_name: r.user_name, mode: r.mode, thr: r.thr, dur_ms: r.dur_ms, note: r.note,
    period_ms: dec.periodUs / 1000, trig: dec.trig, t: dec.t,
    ch: dec.chs.map((x, j) => ({ addr: x.addr, hex: hex(x.addr), name: (meta[j] && meta[j].name) || hex(x.addr), color: (meta[j] && meta[j].color) || null, v: dec.v[j] })),
  };
}

function noteRecord(id, note) {
  if (!sq.rec.get(Number(id))) throw httpErr('Không tìm thấy bản ghi', 404);
  sq.noteRec.run(String(note || '').trim().slice(0, 200) || null, Number(id));
  return { ok: true };
}

function deleteRecord(id, user) {
  const r = sq.rec.get(Number(id));
  if (!r) throw httpErr('Không tìm thấy bản ghi', 404);
  sq.delRec.run(r.id);
  log(r.dev, 'rec', `Xóa bản ghi trình tự nguồn #${r.id}`, user);
  return { ok: true };
}

// ---------- Cập nhật firmware qua WiFi ----------
// Quản lý tải file .bin lên -> web lưu data/dcmon-fw/, gửi lệnh ota -> ESP tải về qua fwHandler (cần token) rồi khởi động lại.
function fwInfo(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 1024) throw httpErr('Chưa chọn file firmware (.bin)');
  if (buf[0] !== 0xe9) throw httpErr('Không phải file firmware ESP32 (.bin của PlatformIO: .pio/build/esp32dev/firmware.bin)');
  if (buf.length > FW_MAX) throw httpErr(`File quá lớn (${Math.round(buf.length / 1024)} KB, tối đa ${FW_MAX / 1024} KB)`);
  const m = FW_RE.exec(buf.toString('latin1'));
  if (!m) throw httpErr('File không phải firmware DC Monitor (không thấy DCMON-FW:<phiên bản>)');
  return { version: m[1], size: buf.length, md5: crypto.createHash('md5').update(buf).digest('hex') };
}

async function updateFirmware(dev, buf, user) {
  requireRun(dev);
  const c = conns.get(dev);
  if (c.rec) throw httpErr('Đang ghi trình tự nguồn — chờ xong đã', 409);
  if (otaPending.has(dev)) throw httpErr('Đang cập nhật firmware', 409);
  const info = fwInfo(buf);
  fs.mkdirSync(FW_DIR, { recursive: true });
  const file = `fw-${info.version.replace(/[^\w.-]/g, '')}-${info.md5.slice(0, 8)}.bin`;
  fs.writeFileSync(path.join(FW_DIR, file), buf);
  // giữ 3 file gần nhất
  const files = fs.readdirSync(FW_DIR).filter(f => f.endsWith('.bin'))
    .map(f => ({ f, t: fs.statSync(path.join(FW_DIR, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const x of files.slice(3)) fs.rmSync(path.join(FW_DIR, x.f), { force: true });
  const d = q.device.get(dev);
  const from = d ? d.fw : null;
  const key = crypto.randomBytes(12).toString('hex');
  fwKeys.set(file, { key, exp: Date.now() + 5 * 60 * 1000 });
  const r = await command(dev, 'ota', { path: `/dcmon/fw/${file}?k=${key}` });
  if (!r.ok) throw httpErr('ESP báo lỗi: ' + (r.err || 'không rõ'), 502);
  otaPending.set(dev, { from, to: info.version, at: Date.now(), user });
  setTimeout(() => { // quá 3 phút chưa thấy ESP quay lại
    const o = otaPending.get(dev);
    if (o && Date.now() - o.at >= 175000) { otaPending.delete(dev); log(dev, 'ota', `Cập nhật firmware ${o.to}: ESP không kết nối lại sau 3 phút`, user); }
  }, 180000).unref();
  log(dev, 'ota', `Cập nhật firmware ${from || '?'} → ${info.version} (${Math.round(info.size / 1024)} KB)`, user);
  return { ok: true, version: info.version, from };
}

// GET /dcmon/fw/:file?k= — ESP tải firmware (không qua đăng nhập): khóa ngẫu nhiên web tạo cho đúng lần cập nhật này,
// dùng 1 lần, hết hạn sau 5 phút — URL có bị ghi vào log cũng vô hại
function fwHandler(req, res) {
  const f = String(req.params.file || '');
  const k = fwKeys.get(f);
  const sent = Buffer.from(String(req.query.k || ''));
  if (!k || Date.now() > k.exp || sent.length !== k.key.length || !crypto.timingSafeEqual(sent, Buffer.from(k.key))) return res.status(401).end();
  fwKeys.delete(f);
  if (!/^fw-[\w.-]+\.bin$/.test(f)) return res.status(404).end();
  const p = path.join(FW_DIR, f);
  let buf;
  try { buf = fs.readFileSync(p); } catch { return res.status(404).end(); }
  res.set({ 'Content-Type': 'application/octet-stream', 'Content-Length': buf.length, 'x-MD5': crypto.createHash('md5').update(buf).digest('hex'), 'Cache-Control': 'no-store' });
  res.end(buf);
}

module.exports = {
  attach, token, rotateToken, isEnabled, setEnabled, state, liveData, history, historyCsv, logs,
  updateChannel, calibrate, forgetChannel, updateDevice, simpleCmd, startRun, stopRun, RANGES,
  measure, startRec, cancelRec, listRecords, getRecord, noteRecord, deleteRecord, updateFirmware, fwHandler, FW_MAX,
};

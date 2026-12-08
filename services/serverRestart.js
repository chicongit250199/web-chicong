'use strict';
// Khởi động lại web (tiến trình Node): bấm tay ở trang Hệ thống hoặc tự động theo lịch.
// Cách làm: tự thoát êm (SIGTERM -> shutdown() trong server.js) -> PM2 (autorestart) chạy lại ngay.
// Chỉ làm được khi chạy dưới PM2 (có biến pm_id); server chạy thử không có PM2 thì từ chối.
// Settings: restart_auto ('1' bật), restart_at (HH:MM giờ VN), restart_days (các thứ, chuỗi số 0-6, 0 = CN), restart_last (JSON lần gần nhất).
const settings = require('./settings');

const env = process.env;
const DEFAULT_AT = '04:00';
const RETRY_MS = 5 * 60e3; // đang có việc nền -> lùi 5 phút
const MAX_DEFER = 12;      // lùi tối đa 1 tiếng, sau đó vẫn khởi động lại

const underPm2 = () => env.pm_id !== undefined;
const STARTED_AT = new Date(Date.now() - process.uptime() * 1000).toISOString();
const state = { enabled: false, nextRunAt: null, pending: null };
let timer = null;

function parseAt(at) {
  const hm = String(at || '').match(/^(\d{1,2}):(\d{2})$/) || [null, '4', '00'];
  return [Math.min(23, Number(hm[1])), Math.min(59, Number(hm[2]))];
}
function cfg() {
  const days = String(settings.get('restart_days') ?? '0123456').replace(/[^0-6]/g, '');
  return { auto: settings.get('restart_auto') === '1', at: settings.get('restart_at') || DEFAULT_AT, days: [...new Set(days)].sort().join('') };
}
function lastRun() { try { return JSON.parse(settings.get('restart_last') || 'null'); } catch { return null; } }

// Lần chạy kế tiếp (ms) theo giờ VN, chỉ vào các thứ được chọn
function nextRun(hh, mm, days, now = Date.now()) {
  if (!days) return null;
  const vn = new Date(now + 7 * 3600e3);
  for (let i = 0; i <= 7; i++) {
    const t = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate() + i, hh, mm) - 7 * 3600e3;
    if (t <= now + 1000) continue; // đã qua giờ (kể cả vừa khởi động lại đúng giờ hẹn) -> sang ngày sau
    if (days.includes(String(new Date(t + 7 * 3600e3).getUTCDay()))) return t;
  }
  return null;
}

// Việc nền đang chạy (khởi động lại sẽ ngắt ngang)
function busy() {
  const out = [];
  try { const j = require('./vatSync').status().job; if (j && j.running) out.push('quét hóa đơn VAT'); } catch { /* bỏ qua */ }
  try { if (require('./sheetSync').status().running) out.push('đồng bộ Google Sheet'); } catch { /* bỏ qua */ }
  try { if (require('./gitBackup').status().running) out.push('sao lưu Git'); } catch { /* bỏ qua */ }
  try { if (require('./offsiteBackup').status().running) out.push('sao lưu ngoài'); } catch { /* bỏ qua */ }
  return out;
}

function restartNow(reason, by) {
  if (!underPm2()) throw Object.assign(new Error('Web không chạy dưới PM2 (máy chủ thử) — không tự khởi động lại được.'), { status: 400 });
  if (state.pending) return { ok: true, at: state.pending };
  state.pending = new Date().toISOString();
  settings.set({ restart_last: JSON.stringify({ at: state.pending, reason, by: by || null }) });
  console.log(`[restart] khởi động lại web (${reason === 'auto' ? 'theo lịch' : 'bấm tay' + (by ? ' bởi ' + by : '')})`);
  // chờ 1,5 giây cho trình duyệt nhận phản hồi rồi mới tắt
  setTimeout(() => process.kill(process.pid, 'SIGTERM'), 1500);
  return { ok: true, at: state.pending };
}

function arm() {
  clearTimeout(timer); timer = null; state.nextRunAt = null;
  const c = cfg();
  if (!state.enabled || !c.auto) return;
  const [hh, mm] = parseAt(c.at);
  const t = nextRun(hh, mm, c.days);
  if (t == null) return;
  state.nextRunAt = new Date(t).toISOString();
  let tries = 0;
  const fire = () => {
    const b = busy();
    if (b.length && tries++ < MAX_DEFER) {
      console.log(`[restart] đang ${b.join(', ')} — lùi khởi động lại 5 phút`);
      state.nextRunAt = new Date(Date.now() + RETRY_MS).toISOString();
      timer = setTimeout(fire, RETRY_MS); timer.unref();
      return;
    }
    try { restartNow('auto'); } catch (e) { console.error('[restart]', e.message); arm(); }
  };
  timer = setTimeout(fire, t - Date.now());
  timer.unref();
}

function schedule() {
  if (env.BACKUP_DISABLED === 'true' || !underPm2()) return; // server thử: không tự khởi động lại
  state.enabled = true;
  arm();
  const c = cfg();
  if (c.auto && state.nextRunAt) console.log(`[restart] tự khởi động lại web lúc ${c.at} (giờ VN), lần tới ${new Date(state.nextRunAt).toISOString()}`);
}

function setConfig({ auto, at, days }) {
  const out = {};
  if (auto !== undefined) out.restart_auto = auto === true || auto === '1' || auto === 'true' ? '1' : '0';
  if (at !== undefined) {
    if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(String(at))) throw Object.assign(new Error('Giờ khởi động lại dạng HH:MM.'), { status: 400 });
    out.restart_at = String(at).padStart(5, '0');
  }
  if (days !== undefined) {
    const d = [...new Set(String(Array.isArray(days) ? days.join('') : days).replace(/[^0-6]/g, ''))].sort().join('');
    if (!d && (out.restart_auto ?? settings.get('restart_auto')) === '1') throw Object.assign(new Error('Chọn ít nhất 1 ngày trong tuần.'), { status: 400 });
    out.restart_days = d;
  }
  settings.set(out);
  arm();
  return status();
}

function status() {
  const c = cfg();
  return {
    pm2: underPm2(), enabled: state.enabled, auto: c.auto, at: c.at, days: c.days, nextRunAt: state.nextRunAt,
    last: lastRun(), pending: state.pending, busy: busy(), startedAt: STARTED_AT,
  };
}

module.exports = { schedule, setConfig, status, restartNow, nextRun };

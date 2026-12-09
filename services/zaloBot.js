'use strict';
// Thông báo qua Zalo Bot (https://bot.zapps.me/docs)
//  - Nhận tin bằng getUpdates (long polling): web chỉ chạy trong LAN nên không dùng webhook được
//  - Liên kết bằng mã 6 số: quản lý lấy mã cho 1 tài khoản (nhắn riêng cho bot) hoặc 1 đối tác (nhắn trong nhóm Zalo có bot)
//  - Gửi lần lượt qua hàng đợi; lỗi chỉ ghi log, không ảnh hưởng thông báo trong web
// Ai nhận gì (gọi từ events.notify, kèm meta { kind, taskId, userId }):
//  - Quản lý: giao dịch (bán hàng, trả máy thu tiền, thu nợ), sửa xong / không sửa được, yêu cầu nhập hàng
//  - Nhân viên: task mới; task được giao cho mình (chỉ người được giao)
//  - Nhóm Zalo đối tác: máy của đối tác đó bắt đầu sửa / sửa xong / không sửa được (lời lẽ gửi khách);
//    đối tác nhắn hỏi tên máy → bot tự trả lời tình trạng máy của đối tác đó (xem partnerAnswer)
//  - Nhân viên / quản lý nhắn riêng tên linh kiện → bot trả giá trong kho + bảng báo giá (xem priceAnswer)
//  - Nhân viên / quản lý nhắn "qr zalo" / "qr whatsapp" (hoặc "qr") → bot gửi ảnh mã QR (ảnh đặt ở Hệ thống → Cài đặt)
//  - Bật "Trả lời bằng AI": 2 loại trả lời trên do Gemini viết, hỏi tự nhiên được (services/zaloAi.js, chỉ đọc dữ liệu);
//    AI lỗi / hết lượt → quay về câu trả lời theo luật
//  - Mỗi ngày lúc giờ đặt (mặc định 8:00, trừ Chủ nhật): danh sách task quá hạn đang giao cho từng người
//  - Các thông báo thay đổi khác gửi ngay lúc thay đổi
//  - Không gửi cho chính người vừa làm thao tác
// Token trong .env (ZALO_BOT_TOKEN), nằm trong URL API → không bao giờ ghi URL ra log.
// Server thử (BACKUP_DISABLED=true) tắt bot, trừ khi đặt ZALO_API_BASE (trỏ tới server giả để test).
const db = require('../db');
const settings = require('./settings');
const fmt = require('./format');
const fs = require('fs');
const path = require('path');
const UPLOAD_DIR = require('../config').uploadDir;

const TOKEN = (process.env.ZALO_BOT_TOKEN || '').trim();
const BASE = (process.env.ZALO_API_BASE || 'https://bot-api.zaloplatforms.com').replace(/\/+$/, '');
const PUBLIC_URL = (process.env.PUBLIC_BASE_URL || 'http://chicongcomputer.local').replace(/\/+$/, '');
const ENABLED = !!TOKEN && (process.env.BACKUP_DISABLED !== 'true' || !!process.env.ZALO_API_BASE);
const MAX_TEXT = 2000, CODE_TTL = 15 * 60e3, MAX_QUEUE = 300, GAP_MS = 350;
const DEF_OVERDUE_AT = '08:00';

const MANAGER_KINDS = new Set(['sale', 'task_completed', 'task_done', 'task_unrepairable', 'stock_request', 'debt_payment']);
const PARTNER_KINDS = new Set(['task_processing', 'task_done', 'task_unrepairable']);

const q = {
  users: db.prepare(`SELECT id, full_name, role, zalo_chat_id FROM users
    WHERE is_active = 1 AND trainee = 0 AND zalo_enabled = 1 AND zalo_chat_id IS NOT NULL`),
  userByChat: db.prepare('SELECT id, full_name, is_active FROM users WHERE zalo_chat_id = ? AND trainee = 0'),
  userRole: db.prepare('SELECT role FROM users WHERE id = ?'),
  feeds: db.prepare('SELECT id, name FROM price_feeds ORDER BY id'),
  partnerByChat: db.prepare('SELECT id, name FROM partners WHERE zalo_chat_id = ?'),
  user: db.prepare('SELECT id, full_name AS name, is_active, zalo_chat_id, zalo_name, zalo_enabled FROM users WHERE id = ?'),
  partner: db.prepare('SELECT id, name, zalo_chat_id, zalo_name, zalo_enabled FROM partners WHERE id = ?'),
  task: db.prepare(`SELECT t.*, p.zalo_chat_id AS p_chat, p.zalo_enabled AS p_on FROM tasks t
    LEFT JOIN partners p ON p.id = t.partner_id WHERE t.id = ?`),
};
// Câu lệnh theo loại đích (users / partners) — tên bảng cố định, không lấy từ người dùng
const T = {};
for (const table of ['users', 'partners']) {
  T[table] = {
    link: db.prepare(`UPDATE ${table} SET zalo_chat_id = ?, zalo_name = ?, zalo_enabled = 1 WHERE id = ?`),
    unlink: db.prepare(`UPDATE ${table} SET zalo_chat_id = NULL, zalo_name = NULL WHERE id = ?`),
    freeChat: db.prepare(`UPDATE ${table} SET zalo_chat_id = NULL, zalo_name = NULL WHERE zalo_chat_id = ?`),
    setEnabled: db.prepare(`UPDATE ${table} SET zalo_enabled = ? WHERE id = ?`),
  };
}
const TARGET = { user: { table: 'users', get: id => q.user.get(id) }, partner: { table: 'partners', get: id => q.partner.get(id) } };

const state = {
  bot: null, polling: false, lastPollOk: null, lastError: null, lastErrorAt: null,
  sent: 0, failed: 0, lastSentAt: null, lastOverdue: null, aiReplies: 0, aiFailed: 0, aiBusy: 0,
};
const codes = new Map(); // mã → { kind: 'user' | 'partner', id, exp }
const queue = [];
let sending = false;
const seen = new Set(); // message_id đã xử lý (phòng getUpdates trả lặp)

function log(...a) { console.log('[zalo]', ...a); }
function fail(where, e) {
  state.lastError = `${where}: ${e.message || e}`.slice(0, 300);
  state.lastErrorAt = new Date().toISOString();
  console.error('[zalo]', state.lastError);
}
const httpErr = (msg, status = 400) => Object.assign(new Error(msg), { status });

async function call(method, params, timeoutMs = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const form = params instanceof FormData; // gửi ảnh: multipart/form-data (fetch tự đặt Content-Type)
    const res = await fetch(`${BASE}/bot${TOKEN}/${method}`, {
      method: 'POST', headers: form ? {} : { 'Content-Type': 'application/json' },
      body: form ? params : JSON.stringify(params || {}), signal: ctl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      const err = new Error(data.description || `HTTP ${res.status}`);
      err.code = data.error_code || res.status;
      throw err;
    }
    return data.result;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Hết thời gian chờ Zalo');
    throw e;
  } finally { clearTimeout(t); }
}

// ---------- Nhật ký tin nhắn (bảng zalo_messages, xem ở Hệ thống → Nhân viên - Zalo) ----------
const LOG_KEEP_DAYS = 2; // chỉ giữ 2 ngày gần nhất
const lq = {
  insert: db.prepare(`INSERT INTO zalo_messages (created_at, dir, kind, chat_id, chat_name, sender, is_group, text, reply_to, ai, ok, error)
    VALUES (@created_at, @dir, @kind, @chat_id, @chat_name, @sender, @is_group, @text, @reply_to, @ai, @ok, @error)`),
  note: db.prepare('UPDATE zalo_messages SET note = ? WHERE id = ?'),
  prune: db.prepare('DELETE FROM zalo_messages WHERE created_at < ?'),
  userName: db.prepare('SELECT full_name AS name FROM users WHERE zalo_chat_id = ?'),
  partnerName: db.prepare('SELECT name FROM partners WHERE zalo_chat_id = ?'),
};
function chatLabel(chatId) {
  const r = lq.userName.get(chatId) || lq.partnerName.get(chatId);
  return r ? r.name : null;
}
function record(r) {
  try {
    return lq.insert.run({
      created_at: new Date().toISOString(), sender: null, is_group: 0, reply_to: null, ai: 0, ok: 1, error: null,
      ...r, chat_id: String(r.chat_id), text: String(r.text || '').slice(0, 4000),
      chat_name: r.chat_name !== undefined ? r.chat_name : chatLabel(String(r.chat_id)),
      is_group: r.is_group ? 1 : 0, ai: r.ai ? 1 : 0, ok: r.ok === false ? 0 : 1,
    }).lastInsertRowid;
  } catch (e) { console.error('[zalo] ghi nhật ký:', e.message); return null; }
}
function noteIn(id, note) { if (id) try { lq.note.run(note, id); } catch (e) { console.error('[zalo] ghi nhật ký:', e.message); } }
function pruneLog() {
  try { lq.prune.run(new Date(Date.now() - LOG_KEEP_DAYS * 86400e3).toISOString()); } catch (e) { console.error('[zalo] dọn nhật ký:', e.message); }
}

// ---------- Gửi ----------
function clip(s) { s = String(s || ''); return s.length > MAX_TEXT ? s.slice(0, MAX_TEXT - 1) + '…' : s; }

// meta: { kind: 'reply' | 'notify' | 'partner' | 'overdue', replyTo: id tin nhận, ai: true/false } — ghi nhật ký sau khi gửi
function enqueue(chatId, text, meta) {
  if (!ENABLED || !chatId) return false;
  meta = meta || {};
  if (queue.length >= MAX_QUEUE) {
    state.failed++;
    record({ dir: 'out', kind: meta.kind || 'notify', chat_id: chatId, text: clip(text), reply_to: meta.replyTo, ai: meta.ai, ok: false, error: 'Hàng đợi gửi đầy' });
    return false;
  }
  queue.push({ chatId: String(chatId), text: clip(text), meta, photo: meta.photo || null });
  pump();
  return true;
}

async function pump() {
  if (sending) return;
  sending = true;
  try {
    while (queue.length) {
      const m = queue.shift();
      const rec = { dir: 'out', kind: m.meta.kind || 'notify', chat_id: m.chatId, text: m.photo ? `🖼 [ảnh] ${m.text}` : m.text, reply_to: m.meta.replyTo, ai: m.meta.ai };
      try {
        if (m.photo) await call('sendPhoto', photoForm(m.chatId, m.photo, m.text), 30000);
        else await call('sendMessage', { chat_id: m.chatId, text: m.text });
        state.sent++; state.lastSentAt = new Date().toISOString();
        record(rec);
      } catch (e) { state.failed++; fail('gửi tin', e); record({ ...rec, ok: false, error: String(e.message || e).slice(0, 300) }); }
      await new Promise(r => setTimeout(r, GAP_MS));
    }
  } finally { sending = false; }
}

// Ảnh tải thẳng lên Zalo (web chỉ chạy trong LAN, Zalo không tải được ảnh theo URL của web)
function photoForm(chatId, file, caption) {
  const ext = path.extname(file).toLowerCase();
  const type = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  const f = new FormData();
  f.append('chat_id', chatId);
  if (caption) f.append('caption', caption);
  f.append('photo', new Blob([fs.readFileSync(file)], { type }), path.basename(file));
  return f;
}

// ---------- Mã QR Zalo / WhatsApp của cửa hàng (cùng ảnh ở trang Nhận máy) ----------
const QR = {
  zalo: { label: 'Zalo', key: 'qr_zalo_url', def: '/uploads/zalo.jpeg' },
  whatsapp: { label: 'WhatsApp', key: 'qr_whatsapp_url', def: '/uploads/whatsaap.jpeg' },
};
function qrFile(k) {
  const url = String(settings.get(QR[k].key) || QR[k].def).split('?')[0];
  if (!url.startsWith('/uploads/')) return null;
  const p = path.join(UPLOAD_DIR, path.basename(url));
  return fs.existsSync(p) ? p : null;
}
// Tin hỏi mã QR → danh sách ['zalo', 'whatsapp']; không phải → null
function qrWanted(text) {
  const w = words(text);
  if (!w.length || w.length > 6 || !w.includes('qr')) return null;
  const wa = w.some(x => /^(whatsapp|whatsap|whatapp|whats|what|wa|wts|watsapp)$/.test(x));
  const za = w.some(x => /^(zalo|zl|za)$/.test(x));
  return wa && !za ? ['whatsapp'] : za && !wa ? ['zalo'] : ['zalo', 'whatsapp'];
}
function sendQr(chatId, kinds, replyTo) {
  const missing = [];
  for (const k of kinds) {
    const file = qrFile(k);
    if (!file) { missing.push(QR[k].label); continue; }
    enqueue(chatId, `Mã QR ${QR[k].label} của Chí Công Computer`, { kind: 'reply', replyTo, photo: file });
  }
  if (missing.length) enqueue(chatId, `Chưa có ảnh mã QR ${missing.join(', ')} — quản lý đặt ở Hệ thống → Cài đặt.`, { kind: 'reply', replyTo });
}

function absLink(link) {
  if (!link) return '';
  return /^https?:\/\//.test(link) ? link : PUBLIC_URL + (link.startsWith('/') ? '' : '/') + link;
}

// Lời nhắn gửi nhóm đối tác (khách đọc — không kèm link nội bộ, không tên nhân viên)
function partnerText(kind, t) {
  const shop = settings.get('company_name') || 'Chí Công Computer';
  const dev = `${t.device_model} (phiếu ${t.ticket_code})`;
  if (kind === 'task_processing') return `🔧 ${shop} đã bắt đầu sửa ${dev}.`;
  if (kind === 'task_done') return `✅ ${shop} đã sửa xong ${dev}${t.final_price ? ` — chi phí ${fmt.money(t.final_price)}` : ''}. Mời anh/chị qua nhận máy.`;
  if (kind === 'task_unrepairable') return `⚠️ ${dev} không sửa được${t.fail_reason ? ': ' + t.fail_reason : ''}. Mời anh/chị qua nhận lại máy.`;
  return null;
}

// Tin nội bộ (quản lý / nhân viên): nội dung thông báo trong web + link mở trang
function internalText(message, link) { link = absLink(link); return `🔔 ${message}${link ? '\n' + link : ''}`; }

function onNotification(n, meta) {
  if (!ENABLED || !n) return;
  meta = meta || {};
  const kind = meta.kind || n.type;
  try {
    const text = internalText(n.message, n.link);
    for (const u of q.users.all()) {
      if (n.actor_name && n.actor_name === u.full_name) continue;
      const want = kind === 'task_assigned' ? u.id === meta.userId
        : u.role === 'manager' ? MANAGER_KINDS.has(kind)
        : kind === 'task_new';
      if (want) enqueue(u.zalo_chat_id, text, { kind: 'notify' });
    }
    if (PARTNER_KINDS.has(kind) && meta.taskId) {
      const t = q.task.get(meta.taskId);
      if (t && t.p_chat && t.p_on) enqueue(t.p_chat, partnerText(kind, t), { kind: 'partner' });
    }
  } catch (e) { fail('chọn người nhận', e); }
}

// ---------- Nhắc task quá hạn: mỗi ngày 1 lần lúc giờ đặt (mặc định 8:00), trừ Chủ nhật ----------
function overdueAt() { const v = settings.get('zalo_overdue_at'); return /^\d{2}:\d{2}$/.test(v || '') ? v : DEF_OVERDUE_AT; }
function setOverdueAt(at) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(at || ''))) throw httpErr('Giờ không hợp lệ');
  settings.set({ zalo_overdue_at: at });
  return status();
}
function vnNow() { const d = new Date(Date.now() + 7 * 3600e3); return { ymd: d.toISOString().slice(0, 10), hm: d.toISOString().slice(11, 16), dow: d.getUTCDay() }; }

function overdueText(name, rows) {
  const lines = rows.map(t => `• ${t.device_model} (${t.ticket_code}) — ${t.status === 'processing' ? 'đang sửa' : 'chưa làm'} ${String(Math.round(t.age * 10) / 10).replace('.', ',')} ngày`);
  return `⏰ ${name} có ${rows.length} task quá hạn:\n${lines.join('\n')}\n${absLink('/staff/tasks?view=overdue')}`;
}

function sendOverdue() {
  const ta = require('./taskAlerts');
  const list = db.prepare(`SELECT t.id, t.ticket_code, t.device_model, t.status, ${ta.AGE} AS age FROM tasks t
    WHERE t.assigned_to = ? AND ${ta.OVERDUE_WHERE} ORDER BY age DESC LIMIT 30`);
  let people = 0;
  for (const u of q.users.all()) {
    const rows = list.all(u.id);
    if (!rows.length) continue;
    enqueue(u.zalo_chat_id, overdueText(u.full_name, rows), { kind: 'overdue' });
    people++;
  }
  state.lastOverdue = { at: new Date().toISOString(), people };
  return people;
}

function scheduleOverdue() {
  setInterval(() => {
    const n = vnNow();
    // tới giờ (hoặc web vừa khởi động lại sau giờ đó, trước 21:00) và hôm nay chưa gửi; Chủ nhật nghỉ
    if (n.dow === 0 || n.hm < overdueAt() || n.hm >= '21:00' || settings.get('zalo_overdue_last') === n.ymd) return;
    settings.set({ zalo_overdue_last: n.ymd });
    try { log(`cảnh báo task quá hạn: gửi ${sendOverdue()} người`); } catch (e) { fail('cảnh báo quá hạn', e); }
  }, 20e3).unref();
}


// ---------- Đối tác hỏi tình trạng máy ----------
// Chat đã liên kết với 1 đối tác (nhóm hoặc nhắn riêng) nhắn VD "main b760 sao rồi" → tìm trong máy của
// đúng đối tác đó (không bao giờ lộ máy của khách khác), trả lời trạng thái bằng lời gửi khách.
//  - Nhắn riêng: luôn trả lời. Trong nhóm: chỉ trả lời khi tin khớp máy (theo từ có số / mã phiếu)
//    hoặc có từ hỏi ("tình trạng", "xong chưa", "bot"...), để không chen vào chuyện khác của nhóm.
//  - Giới hạn số tin trả lời mỗi giờ cho mỗi chat (gói bot giới hạn tin/tháng).
const STOP = new Set(('a anh chi em oi a. ah nhe nha nhi voi cho hoi xin cai con chiec bo may main cua ben minh shop ' +
  'sao roi chua xong the nao gi vay vay. duoc khong ko k di la thi va cho toi tui tao minh dang da den bao gio khi nao ' +
  'tinh trang thai check kiem tra xem giup dum ho bot nay do kia').split(/\s+/));
const ASK_RE = /tinh trang|trang thai|xong chua|sao roi|the nao|bao gio|khi nao|check|kiem tra|\bbot\b|may cua (minh|em|toi|tui|anh|chi)/;
const REPLY_PER_HOUR = 20;
const replyLog = new Map(); // chatId → [mốc thời gian trả lời]

const pq = {
  tasks: db.prepare(`SELECT id, ticket_code, device_model, specs, issue_desc, status, final_price, fail_reason, created_at, completed_at
    FROM tasks WHERE partner_id = ? AND (status <> 'completed' OR completed_at >= ?)
    ORDER BY CASE status WHEN 'done' THEN 0 WHEN 'unrepairable' THEN 1 WHEN 'processing' THEN 2 WHEN 'pending' THEN 3 ELSE 4 END, created_at DESC
    LIMIT 300`),
};

function words(text) { return (db.vn(text) || '').replace(/[^a-z0-9\-]+/g, ' ').split(/\s+/).filter(Boolean); }
const vnDate = iso => { const d = new Date(new Date(iso).getTime() + 7 * 3600e3); return `${d.getUTCDate()}/${d.getUTCMonth() + 1}`; };

function taskLine(t) {
  const dev = `${t.device_model} (${t.ticket_code}, nhận ${vnDate(t.created_at)})`;
  if (t.status === 'pending') return `⏳ ${dev}: đang chờ sửa.`;
  if (t.status === 'processing') return `🔧 ${dev}: đang sửa.`;
  if (t.status === 'done') return `✅ ${dev}: đã sửa xong${t.final_price ? ` — chi phí ${fmt.money(t.final_price)}` : ''}, mời qua nhận máy.`;
  if (t.status === 'unrepairable') return `⚠️ ${dev}: không sửa được${t.fail_reason ? ' (' + t.fail_reason + ')' : ''}, mời qua nhận lại máy.`;
  return `☑️ ${dev}: đã trả máy ngày ${vnDate(t.completed_at)}.`;
}

// Trả về lời trả lời, hoặc null nếu (trong nhóm) tin không phải câu hỏi về máy
function partnerAnswer(partner, text, isGroup) {
  const norm = (db.vn(text) || '').replace(/\s+/g, ' ');
  const asked = ASK_RE.test(norm);
  const terms = [...new Set(words(text).filter(w => !STOP.has(w) && (w.length >= 2 || /\d/.test(w))))];
  const strong = terms.filter(w => /\d/.test(w) || w.length >= 4); // từ có số (b760, 3060...) / mã phiếu / tên hãng
  const since = new Date(Date.now() - 60 * 86400e3).toISOString(); // máy đã trả: chỉ tính 60 ngày gần đây
  const all = pq.tasks.all(partner.id, since);
  let hits = [];
  if (terms.length) {
    const scored = all.map(t => {
      const hay = ' ' + words(`${t.device_model} ${t.specs || ''} ${t.issue_desc} ${t.ticket_code}`).join(' ') + ' ';
      const has = w => hay.includes(' ' + w) || (/\d/.test(w) && w.length >= 3 && hay.includes(w));
      return { t, n: terms.filter(has).length, strongHit: strong.some(has) };
    }).filter(x => x.n);
    const best = Math.max(0, ...scored.map(x => x.n));
    hits = scored.filter(x => x.n === best);
    if (isGroup && !asked && !hits.some(x => x.strongHit)) return null;
    hits = hits.map(x => x.t);
  } else if (isGroup && !asked) return null;

  const shop = settings.get('company_name') || 'Chí Công Computer';
  const active = all.filter(t => t.status !== 'completed');
  const list = (rows, max) => rows.slice(0, max).map(taskLine).join('\n') + (rows.length > max ? `\n… và ${rows.length - max} máy khác.` : '');
  if (hits.length) return `${shop} gửi ${partner.name} — tình trạng máy:\n${list(hits, 8)}`;
  if (!terms.length) return active.length ? `${shop} gửi ${partner.name} — các máy đang ở cửa hàng:\n${list(active, 10)}`
    : `${shop}: hiện không có máy nào của ${partner.name} đang ở cửa hàng.`;
  return `${shop}: không tìm thấy máy nào của ${partner.name} khớp "${text.slice(0, 60)}".` +
    (active.length ? `\nCác máy đang ở cửa hàng:\n${list(active, 10)}` : '') + '\nCần hỗ trợ thêm xin gọi cửa hàng.';
}

// ---------- Nhân viên / quản lý hỏi giá linh kiện ----------
// Tài khoản đã liên kết nhắn riêng VD "giá ram 8gb", "kho i3 7100", "báo giá main h510":
//  - Kho: hàng còn trong kho (gộp theo tên + tình trạng + giá) — số lượng, giá KT, giá lẻ
//  - Báo giá: bảng giá linh kiện (Build PC) — kho tiệm (giá lẻ, bảo hành, số đang có) + kho đối tác như Hà Duy
//    (giá nhập + giá lẻ; chỉ tài khoản nhân viên / quản lý đã liên kết mới hỏi được)
// Có chữ "kho"/"tồn" → chỉ tra kho; "báo giá"/"bg" → chỉ bảng báo giá; có tên kho đối tác (VD "hà duy") → chỉ kho đó; còn lại tra hết.
// Mọi từ khóa phải khớp (không dấu, bỏ - . /), VD "i3 7100" khớp "CPU I3-7100".
const PRICE_STOP = new Set(('gia bao nhieu bn bg con khong ko k hang kho ton trong cho hoi xem check tim ban co mot cai chiec may ' +
  'nhe nha a oi em anh chi de la the nao gi vay linh kien lk sp san pham giup voi di thi va').split(/\s+/));
const PRICE_MAX = 12;
const pr = {
  inv: db.prepare(`SELECT name, item_code, condition, tech_price, retail_price, COUNT(*) AS qty FROM inventory_items
    WHERE status = 'in_stock' GROUP BY name, condition, tech_price, retail_price ORDER BY name`),
  parts: db.prepare(`SELECT p.id, p.category, p.name, p.condition, p.price, p.cost_price, p.warranty_months, p.note_public, p.feed_id, f.name AS feed_name
    FROM pc_parts p LEFT JOIN price_feeds f ON f.id = p.feed_id WHERE p.hidden = 0 AND p.gone_at IS NULL ORDER BY p.feed_id IS NOT NULL, p.feed_id, p.category, p.sort, p.id`),
};

function priceAnswer(user, text) {
  const tm = require('./textMatch');
  let norm = tm.norm(text);
  // "giá ram hà duy" -> chỉ tra kho Hà Duy (bỏ tên kho khỏi từ khóa)
  let onlyFeed = null;
  for (const f of q.feeds.all()) { const fn = tm.norm(f.name); if (fn.trim() && norm.includes(fn)) { onlyFeed = f; norm = norm.replace(fn, ' '); break; } }
  const askQuote = Boolean(onlyFeed) || / bao gia | bg /.test(norm), onlyStock = !askQuote && / (kho|ton) /.test(norm);
  const terms = tm.terms(norm, PRICE_STOP);
  if (!terms.length) {
    return `Chào ${user.full_name}! Nhắn tên linh kiện để tra giá, VD:\n• giá ram 8gb\n• kho i3 7100 (chỉ hàng trong kho)\n• báo giá main h510 (bảng báo giá + kho đối tác)\n• vga 5060 hà duy (chỉ kho Hà Duy, có giá nhập)`;
  }
  const more = (n, link) => n > PRICE_MAX ? `\n… và ${n - PRICE_MAX} món khác — xem đủ: ${absLink(link)}` : '';
  const money = v => (v != null ? fmt.money(v) : '?');
  const head = `🔍 "${text.replace(/\s+/g, ' ').slice(0, 60)}"\n`;

  // 1) Kho chính (hàng có sẵn) — ưu tiên báo trước
  const inv = askQuote ? [] : pr.inv.all().filter(r => tm.hit(terms, tm.hay(`${r.name} ${r.item_code || ''} ${r.condition || ''}`)));
  const invText = inv.length
    ? `📦 Có sẵn trong kho (${inv.reduce((a, r) => a + r.qty, 0)} cái):\n` + inv.slice(0, PRICE_MAX).map(r =>
        `• ${r.name}${r.condition ? ` (${r.condition})` : ''} ×${r.qty} — Lẻ ${money(r.retail_price)} · KT ${money(r.tech_price)}`).join('\n')
      + more(inv.length, '/staff/inventory?q=' + encodeURIComponent(terms.join(' ')))
    : '';
  if (onlyStock) return head + (invText || '📦 Kho: không có hàng khớp.');

  // 2) Kho có hàng mà không hỏi "báo giá" -> chỉ báo kho, nhắc thêm số lựa chọn hàng đặt
  const parts = pr.parts.all().filter(r => (!onlyFeed || r.feed_id === onlyFeed.id) && tm.hit(terms, tm.hay(`${r.category} ${r.name} ${r.condition || ''}`)));
  if (inv.length && !askQuote) {
    return head + invText + (parts.length ? `\n\n💲 Còn ${parts.length} lựa chọn hàng đặt (báo giá / kho đối tác) — nhắn "bg ${terms.join(' ')}" để xem.` : '');
  }

  // 3) Kho không có (hoặc hỏi báo giá) -> bảng báo giá kho tiệm, rồi từng kho đối tác
  let stock = new Map();
  try { stock = require('./pcParts').stockInfo().byPart; } catch (e) { fail('đếm tồn kho báo giá', e); }
  const out = [];
  if (!askQuote) out.push('📦 Kho: không có hàng sẵn khớp — các lựa chọn hàng đặt:');
  const groups = new Map();
  for (const r of parts) { const k = r.feed_id || 0; if (!groups.has(k)) groups.set(k, { name: r.feed_name, rows: [] }); groups.get(k).rows.push(r); }
  for (const [k, g] of [...groups].sort((a, b) => a[0] - b[0])) {
    const list = g.rows.slice(0, PRICE_MAX).map(r => {
      const qn = (stock.get(r.id) || {}).qty || 0;
      const tail = `${r.warranty_months ? ` · BH ${r.warranty_months} tháng` : ''}${r.note_public ? ` · ${r.note_public}` : ''}${qn ? ` · kho có ${qn}` : ''}`;
      return `• [${r.category}] ${r.name}${r.condition && !k ? ` (${r.condition})` : ''} — `
        + (k ? `Nhập ${money(r.cost_price)} · Lẻ ${r.price != null ? fmt.money(r.price) : 'liên hệ'}` : `Lẻ ${r.price != null ? fmt.money(r.price) : 'liên hệ'}`) + tail;
    }).join('\n');
    out.push((k ? `🏬 Kho ${g.name} (${g.rows.length} món):\n` : `💲 Báo giá linh kiện PC (${g.rows.length} món):\n`) + list
      + more(g.rows.length, k ? `/staff/pc-parts?src=${k}&q=${encodeURIComponent(terms.join(' '))}` : '/staff/build'));
  }
  if (!groups.size) out.push(onlyFeed ? `🏬 Kho ${onlyFeed.name}: không có linh kiện khớp.` : '💲 Báo giá: không có linh kiện khớp.');
  return head + out.join('\n\n');
}

// Trả lời bằng AI (nếu bật trong Hệ thống → Nhân viên - Zalo); AI tắt / lỗi → câu trả lời theo luật (fallback)
function viaAi(chatId, fallback, aiCall, replyTo) {
  const plain = () => (typeof fallback === 'function' ? fallback() : fallback);
  const meta = { kind: 'reply', replyTo };
  let zai;
  try { zai = require('./zaloAi'); } catch (e) { fail('nạp AI', e); }
  if (!zai || !zai.isOn()) return enqueue(chatId, plain(), meta);
  state.aiBusy++;
  aiCall().then(out => {
    state.aiReplies++;
    if (out.used.length) log(`AI dùng: ${out.used.join(', ')}`);
    enqueue(chatId, out.text, { ...meta, ai: true });
  }).catch(e => {
    state.aiFailed++; fail('AI trả lời', e);
    noteIn(replyTo, `AI lỗi (${String(e.message || e).slice(0, 120)}) → trả lời kiểu cũ`);
    enqueue(chatId, plain(), meta);
  }).finally(() => { state.aiBusy--; });
}

function canReply(chatId, perHour = REPLY_PER_HOUR) {
  const now = Date.now(), arr = (replyLog.get(chatId) || []).filter(x => now - x < 3600e3);
  if (arr.length >= perHour) { replyLog.set(chatId, arr); return false; }
  arr.push(now); replyLog.set(chatId, arr);
  if (replyLog.size > 500) replyLog.delete(replyLog.keys().next().value);
  return true;
}

// ---------- Liên kết ----------
function target(kind, id) {
  const t = TARGET[kind];
  const row = t && t.get(id);
  if (!row) throw httpErr('Không tìm thấy', 404);
  return { ...t, row };
}

function createLinkCode(kind, id) {
  const { row } = target(kind, id);
  for (const [c, v] of codes) if ((v.kind === kind && v.id === row.id) || v.exp < Date.now()) codes.delete(c);
  let code;
  do { code = String(Math.floor(100000 + Math.random() * 900000)); } while (codes.has(code));
  const exp = Date.now() + CODE_TTL;
  codes.set(code, { kind, id: row.id, exp });
  return { code, expiresAt: new Date(exp).toISOString() };
}

function linkInfo(kind, id) {
  const { row } = target(kind, id);
  return { linked: !!row.zalo_chat_id, name: row.zalo_name || null, enabled: !!row.zalo_enabled };
}

function handleUpdate(up) {
  const m = up && up.message;
  if (!m || !m.chat || !m.chat.id) return;
  if (m.message_id) {
    if (seen.has(m.message_id)) return;
    seen.add(m.message_id);
    if (seen.size > 500) seen.delete(seen.values().next().value);
  }
  const chatId = String(m.chat.id);
  const isGroup = !!m.chat.chat_type && m.chat.chat_type !== 'PRIVATE';
  const sender = (m.from && m.from.display_name) || null;
  const chatName = isGroup ? (m.chat.display_name || m.chat.name || 'Nhóm Zalo') : sender;
  const text = String(m.text || '').trim();
  // Nhật ký: ai nhắn gì (tin không có chữ — ảnh, sticker... — ghi kèm loại tin)
  const inId = record({
    dir: 'in', kind: 'msg', chat_id: chatId, chat_name: chatLabel(chatId) || chatName, sender, is_group: isGroup,
    text: text || `(không có chữ${m.message_type ? ' — ' + String(m.message_type).slice(0, 40) : ''})`,
  });
  const reply = (msg, note) => { if (note) noteIn(inId, note); return enqueue(chatId, msg, { kind: 'reply', replyTo: inId }); };
  const match = text.match(/\b(\d{6})\b/);
  const c = match && codes.get(match[1]);
  if (c) {
    codes.delete(match[1]);
    if (c.exp < Date.now()) return reply('Mã liên kết đã hết hạn. Nhờ quản lý tạo mã mới trên web.');
    if (c.kind === 'user' && isGroup) return reply('Mã này dùng cho tài khoản nhân viên — hãy nhắn riêng cho bot, không nhắn trong nhóm. Nhờ quản lý tạo mã mới.');
    let row;
    try { row = target(c.kind, c.id).row; } catch { return reply('Không còn tồn tại trên web.'); }
    const t = TARGET[c.kind];
    db.transaction(() => { T.users.freeChat.run(chatId); T.partners.freeChat.run(chatId); T[t.table].link.run(chatId, chatName, row.id); })();
    log(`liên kết ${c.kind === 'user' ? 'tài khoản' : 'đối tác'} ${row.name} ↔ ${chatName || chatId}`);
    noteIn(inId, `Liên kết ${c.kind === 'user' ? 'tài khoản' : 'đối tác'} "${row.name}"`);
    return reply(c.kind === 'user'
      ? `✅ Đã liên kết Zalo với tài khoản "${row.name}". Từ giờ thông báo của web sẽ gửi về đây; muốn tra giá linh kiện, kho, máy đang sửa thì nhắn hỏi bot (VD: \"giá ram 8gb\", \"máy của anh Hùng xong chưa\"); nhắn \"qr zalo\" hoặc \"qr whatsapp\" để lấy mã QR cửa hàng.`
      : `✅ Đã liên kết với đối tác "${row.name}". Nhóm sẽ nhận thông báo khi máy của ${row.name} bắt đầu sửa và sửa xong; muốn hỏi tình trạng máy thì nhắn tên máy (VD: "main b760 sao rồi").`);
  }
  const partner = q.partnerByChat.get(chatId);
  if (partner) {
    if (!text) return noteIn(inId, 'Tin không có chữ — bot không trả lời');
    const ans = partnerAnswer(partner, text, isGroup); // null = tin trong nhóm không phải câu hỏi về máy → im lặng
    if (!ans) return noteIn(inId, 'Tin trong nhóm không phải câu hỏi về máy — bot không trả lời');
    if (!canReply(chatId)) return noteIn(inId, `Vượt giới hạn ${REPLY_PER_HOUR} tin trả lời/giờ — bot không trả lời`);
    log(`trả lời ${partner.name}: "${text.slice(0, 60)}"`);
    viaAi(chatId, ans, () => require('./zaloAi').partnerAiAnswer(partner, chatId, text), inId);
    return;
  }
  if (isGroup) return noteIn(inId, 'Nhóm chưa liên kết — bot không trả lời'); // chỉ phản hồi mã liên kết, không làm phiền
  const owner = q.userByChat.get(chatId);
  if (owner) {
    if (!owner.is_active) return reply('Tài khoản này đã bị khóa trên web.');
    if (!text) return noteIn(inId, 'Tin không có chữ — bot không trả lời');
    if (!canReply(chatId, 60)) return noteIn(inId, 'Vượt giới hạn 60 tin trả lời/giờ — bot không trả lời');
    const qr = qrWanted(text);
    if (qr) { noteIn(inId, `Gửi mã QR ${qr.map(k => QR[k].label).join(' + ')}`); return sendQr(chatId, qr, inId); }
    log(`${owner.full_name} hỏi: "${text.slice(0, 60)}"`);
    const u = { ...owner, role: q.userRole.get(owner.id).role };
    viaAi(chatId, () => priceAnswer(owner, text), () => require('./zaloAi').staffAnswer(u, chatId, text), inId);
    return;
  }
  reply(match ? 'Mã liên kết không đúng hoặc đã dùng. Nhờ quản lý tạo mã mới trên web.'
    : 'Chào bạn! Bot gửi thông báo tự động của cửa hàng. Để nhận thông báo, nhắn mã liên kết 6 số (quản lý lấy trên web) vào đây.',
  'Người lạ (chưa liên kết)');
}

// ---------- Vòng nhận tin ----------
async function pollLoop() {
  let backoff = 5000;
  for (;;) {
    try {
      const r = await call('getUpdates', { timeout: '30' }, 45000);
      state.polling = true; state.lastPollOk = new Date().toISOString(); backoff = 5000;
      for (const up of (Array.isArray(r) ? r : r ? [r] : [])) {
        try { handleUpdate(up); } catch (e) { fail('xử lý tin', e); }
      }
    } catch (e) {
      // 408 / hết giờ chờ = không có tin mới, hỏi lại ngay
      if (e.code === 408 || /timeout|hết thời gian/i.test(e.message)) { state.polling = true; state.lastPollOk = new Date().toISOString(); continue; }
      state.polling = false; fail('nhận tin', e);
      await new Promise(r => setTimeout(r, backoff));
      backoff = Math.min(backoff * 2, 5 * 60e3);
    }
  }
}

async function start() {
  if (!ENABLED) { if (TOKEN) log('tắt trên máy chủ thử'); return; }
  pruneLog();
  setInterval(pruneLog, 3600e3).unref();
  try {
    state.bot = await call('getMe');
    log(`bot sẵn sàng: ${botName() || '(không rõ tên)'} · nhắc task quá hạn lúc ${overdueAt()} (trừ CN)`);
  } catch (e) { fail('kiểm tra bot (getMe)', e); }
  pollLoop();
  scheduleOverdue();
}

function botName() {
  const b = state.bot || {};
  return b.display_name || b.account_name || null;
}

async function sendTest(kind, id) {
  if (!ENABLED) throw httpErr(TOKEN ? 'Bot đang tắt (máy chủ thử)' : 'Chưa cấu hình ZALO_BOT_TOKEN trong .env');
  const { row } = target(kind, id);
  if (!row.zalo_chat_id) throw httpErr('Chưa liên kết Zalo');
  const text = `🔔 Tin thử từ ${settings.get('company_name') || 'Chí Công Computer'} gửi tới "${row.name}" — nhận được là đã liên kết đúng.`;
  try { await call('sendMessage', { chat_id: row.zalo_chat_id, text }); } catch (e) {
    record({ dir: 'out', kind: 'test', chat_id: row.zalo_chat_id, text, ok: false, error: String(e.message || e).slice(0, 300) });
    throw e;
  }
  record({ dir: 'out', kind: 'test', chat_id: row.zalo_chat_id, text });
  state.sent++; state.lastSentAt = new Date().toISOString();
}

function aiStatus() {
  const aiSvc = require('./aiService');
  return { configured: aiSvc.isEnabled(), on: aiSvc.isEnabled() && settings.get('zalo_ai') !== '0' };
}
function setAi(on) { require('./zaloAi').setOn(!!on); return status(); }

function setEnabled(kind, id, on) { const t = target(kind, id); T[t.table].setEnabled.run(on ? 1 : 0, t.row.id); return linkInfo(kind, id); }
function unlink(kind, id) { const t = target(kind, id); T[t.table].unlink.run(t.row.id); return linkInfo(kind, id); }

function status() {
  return {
    configured: !!TOKEN, enabled: ENABLED, bot: botName(), polling: state.polling, lastPollOk: state.lastPollOk,
    lastError: state.lastError, lastErrorAt: state.lastErrorAt, sent: state.sent, failed: state.failed,
    lastSentAt: state.lastSentAt, queue: queue.length, overdueAt: overdueAt(), lastOverdue: state.lastOverdue,
    ai: aiStatus(), aiReplies: state.aiReplies, aiFailed: state.aiFailed,
  };
}

// Nhật ký cho trang Nhân viên - Zalo. type: 'all' | 'chat' (tin người nhắn + bot trả lời) | 'notify' (bot tự gửi)
// Tin trả lời không đứng riêng mà nằm trong .replies của tin nhận tương ứng.
function listLog({ type = 'all', q: search = '', before = 0, limit = 50 } = {}) {
  limit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const where = ["NOT (m.dir = 'out' AND m.reply_to IS NOT NULL)"], args = [];
  if (type === 'chat') where.push("m.dir = 'in'");
  else if (type === 'notify') where.push("m.dir = 'out'");
  if (Number(before) > 0) { where.push('m.id < ?'); args.push(Number(before)); }
  const s = (db.vn(String(search).trim()) || '').slice(0, 100);
  if (s) {
    const like = `%${s.replace(/[\\%_]/g, c => '\\' + c)}%`;
    where.push(`(vn(m.text) LIKE ? ESCAPE '\\' OR vn(coalesce(m.chat_name, '')) LIKE ? ESCAPE '\\' OR vn(coalesce(m.sender, '')) LIKE ? ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM zalo_messages r WHERE r.reply_to = m.id AND vn(r.text) LIKE ? ESCAPE '\\'))`);
    args.push(like, like, like, like);
  }
  const rows = db.prepare(`SELECT m.* FROM zalo_messages m WHERE ${where.join(' AND ')} ORDER BY m.id DESC LIMIT ?`).all(...args, limit + 1);
  const more = rows.length > limit;
  if (more) rows.pop();
  const ins = rows.filter(r => r.dir === 'in').map(r => r.id);
  const byParent = new Map();
  if (ins.length) {
    for (const r of db.prepare(`SELECT * FROM zalo_messages WHERE reply_to IN (${ins.map(() => '?').join(',')}) ORDER BY id`).all(...ins)) {
      if (!byParent.has(r.reply_to)) byParent.set(r.reply_to, []);
      byParent.get(r.reply_to).push(r);
    }
  }
  for (const r of rows) if (r.dir === 'in') r.replies = byParent.get(r.id) || [];
  return { items: rows, more };
}

module.exports = { listLog, start, onNotification, createLinkCode, linkInfo, sendTest, setEnabled, unlink, status, setOverdueAt, setAi, partnerAnswer, priceAnswer, sendOverdue };

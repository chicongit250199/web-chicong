'use strict';
// Báo giá đối tác trên Google Drive = 1 "kho" riêng trong Giá linh kiện.
// File: mỗi trang tính = 1 nhóm, cột tên ("Mã sản phẩm"/"Tên...") + cột giá ("Giá dealer"/"Giá..."); giá trong file là GIÁ NHẬP.
// Giá bán = giá nhập + mức cộng theo nhóm (price_feed_markups, chưa đặt -> default_markup), làm tròn LÊN bội số round_to.
// Tự kiểm tra định kỳ: tải file, so nội dung (file dùng IMPORTRANGE nên giờ sửa file không đổi khi đối tác đổi giá).
const crypto = require('crypto');
const XLSX = require('xlsx');
const db = require('../db');
const pc = require('./pcParts');
const inv = require('./inventory');
const settings = require('./settings');

const now = () => new Date().toISOString();
const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const hnorm = s => pc.vn(s).replace(/[^a-z0-9]/g, '');
const feedKey = (feedId, name) => `f${feedId}|${pc.vn(name)}`; // khớp theo tên (không theo nhóm) -> đổi cách xếp nhóm không tạo món trùng

// ---------- Nhóm trên web cho từng món ----------
const LABEL = { cpu: 'CPU', main: 'Main', ram: 'RAM', vga: 'VGA', storage: 'Ổ Cứng', psu: 'Nguồn', cooler: 'Tản nhiệt', case: 'Vỏ Case',
  monitor: 'Màn Hình', keyboard: 'Bàn Phím', mouse: 'Chuột', accessory: 'Phụ kiện' };
// Theo tên món (ưu tiên hơn tên trang tính): trang "Phone/Phím/Chuột" lẫn loa, ghế...; trang SSD có USB
function itemType(name) {
  const n = pc.vn(name);
  if (/^chuot\b/.test(n)) return 'mouse';
  if (/^(bo )?(ban phim|phim)\b/.test(n)) return 'keyboard';
  if (/^(fan|quat|keo)\b/.test(n)) return 'fan'; // fan case / keo tản: không phải tản CPU (Build PC chọn tản CPU chỉ 1 món)
  if (/^(usb|loa|ghe|tai nghe|tam lot|lot chuot|webcam|hub|cap|day|op|balo|tui)\b/.test(n)) return 'accessory';
  return null;
}
function resolveCategory(sheet, name, shopCats) {
  let t = itemType(name);
  if (!t) {
    t = pc.typeOf(sheet);
    if (t === 'mouse' || t === 'keyboard') t = 'accessory'; // trang phím/chuột mà món không phải phím/chuột
  }
  if (t === 'fan') return 'Fan / Keo';
  if (t === 'other') return clean(sheet) || 'Khác';
  if (t === 'accessory') return shopCats.find(c => pc.vn(c) === 'phu kien') || LABEL.accessory;
  return shopCats.find(c => pc.typeOf(c) === t) || LABEL[t];
}

// ---------- Đọc file ----------
const NAME_H = ['masanpham', 'tensanpham', 'sanpham', 'ten', 'tenhang', 'tenlk', 'tenlinhkien', 'model', 'mahang'];
function parseWorkbook(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const rows = [];
  const sheets = [];
  for (const sheet of wb.SheetNames) {
    const data = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: '', raw: true });
    let hi = -1, nc = -1, pcol = -1;
    for (let i = 0; i < Math.min(10, data.length) && hi < 0; i++) {
      const h = data[i].map(hnorm);
      const a = h.findIndex(x => NAME_H.includes(x));
      const b = h.findIndex(x => /^gia/.test(x));
      if (a >= 0 && b >= 0) { hi = i; nc = a; pcol = b; }
    }
    if (hi < 0) continue;
    let n = 0;
    for (let i = hi + 1; i < data.length; i++) {
      const name = clean(data[i][nc]);
      const cost = inv.parseMoney(data[i][pcol]);
      if (!name || !(cost > 0)) continue;
      rows.push({ sheet: clean(sheet), name, cost, line: i + 1 });
      n++;
    }
    if (n) sheets.push({ sheet: clean(sheet), count: n });
  }
  return { rows, sheets };
}

// ---------- Giá bán ----------
function markupsOf(feedId) {
  return new Map(db.prepare('SELECT category, amount FROM price_feed_markups WHERE feed_id = ?').all(feedId).map(r => [r.category, r.amount]));
}
function sellPrice(feed, markups, category, cost) {
  if (cost == null) return null;
  const add = markups.has(category) ? markups.get(category) : feed.default_markup;
  const step = feed.round_to > 0 ? feed.round_to : 1;
  return Math.ceil((cost + add) / step) * step;
}

const getFeed = id => db.prepare('SELECT * FROM price_feeds WHERE id = ?').get(id);
const shopCategories = () => db.prepare('SELECT category, MIN(sort) s FROM pc_parts WHERE feed_id IS NULL GROUP BY category ORDER BY s').all().map(r => r.category);

// Áp dữ liệu file vào pc_parts (trong 1 transaction) -> tóm tắt thay đổi
function apply(feed, rows) {
  const shopCats = shopCategories();
  const markups = markupsOf(feed.id);
  const existing = new Map(db.prepare('SELECT * FROM pc_parts WHERE feed_id = ?').all(feed.id).map(p => [p.match_key, p]));
  const sortBase = 1e6 + feed.id * 1e5;
  const ins = db.prepare(`INSERT INTO pc_parts (category, name, condition, price, cost_price, warranty_months, sort, match_key, feed_id)
      VALUES (@category, @name, @condition, @price, @cost, @warranty, @sort, @key, @feed)`);
  const upd = db.prepare(`UPDATE pc_parts SET category = @category, name = @name, cost_price = @cost, price = @price, sort = @sort, gone_at = NULL,
      feed_cost_prev = @prev, feed_changed_at = @changed_at, updated_at = CASE WHEN @dirty THEN @now ELSE updated_at END WHERE id = @id`);
  const log = db.prepare('INSERT INTO pc_part_price_log (part_id, cost_from, cost_to, price_from, price_to) VALUES (?, ?, ?, ?, ?)');
  const gone = db.prepare('UPDATE pc_parts SET gone_at = ? WHERE id = ?');
  const sum = { added: 0, up: 0, down: 0, gone: 0, back: 0, total: 0 };
  const seen = new Set();
  const t = now();
  db.transaction(() => {
    rows.forEach((r, i) => {
      const key = feedKey(feed.id, r.name);
      if (seen.has(key)) return; // trùng tên trong file -> lấy dòng đầu
      seen.add(key);
      sum.total++;
      const category = resolveCategory(r.sheet, r.name, shopCats);
      const auto = sellPrice(feed, markups, category, r.cost);
      const cur = existing.get(key);
      if (!cur) {
        ins.run({ category, name: r.name, condition: feed.default_condition || null, price: auto, cost: r.cost, warranty: feed.default_warranty, sort: sortBase + i, key, feed: feed.id });
        sum.added++;
        return;
      }
      const price = cur.price_manual ? cur.price : auto;
      const costChanged = cur.cost_price !== r.cost;
      if (costChanged) { log.run(cur.id, cur.cost_price, r.cost, cur.price, price); if (cur.cost_price != null) sum[r.cost > cur.cost_price ? 'up' : 'down']++; }
      if (cur.gone_at) sum.back++;
      upd.run({
        id: cur.id, category, name: r.name, cost: r.cost, price, sort: sortBase + i,
        prev: costChanged ? cur.cost_price : cur.feed_cost_prev, changed_at: costChanged ? t : cur.feed_changed_at,
        dirty: costChanged || price !== cur.price || cur.gone_at ? 1 : 0, now: t,
      });
    });
    for (const [key, p] of existing) if (!seen.has(key) && !p.gone_at) { gone.run(t, p.id); sum.gone++; }
  })();
  return sum;
}

function summaryText(s) {
  const parts = [];
  if (s.added) parts.push(`${s.added} món mới`);
  if (s.up) parts.push(`${s.up} món tăng giá`);
  if (s.down) parts.push(`${s.down} món giảm giá`);
  if (s.back) parts.push(`${s.back} món có hàng lại`);
  if (s.gone) parts.push(`${s.gone} món hết hàng`);
  return parts.join(', ');
}

// ---------- Đồng bộ ----------
const running = new Set();
async function sync(feedId, { force = false } = {}) {
  const feed = getFeed(feedId);
  if (!feed) throw Object.assign(new Error('Không tìm thấy nguồn báo giá'), { status: 404, expose: true });
  if (running.has(feed.id)) return { busy: true };
  running.add(feed.id);
  try {
    const f = await require('./driveService').fetchSpreadsheet(feed.file_id);
    const { rows, sheets } = parseWorkbook(f.buffer);
    if (!rows.length) throw new Error('File không có dòng nào có tên + giá (cần cột "Mã sản phẩm"/"Tên..." và cột "Giá...")');
    const hash = crypto.createHash('sha1').update(JSON.stringify(rows.map(r => [r.sheet, r.name, r.cost]))).digest('hex');
    const t = now();
    if (hash === feed.content_hash && !force) {
      db.prepare('UPDATE price_feeds SET last_check_at = ?, last_error = NULL, file_name = ? WHERE id = ?').run(t, f.name, feed.id);
      return { changed: false, total: feed.item_count, sheets };
    }
    const s = apply(feed, rows);
    const text = summaryText(s);
    db.prepare(`UPDATE price_feeds SET content_hash = ?, item_count = ?, last_check_at = ?, last_error = NULL, file_name = ?,
        last_change_at = CASE WHEN ? THEN ? ELSE last_change_at END, last_summary = CASE WHEN ? THEN ? ELSE last_summary END WHERE id = ?`)
      .run(hash, s.total, t, f.name, text ? 1 : 0, t, text ? 1 : 0, text, feed.id);
    if (text && feed.content_hash) { // lần đọc đầu không báo
      try { require('./events').notify('price_feed', `Báo giá ${feed.name}: ${text}`, `/manager/pc-parts?src=${feed.id}&sort=changed`, null, 'manager'); } catch (e) { console.error('[priceFeed]', e.message); }
    }
    return { changed: true, ...s, text, sheets };
  } catch (e) {
    db.prepare('UPDATE price_feeds SET last_check_at = ?, last_error = ? WHERE id = ?').run(now(), String(e.message || e).slice(0, 500), feed.id);
    throw e;
  } finally {
    running.delete(feed.id);
  }
}

// Tính lại giá bán theo mức cộng (sau khi đổi mức cộng / làm tròn); bỏ qua món sửa giá tay
function reprice(feedId) {
  const feed = getFeed(feedId);
  if (!feed) return 0;
  const markups = markupsOf(feed.id);
  const upd = db.prepare(`UPDATE pc_parts SET price = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`);
  let n = 0;
  db.transaction(() => {
    for (const p of db.prepare('SELECT id, category, cost_price, price FROM pc_parts WHERE feed_id = ? AND price_manual = 0').all(feed.id)) {
      const price = sellPrice(feed, markups, p.category, p.cost_price);
      if (price !== p.price) { upd.run(price, p.id); n++; }
    }
  })();
  return n;
}
function autoPriceOf(part) {
  const feed = part.feed_id && getFeed(part.feed_id);
  return feed ? sellPrice(feed, markupsOf(feed.id), part.category, part.cost_price) : null;
}

function list() {
  return db.prepare(`SELECT f.*, p.name AS partner_name,
      (SELECT COUNT(*) FROM pc_parts WHERE feed_id = f.id AND gone_at IS NULL) AS active_count,
      (SELECT COUNT(*) FROM pc_parts WHERE feed_id = f.id AND gone_at IS NOT NULL) AS gone_count
    FROM price_feeds f LEFT JOIN partners p ON p.id = f.partner_id ORDER BY f.id`).all().map(f => ({ ...f, running: running.has(f.id) }));
}

// Link / ID file Google Drive -> ID
function parseFileId(s) {
  const v = String(s || '').trim();
  const m = v.match(/\/d\/([A-Za-z0-9_-]{20,})/) || v.match(/[?&]id=([A-Za-z0-9_-]{20,})/) || v.match(/^([A-Za-z0-9_-]{20,})$/);
  return m ? m[1] : null;
}

// ---------- Tự kiểm tra định kỳ ----------
let timer = null;
function minutes() { const m = Number(settings.get('price_feed_minutes')); return Number.isFinite(m) && m >= 5 ? m : 30; }
async function runAll() {
  for (const f of db.prepare('SELECT id, name FROM price_feeds WHERE enabled = 1').all()) {
    try { await sync(f.id); } catch (e) { console.error(`[priceFeed] ${f.name}: ${e.message}`); }
  }
}
function schedule() {
  if (process.env.BACKUP_DISABLED === 'true') return; // server thử: không tự đọc Drive
  const loop = (delay) => {
    timer = setTimeout(() => runAll().finally(() => loop(minutes() * 60e3)), delay);
    timer.unref();
  };
  loop(90e3);
}

module.exports = { parseWorkbook, resolveCategory, sellPrice, sync, reprice, autoPriceOf, list, getFeed, markupsOf, parseFileId, schedule, minutes, feedKey, LABEL };

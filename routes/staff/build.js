'use strict';
// Build PC: chọn linh kiện từ báo giá (liên kết kho), lưu cấu hình, in phiếu, chốt bán; nhập kho cho món "Hàng đặt"
const express = require('express');
const db = require('../../db');
const v = require('../../services/validate');
const fmt = require('../../services/format');
const inv = require('../../services/inventory');
const pc = require('../../services/pcParts');
const settings = require('../../services/settings');
const { notify } = require('../../services/events');

const publisher = require('../../services/pcBuildPublish');
const orders = require('../../services/stockOrders');
const router = express.Router();
const nav = (req, res, next) => { res.locals.nav = 'build'; next(); };
const parseJson = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };

// Dữ liệu cho trình build: linh kiện đang bán (kho tiệm + kho đối tác còn hàng) + tồn kho + thông số.
// withCost: chỉ quản lý mới nhận giá nhập của đối tác. alts: id món cùng model ở kho khác (để gợi ý)
function partsData(withCost = false) {
  const { byPart } = pc.stockInfo();
  const feedName = new Map(db.prepare('SELECT id, name FROM price_feeds').all().map(f => [f.id, f.name]));
  const parts = db.prepare(`SELECT id, category, name, condition, price, warranty_months, note_public, specs, summary, feed_id, cost_price FROM pc_parts
      WHERE hidden = 0 AND gone_at IS NULL ORDER BY sort, id`).all()
    .map(p => {
      const o = { ...p, specs: parseJson(p.specs, {}), type: pc.typeOf(p.category), stock: byPart.get(p.id)?.qty || 0, src: p.feed_id ? feedName.get(p.feed_id) || 'Đối tác' : null };
      if (!withCost || !p.feed_id) delete o.cost_price;
      return o;
    });
  // cùng model ở kho khác: cùng loại, chung mã model, phần lớn tên giống nhau (bỏ từ quá phổ biến như "mainboard", "nvme"),
  // dung lượng / công suất (16GB, 650W...) phải trùng
  const words = parts.map(p => pc.vn(p.name).replace(/(\w)\s*-\s*(\w)/g, '$1$2').split(/[^a-z0-9]+/).filter(Boolean));
  const df = new Map();
  words.forEach(ws => new Set(ws).forEach(w => df.set(w, (df.get(w) || 0) + 1)));
  const common = Math.max(8, parts.length * 0.06);
  const info = parts.map((p, i) => ({
    model: pc.modelTokens(p.name),
    words: new Set(words[i].filter(w => df.get(w) <= common)),
    size: words[i].filter(w => /^\d+(gb|tb|g|t|w)$/.test(w)).sort().join(','),
  }));
  parts.forEach((p, i) => {
    const a = info[i];
    const alts = [];
    if (a.model.size) {
      parts.forEach((q, j) => {
        const b = info[j];
        if (i === j || q.feed_id === p.feed_id || q.type !== p.type || !b.model.size) return;
        if (a.size && b.size && a.size !== b.size) return;
        if (![...a.model].some(t => b.model.has(t))) return;
        let inter = 0; a.words.forEach(w => { if (b.words.has(w)) inter++; });
        const union = a.words.size + b.words.size - inter;
        if (union && inter / union >= 0.5) alts.push(q.id);
      });
    }
    p.alts = alts.slice(0, 4);
  });
  return parts;
}
function categoriesOrdered(parts) {
  const seen = new Map();
  parts.forEach((p, i) => { if (!seen.has(p.category)) seen.set(p.category, { category: p.category, type: p.type, first: i }); });
  return [...seen.values()].sort((a, b) => pc.TYPE_ORDER.indexOf(a.type) - pc.TYPE_ORDER.indexOf(b.type) || a.first - b.first).map(c => ({ category: c.category, type: c.type }));
}

// ---------- Danh sách cấu hình ----------
router.get('/build', nav, (req, res) => {
  const q = String(req.query.q || '').trim();
  const where = q ? `WHERE is_template = 0 AND (code LIKE @s OR vn(name) LIKE @v OR vn(customer_name) LIKE @v OR customer_phone LIKE @s)` : 'WHERE is_template = 0';
  const builds = db.prepare(`SELECT * FROM pc_builds ${where} ORDER BY updated_at DESC LIMIT 100`).all({ s: `%${q}%`, v: `%${db.vn(q)}%` });
  const templates = db.prepare('SELECT * FROM pc_builds WHERE is_template = 1 ORDER BY total').all();
  const partCount = db.prepare('SELECT COUNT(*) n FROM pc_parts WHERE hidden = 0 AND gone_at IS NULL').get().n;
  res.render('staff/build_list', { title: 'Build PC', builds, templates, q, partCount, parseJson, published: publisher.publishedMap() });
});

// ---------- Trình build ----------
function renderBuilder(res, build) {
  const parts = partsData(res.locals.user && res.locals.user.role === 'manager');
  // hàng đã giữ cho cấu hình khác không tính là có sẵn
  const held = orders.reservedCountByPart(build.id);
  if (held.size) parts.forEach(p => { if (held.has(p.id)) p.stock = Math.max(0, p.stock - held.get(p.id)); });
  const sources = [...new Set(parts.map(p => p.src).filter(Boolean))];
  const templates = db.prepare('SELECT id, code, name, total, items FROM pc_builds WHERE is_template = 1 ORDER BY total').all()
    .map(t => ({ id: t.id, name: t.name || t.code, total: t.total, items: parseJson(t.items, []) }));
  res.render('staff/build', {
    title: build.id ? `Cấu hình ${build.code}` : 'Build PC mới', build,
    payload: { parts, cats: categoriesOrdered(parts), typeOrder: pc.TYPE_ORDER, types: pc.TYPES_SRC, templates, build, sources, orders: orders.statusOfBuild(build.id), deposits: depositsOf(build.id) },
    scripts: ['/js/pc-parts.js', '/js/build.js'],
  });
}

// ---------- Tiền cọc (nhận trước khi chốt bán; chưa tính doanh thu đến lúc chốt bán) ----------
const depositsOf = id => (id ? db.prepare('SELECT * FROM pc_build_deposits WHERE build_id = ? ORDER BY id').all(id) : []);
const syncDeposit = id => db.prepare('UPDATE pc_builds SET deposit = (SELECT COALESCE(SUM(amount),0) FROM pc_build_deposits WHERE build_id = ?) WHERE id = ?').run(id, id);

router.get('/build/new', nav, (req, res) => {
  const from = req.query.from ? db.prepare('SELECT * FROM pc_builds WHERE id = ?').get(req.query.from) : null;
  renderBuilder(res, {
    id: null, code: null, name: from && from.is_template ? from.name : '', customer_name: '', customer_phone: '', customer_addr: '', note: '',
    items: from ? parseJson(from.items, []) : [], discount: from ? from.discount : 0, deposit: 0, is_template: 0, refreshPrices: Boolean(from),
  });
});

router.get('/build/:id', nav, (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return next();
  const b = db.prepare('SELECT * FROM pc_builds WHERE id = ?').get(req.params.id);
  if (!b) return next();
  renderBuilder(res, { ...b, items: parseJson(b.items, []) });
});

const lineSchema = v.z.object({
  part_id: v.z.preprocess(x => (x === '' || x == null ? null : Number(x)), v.z.number().int().positive().nullable()),
  category: v.text(60),
  name: v.reqText('Dòng thiếu tên', 300),
  condition: v.text(40),
  price: v.money.transform(x => x ?? 0),
  qty: v.z.coerce.number().int().min(1, 'Số lượng tối thiểu 1').max(99),
  warranty_months: v.intOpt,
  note: v.text(300),
});
const buildSchema = v.z.object({
  id: v.z.preprocess(x => (x === '' || x == null ? null : Number(x)), v.z.number().int().positive().nullable()),
  name: v.text(120),
  customer_name: v.text(120),
  customer_phone: v.phone(false),
  customer_addr: v.text(300),
  note: v.text(1000),
  items: v.z.array(lineSchema).min(1, 'Cấu hình chưa có linh kiện nào').max(60),
  discount: v.money.transform(x => x ?? 0),
  is_template: v.z.preprocess(x => (x === true || x === 1 || x === '1' ? 1 : 0), v.z.number()),
});

function nextCode() {
  const d = new Date(Date.now() + 7 * 3600e3).toISOString();
  const prefix = `PC-${d.slice(2, 4)}${d.slice(5, 7)}${d.slice(8, 10)}-`;
  const last = db.prepare('SELECT code FROM pc_builds WHERE code LIKE ? ORDER BY code DESC LIMIT 1').get(prefix + '%');
  return prefix + String((last ? Number(last.code.slice(prefix.length)) : 0) + 1).padStart(2, '0');
}

router.post('/api/build', (req, res) => {
  const { data, error } = v.parse(buildSchema, req.body);
  if (error) return res.status(422).json({ error });
  data.items = pc.sortLines(data.items);
  const subtotal = data.items.reduce((s, l) => s + l.price * l.qty, 0);
  if (data.discount > subtotal) return res.status(422).json({ error: 'Giảm giá lớn hơn tổng tiền' });
  const row = { ...data, items: JSON.stringify(data.items), total: subtotal - data.discount, staff_name: req.user.full_name };
  if (data.is_template && !row.name) return res.status(422).json({ error: 'Đặt tên cho cấu hình mẫu (VD: Gaming 15 triệu)' });
  let id = data.id;
  if (id) {
    const cur = db.prepare('SELECT id, sold_at, deposit FROM pc_builds WHERE id = ?').get(id);
    if (!cur) return res.status(404).json({ error: 'Cấu hình không còn' });
    if (cur.deposit && data.is_template) return res.status(422).json({ error: 'Cấu hình đã nhận cọc của khách, không chuyển thành cấu hình mẫu được' });
    if (cur.deposit > row.total) return res.status(422).json({ error: `Tổng cộng (${fmt.money(row.total)}) thấp hơn tiền khách đã cọc (${fmt.money(cur.deposit)}) — hủy bớt cọc trước` });
    db.prepare(`UPDATE pc_builds SET name=@name, customer_name=@customer_name, customer_phone=@customer_phone, customer_addr=@customer_addr, note=@note,
        items=@items, discount=@discount, total=@total, is_template=@is_template, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=@id`).run(row);
  } else {
    row.code = nextCode();
    id = db.prepare(`INSERT INTO pc_builds (code, name, customer_name, customer_phone, customer_addr, note, items, discount, total, is_template, staff_name)
        VALUES (@code, @name, @customer_name, @customer_phone, @customer_addr, @note, @items, @discount, @total, @is_template, @staff_name)`).run(row).lastInsertRowid;
  }
  const b = db.prepare('SELECT id, code FROM pc_builds WHERE id = ?').get(id);
  publisher.refresh(b.id); // mẫu đang trên trang chủ -> cập nhật tên / giá / cấu hình (bỏ mẫu -> gỡ)
  res.json({ ok: true, id: b.id, code: b.code, message: `Đã lưu ${data.is_template ? 'cấu hình mẫu' : 'cấu hình'} ${b.code}` });
});

// Nhận cọc: cấu hình đã lưu, chưa bán, có tên / SĐT khách; tổng cọc không vượt tổng cộng
const depositSchema = v.z.object({
  amount: v.money.refine(x => x > 0, 'Nhập số tiền cọc'),
  payment_method: v.oneOf(['cash', 'transfer'], 'Chọn hình thức nhận cọc'),
  note: v.text(300),
});
router.post('/api/build/:id/deposit', (req, res) => {
  const b = db.prepare('SELECT * FROM pc_builds WHERE id = ?').get(req.params.id);
  if (!b) return res.status(404).json({ error: 'Cấu hình không còn' });
  if (b.is_template) return res.status(422).json({ error: 'Cấu hình mẫu không nhận cọc' });
  if (b.sold_at) return res.status(422).json({ error: 'Cấu hình đã chốt bán' });
  if (!String(b.customer_name || '').trim() && !String(b.customer_phone || '').trim()) return res.status(422).json({ error: 'Nhập tên hoặc SĐT khách (rồi Lưu) trước khi nhận cọc' });
  const { data, error } = v.parse(depositSchema, req.body);
  if (error) return res.status(422).json({ error });
  if (b.deposit + data.amount > b.total) return res.status(422).json({ error: `Tổng tiền cọc vượt tổng cộng cấu hình — còn nhận được tối đa ${fmt.money(b.total - b.deposit)}` });
  db.transaction(() => {
    db.prepare('INSERT INTO pc_build_deposits (build_id, amount, payment_method, note, staff_name) VALUES (?, ?, ?, ?, ?)')
      .run(b.id, data.amount, data.payment_method, data.note, req.user.full_name);
    syncDeposit(b.id);
  })();
  notify('sale', `${req.user.full_name} nhận cọc ${fmt.money(data.amount)} (${fmt.payment(data.payment_method)}) cấu hình ${b.code} — ${b.customer_name || b.customer_phone}`,
    `/staff/build/${b.id}`, req.user.full_name);
  res.json({ ok: true, deposits: depositsOf(b.id), message: `Đã nhận cọc ${fmt.money(data.amount)}` });
});
// Hủy 1 lần cọc (ghi nhầm / trả lại khách): quản lý, hoặc người nhận trong ngày
router.post('/api/build/:id/deposit/:did/delete', (req, res) => {
  const d = db.prepare('SELECT d.*, b.code, b.sold_at FROM pc_build_deposits d JOIN pc_builds b ON b.id = d.build_id WHERE d.id = ? AND d.build_id = ?').get(req.params.did, req.params.id);
  if (!d) return res.status(404).json({ error: 'Không tìm thấy lần cọc' });
  if (d.sold_at) return res.status(422).json({ error: 'Cấu hình đã chốt bán, tiền cọc đã trừ vào đơn' });
  const sameDay = fmt.todayYmd(new Date(d.created_at)) === fmt.todayYmd();
  if (req.user.role !== 'manager' && !(d.staff_name === req.user.full_name && sameDay)) return res.status(403).json({ error: 'Chỉ quản lý (hoặc người nhận, trong ngày) được hủy cọc' });
  db.transaction(() => { db.prepare('DELETE FROM pc_build_deposits WHERE id = ?').run(d.id); syncDeposit(d.build_id); })();
  notify('sale', `${req.user.full_name} hủy cọc ${fmt.money(d.amount)} của cấu hình ${d.code}`, `/staff/build/${d.build_id}`, req.user.full_name, 'manager');
  res.json({ ok: true, deposits: depositsOf(d.build_id), message: `Đã hủy cọc ${fmt.money(d.amount)}` });
});

// Nút "Nhập hàng": món chưa đủ trong kho -> dòng chờ nhập (Quản lý kho → Chờ nhập), báo quản lý
router.post('/api/build/:id/order', (req, res) => {
  try {
    const { build, created } = orders.createForBuild(Number(req.params.id), req.user.full_name, v.parse(v.z.object({ note: v.text(300) }), req.body).data?.note);
    if (created.length) {
      notify('inventory', `${req.user.full_name} yêu cầu nhập hàng cho cấu hình ${build.code}${build.name ? ' — ' + build.name : ''}: ${created.map(c => `${c.qty} × ${c.name}`).join('; ')}`,
        '/staff/inventory/orders', req.user.full_name, 'manager', { kind: 'stock_request' });
    }
    res.json({ ok: true, created, orders: orders.statusOfBuild(build.id),
      message: created.length ? `Đã tạo ${created.length} dòng chờ nhập — hàng về sẽ tự gắn serial vào cấu hình này.` : 'Các món thiếu đều đã có dòng chờ nhập.' });
  } catch (e) { res.status(e.status || 400).json({ error: e.message }); }
});

// Quản lý: đưa cấu hình mẫu lên / gỡ khỏi danh mục PC trang chủ
router.post('/build/:id/publish', (req, res) => {
  if (req.user.role !== 'manager') { req.flash('error', 'Chỉ quản lý được đưa cấu hình lên trang chủ.'); return res.redirect('/staff/build'); }
  try {
    const p = publisher.publish(Number(req.params.id), req.user.id);
    req.flash('success', `Đã đưa "${p.name_vi}" lên danh mục PC trang chủ. Thêm ảnh ở Quản lý sản phẩm cho đẹp.`);
  } catch (e) { req.flash('error', e.message); }
  res.redirect('/staff/build');
});
router.post('/build/:id/unpublish', (req, res) => {
  if (req.user.role !== 'manager') { req.flash('error', 'Chỉ quản lý được gỡ.'); return res.redirect('/staff/build'); }
  const p = publisher.unpublish(Number(req.params.id));
  req.flash('success', p ? `Đã gỡ "${p.name_vi}" khỏi trang chủ.` : 'Cấu hình này chưa có trên trang chủ.');
  res.redirect('/staff/build');
});

router.post('/build/:id/delete', (req, res) => {
  const b = db.prepare('SELECT * FROM pc_builds WHERE id = ?').get(req.params.id);
  if (b && b.deposit && !b.sold_at) { req.flash('error', `Cấu hình ${b.code} đang giữ tiền cọc ${fmt.money(b.deposit)} — hủy cọc trước khi xóa.`); return res.redirect('/staff/build/' + b.id); }
  if (b) { publisher.unpublish(b.id); db.prepare('DELETE FROM pc_builds WHERE id = ?').run(b.id); }
  req.flash('success', b ? `Đã xóa cấu hình ${b.code}${b.name ? ' — ' + b.name : ''}.` : 'Cấu hình không còn.');
  res.redirect('/staff/build');
});

// ---------- In phiếu (báo giá / thanh toán - bảo hành), tiếng Việt / Anh ----------
const COND_EN = { new: 'New', '2nd': 'Used', 'like new': 'Like New', 'tray new': 'Tray New' };
router.get('/build/:id/print', (req, res, next) => {
  const b = db.prepare('SELECT * FROM pc_builds WHERE id = ?').get(req.params.id);
  if (!b) return next();
  const en = req.query.lang === 'en';
  const doc = ['receipt', 'deposit'].includes(req.query.doc) ? req.query.doc : 'quote';
  const deposits = depositsOf(b.id);
  const items = pc.sortLines(parseJson(b.items, [])).map(l => ({
    ...l,
    label: `${l.name}${l.condition ? ` (${en ? COND_EN[String(l.condition).toLowerCase()] || l.condition : l.condition})` : ''}`,
    amount: l.price * l.qty,
  }));
  const subtotal = items.reduce((s, l) => s + l.amount, 0);
  const now = new Date(Date.now() + 7 * 3600e3);
  const dateText = en
    ? `Da Nang, ${now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}`
    : `Đà Nẵng, Ngày ${now.getUTCDate()} Tháng ${now.getUTCMonth() + 1} Năm ${now.getUTCFullYear()}`;
  const DEF = require('../manager/pcParts');
  res.render('staff/build_print', {
    b, items, subtotal, en, doc, dateText, deposits,
    words: en ? pc.enWords(b.total) : pc.vnWords(b.total),
    depositWords: en ? pc.enWords(b.deposit) : pc.vnWords(b.deposit),
    remainingWords: en ? pc.enWords(Math.max(0, b.total - b.deposit)) : pc.vnWords(Math.max(0, b.total - b.deposit)),
    printNote: en ? settings.get('pc_print_note_en') || DEF.DEFAULT_NOTE_EN : settings.get('pc_print_note_vi') || DEF.DEFAULT_NOTE_VI,
    staffName: b.staff_name || req.user.full_name,
  });
});

// ---------- Nhập kho cho món "Hàng đặt" (hàng đã về) ----------
const receiveSchema = v.z.object({
  serials: v.text(20000),
  quantity: v.z.preprocess(x => (x === '' || x == null ? 1 : Number(x)), v.z.number().int().min(1, 'Số lượng tối thiểu 1').max(500, 'Tối đa 500 / lần')),
  supplier: v.text(200),
  tech_price: v.money,
  import_date: v.date,
});
router.post('/pc-parts/:id/receive', (req, res) => {
  const part = db.prepare('SELECT * FROM pc_parts WHERE id = ?').get(req.params.id);
  if (!part) return res.status(404).json({ error: 'Linh kiện không còn trong báo giá' });
  const { data, error } = v.parse(receiveSchema, req.body);
  if (error) return res.status(422).json({ error });
  const serials = [...new Set(String(data.serials || '').split(/[\r\n,;]+/).map(s => s.trim()).filter(Boolean))];
  const dup = inv.existingSerials(serials);
  if (dup.length) return res.status(409).json({ error: `Serial đã có trong kho: ${dup.map(d => d.serial).join(', ')}` });
  const count = serials.length || data.quantity;
  // Tên trong kho = tên báo giá (giữ nguyên để tự ghép); mã hàng: dùng lại mã của món kho đã ghép nếu có
  const existing = pc.stockUnits(part.id)[0];
  const itemCode = existing?.item_code || inv.makeItemCode(part.name);
  const ins = db.prepare(`INSERT INTO inventory_items (item_code, name, serial, import_date, condition, supplier, tech_price, retail_price, warranty_out_months, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_stock')`);
  const newIds = [];
  db.transaction(() => {
    for (let i = 0; i < count; i++) {
      newIds.push(ins.run(itemCode, part.name, serials[i] || null, data.import_date || fmt.todayYmd(), inv.normCondition(part.condition) || null, data.supplier, data.tech_price, part.price, part.warranty_months).lastInsertRowid);
    }
    pc.link(part.name, part.id);
  })();
  const got = orders.fulfill(newIds); // gắn vào hàng chờ nhập của các cấu hình (giữ serial)
  const stock = pc.stockInfo().byPart.get(part.id)?.qty || 0;
  db.prepare('UPDATE pc_parts SET req_at = NULL, req_by = NULL, req_qty = NULL, req_note = NULL, req_stock = NULL WHERE id = ?').run(part.id); // hàng về -> hết "Chờ nhập kho"
  notify('inventory', `${req.user.full_name} nhập kho ${count} × ${pc.displayName(part)} (hàng đặt đã về)`, '/staff/inventory?q=' + encodeURIComponent(part.name), req.user.full_name, 'all');
  res.json({ ok: true, stock, linked: got.linked, message: `Đã nhập ${count} cái vào kho${got.linked ? ` — ${got.linked} cái gắn vào cấu hình đang chờ` : ''}` });
});

module.exports = router;
module.exports.partsData = partsData;

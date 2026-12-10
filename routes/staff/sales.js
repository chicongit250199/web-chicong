'use strict';
const express = require('express');
const db = require('../../db');
const v = require('../../services/validate');
const fmt = require('../../services/format');
const inv = require('../../services/inventory');
const { notify } = require('../../services/events');
const pc = require('../../services/pcParts');

const router = express.Router();

// ---------- Bán hàng ----------
const qUnits = db.prepare(`SELECT id, serial, retail_price, condition, import_date, warranty_out_months FROM inventory_items
    WHERE status = 'in_stock' AND COALESCE(item_code,'') = COALESCE(?, '') AND name = ? ORDER BY (serial LIKE ?) DESC, import_date, id LIMIT 100`);

// Nhóm hàng (cùng mã + tên) chứa 1 món cụ thể — dùng khi bấm "Bán" từ trang kho
function groupOf(itemId) {
  const it = db.prepare(`SELECT * FROM inventory_items WHERE id = ? AND status = 'in_stock'`).get(itemId);
  if (!it) return null;
  const g = db.prepare(`SELECT item_code, name, COUNT(*) AS qty, MAX(retail_price) AS retail_price, MAX(warranty_out_months) AS warranty_out_months
      FROM inventory_items WHERE status = 'in_stock' AND COALESCE(item_code,'') = COALESCE(?, '') AND name = ?`).get(it.item_code, it.name);
  const units = qUnits.all(it.item_code, it.name, '');
  // đưa món được chọn lên đầu danh sách
  units.sort((a, b) => (a.id === it.id ? -1 : b.id === it.id ? 1 : 0));
  return { ...g, units, selected: it.id };
}

// Chốt bán từ Build PC: món có trong kho -> chọn sẵn serial (món đã giữ cho cấu hình trước, rồi nhập sớm nhất); thiếu -> ghi "hàng ngoài kho"; giảm giá -> mục Giảm giá riêng
function buildPreset(buildId) {
  const b = db.prepare('SELECT * FROM pc_builds WHERE id = ? AND is_template = 0').get(buildId);
  if (!b) return null;
  const items = JSON.parse(b.items || '[]');
  const lines = [];
  for (const it of items) {
    const label = `${it.name}${it.condition ? ` (${it.condition})` : ''}`;
    // món đã giữ cho cấu hình này (hàng chờ nhập đã về) lên trước; món giữ cho cấu hình khác thì bỏ qua
    const units = it.part_id ? require('../../services/stockOrders').unitsFor(it.part_id, b.id).filter(u => !lines.some(l => l.item_id === u.id)) : [];
    const take = Math.min(units.length, it.qty);
    for (let i = 0; i < take; i++) {
      lines.push({ item_id: units[i].id, name: label, serial: units[i].serial, kind: 'sale', price: it.price, warranty: it.warranty_months ?? '', warrantyShow: it.warranty_months ?? 0,
        choices: units.map(u => ({ id: u.id, serial: u.serial })) });
    }
    const rest = it.qty - take;
    if (rest > 0) {
      lines.push({ item_id: null, name: rest > 1 ? `${label} x${rest}` : label, serial: null, kind: it.part_id ? 'sale' : 'repair', price: it.price * rest,
        warranty: it.warranty_months ?? '', warrantyShow: it.warranty_months ?? 0, external: Boolean(it.part_id) });
    }
  }
  // giữ nguyên giá từng món; giảm giá của cấu hình -> ô "Giảm giá / chiết khấu" của đơn (1 dòng riêng)
  lines.forEach(l => { l.price = String(l.price); });
  return { id: b.id, code: b.code, discount: b.discount, total: b.total, deposit: b.deposit, sold: Boolean(b.sold_at), customer_name: b.customer_name || '', customer_phone: b.customer_phone || '', delivery_address: b.customer_addr || '', lines };
}

router.get('/sell', (req, res) => {
  res.locals.nav = 'sell';
  // Gom các dòng cùng đơn (order_code) thành 1 giao dịch; trả máy (có số phiếu) hiện cả dòng tiền sửa máy
  const rows = db.prepare(`SELECT * FROM revenues WHERE source IS NULL AND (type = 'sale' OR ref_id IS NULL OR order_code IS NOT NULL) ORDER BY id DESC LIMIT 60`).all();
  const recent = [];
  for (const r of rows) {
    const last = recent[recent.length - 1];
    if (r.order_code && last && last.order_code === r.order_code) { last.lines.unshift(r.content); last.amount += r.amount; last.created_at = r.created_at; continue; } // đọc ngược id -> chèn đầu để giữ đúng thứ tự trong đơn
    if (recent.length >= 10) break;
    recent.push({ ...r, lines: [r.content] });
  }
  let preset = null;
  if (req.query.item) {
    preset = groupOf(Number(req.query.item));
    if (!preset) res.locals.flash = [...(res.locals.flash || []), { type: 'error', message: 'Món hàng này không còn trong kho (đã bán hoặc đã xóa).' }];
  }
  const build = req.query.build ? buildPreset(Number(req.query.build)) : null;
  if (req.query.build && !build) res.locals.flash = [...(res.locals.flash || []), { type: 'error', message: 'Không tìm thấy cấu hình Build PC này.' }];
  res.render('staff/sell', { title: 'Bán hàng / Dịch vụ', recent, preset, build, scripts: ['/js/sell.js'] });
});

// Phụ kiện tặng kèm khi bán laptop (giá mặc định 0đ, vẫn trừ kho đúng món). like: mẫu tên trong kho (bỏ dấu)
const LAPTOP_GIFTS = [
  { key: 'mouse', label: 'Chuột LM106', like: '%lm106%' },
  { key: 'bag', label: 'Balo Laptop', like: '%balo%laptop%' },
];
router.get('/api/sell/gifts', (req, res) => {
  res.json({ gifts: LAPTOP_GIFTS.map(g => {
    // nhóm hàng (mã + tên) còn nhiều nhất khớp tên; lấy các món nhập sớm nhất trước
    const grp = db.prepare(`SELECT item_code, name, COUNT(*) qty FROM inventory_items WHERE status = 'in_stock' AND vn(name) LIKE ?
        GROUP BY item_code, name ORDER BY qty DESC LIMIT 1`).get(g.like);
    const units = grp ? db.prepare(`SELECT id, serial FROM inventory_items WHERE status = 'in_stock' AND COALESCE(item_code,'') = COALESCE(?, '') AND name = ?
        ORDER BY import_date, id LIMIT 30`).all(grp.item_code, grp.name) : [];
    return { key: g.key, label: g.label, name: grp ? grp.name : g.label, qty: grp ? grp.qty : 0, units };
  }) });
});

// Gợi ý hàng còn tồn: gom theo mã hàng + tên, kèm số lượng và danh sách serial
router.get('/api/inventory/suggest', (req, res) => {
  const s = String(req.query.q || '').trim();
  if (s.length < 1) return res.json({ items: [] });
  const like = `%${s}%`;
  const likeVn = `%${db.vn(s)}%`; // tìm không phân biệt dấu: "chuot" khớp "Chuột"
  const groups = db.prepare(`SELECT item_code, name, COUNT(*) AS qty, MAX(retail_price) AS retail_price, MAX(warranty_out_months) AS warranty_out_months
      FROM inventory_items WHERE status = 'in_stock' AND (vn(name) LIKE ? OR vn(item_code) LIKE ? OR serial LIKE ?)
      GROUP BY item_code, name ORDER BY qty DESC, name LIMIT 15`).all(likeVn, likeVn, like);
  res.json({ items: groups.map(g => ({ ...g, units: qUnits.all(g.item_code, g.name, like) })) });
});

const { lineSchema, noDupSerial, newOrderCode, writeLines } = require('../../services/sales');
const debts = require('../../services/debts');

const DISCOUNT_LABEL = 'Giảm giá / chiết khấu';
const sellSchema = v.z.object({
  items: v.z.array(lineSchema).min(1, 'Chưa có món nào trong đơn').max(50, 'Tối đa 50 món mỗi đơn'),
  payment_method: v.oneOf(['cash', 'transfer', 'debt'], 'Chọn hình thức thanh toán'),
  // Công nợ: khách trả trước 1 phần (0 = nợ toàn bộ), phần còn lại ghi nợ
  paid_amount: v.money,
  paid_method: v.z.preprocess(x => (x === 'transfer' ? 'transfer' : 'cash'), v.z.enum(['cash', 'transfer'])),
  customer_name: v.text(120),
  customer_phone: v.phone(false),
  delivery_address: v.text(500),
  sale_date: v.date, // để trống = hôm nay; cho phép ghi lùi ngày bán
  build_id: v.z.preprocess(x => (x === '' || x == null ? null : Number(x)), v.z.number().int().positive().nullable()),
  // Thuế VAT — none: không tính (giữ nguyên giá linh kiện); in: VAT trong (cửa hàng chịu, tổng không đổi,
  // ghi 1 dòng 0đ "đã gồm VAT" để in trên phiếu); out: VAT ngoài (khách chịu, cộng thêm 1 dòng thuế)
  discount: v.money, // giảm giá / chiết khấu cả đơn -> 1 dòng âm "Giảm giá / chiết khấu" (giá từng món giữ nguyên)
  vat_mode: v.z.preprocess(x => (x === 'in' || x === 'out' ? x : 'none'), v.z.enum(['none', 'in', 'out'])),
  vat_rate: v.z.preprocess(x => (x === '' || x == null ? 0 : Number(x)), v.z.number().refine(x => [0, 5, 8, 10].includes(x), 'Thuế suất VAT không hợp lệ')),
}).refine(d => noDupSerial(d.items), { message: 'Một món (serial) bị chọn 2 lần trong đơn' });

router.post('/sell', (req, res) => {
  // tương thích form cũ: 1 món gửi phẳng
  const body = Array.isArray(req.body?.items) ? req.body : { ...req.body, items: [req.body || {}] };
  const { data, error } = v.parse(sellSchema, body);
  if (error) return res.status(422).json({ error });
  const today = fmt.todayYmd();
  if (data.sale_date && data.sale_date.slice(0, 10) > today) return res.status(422).json({ error: 'Ngày bán không được sau hôm nay' });
  const saleDay = data.sale_date ? data.sale_date.slice(0, 10) : today;
  // Ngày khác hôm nay: giữ giờ hiện tại (giờ VN) trên ngày đã chọn
  const now = saleDay === today ? new Date().toISOString()
    : new Date(`${saleDay}T${new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 23)}+07:00`).toISOString();
  const orderCode = newOrderCode(); // mọi đơn đều có số phiếu (để in lại)
  if (data.vat_mode === 'none' || !data.vat_rate) { data.vat_mode = 'none'; data.vat_rate = 0; }
  const goodsN = data.items.length; // số món thật (không tính dòng giảm giá / VAT)
  if (data.discount) {
    const goods0 = data.items.reduce((s, l) => s + l.price, 0);
    if (data.discount > goods0) return res.status(422).json({ error: 'Giảm giá lớn hơn tổng tiền hàng' });
    data.items.push({ item_id: null, name: DISCOUNT_LABEL, kind: 'sale', price: -data.discount, warranty_months: 0 });
  }
  if (data.vat_mode !== 'none') {
    const goods = data.items.reduce((s, l) => s + l.price, 0); // VAT tính trên tiền hàng sau giảm giá
    if (data.vat_mode === 'out') {
      const vat = Math.round(goods * data.vat_rate / 100);
      if (vat > 0) data.items.push({ item_id: null, name: `Thuế GTGT (VAT) ${data.vat_rate}% — khách chịu`, kind: 'sale', price: vat, warranty_months: 0 });
    } else {
      const vat = Math.round(goods * data.vat_rate / (100 + data.vat_rate));
      data.items.push({ item_id: null, name: `Đã gồm thuế GTGT (VAT) ${data.vat_rate}%: ${fmt.money(vat)} — cửa hàng chịu`, kind: 'sale', price: 0, warranty_months: 0 });
    }
  }
  // Chốt bán Build PC đã nhận cọc: doanh thu ghi đủ tiền đơn; cọc coi như khách đã trả trước (phiếu in trừ cọc)
  const build = data.build_id ? db.prepare('SELECT id, code, deposit, sold_at, order_code FROM pc_builds WHERE id = ?').get(data.build_id) : null;
  if (build && build.sold_at) return res.status(409).json({ error: `Cấu hình ${build.code} đã chốt bán rồi (phiếu ${build.order_code || ''})` });
  const deposit = build ? build.deposit : 0;
  const deposits = deposit ? db.prepare('SELECT * FROM pc_build_deposits WHERE build_id = ? ORDER BY id').all(build.id) : [];
  const grand = data.items.reduce((s, l) => s + l.price, 0);
  if (deposit > grand) return res.status(422).json({ error: `Tổng đơn (${fmt.money(grand)}) thấp hơn tiền khách đã cọc (${fmt.money(deposit)})` });
  // công nợ: tiền đã cọc tính vào phần trả trước
  const pay = debts.split(grand, data.payment_method, data.payment_method === 'debt' ? (data.paid_amount || 0) + deposit : data.paid_amount, data.paid_method);
  const debtKey = pay.method === 'debt' ? debts.keyFor({ name: data.customer_name, phone: data.customer_phone }) : null;
  if (pay.method === 'debt' && !debtKey) return res.status(422).json({ error: debts.NEED_CUSTOMER });
  let lines;
  try {
    lines = db.transaction(() => {
      const out = writeLines(data.items, {
        customer_name: data.customer_name, customer_phone: data.customer_phone, delivery_address: data.delivery_address,
        payment_method: pay.method, staff_name: req.user.full_name, now, saleDay, orderCode,
      });
      if (debtKey) {
        debts.recordOrder({ key: debtKey, orderCode, upfront: pay.upfront - deposit, upfrontMethod: data.paid_method, staff: req.user.full_name, now });
        deposits.forEach(d => debts.addOrderPayment({ key: debtKey, orderCode, amount: d.amount, method: d.payment_method, note: `Tiền cọc ${build.code}`, staff: d.staff_name, at: d.created_at }));
      }
      if (build) db.prepare(`UPDATE pc_builds SET sold_at = ?, order_code = ? WHERE id = ?`).run(now, orderCode, build.id);
      return out;
    })();
  } catch (e) {
    if (e.gone) return res.status(409).json({ error: e.message });
    throw e;
  }

  const total = lines.reduce((s, l) => s + l.price, 0);
  const what = lines.length === 1 ? lines[0].content : `${lines.length} món (${lines.map(l => l.content).join('; ')})`;
  const verb = lines.every(l => l.kind === 'repair') ? 'thu dịch vụ' : 'bán';
  const serial = lines.find(l => l.serial)?.serial;
  const payText = (pay.method !== 'debt' ? fmt.payment(pay.method)
    : `Công nợ${pay.upfront ? ` — trả trước ${fmt.money(pay.upfront)}, nợ ${fmt.money(total - pay.upfront)}` : ''}`) + (deposit ? `, đã cọc ${fmt.money(deposit)}` : '');
  notify('sale', `${req.user.full_name} ${verb} ${what} — ${fmt.money(total)} (${payText})`,
    `/staff/search?q=${encodeURIComponent(data.customer_phone || serial || '')}`, req.user.full_name);
  res.json({ ok: true, receipt: `/staff/sell/receipt/${orderCode}`, message: `${saleDay !== today ? '[Ngày ' + saleDay.split('-').reverse().join('/') + '] ' : ''}Đã ghi ${goodsN > 1 ? 'đơn ' + goodsN + ' món' : '"' + lines[0].content + '"'}${data.discount ? `, giảm ${fmt.money(data.discount)}` : ''}${data.vat_mode === 'out' ? ` + VAT ${data.vat_rate}% (khách chịu)` : data.vat_mode === 'in' ? ` (đã gồm VAT ${data.vat_rate}%, cửa hàng chịu)` : ''} — tổng ${fmt.money(total)}${deposit && pay.method !== 'debt' ? ` (đã cọc ${fmt.money(deposit)}, thu thêm ${fmt.money(total - deposit)})` : ''}` });
});

// ---------- In phiếu thanh toán - bảo hành cho đơn bán (mẫu giống báo giá Build PC, khổ A4) ----------
// key = số phiếu (BH-...) hoặc id dòng doanh thu (đơn cũ chưa có số phiếu)
const COND_EN_SALE = { new: 'New', '2nd': 'Used', 'like new': 'Like New', 'tray new': 'Tray New' };
router.get('/sell/receipt/:key', async (req, res, next) => {
  const key = String(req.params.key);
  let rows = [];
  if (/^\d+$/.test(key)) {
    const r = db.prepare('SELECT * FROM revenues WHERE id = ?').get(key);
    if (r) rows = r.order_code ? db.prepare('SELECT * FROM revenues WHERE order_code = ? ORDER BY id').all(r.order_code) : [r];
  } else {
    rows = db.prepare('SELECT * FROM revenues WHERE order_code = ? ORDER BY id').all(key);
  }
  if (!rows.length) return next();
  const en = req.query.lang === 'en';
  const first = rows[0];
  // Dòng "Giảm giá / chiết khấu" (số âm) -> hiện ở phần tổng (Tạm tính / Giảm giá / Tổng cộng), không thành 1 món
  const discount = rows.filter(r => r.content === DISCOUNT_LABEL).reduce((s, r) => s - r.amount, 0);
  // Đơn có giảm giá: dòng VAT ngoài (khách chịu) cũng đưa xuống phần tổng, sau giảm giá (VAT tính trên tiền đã giảm)
  const vatRow = discount ? rows.find(r => /^Thuế GTGT \(VAT\) \d+% — khách chịu$/.test(r.content)) : null;
  rows = rows.filter(r => r.content !== DISCOUNT_LABEL && r !== vatRow);
  const items = rows.map(r => {
    // "Tên hàng — SN: 123" -> tên + ghi chú serial; "Tên x2" -> số lượng 2
    let [name, sn] = String(r.content || '').split(/\s+—\s+SN:\s+/);
    let qty = 1;
    const m = name.match(/^(.*\S)\s+x(\d{1,2})$/);
    if (m) { name = m[1]; qty = Number(m[2]); }
    if (en) name = name.replace(/\((New|2nd|Like New|Tray New)\)$/i, (x, c) => `(${COND_EN_SALE[c.toLowerCase()] || c})`);
    return { label: name, qty, price: Math.round(r.amount / qty), amount: r.amount, warranty_months: r.warranty_months || null, note: sn ? `SN: ${sn}` : '' };
  });
  const subtotal = items.reduce((s, l) => s + l.amount, 0);
  const total = subtotal - discount + (vatRow ? vatRow.amount : 0);
  const build = first.order_code ? db.prepare('SELECT code, name, deposit FROM pc_builds WHERE order_code = ?').get(first.order_code) : null;
  const d = new Date(new Date(first.created_at).getTime() + 7 * 3600e3);
  const dateText = en
    ? `Da Nang, ${d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}`
    : `Đà Nẵng, Ngày ${d.getUTCDate()} Tháng ${d.getUTCMonth() + 1} Năm ${d.getUTCFullYear()}`;
  const settings = require('../../services/settings');
  const DEF = require('../manager/pcParts');
  const b = {
      code: first.order_code || `BH-${first.id}`, name: build ? `Cấu hình ${build.code}${build.name ? ' — ' + build.name : ''}` : '',
      customer_name: first.customer_name, customer_phone: first.customer_phone, customer_addr: first.delivery_address,
      payment: en ? { cash: 'Cash', transfer: 'Bank transfer', debt: 'On credit' }[first.payment_method] : fmt.payment(first.payment_method),
      // Đơn công nợ: hiện số đã trả lúc mua + còn nợ của đơn
      ...(() => {
        // Build PC đã cọc trước (đơn trả đủ): Đã cọc / Thanh toán thêm
        if (first.payment_method !== 'debt' && build && build.deposit) return { deposit: build.deposit, depLabel: en ? 'Deposit paid' : 'Đã cọc', remLabel: en ? 'Balance paid' : 'Thanh toán thêm' };
        if (first.payment_method !== 'debt' || !first.order_code) return { deposit: 0 };
        const paid = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM debt_payments WHERE order_code = ?').get(first.order_code).s;
        return paid ? { deposit: paid, depLabel: en ? 'Paid' : 'Đã trả', remLabel: en ? 'Owing' : 'Còn nợ' } : { deposit: 0 };
      })(),
      discount, total, note: null, vat: vatRow ? { label: vatRow.content.replace(/^Thuế GTGT \(VAT\)/, en ? 'VAT' : 'Thuế GTGT (VAT)'), amount: vatRow.amount } : null,
  };
  const printNote = en ? settings.get('pc_print_note_en') || DEF.DEFAULT_NOTE_EN : settings.get('pc_print_note_vi') || DEF.DEFAULT_NOTE_VI;
  // Khổ 80mm (máy in bill): mẫu riêng, kèm thông tin máy nếu là phiếu trả máy
  if (await require('./print').previewPaper(req, `/staff/sell/receipt/${key}`) === '80') { // xem trước đúng mẫu sẽ in ra
    const rep = rows.find(r => r.type === 'repair' && r.ref_id);
    const task = rep ? db.prepare('SELECT ticket_code, device_model, repair_detail, replaced_parts, created_at, completed_at FROM tasks WHERE id = ?').get(rep.ref_id) : null;
    return res.render('staff/receipt_80', { b, items, total, subtotal, en, task, printNote, staffName: first.staff_name || '', createdAt: first.created_at });
  }
  res.render('staff/build_print', {
    b,
    items, subtotal, en, doc: 'receipt', dateText, docToggle: false,
    words: en ? pc.enWords(total) : pc.vnWords(total),
    remainingWords: en ? pc.enWords(total) : pc.vnWords(total), // phiếu bán: "bằng chữ" luôn là tổng tiền đơn
    printNote,
    staffName: first.staff_name || '',
  });
});

// ---------- Tìm kiếm lịch sử Task + Serial bảo hành ----------
router.get('/search', (req, res) => {
  res.locals.nav = 'search';
  const s = String(req.query.q || '').trim();
  let tasks = []; let items = []; let sales = [];
  if (s) {
    const digits = s.replace(/[^\d]/g, '');
    const phoneLike = digits.length >= 4 ? `%${digits}%` : null;
    tasks = db.prepare(`SELECT * FROM tasks WHERE ticket_code = ? OR device_model LIKE ? ${phoneLike ? 'OR customer_phone LIKE ?' : ''}
                        ORDER BY created_at DESC LIMIT 100`).all(...[s, `%${s}%`, phoneLike].filter(Boolean));
    items = db.prepare(`SELECT * FROM inventory_items WHERE serial = ? OR serial LIKE ? ${phoneLike ? 'OR customer_phone LIKE ?' : ''}
                        ORDER BY sold_date DESC, id DESC LIMIT 100`).all(...[s, `%${s}%`, phoneLike].filter(Boolean))
      .map(i => ({ ...i, warranty_end: inv.warrantyEnd(i.sold_date, i.warranty_out_months) }));
    if (phoneLike) sales = db.prepare(`SELECT * FROM revenues WHERE customer_phone LIKE ? ORDER BY created_at DESC LIMIT 100`).all(phoneLike);
  }
  res.render('staff/search', { title: 'Tìm kiếm', search: s, tasks, items, sales, today: fmt.todayYmd() });
});

module.exports = router;

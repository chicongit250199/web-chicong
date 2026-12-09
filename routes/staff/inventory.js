'use strict';
const express = require('express');
const db = require('../../db');
const v = require('../../services/validate');
const fmt = require('../../services/format');
const inv = require('../../services/inventory');
const { notify } = require('../../services/events');
const invCat = require('../../services/invCategory');
const pcReports = require('../../services/pcReports');
const orders = require('../../services/stockOrders');
const ai = require('../../services/aiService');
const textMatch = require('../../services/textMatch');
const multer = require('multer');
const sharp = require('sharp');

const router = express.Router();
const PAGE = 50;

// ---------- Xem kho: 2 tab tồn kho / đã bán ----------
router.get('/inventory', (req, res) => {
  res.locals.nav = 'inventory';
  const tab = req.query.tab === 'sold' ? 'sold' : 'in_stock';
  const s = String(req.query.q || '').trim();
  const where = ['status = @tab'];
  const match = (t) => `(${t}.name LIKE @s OR ${t}.item_code LIKE @s OR ${t}.serial LIKE @s OR ${t}.supplier LIKE @s OR ${t}.customer_phone LIKE @s OR ${t}.customer_name LIKE @s OR ${t}.specs LIKE @s)`;
  if (tab === 'in_stock') {
    // Tồn kho: mọi món cùng mã hàng + cùng tên gộp 1 dòng (có serial hay không), đại diện = món nhập sớm nhất; bấm dòng để xem từng serial.
    // Phải trùng cả tên: 1 mã có thể đang dùng chung cho 2 loại khác nhau (VD RAM 2400 / 3200) — trang Bán hàng cũng nhóm theo mã + tên
    where.push(`(item_code IS NULL OR id = (SELECT MIN(g.id) FROM inventory_items g WHERE g.item_code = inventory_items.item_code AND g.name = inventory_items.name AND g.status = 'in_stock'))`);
    // Tìm theo serial của bất kỳ món nào trong nhóm
    if (s) where.push(`EXISTS (SELECT 1 FROM inventory_items m WHERE m.status = 'in_stock' AND (m.id = inventory_items.id OR (m.item_code = inventory_items.item_code AND m.name = inventory_items.name)) AND ${match('m')})`);
  } else if (s) where.push(match('inventory_items'));
  const params = { tab, s: `%${s}%` };
  // Tab danh mục (Main, CPU, RAM...): số món theo danh mục trong tab + từ khóa hiện tại
  const catCounts = Object.fromEntries(db.prepare(`SELECT inv_cat(name) k, COUNT(*) c FROM inventory_items WHERE status = @tab${s ? ' AND ' + match('inventory_items') : ''} GROUP BY k`).all(params).map(r => [r.k, r.c]));
  const cat = invCat.isCategory(req.query.cat) ? req.query.cat : '';
  if (cat) { where.push('inv_cat(name) = @cat'); params.cat = cat; }
  const total = db.prepare(`SELECT COUNT(*) c FROM inventory_items WHERE ${where.join(' AND ')}`).get(params).c;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), pages);
  const order = tab === 'sold' ? 'sold_date DESC, id DESC' : 'import_date DESC, id DESC';
  const items = db.prepare(`SELECT inventory_items.*, (SELECT COUNT(*) FROM inventory_items s2 WHERE s2.item_code = inventory_items.item_code AND s2.status = 'in_stock' AND s2.id <> inventory_items.id) AS same_count,
    CASE WHEN COALESCE(serial,'') = '' AND status = 'in_stock' THEN (SELECT COUNT(*) FROM inventory_items s3 WHERE s3.status = 'in_stock' AND COALESCE(s3.serial,'') = ''
      AND (s3.item_code = inventory_items.item_code OR s3.id = inventory_items.id)) END AS nos_count
    FROM inventory_items WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`).all(params)
    .map(i => ({ ...i, cat: invCat.categorize(i.name), warranty_end: inv.warrantyEnd(i.sold_date, i.warranty_out_months) }));
  // Các món trong nhóm gộp (cùng mã + tên, đang tồn) — hiện trong popup chi tiết để bán / sửa / xóa từng serial
  const members = new Map();
  const gkey = (code, name) => code + '\u0000' + name;
  const codes = tab === 'in_stock' ? [...new Set(items.filter(i => i.item_code && i.same_count > 0).map(i => i.item_code))] : [];
  if (codes.length) {
    for (const m of db.prepare(`SELECT * FROM inventory_items WHERE status = 'in_stock' AND item_code IN (${codes.map(() => '?').join(',')}) ORDER BY id`).all(...codes)) {
      const k = gkey(m.item_code, m.name);
      if (!members.has(k)) members.set(k, []);
      members.get(k).push({ ...m, cat: invCat.categorize(m.name), warranty_end: null });
    }
  }
  for (const i of items) i.members = (i.item_code && members.get(gkey(i.item_code, i.name))) || null;
  const counts = Object.fromEntries(db.prepare('SELECT status, COUNT(*) c FROM inventory_items GROUP BY status').all().map(r => [r.status, r.c]));
  const stockValue = db.prepare(`SELECT COALESCE(SUM(tech_price),0) tech, COALESCE(SUM(retail_price),0) retail FROM inventory_items WHERE status = 'in_stock'`).get();
  res.render('staff/inventory', { title: 'Xem kho', scripts: ['/js/pc-reports.js'], tab, search: s, items, total, page, pages, counts, stockValue, cat, catCounts, categories: invCat.CATEGORIES, today: fmt.todayYmd() });
});

// Tình trạng: chỉ New / 2nd / Like New (để trống được)
const condField = v.z.preprocess(x => { const c = inv.normCondition(x); return c === undefined ? String(x) : c; },
  v.z.enum(inv.CONDITIONS, { message: 'Tình trạng chỉ được chọn New, 2nd hoặc Like New' }).nullable());

// ---------- Nhập kho ----------
const importSchema = v.z.object({
  item_code: v.text(64),
  name: v.reqText('Nhập tên hàng hóa / linh kiện', 300),
  serials: v.text(20000),
  quantity: v.z.preprocess(x => (x === '' || x == null ? 1 : Number(x)), v.z.number().int().min(1, 'Số lượng tối thiểu 1').max(500, 'Tối đa 500 / lần')),
  import_date: v.date,
  condition: condField,
  supplier: v.text(200),
  warranty_in_months: v.intOpt,
  tech_price: v.money,
  retail_price: v.money,
  warranty_out_months: v.intOpt,
  note: v.text(1000),
});

router.get('/inventory/new', (req, res) => {
  res.locals.nav = 'inventory-new';
  const suppliers = db.prepare(`SELECT DISTINCT supplier FROM inventory_items WHERE supplier IS NOT NULL AND supplier <> '' ORDER BY supplier LIMIT 100`).all().map(r => r.supplier);
  res.render('staff/inventory_new', { title: 'Nhập kho', values: { import_date: fmt.todayYmd() }, error: null, suppliers, aiEnabled: ai.isEnabled(), scripts: ['/js/inventory-scan.js'] });
});

router.post('/inventory', (req, res) => {
  const render = (status, error) => {
    res.locals.nav = 'inventory-new';
    res.status(status).render('staff/inventory_new', { title: 'Nhập kho', values: req.body, error, suppliers: [], aiEnabled: ai.isEnabled(), scripts: ['/js/inventory-scan.js'] });
  };
  const { data, error } = v.parse(importSchema, req.body);
  if (error) return render(422, error);
  const serials = [...new Set(String(data.serials || '').split(/[\r\n,;]+/).map(s => s.trim()).filter(Boolean))];
  const dup = inv.existingSerials(serials);
  if (dup.length) return render(409, `Serial đã có trong kho: ${dup.map(d => d.serial).join(', ')}`);
  const count = serials.length || data.quantity;
  const itemCode = data.item_code || inv.makeItemCode(data.name);
  const ins = db.prepare(`INSERT INTO inventory_items (item_code, name, serial, import_date, condition, supplier, warranty_in_months, tech_price, retail_price, status, warranty_out_months, note)
                          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_stock', ?, ?)`);
  const newIds = [];
  db.transaction(() => {
    for (let i = 0; i < count; i++) {
      newIds.push(ins.run(itemCode, data.name, serials[i] || null, data.import_date || fmt.todayYmd(), data.condition, data.supplier,
        data.warranty_in_months, data.tech_price, data.retail_price, data.warranty_out_months, data.note).lastInsertRowid);
    }
  })();
  const got = orders.fulfill(newIds);
  notify('inventory', `${req.user.full_name} nhập kho ${count} × ${data.name}`, `/staff/inventory?q=${encodeURIComponent(itemCode)}`, req.user.full_name, 'all');
  req.flash('success', `Đã nhập ${count} × ${data.name} (mã ${itemCode})${got.linked ? ` — ${got.linked} cái gắn vào cấu hình Build PC đang chờ hàng` : ''}.`);
  res.redirect('/staff/inventory/new');
});

// ---------- Nhập kho từ ảnh hóa đơn (AI đọc → nhân viên kiểm lại → lưu cả lô) ----------
const SCAN_TYPES = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/;
const scanUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 6 },
  fileFilter: (req, file, cb) => cb(null, SCAN_TYPES.test(file.mimetype)),
});
let scanBusy = 0;

// Ảnh chụp điện thoại thường 3–12 MB: thu về JPEG ≤ 2000px cho nhẹ (chữ vẫn đọc được); PDF / ảnh lỗi gửi nguyên
async function shrink(f) {
  if (!f.mimetype.startsWith('image/')) return { buffer: f.buffer, mimeType: f.mimetype };
  try {
    const buffer = await sharp(f.buffer).rotate().resize(2000, 2000, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    return { buffer, mimeType: 'image/jpeg' };
  } catch { return { buffer: f.buffer, mimeType: f.mimetype }; }
}

// Món cùng tên đã từng nhập (so tên bỏ dấu, gộp cách viết 16G = 16GB) → dùng lại mã hàng, giá bán lẻ, BH xuất
function knownItems() {
  const map = new Map();
  for (const r of db.prepare(`SELECT item_code, name, retail_price, warranty_out_months, condition FROM inventory_items
                              WHERE item_code IS NOT NULL AND item_code <> '' ORDER BY id DESC LIMIT 20000`).iterate()) {
    const k = textMatch.norm(r.name).trim();
    if (k && !map.has(k)) map.set(k, r);
  }
  return map;
}

router.post('/inventory/scan', (req, res, next) => scanUpload.array('files', 6)(req, res, err => {
  if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Ảnh quá lớn (tối đa 15 MB/ảnh).' : err.code === 'LIMIT_FILE_COUNT' ? 'Tối đa 6 ảnh / lần.' : err.message });
  next();
}), async (req, res) => {
  if (!ai.isEnabled()) return res.status(400).json({ error: 'Chưa cấu hình Gemini (GEMINI_API_KEY) nên không đọc được ảnh.' });
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: 'Chọn ảnh (JPG, PNG, HEIC) hoặc PDF hóa đơn.' });
  if (scanBusy >= 2) return res.status(429).json({ error: 'Đang đọc hóa đơn khác, thử lại sau ít giây.' });
  scanBusy++;
  try {
    const out = await ai.extractStockInvoice(await Promise.all(files.map(shrink)));
    const known = knownItems();
    const inclVat = !!out.prices_include_vat;
    const items = (Array.isArray(out.items) ? out.items : []).slice(0, 100).map(it => {
      const name = String(it.name || '').trim().slice(0, 300);
      const serials = [...new Set((Array.isArray(it.serials) ? it.serials : []).map(x => String(x).trim()).filter(Boolean))].slice(0, 500);
      const qty = Math.max(1, Math.min(500, Math.round(Number(it.quantity) || serials.length || 1)));
      const price = Math.round(Number(it.unit_price) || 0);
      const vat = Number(it.vat_rate) || 0;
      const k = known.get(textMatch.norm(name).trim());
      return {
        name, quantity: Math.max(qty, serials.length), serials: serials.join('\n'),
        unit_price: price || null, vat_rate: vat,
        tech_price: price ? (inclVat || !vat ? price : Math.round(price * (1 + vat / 100))) : null,
        warranty_in_months: it.warranty_months ? Math.round(Number(it.warranty_months)) || null : null,
        item_code: k ? k.item_code : inv.makeItemCode(name),
        known: !!k,
        retail_price: k ? k.retail_price : null,
        warranty_out_months: k ? k.warranty_out_months : null,
        dup: inv.existingSerials(serials).map(d => d.serial),
      };
    }).filter(it => it.name);
    const supplier = String(out.supplier || '').trim().slice(0, 200);
    const date = inv.parseDate(out.invoice_date);
    res.json({ supplier, import_date: date && date <= fmt.todayYmd() ? date : fmt.todayYmd(), prices_include_vat: inclVat, items });
  } catch (e) {
    console.error('[inventory] đọc hóa đơn:', e.message);
    res.status(502).json({ error: 'AI không đọc được hóa đơn: ' + String(e.message || e).slice(0, 200) });
  } finally { scanBusy--; }
});

// Lưu cả lô sau khi kiểm lại (JSON). Lỗi 1 dòng → không lưu dòng nào.
const batchItem = v.z.object({
  item_code: v.text(64),
  name: v.reqText('Dòng thiếu tên hàng', 300),
  serials: v.text(20000),
  quantity: v.z.preprocess(x => (x === '' || x == null ? 1 : Number(x)), v.z.number().int().min(1, 'Số lượng tối thiểu 1').max(500, 'Tối đa 500')),
  condition: condField,
  warranty_in_months: v.intOpt,
  tech_price: v.money,
  retail_price: v.money,
  warranty_out_months: v.intOpt,
  note: v.text(1000),
});
router.post('/inventory/batch', (req, res) => {
  const b = req.body || {};
  const rows = Array.isArray(b.items) ? b.items : [];
  if (!rows.length) return res.status(400).json({ error: 'Không có dòng hàng nào để lưu.' });
  if (rows.length > 100) return res.status(400).json({ error: 'Tối đa 100 dòng / lần.' });
  const head = v.parse(v.z.object({ supplier: v.text(200), import_date: v.date }), b);
  if (head.error) return res.status(422).json({ error: head.error });
  const items = [];
  const allSerials = [];
  for (let i = 0; i < rows.length; i++) {
    const { data, error } = v.parse(batchItem, rows[i] || {});
    if (error) return res.status(422).json({ error: `Dòng ${i + 1}: ${error}` });
    const serials = [...new Set(String(data.serials || '').split(/[\r\n,;]+/).map(s => s.trim()).filter(Boolean))];
    items.push({ ...data, serials, itemCode: data.item_code || inv.makeItemCode(data.name) });
    allSerials.push(...serials);
  }
  const twice = allSerials.filter((s, i) => allSerials.indexOf(s) !== i);
  if (twice.length) return res.status(409).json({ error: `Serial bị lặp giữa các dòng: ${[...new Set(twice)].join(', ')}` });
  const dup = inv.existingSerials(allSerials);
  if (dup.length) return res.status(409).json({ error: `Serial đã có trong kho: ${dup.map(d => d.serial).join(', ')}` });
  const date = head.data.import_date || fmt.todayYmd();
  const ins = db.prepare(`INSERT INTO inventory_items (item_code, name, serial, import_date, condition, supplier, warranty_in_months, tech_price, retail_price, status, warranty_out_months, note)
                          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_stock', ?, ?)`);
  let total = 0;
  const newIds = [];
  db.transaction(() => {
    for (const d of items) {
      const count = d.serials.length || d.quantity;
      for (let i = 0; i < count; i++) {
        newIds.push(ins.run(d.itemCode, d.name, d.serials[i] || null, date, d.condition, head.data.supplier, d.warranty_in_months, d.tech_price, d.retail_price, d.warranty_out_months, d.note).lastInsertRowid);
      }
      total += count;
    }
  })();
  const got = orders.fulfill(newIds);
  const what = items.length === 1 ? `${total} × ${items[0].name}` : `${total} món (${items.length} loại)`;
  notify('inventory', `${req.user.full_name} nhập kho ${what} từ hóa đơn${head.data.supplier ? ' ' + head.data.supplier : ''}`, '/staff/inventory', req.user.full_name, 'all');
  req.flash('success', `Đã nhập kho ${what}${got.linked ? ` — ${got.linked} cái gắn vào cấu hình Build PC đang chờ hàng` : ''}.`);
  res.json({ ok: true, total, redirect: '/staff/inventory/new' });
});

// ---------- Hàng chờ nhập (đặt cho cấu hình Build PC) ----------
router.get('/inventory/orders', (req, res) => {
  res.locals.nav = 'inventory';
  res.render('staff/inventory_orders', { title: 'Hàng chờ nhập', rows: orders.pending(), scripts: ['/js/pc-parts.js'] });
});
router.post('/inventory/orders/:id/cancel', (req, res) => {
  try {
    const o = orders.cancel(Number(req.params.id));
    req.flash('success', `Đã hủy chờ nhập ${o.qty} × ${o.name}.`);
  } catch (e) { req.flash('error', e.message); }
  res.redirect('/staff/inventory/orders');
});

// ---------- Sửa hàng trong kho ----------
// Nhân viên: hàng đang tồn. Quản lý: cả hàng đã bán (thêm ngày bán, khách hàng).
const editSchema = v.z.object({
  item_code: v.text(64),
  name: v.reqText('Nhập tên hàng hóa', 300),
  serial: v.text(100),
  import_date: v.date,
  condition: condField,
  supplier: v.text(200),
  warranty_in_months: v.intOpt,
  tech_price: v.money,
  retail_price: v.money,
  warranty_out_months: v.intOpt,
  note: v.text(1000),
  specs: v.text(3000), // cấu hình laptop (lấy từ báo cáo Kiểm tra cấu hình máy)
  sold_date: v.date,
  customer_name: v.text(120),
  customer_phone: v.phone(false),
  // Hàng không serial: số lượng tồn cùng mã (thêm / bớt món)
  quantity: v.z.preprocess(x => (x === '' || x == null ? null : Number(x)), v.z.number().int().min(0, 'Số lượng không âm').max(500, 'Tối đa 500').nullable()),
});

router.post('/inventory/:id/edit', (req, res) => {
  const backTo = typeof req.body.back === 'string' && /^\/staff\/inventory(\?|$)/.test(req.body.back) ? req.body.back : '/staff/inventory';
  const item = db.prepare('SELECT * FROM inventory_items WHERE id = ?').get(req.params.id);
  if (!item) { req.flash('error', 'Không tìm thấy món hàng.'); return res.redirect(backTo); }
  const isManager = req.user.role === 'manager';
  if (item.status === 'sold' && !isManager) { req.flash('error', 'Hàng đã bán chỉ Quản lý được sửa.'); return res.redirect(backTo); }
  const { data, error } = v.parse(editSchema, req.body);
  if (error) { req.flash('error', error); return res.redirect(backTo); }
  if (data.serial && data.serial !== item.serial) {
    const dup = db.prepare('SELECT id, name FROM inventory_items WHERE serial = ? AND id <> ?').get(data.serial, item.id);
    if (dup) { req.flash('error', `Serial ${data.serial} đã có ở món "${dup.name}".`); return res.redirect(backTo); }
  }
  const itemCode = data.item_code || inv.makeItemCode(data.name);
  let applied = 0, qtyMsg = '';
  db.transaction(() => {
    db.prepare(`UPDATE inventory_items SET item_code=@item_code, name=@name, serial=@serial, import_date=@import_date, condition=@condition, supplier=@supplier,
                warranty_in_months=@warranty_in_months, tech_price=@tech_price, retail_price=@retail_price, warranty_out_months=@warranty_out_months, note=@note, specs=@specs
                WHERE id=@id`).run({ ...data, item_code: itemCode, id: item.id });
    // Chọn từ báo cáo "Kiểm tra cấu hình máy" → gắn vào món này (giữ luôn)
    if (req.body.pc_report_id) { try { pcReports.linkInventory(Number(req.body.pc_report_id), item.id); } catch { /* báo cáo đã hết hạn */ } }
    if (item.status === 'sold' && isManager) {
      db.prepare('UPDATE inventory_items SET sold_date = ?, customer_name = ?, customer_phone = ? WHERE id = ?')
        .run(data.sold_date || item.sold_date, data.customer_name, data.customer_phone, item.id);
    }
    // Áp dụng tên / giá / bảo hành cho các món cùng mã hàng (cũ) đang tồn kho
    if (req.body.apply_same && item.item_code) {
      applied = db.prepare(`UPDATE inventory_items SET item_code = ?, name = ?, tech_price = ?, retail_price = ?, warranty_in_months = ?, warranty_out_months = ?
                            WHERE item_code = ? AND status = 'in_stock' AND id <> ?`)
        .run(itemCode, data.name, data.tech_price, data.retail_price, data.warranty_in_months, data.warranty_out_months, item.item_code, item.id).changes;
    }
    // Dòng gộp (hàng không serial đang tồn): sửa thông tin cho cả nhóm cùng mã
    if (item.status === 'in_stock' && !item.serial && item.item_code && !data.serial) {
      db.prepare(`UPDATE inventory_items SET item_code = @item_code, name = @name, import_date = @import_date, condition = @condition, supplier = @supplier,
                warranty_in_months = @warranty_in_months, tech_price = @tech_price, retail_price = @retail_price, warranty_out_months = @warranty_out_months, note = @note
                WHERE item_code = @old AND status = 'in_stock' AND COALESCE(serial,'') = '' AND id <> @id`)
        .run({ ...data, item_code: itemCode, old: item.item_code, id: item.id });
    }
    // Sửa số lượng hàng không serial (đang tồn): thêm bản sao của món này hoặc xóa bớt các món cùng mã (món mới nhập sau cùng xóa trước)
    if (data.quantity != null && item.status === 'in_stock' && !data.serial) {
      const same = `status = 'in_stock' AND COALESCE(serial,'') = '' AND item_code = ?`;
      const cur = db.prepare(`SELECT COUNT(*) c FROM inventory_items WHERE ${same}`).get(itemCode).c;
      const want = data.quantity;
      if (want > cur) {
        const add = db.prepare(`INSERT INTO inventory_items (item_code, name, serial, import_date, condition, supplier, warranty_in_months, tech_price, retail_price, status, warranty_out_months, note, import_batch)
          SELECT item_code, name, NULL, import_date, condition, supplier, warranty_in_months, tech_price, retail_price, 'in_stock', warranty_out_months, note, import_batch FROM inventory_items WHERE id = ?`);
        const added = [];
        for (let k = cur; k < want; k++) added.push(add.run(item.id).lastInsertRowid);
        orders.fulfill(added);
        qtyMsg = `, thêm ${want - cur} món (tồn ${want})`;
      } else if (want < cur) {
        // giữ lại món đang sửa nếu còn ít nhất 1
        const ids = db.prepare(`SELECT id FROM inventory_items WHERE ${same} ORDER BY (id = ?) ASC, id DESC LIMIT ?`).all(itemCode, item.id, cur - want).map(r => r.id);
        const del = db.prepare('DELETE FROM inventory_items WHERE id = ?');
        for (const id of ids) del.run(id);
        qtyMsg = `, bớt ${cur - want} món (tồn ${want})`;
      }
    }
  })();
  req.flash('success', `Đã lưu "${data.name}"${data.serial ? ' (SN ' + data.serial + ')' : ''}${applied ? ` và cập nhật thêm ${applied} món cùng mã` : ''}${qtyMsg}.`);
  res.redirect(backTo);
});

// ---------- Xóa hàng trong kho ----------
// Nhân viên: chỉ hàng đang tồn kho. Quản lý: cả hàng đã bán (doanh thu giữ nguyên, chỉ xóa bản ghi kho).
router.post('/inventory/delete', (req, res) => {
  const backTo = typeof req.body.back === 'string' && /^\/staff\/inventory(\?|$)/.test(req.body.back) ? req.body.back : '/staff/inventory';
  const ids = [...new Set([].concat(req.body.ids || []).map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 1000);
  if (!ids.length) { req.flash('error', 'Chưa chọn món nào.'); return res.redirect(backTo); }
  const isManager = req.user.role === 'manager';
  const ph = ids.map(() => '?').join(',');
  let items = db.prepare(`SELECT id, name, serial, status, item_code FROM inventory_items WHERE id IN (${ph})`).all(...ids);
  // Dòng gộp hàng không serial -> xóa cả nhóm cùng mã đang tồn
  const groups = [...new Set(items.filter(i => i.status === 'in_stock' && !i.serial && i.item_code).map(i => i.item_code))];
  if (groups.length) {
    const more = db.prepare(`SELECT id, name, serial, status, item_code FROM inventory_items WHERE item_code IN (${groups.map(() => '?').join(',')})
                             AND status = 'in_stock' AND COALESCE(serial,'') = ''`).all(...groups);
    const seen = new Set(items.map(i => i.id));
    items = items.concat(more.filter(i => !seen.has(i.id)));
  }
  const allowed = items.filter(i => isManager || i.status === 'in_stock');
  const denied = items.length - allowed.length;
  if (!allowed.length) {
    req.flash('error', denied ? 'Hàng đã bán chỉ Quản lý được xóa.' : 'Không tìm thấy món hàng.');
    return res.redirect(backTo);
  }
  const del = db.prepare('DELETE FROM inventory_items WHERE id = ?');
  db.transaction(() => { for (const i of allowed) del.run(i.id); })();
  const sold = allowed.filter(i => i.status === 'sold').length;
  const label = groups.length === 1 && allowed.every(i => i.item_code === groups[0]) ? `${allowed.length} × ${allowed[0].name}` : allowed.length === 1 ? `${allowed[0].name}${allowed[0].serial ? ' (SN ' + allowed[0].serial + ')' : ''}` : `${allowed.length} món`;
  notify('revenue_deleted', `${req.user.full_name} xóa khỏi kho: ${label}${sold ? ` (${sold} món đã bán)` : ''}`, '/staff/inventory', req.user.full_name);
  req.flash('success', `Đã xóa ${label} khỏi kho${denied ? `; bỏ qua ${denied} món đã bán (chỉ Quản lý được xóa)` : ''}.`);
  res.redirect(backTo);
});

module.exports = router;

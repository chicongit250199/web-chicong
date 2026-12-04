'use strict';
// Kho hóa đơn VAT — tách biệt hoàn toàn với kho hàng thường
const express = require('express');
const db = require('../../db');
const config = require('../../config');
const v = require('../../services/validate');
const fmt = require('../../services/format');
const drive = require('../../services/driveService');
const ai = require('../../services/aiService');
const vatSync = require('../../services/vatSync');

const router = express.Router();
const TABS = ['in', 'stock', 'exported', 'exports', 'out', 'match', 'calc'];
const reconcile = require('../../services/vatReconcile');


const PAGE_SIZE = 10;

// Mỗi tab: phần FROM/WHERE dùng chung cho đếm và lấy trang, cùng tham số tìm kiếm
function tabQuery(tab, s) {
  const like = `%${db.vn(s)}%`;
  if (tab === 'in' || tab === 'out') {
    return {
      select: `i.*, (SELECT COUNT(*) FROM vat_items x WHERE x.invoice_id = i.id) AS item_count,
        (SELECT group_concat(item_name, ' · ') FROM (SELECT item_name FROM vat_items x WHERE x.invoice_id = i.id LIMIT 3)) AS item_preview`,
      from: `vat_invoices i WHERE i.direction = ?${s ? ' AND (vn(i.partner_name) LIKE ? OR i.partner_tax_id LIKE ? OR i.invoice_number LIKE ? OR vn(i.file_name) LIKE ?)' : ''}`,
      params: [tab, ...(s ? [like, like, like, like] : [])],
      order: 'i.invoice_date DESC, i.id DESC',
      sum: 'COALESCE(SUM(i.total_amount), 0)',
    };
  }
  if (tab === 'stock' || tab === 'exported') {
    return {
      select: 'x.*, i.invoice_number, i.invoice_symbol, i.invoice_date, i.partner_name, i.drive_link, i.pdf_link',
      from: `vat_items x JOIN vat_invoices i ON i.id = x.invoice_id WHERE i.direction = 'in' AND x.status = ?${s ? ' AND (vn(x.item_name) LIKE ? OR vn(i.partner_name) LIKE ? OR i.invoice_number LIKE ?)' : ''}`,
      params: [tab === 'stock' ? 'available' : 'depleted', ...(s ? [like, like, like] : [])],
      order: 'i.invoice_date DESC, x.id',
      sum: 'COALESCE(SUM(x.quantity_remaining * x.unit_price), 0)',
    };
  }
  if (tab === 'match') {
    const st = ['unmatched', 'partial', 'matched', 'service', 'manual'].includes(s) ? s : null; // lọc theo trạng thái qua ô tìm kiếm
    const likeQ = st ? null : like;
    return {
      select: `x.*, i.invoice_number, i.invoice_symbol, i.invoice_date, i.partner_name, i.pdf_link, i.drive_link,
        (SELECT group_concat(ii.invoice_number || ' (' || e.quantity || ')', ', ') FROM vat_item_exports e JOIN vat_items xi ON xi.id = e.vat_item_id
          JOIN vat_invoices ii ON ii.id = xi.invoice_id WHERE e.out_item_id = x.id) AS matched_from`,
      from: `vat_items x JOIN vat_invoices i ON i.id = x.invoice_id WHERE i.direction = 'out'${st ? ' AND x.match_status = ?' : s ? ' AND (vn(x.item_name) LIKE ? OR i.invoice_number LIKE ?)' : ''}`,
      params: st ? [st] : s ? [likeQ, likeQ] : [],
      order: `CASE x.match_status WHEN 'unmatched' THEN 0 WHEN 'partial' THEN 1 WHEN 'manual' THEN 2 WHEN 'matched' THEN 3 ELSE 4 END, i.invoice_date DESC, x.id`,
      sum: 'COALESCE(SUM(x.total_price), 0)',
    };
  }
  return {
    select: 'e.*, x.item_name, x.unit, x.unit_price, i.invoice_number, i.invoice_symbol, i.partner_name, oi.invoice_number AS out_number',
    from: `vat_item_exports e JOIN vat_items x ON x.id = e.vat_item_id JOIN vat_invoices i ON i.id = x.invoice_id LEFT JOIN vat_invoices oi ON oi.id = e.out_invoice_id${s ? ' WHERE vn(x.item_name) LIKE ? OR vn(e.buyer_name) LIKE ? OR e.buyer_tax_id LIKE ?' : ''}`,
    params: s ? [like, like, like] : [],
    order: 'e.id DESC',
    sum: 'COALESCE(SUM(e.quantity * x.unit_price), 0)',
  };
}

router.get('/vat', (req, res) => {
  res.locals.nav = 'm-vat';
  const tab = TABS.includes(req.query.tab) ? req.query.tab : 'stock';
  const s = String(req.query.q || '').trim();
  const tq = tab === 'calc' ? tabQuery('stock', '') : tabQuery(tab, s); // tab Tính giá không cần danh sách
  const agg = db.prepare(`SELECT COUNT(*) AS c, ${tq.sum} AS total FROM ${tq.from}`).get(...tq.params);
  const pages = Math.max(1, Math.ceil(agg.c / PAGE_SIZE));
  const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), pages);
  const rows = tab === 'calc' ? [] : db.prepare(`SELECT ${tq.select} FROM ${tq.from} ORDER BY ${tq.order} LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`).all(...tq.params);
  const counts = {
    in: db.prepare(`SELECT COUNT(*) c FROM vat_invoices WHERE direction = 'in'`).get().c,
    out: db.prepare(`SELECT COUNT(*) c FROM vat_invoices WHERE direction = 'out'`).get().c,
    stock: db.prepare(`SELECT COUNT(*) c FROM vat_items x JOIN vat_invoices i ON i.id = x.invoice_id WHERE i.direction = 'in' AND x.status = 'available'`).get().c,
    exported: db.prepare(`SELECT COUNT(*) c FROM vat_items x JOIN vat_invoices i ON i.id = x.invoice_id WHERE i.direction = 'in' AND x.status = 'depleted'`).get().c,
    exports: db.prepare('SELECT COUNT(*) c FROM vat_item_exports').get().c,
    match: db.prepare(`SELECT COUNT(*) c FROM vat_items x JOIN vat_invoices i ON i.id = x.invoice_id WHERE i.direction = 'out' AND x.match_status IN ('unmatched','partial')`).get().c,
    matchPending: db.prepare(`SELECT COUNT(*) c FROM vat_items x JOIN vat_invoices i ON i.id = x.invoice_id WHERE i.direction = 'out' AND x.match_status IS NULL`).get().c,
  };
  const errors = db.prepare(`SELECT * FROM vat_drive_files WHERE status = 'error' ORDER BY processed_at DESC LIMIT 50`).all();
  res.render('manager/vat', {
    title: 'Kho hóa đơn VAT', tab, rows, counts, search: s, errors, driveStatus: drive.status(), aiEnabled: ai.isEnabled(),
    page, pages, total: agg.c, sumAmount: agg.total, pageSize: PAGE_SIZE,
    scripts: tab === 'calc' ? ['/js/vat-calc.js', '/js/vat-calc-page.js'] : [],
  });
});

// Chi tiết 1 mặt hàng VAT đầu vào + lịch sử các lần xuất (kèm hóa đơn bán ra)
router.get('/vat/items/:id', (req, res, next) => {
  const item = db.prepare(`SELECT x.*, i.invoice_number, i.invoice_symbol, i.invoice_date, i.partner_name, i.partner_tax_id, i.drive_link, i.pdf_link, i.id AS inv_id
                           FROM vat_items x JOIN vat_invoices i ON i.id = x.invoice_id WHERE x.id = ? AND i.direction = 'in'`).get(req.params.id);
  if (!item) return next();
  const exports = db.prepare(`SELECT e.*, oi.id AS out_id, oi.invoice_number AS out_number, oi.invoice_symbol AS out_symbol, oi.invoice_date AS out_date,
                                     oi.partner_name AS out_partner, oi.partner_tax_id AS out_tax_id, oi.total_amount AS out_total,
                                     COALESCE(oi.pdf_link, oi.drive_link) AS out_link, ox.unit_price AS out_unit_price, ox.item_name AS out_item_name
                              FROM vat_item_exports e
                              LEFT JOIN vat_invoices oi ON oi.id = e.out_invoice_id
                              LEFT JOIN vat_items ox ON ox.id = e.out_item_id
                              WHERE e.vat_item_id = ? ORDER BY COALESCE(oi.invoice_date, e.created_at), e.id`).all(item.id);
  res.json({ item, exports });
});

router.get('/vat/invoices/:id', (req, res, next) => {
  const inv = db.prepare('SELECT * FROM vat_invoices WHERE id = ?').get(req.params.id);
  if (!inv) return next();
  const items = db.prepare('SELECT * FROM vat_items WHERE invoice_id = ? ORDER BY id').all(inv.id);
  res.json({ invoice: inv, items });
});

router.post('/vat/sync/:direction', (req, res) => {
  const direction = req.params.direction === 'out' ? 'out' : 'in';
  const folder = direction === 'in' ? config.driveVatInputFolderId : config.driveVatOutputFolderId;
  if (!folder) return res.status(400).json({ error: `Chưa cấu hình ${direction === 'in' ? 'DRIVE_VAT_INPUT_FOLDER_ID' : 'DRIVE_VAT_OUTPUT_FOLDER_ID'} trong .env` });
  if (!drive.status().credentials) return res.status(400).json({ error: 'Chưa có file Service Account (credentials/service-account.json)' });
  const { job, started } = vatSync.start(direction, req.user.full_name);
  res.status(started ? 202 : 409).json({ started, job, error: started ? null : 'Đang quét, vui lòng chờ xong rồi bấm lại.' });
});

router.get('/vat/sync/status', (req, res) => res.json(vatSync.status()));

router.post('/vat/sync/reset-errors', (req, res) => {
  const n = vatSync.resetErrors();
  req.flash('success', n ? `Sẽ đọc lại ${n} file lỗi ở lần quét tiếp theo.` : 'Không có file lỗi.');
  res.redirect('/manager/vat');
});

const exportSchema = v.z.object({
  quantity: v.z.coerce.number().positive('Số lượng phải > 0'),
  buyer_name: v.text(200), buyer_tax_id: v.text(20), note: v.text(500),
});

router.post('/vat/items/:id/export', (req, res) => {
  const back = `/manager/vat?tab=stock${req.body.q ? '&q=' + encodeURIComponent(req.body.q) : ''}${Number(req.body.page) > 1 ? '&page=' + Number(req.body.page) : ''}`;
  const { data, error } = v.parse(exportSchema, req.body);
  if (error) { req.flash('error', error); return res.redirect(back); }
  const r = db.transaction(() => {
    const item = db.prepare(`SELECT x.* FROM vat_items x JOIN vat_invoices i ON i.id = x.invoice_id WHERE x.id = ? AND i.direction = 'in'`).get(req.params.id);
    if (!item) return { error: 'Không tìm thấy mặt hàng VAT.' };
    if (data.quantity > item.quantity_remaining + 1e-9) return { error: `Chỉ còn ${fmt.num(item.quantity_remaining)} ${item.unit || ''}.` };
    const remaining = Math.round((item.quantity_remaining - data.quantity) * 1000) / 1000;
    db.prepare('UPDATE vat_items SET quantity_remaining = ?, status = ? WHERE id = ?').run(remaining, remaining <= 0 ? 'depleted' : 'available', item.id);
    db.prepare('INSERT INTO vat_item_exports (vat_item_id, quantity, buyer_name, buyer_tax_id, note, user_name) VALUES (?, ?, ?, ?, ?, ?)')
      .run(item.id, data.quantity, data.buyer_name, data.buyer_tax_id, data.note, req.user.full_name);
    return { item, remaining };
  })();
  if (r.error) req.flash('error', r.error);
  else req.flash('success', `Đã xuất ${fmt.num(data.quantity)} ${r.item.unit || ''} "${r.item.item_name}" — còn ${fmt.num(r.remaining)}${r.remaining <= 0 ? ' (hết)' : ''}.`);
  res.redirect(back);
});

// Hoàn tác 1 lần xuất
router.post('/vat/exports/:id/undo', (req, res) => {
  reconcile.undoExport(req.params.id);
  req.flash('success', 'Đã hoàn tác lần xuất, số lượng đã cộng lại vào tồn kho VAT.');
  res.redirect('/manager/vat?tab=exports');
});

// ---------- Đối chiếu HĐ bán ra với tồn kho VAT ----------
const statsText = r => `khớp ${r.matched}, thiếu một phần ${r.partial}, chưa tìm thấy ${r.unmatched}, dịch vụ ${r.service}`;

router.post('/vat/reconcile', (req, res) => {
  const r = reconcile.reconcile(req.user.full_name);
  req.flash('success', `Đã đối chiếu: ${statsText(r)}.`);
  res.redirect('/manager/vat?tab=match');
});

router.post('/vat/reconcile/reset', (req, res) => {
  const r = reconcile.resetAndReconcile(req.user.full_name);
  req.flash('success', `Đã đối chiếu lại từ đầu: ${statsText(r)}.`);
  res.redirect('/manager/vat?tab=match');
});

// Ứng viên đầu vào cho 1 dòng bán ra (để chọn tay)
router.get('/vat/reconcile/candidates/:id', (req, res, next) => {
  const o = db.prepare(`SELECT x.*, i.invoice_date FROM vat_items x JOIN vat_invoices i ON i.id = x.invoice_id WHERE x.id = ? AND i.direction = 'out'`).get(req.params.id);
  if (!o) return next();
  const ins = db.prepare(`SELECT x.*, i.invoice_date, i.invoice_number, i.partner_name FROM vat_items x JOIN vat_invoices i ON i.id = x.invoice_id
                          WHERE i.direction = 'in' AND x.quantity_remaining > 0`).all();
  res.json({ item: o, candidates: reconcile.candidates(o, ins, 15).map(c => ({ ...c.it, score: Math.round(c.score * 100) })) });
});

router.post('/vat/reconcile/manual', (req, res) => {
  const r = reconcile.manualMatch(Number(req.body.out_item_id), Number(req.body.in_item_id), Number(req.body.quantity) || 0, req.user.full_name);
  if (r.error) req.flash('error', r.error); else req.flash('success', `Đã trừ ${fmt.num(r.got)} vào tồn kho VAT.`);
  res.redirect('/manager/vat?tab=match' + (req.body.page > 1 ? '&page=' + Number(req.body.page) : ''));
});

// ---------- Tính giá bán gồm VAT → xuất Excel lập hóa đơn trên BKAV ----------
const XLSX = require('xlsx');
const vatCalc = require('../../public/js/vat-calc');

// Gợi ý mặt hàng còn tồn kho VAT (gộp các lô cùng tên)
router.get('/vat/calc/search', (req, res) => {
  const q = String(req.query.q || '').trim();
  const limit = req.query.all ? 200 : 15; // all=1: danh sách tồn kho để bấm chọn nhanh
  const items = db.prepare(`SELECT x.item_name AS name, MAX(x.unit) AS unit, SUM(x.quantity_remaining) AS remaining,
      CAST(ROUND(SUM(x.quantity_remaining * x.unit_price) / SUM(x.quantity_remaining)) AS INTEGER) AS cost, MAX(x.vat_rate) AS vat_rate
    FROM vat_items x JOIN vat_invoices i ON i.id = x.invoice_id
    WHERE i.direction = 'in' AND x.status = 'available' AND x.quantity_remaining > 0${q ? ' AND vn(x.item_name) LIKE ?' : ''}
    GROUP BY x.item_name ORDER BY MAX(i.invoice_date) DESC LIMIT ${limit}`).all(...(q ? [`%${db.vn(q)}%`] : []));
  res.json({ items });
});

const calcSchema = v.z.object({
  rate: v.z.coerce.number().refine(n => [0, 5, 8, 10].includes(n), 'Thuế suất không hợp lệ'),
  target: v.z.coerce.number().min(0).max(1e12).default(0),
  rows: v.z.array(v.z.object({
    name: v.z.string().max(500), unit: v.z.string().max(50).optional(), qty: v.z.coerce.number().min(0).max(1e6),
    price: v.z.coerce.number().min(0).max(1e12), cost: v.z.coerce.number().min(0).max(1e12).optional(),
  })).max(200),
});

router.post('/vat/calc/export', (req, res) => {
  let body;
  try { body = JSON.parse(req.body.payload || '{}'); } catch { body = null; }
  const { data, error } = body ? v.parse(calcSchema, body) : { error: 'Dữ liệu không hợp lệ' };
  if (error) { req.flash('error', error); return res.redirect('/manager/vat?tab=calc'); }
  const r = vatCalc.calc(data.rows, { rate: data.rate, target: data.target });
  if (!r.lines.length) { req.flash('error', 'Chưa có mặt hàng nào.'); return res.redirect('/manager/vat?tab=calc'); }
  // Chỉ hàng hóa và giá — thông tin khách hàng điền trên BKAV
  const head = ['STT', 'Tên hàng hóa, dịch vụ', 'Đơn vị tính', 'Số lượng', 'Đơn giá', 'Thành tiền', 'Thuế suất (%)', 'Tiền thuế GTGT', 'Tổng tiền thanh toán'];
  const aoa = [head, ...r.lines.map((l, i) => [i + 1, l.name, l.unit, l.qty, l.price, l.amount, r.rate, l.tax, l.total])];
  aoa.push([], ['', 'Cộng', '', '', '', r.amount, '', r.tax, r.total]);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [5, 45, 10, 9, 13, 14, 9, 13, 15].map(wch => ({ wch }));
  for (let i = 1; i < aoa.length; i++) ['E', 'F', 'H', 'I'].forEach(c => { const cell = ws[`${c}${i + 1}`]; if (cell && typeof cell.v === 'number') cell.z = Number.isInteger(cell.v) ? '#,##0' : '#,##0.####'; });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'HoaDon');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  const day = fmt.todayYmd().replace(/-/g, '');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="hoadon-${day}-${r.total}d.xlsx"`);
  res.send(buf);
});

module.exports = router;

'use strict';
// Bảng kê thu mua hàng hóa, dịch vụ mua vào không có hóa đơn — Mẫu số 02/TNDN (Thông tư 20/2026/TT-BTC,
// áp dụng cho giao dịch từ 12/03/2026, thay Mẫu 01/TNDN). Lập theo thứ tự thời gian mua, tổng hợp hằng tháng.
// Dòng tự thêm khi in Hợp đồng mua bán có Bên A là công ty (fromContract).
const db = require('../db');

const q = {
  month: db.prepare(`SELECT * FROM purchase_list WHERE substr(buy_date, 1, 7) = ? ORDER BY buy_date, id`),
  months: db.prepare(`SELECT substr(buy_date, 1, 7) AS ym, COUNT(*) AS n, SUM(total) AS total FROM purchase_list GROUP BY ym ORDER BY ym DESC LIMIT 36`),
  get: db.prepare('SELECT * FROM purchase_list WHERE id = ?'),
  ins: db.prepare(`INSERT INTO purchase_list (buy_date, seller_name, seller_addr, seller_id_no, seller_phone, item_name, quantity, unit_price, total, note, contract_uid, created_by)
                   VALUES (@buy_date, @seller_name, @seller_addr, @seller_id_no, @seller_phone, @item_name, @quantity, @unit_price, @total, @note, @contract_uid, @created_by)`),
  upd: db.prepare(`UPDATE purchase_list SET buy_date = @buy_date, seller_name = @seller_name, seller_addr = @seller_addr, seller_id_no = @seller_id_no,
                   seller_phone = @seller_phone, item_name = @item_name, quantity = @quantity, unit_price = @unit_price, total = @total, note = @note WHERE id = @id`),
  del: db.prepare('DELETE FROM purchase_list WHERE id = ?'),
  delUid: db.prepare('DELETE FROM purchase_list WHERE contract_uid = ?'),
  countUid: db.prepare('SELECT COUNT(*) AS n FROM purchase_list WHERE contract_uid = ?'),
};

const str = (v, max) => { const s = String(v == null ? '' : v).trim().slice(0, max); return s || null; };
const int = v => { const n = Math.round(Number(String(v == null ? '' : v).replace(/[^\d.-]/g, ''))); return Number.isFinite(n) && n > 0 ? n : null; };
const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) ? n : null; };

// Kiểm tra 1 dòng nhập tay; trả { row } hoặc { error }
function clean(b) {
  const row = {
    buy_date: /^\d{4}-\d{2}-\d{2}$/.test(b.buy_date || '') ? b.buy_date : null,
    seller_name: str(b.seller_name, 120), seller_addr: str(b.seller_addr, 250), seller_id_no: str(b.seller_id_no, 20),
    seller_phone: str(b.seller_phone, 20), item_name: str(b.item_name, 300), quantity: str(b.quantity, 30) || '1',
    unit_price: int(b.unit_price), total: int(b.total), note: str(b.note, 300),
  };
  if (!row.buy_date) return { error: 'Chọn ngày mua.' };
  if (!row.seller_name) return { error: 'Nhập tên người bán.' };
  if (!row.item_name) return { error: 'Nhập tên hàng hóa, dịch vụ.' };
  const qn = num(row.quantity);
  if (!row.total) row.total = row.unit_price && qn ? Math.round(row.unit_price * qn) : 0;
  if (!row.total) return { error: 'Nhập đơn giá hoặc tổng giá thanh toán.' };
  return { row };
}

function add(b, who) {
  const { row, error } = clean(b);
  if (error) throw Object.assign(new Error(error), { status: 422 });
  return q.ins.run({ ...row, contract_uid: null, created_by: who || null }).lastInsertRowid;
}
function update(id, b) {
  if (!q.get.get(id)) throw Object.assign(new Error('Không tìm thấy dòng này.'), { status: 404 });
  const { row, error } = clean(b);
  if (error) throw Object.assign(new Error(error), { status: 422 });
  q.upd.run({ ...row, id });
}
function remove(id) { q.del.run(id); }

// Hợp đồng mua bán (dữ liệu nháp từ public/js/contract.js) → các dòng bảng kê.
// Chỉ khi Bên A là công ty; đổi sang cá nhân thì gỡ các dòng đã thêm của hợp đồng đó.
// Trả { added, removed, month }
function fromContract(d, who) {
  const uid = str(d && d.uid, 40);
  if (!uid) return { added: 0, removed: 0 };
  const items = (Array.isArray(d.items) ? d.items : []).filter(it => it && str(it.name, 300) && int(it.price));
  const b = d.b || {};
  const company = d.party === 'company' && str(b.name, 120) && items.length;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(d.date || '') ? d.date : null;
  let removed = 0, added = 0;
  db.transaction(() => {
    removed = q.countUid.get(uid).n;
    q.delUid.run(uid);
    if (!company || !date) return;
    const ref = `HĐMB số ${str(d.no, 20) || '…'}/${date.slice(0, 4)}`;
    for (const it of items) {
      const qty = Math.max(1, Math.round(Number(it.qty) || 1));
      const price = int(it.price);
      q.ins.run({
        buy_date: date, seller_name: str(b.name, 120), seller_addr: str(b.addr, 250) || str(b.cur, 250), seller_id_no: str(b.idNo, 20),
        seller_phone: str(b.phone, 20), item_name: str(it.name, 300), quantity: String(qty), unit_price: price, total: price * qty,
        note: [ref, str(it.sn, 100) ? 'S/N ' + str(it.sn, 100) : null, str(b.bank, 40) ? 'Chuyển khoản' : null].filter(Boolean).join(' · ').slice(0, 300),
        contract_uid: uid, created_by: who || null,
      });
      added++;
    }
  })();
  return { added, removed: Math.max(0, removed - added), month: date ? date.slice(0, 7) : null };
}

module.exports = {
  list: ym => q.month.all(ym),
  months: () => q.months.all(),
  get: id => q.get.get(id),
  add, update, remove, fromContract,
};

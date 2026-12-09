-- Bảng kê thu mua hàng hóa, dịch vụ mua vào không có hóa đơn (Mẫu 02/TNDN, Thông tư 20/2026/TT-BTC) — của công ty.
-- Mỗi dòng = 1 món mua của người bán không có hóa đơn. contract_uid: dòng tự thêm từ Hợp đồng mua bán (Bên A = công ty),
-- in lại hợp đồng thì thay các dòng cùng uid (không nhân đôi). Tiền INTEGER VNĐ; buy_date YYYY-MM-DD (giờ VN).
CREATE TABLE purchase_list (
  id INTEGER PRIMARY KEY,
  buy_date TEXT NOT NULL,
  seller_name TEXT NOT NULL,
  seller_addr TEXT,
  seller_id_no TEXT,
  seller_phone TEXT,
  item_name TEXT NOT NULL,
  quantity TEXT NOT NULL DEFAULT '1',
  unit_price INTEGER,
  total INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  contract_uid TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_purchase_list_date ON purchase_list(buy_date);
CREATE INDEX idx_purchase_list_uid ON purchase_list(contract_uid);

-- Hàng chờ nhập (đặt hàng cho cấu hình Build PC): món trong cấu hình chưa đủ trong kho -> bấm "Nhập hàng" -> 1 dòng chờ.
-- Khi hàng về (nhập kho bằng bất kỳ cách nào, tên hàng ghép được với linh kiện) -> tự gắn món kho vào dòng chờ (stock_order_items),
-- giữ serial cho cấu hình đó; đủ số lượng -> status 'received'.
CREATE TABLE stock_orders (
  id INTEGER PRIMARY KEY,
  build_id INTEGER REFERENCES pc_builds(id) ON DELETE SET NULL,
  part_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  condition TEXT,
  qty INTEGER NOT NULL DEFAULT 1,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'received', 'cancelled')),
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  done_at TEXT
);
CREATE INDEX idx_stock_orders_status ON stock_orders(status, part_id);
CREATE INDEX idx_stock_orders_build ON stock_orders(build_id);
CREATE TABLE stock_order_items (
  order_id INTEGER NOT NULL REFERENCES stock_orders(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL UNIQUE REFERENCES inventory_items(id) ON DELETE CASCADE,
  PRIMARY KEY (order_id, item_id)
);

-- Báo giá đối tác (Google Sheet / Excel trên Drive) = 1 "kho" riêng trong Giá linh kiện, tự cập nhật giá.
-- Giá trong file là GIÁ NHẬP (chỉ quản lý thấy); giá bán = giá nhập + mức cộng theo nhóm, làm tròn lên bội số round_to.
CREATE TABLE price_feeds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,                          -- tên kho hiện trên web, VD "Hà Duy"
  partner_id INTEGER REFERENCES partners(id) ON DELETE SET NULL,
  file_id TEXT NOT NULL,                       -- ID file trên Google Drive (tài khoản dịch vụ phải xem được)
  default_condition TEXT NOT NULL DEFAULT 'New',
  default_warranty INTEGER DEFAULT 36,         -- tháng
  default_markup INTEGER NOT NULL DEFAULT 250000, -- nhóm chưa đặt mức cộng
  round_to INTEGER NOT NULL DEFAULT 50000,
  enabled INTEGER NOT NULL DEFAULT 1,
  file_name TEXT,
  content_hash TEXT,                           -- so nội dung để biết đối tác đổi giá (IMPORTRANGE không đổi giờ sửa file)
  item_count INTEGER NOT NULL DEFAULT 0,
  last_check_at TEXT,
  last_change_at TEXT,
  last_error TEXT,
  last_summary TEXT,                           -- tóm tắt lần thay đổi gần nhất
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Mức cộng theo nhóm (category như trên web: CPU, RAM, Chuột...)
CREATE TABLE price_feed_markups (
  feed_id INTEGER NOT NULL REFERENCES price_feeds(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  amount INTEGER NOT NULL,
  PRIMARY KEY (feed_id, category)
);

ALTER TABLE pc_parts ADD COLUMN feed_id INTEGER REFERENCES price_feeds(id) ON DELETE CASCADE; -- NULL = hàng của tiệm
ALTER TABLE pc_parts ADD COLUMN cost_price INTEGER;            -- giá nhập từ file đối tác
ALTER TABLE pc_parts ADD COLUMN price_manual INTEGER NOT NULL DEFAULT 0; -- 1 = giá bán sửa tay, đồng bộ không ghi đè
ALTER TABLE pc_parts ADD COLUMN gone_at TEXT;                  -- đối tác bỏ khỏi file (hết hàng) -> ẩn khỏi Build PC
ALTER TABLE pc_parts ADD COLUMN feed_cost_prev INTEGER;        -- giá nhập trước lần đổi gần nhất (hiện mũi tên tăng/giảm)
ALTER TABLE pc_parts ADD COLUMN feed_changed_at TEXT;
CREATE INDEX idx_pc_parts_feed ON pc_parts(feed_id);

-- Lịch sử đổi giá hàng đối tác
CREATE TABLE pc_part_price_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  part_id INTEGER NOT NULL REFERENCES pc_parts(id) ON DELETE CASCADE,
  cost_from INTEGER,
  cost_to INTEGER,
  price_from INTEGER,
  price_to INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_pc_price_log_part ON pc_part_price_log(part_id, created_at);

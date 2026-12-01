-- Kho: ô Cấu hình cho laptop (lấy từ báo cáo "Kiểm tra cấu hình máy" hoặc gõ tay).
-- Báo cáo kiểm tra gắn được vào món trong kho (gắn rồi thì giữ luôn, không tự xóa sau 1 ngày).
-- Không còn gắn báo cáo vào task từ trang chi tiết task — chỉ chọn lúc Nhận máy.
ALTER TABLE inventory_items ADD COLUMN specs TEXT;
ALTER TABLE pc_reports ADD COLUMN inventory_id INTEGER REFERENCES inventory_items(id) ON DELETE SET NULL;
CREATE INDEX idx_pc_reports_inventory ON pc_reports(inventory_id);

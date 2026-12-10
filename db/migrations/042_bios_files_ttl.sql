-- 042: Fix BIOS — file tải lên / file kết quả chỉ lưu tạm 24 giờ (tự xóa khỏi đĩa, giữ dòng nhật ký)
ALTER TABLE bios_files ADD COLUMN expires_at TEXT;
ALTER TABLE bios_files ADD COLUMN deleted_at TEXT;
UPDATE bios_files SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+1 day');
CREATE INDEX idx_bios_files_expires ON bios_files(expires_at) WHERE deleted_at IS NULL;

-- Phiếu nhận máy bảo hành: trỏ về phiếu sửa gốc (máy đã trả)
ALTER TABLE tasks ADD COLUMN warranty_of INTEGER REFERENCES tasks(id) ON DELETE SET NULL;
CREATE INDEX idx_tasks_warranty_of ON tasks(warranty_of) WHERE warranty_of IS NOT NULL;

-- 038: Thống kê kỹ thuật — giờ bắt đầu sửa / sửa xong của phiếu, % hoa hồng từng người. Chỉ thêm, không xóa dữ liệu cũ.
ALTER TABLE tasks ADD COLUMN started_at TEXT;  -- bấm "Bắt đầu sửa" (lần đầu)
ALTER TABLE tasks ADD COLUMN done_at TEXT;     -- bấm "Sửa xong" / "Không sửa được" (lần gần nhất); "Sửa lại" -> NULL
ALTER TABLE users ADD COLUMN commission_pct REAL NOT NULL DEFAULT 0; -- % hoa hồng trên tiền phiếu đã trả

-- Bù cho phiếu cũ từ thông báo đã lưu (link /staff/tasks/<id>)
UPDATE tasks SET started_at = (SELECT MIN(n.created_at) FROM notifications n WHERE n.type = 'task_processing' AND n.link = '/staff/tasks/' || tasks.id)
  WHERE started_at IS NULL AND status IN ('processing','done','unrepairable','completed');
UPDATE tasks SET done_at = (SELECT MAX(n.created_at) FROM notifications n WHERE n.type IN ('task_done','task_unrepairable') AND n.link = '/staff/tasks/' || tasks.id)
  WHERE done_at IS NULL AND status IN ('done','unrepairable','completed');

CREATE INDEX idx_tasks_assigned_created ON tasks(assigned_to, created_at);
CREATE INDEX idx_tasks_completed_at ON tasks(completed_at) WHERE completed_at IS NOT NULL;
CREATE INDEX idx_tasks_done_at ON tasks(done_at) WHERE done_at IS NOT NULL;

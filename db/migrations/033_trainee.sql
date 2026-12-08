-- Học viên (Đào tạo - HTKT): tài khoản role 'staff' + trainee = 1 -> chỉ vào được /staff/training (middleware/auth.js traineeGuard).
-- Không đổi CHECK role của bảng users (SQLite phải dựng lại bảng, khóa ngoại SET NULL sẽ xóa liên kết task).
ALTER TABLE users ADD COLUMN trainee INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN rules_accepted_at TEXT;      -- lần đồng ý nội quy học viên gần nhất
ALTER TABLE users ADD COLUMN training_seen_at TEXT;       -- lần cuối mở mục Đào tạo (theo dõi học viên)

-- Tiến độ học: bài nào đã đánh dấu "đã học"
CREATE TABLE kb_progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id INTEGER NOT NULL REFERENCES kb_lessons(id) ON DELETE CASCADE,
  done_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, lesson_id)
);

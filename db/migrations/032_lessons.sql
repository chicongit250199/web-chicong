-- Đào tạo - HTKT → Giáo trình: mỗi dòng 1 bài (nội dung dạng markdown rút gọn, xem services/lessons.js).
-- Nạp lần đầu từ content/giao-trinh-main.md khi bảng trống; quản lý sửa trên web.
CREATE TABLE kb_lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course TEXT NOT NULL DEFAULT 'main',         -- giáo trình (sau này thêm: bga, ...)
  chapter TEXT NOT NULL,
  chapter_sort INTEGER NOT NULL DEFAULT 0,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX idx_kb_lessons_order ON kb_lessons(course, chapter_sort, sort);

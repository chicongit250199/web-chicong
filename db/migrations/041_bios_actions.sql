-- 041: Fix BIOS — bỏ ràng buộc CHECK danh sách thao tác (thêm ME sạch, BIOS VGA...) để sau này thêm thao tác không phải tạo lại bảng
CREATE TABLE bios_jobs_new (
  id          INTEGER PRIMARY KEY,
  action      TEXT NOT NULL,   -- analyze, compare, transplant, find, info, me_replace, vga, vga_edit, vga_extract, vga_replace
  task_id     INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  staff_name  TEXT,
  file1_id    INTEGER REFERENCES bios_files(id),
  file1_name  TEXT,
  file2_id    INTEGER REFERENCES bios_files(id),
  file2_name  TEXT,
  output_id   INTEGER REFERENCES bios_files(id),
  region      TEXT,
  query       TEXT,
  result      TEXT,
  error       TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO bios_jobs_new SELECT * FROM bios_jobs;
DROP TABLE bios_jobs;
ALTER TABLE bios_jobs_new RENAME TO bios_jobs;
CREATE INDEX idx_bios_jobs_task ON bios_jobs(task_id) WHERE task_id IS NOT NULL;
CREATE INDEX idx_bios_jobs_created ON bios_jobs(created_at);

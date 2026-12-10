-- 040: Fix BIOS — thêm thao tác 'info' (chuyển thông tin máy: SN, MAC, key OEM từ dump lỗi sang file chạy ok)
-- SQLite không sửa được CHECK -> tạo lại bảng, giữ nguyên dữ liệu
CREATE TABLE bios_jobs_new (
  id          INTEGER PRIMARY KEY,
  action      TEXT NOT NULL CHECK (action IN ('analyze','compare','transplant','find','info')),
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

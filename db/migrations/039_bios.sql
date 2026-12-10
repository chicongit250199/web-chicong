-- 039: Fix BIOS — file đã tải lên / tạo ra (lưu theo sha1 ở data/bios/, không bao giờ ghi đè hay xóa) và nhật ký từng lần xử lý
CREATE TABLE bios_files (
  id         INTEGER PRIMARY KEY,
  sha1       TEXT NOT NULL UNIQUE,
  size       INTEGER NOT NULL,
  orig_name  TEXT,                 -- tên file lúc tải lên lần đầu (file kết quả: <tên gốc>_<vùng>_fixed.bin)
  kind       TEXT NOT NULL DEFAULT 'upload' CHECK (kind IN ('upload','result')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE bios_jobs (
  id          INTEGER PRIMARY KEY,
  action      TEXT NOT NULL CHECK (action IN ('analyze','compare','transplant','find')),
  task_id     INTEGER REFERENCES tasks(id) ON DELETE SET NULL,  -- phiếu nhận máy (không bắt buộc)
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  staff_name  TEXT,
  file1_id    INTEGER REFERENCES bios_files(id),  -- file kiểm tra / file A / file cần sửa
  file1_name  TEXT,
  file2_id    INTEGER REFERENCES bios_files(id),  -- file B / donor
  file2_name  TEXT,
  output_id   INTEGER REFERENCES bios_files(id),  -- file kết quả (chép vùng)
  region      TEXT,
  query       TEXT,
  result      TEXT,                               -- JSON kết quả (rút gọn)
  error       TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_bios_jobs_task ON bios_jobs(task_id) WHERE task_id IS NOT NULL;
CREATE INDEX idx_bios_jobs_created ON bios_jobs(created_at);

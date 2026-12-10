-- Ổ kho (HDD chia sẻ Samba): thông tin thêm cho tài khoản chia sẻ (tài khoản thật nằm trong Samba, quản lý qua /usr/local/sbin/kho-admin)
CREATE TABLE IF NOT EXISTS kho_accounts (
  name          TEXT PRIMARY KEY,
  full_name     TEXT,
  user_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  note          TEXT,
  created_by    TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  pw_changed_at TEXT
);
CREATE TABLE IF NOT EXISTS kho_log (
  id      INTEGER PRIMARY KEY,
  at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  by_name TEXT,
  action  TEXT NOT NULL,
  target  TEXT,
  detail  TEXT
);

-- Đào tạo - HTKT: nguồn tra cứu (disk server, Telegram, web...) + thư viện tài liệu học / BIOS / schematic
CREATE TABLE kb_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'web',          -- disk | telegram | web
  url TEXT NOT NULL DEFAULT '',              -- link; có {q} thì thay bằng từ khóa tìm. Rỗng = chưa gắn link
  note TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);
INSERT INTO kb_sources (name, kind, url, note, sort) VALUES
  ('Disk server', 'disk', '', 'BIOS, schematic, boardview trên disk server của tiệm — gắn link khi hoàn thiện', 0),
  ('Google: BIOS', 'web', 'https://www.google.com/search?q={q}+bios+bin', '', 10),
  ('Google: Schematic / Boardview', 'web', 'https://www.google.com/search?q={q}+schematic+boardview+pdf', '', 11),
  ('Telegram (Google site:t.me)', 'telegram', 'https://www.google.com/search?q=site:t.me+{q}', 'Kênh Telegram công khai: thêm nguồn dạng https://t.me/s/<tên kênh>?q={q}', 20),
  ('Badcaps forum', 'web', 'https://www.google.com/search?q=site:badcaps.net+{q}', '', 30),
  ('YouTube', 'web', 'https://www.youtube.com/results?search_query={q}', '', 40);

CREATE TABLE kb_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL DEFAULT 'learn',    -- learn | bios | schematic | guide | tool | other
  title TEXT NOT NULL,
  url TEXT,
  note TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_kb_docs_cat ON kb_docs(category);

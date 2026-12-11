-- Đào tạo - HTKT → Tra cứu: 2 kênh Telegram (theo file Data\Link Tele.txt trên Data Server)
INSERT INTO kb_sources (name, kind, url, note, sort)
SELECT 'Telegram: BIOS Archive', 'telegram', 'https://t.me/biosarchive', 'Kênh BIOS', 21
WHERE NOT EXISTS (SELECT 1 FROM kb_sources WHERE url = 'https://t.me/biosarchive');
INSERT INTO kb_sources (name, kind, url, note, sort)
SELECT 'Telegram: Schematics Laptop', 'telegram', 'https://t.me/schematicslaptop', 'Kênh Schematic / Boardview', 22
WHERE NOT EXISTS (SELECT 1 FROM kb_sources WHERE url = 'https://t.me/schematicslaptop');

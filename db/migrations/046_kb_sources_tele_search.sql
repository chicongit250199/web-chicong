-- 2 kênh Telegram: tìm thẳng theo từ khóa trên trang xem trước của kênh (t.me/s/<kênh>?q=…), không cần mở app
UPDATE kb_sources SET url = 'https://t.me/s/biosarchive?q={q}' WHERE url = 'https://t.me/biosarchive';
UPDATE kb_sources SET url = 'https://t.me/s/schematicslaptop?q={q}' WHERE url = 'https://t.me/schematicslaptop';

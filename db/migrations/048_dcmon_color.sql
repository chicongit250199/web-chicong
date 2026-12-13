-- DC Monitor: màu từng kênh (giống màu que đo), chu kỳ gửi mặc định 500 ms
ALTER TABLE dcmon_channels ADD COLUMN color TEXT;
UPDATE dcmon_devices SET interval_ms = 500;

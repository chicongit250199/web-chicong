-- DC Monitor (ESP32 + nhiều INA226 đo áp DC) — services/dcmon.js
-- Số đo không nằm ở đây: lưu riêng data/dcmon.db (trung bình 10 s, giữ 30 ngày) để DB chính không phình.
CREATE TABLE dcmon_devices (
  id          TEXT PRIMARY KEY,                 -- mã thiết bị ESP gửi lên (theo MAC)
  name        TEXT NOT NULL DEFAULT 'DC Monitor',
  fw          TEXT,
  ip          TEXT,
  interval_ms INTEGER NOT NULL DEFAULT 1000,    -- chu kỳ ESP gửi số đo
  last_seen   TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Mỗi kênh = 1 module INA226, nhận theo địa chỉ I2C (0x40–0x4F)
CREATE TABLE dcmon_channels (
  device_id  TEXT NOT NULL REFERENCES dcmon_devices(id) ON DELETE CASCADE,
  addr       INTEGER NOT NULL,
  name       TEXT NOT NULL DEFAULT '',
  enabled    INTEGER NOT NULL DEFAULT 1,
  gain       REAL NOT NULL DEFAULT 1,
  offset     REAL NOT NULL DEFAULT 0,
  alarm_min  REAL,
  alarm_max  REAL,
  present    INTEGER NOT NULL DEFAULT 1,        -- ESP còn thấy module này ở lần kết nối gần nhất
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (device_id, addr)
);

CREATE TABLE dcmon_log (
  id         INTEGER PRIMARY KEY,
  device_id  TEXT,
  kind       TEXT NOT NULL,                     -- connect / disconnect / config / alarm / cmd / esp
  message    TEXT NOT NULL,
  user_name  TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_dcmon_log_dev ON dcmon_log (device_id, id);

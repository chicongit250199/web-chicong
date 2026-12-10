-- 037: Build PC — nhận cọc trước khi chốt bán. Tiền cọc CHƯA tính doanh thu; lúc chốt bán ghi đủ doanh thu đơn, phiếu in trừ cọc.
-- pc_builds.deposit = tổng các lần cọc (cập nhật mỗi lần thêm / hủy)
CREATE TABLE pc_build_deposits (
  id             INTEGER PRIMARY KEY,
  build_id       INTEGER NOT NULL REFERENCES pc_builds(id) ON DELETE CASCADE,
  amount         INTEGER NOT NULL,
  payment_method TEXT NOT NULL,          -- cash / transfer
  note           TEXT,
  staff_name     TEXT,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_pc_build_deposits_build ON pc_build_deposits(build_id);
CREATE INDEX idx_pc_build_deposits_day ON pc_build_deposits(date(created_at, '+7 hours'));

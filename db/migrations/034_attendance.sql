-- Chấm công: ngày nào tài khoản có thao tác trên web (mở trang / gửi form) thì tính là có đi làm.
-- day = ngày giờ VN (YYYY-MM-DD); first_at / last_at ISO UTC; hits = số thao tác (ghi gộp, tối đa 1 lần/phút)
CREATE TABLE user_activity (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  first_at TEXT NOT NULL,
  last_at TEXT NOT NULL,
  hits INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, day)
);
CREATE INDEX idx_user_activity_day ON user_activity(day);

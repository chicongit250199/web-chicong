// Thống kê kỹ thuật: sửa % hoa hồng ngay trên bảng xếp hạng
window.techCommission = function () {
  return {
    msg: '', err: '',
    save: function (uid, e) {
      var self = this; this.msg = ''; this.err = '';
      api('/staff/tech-stats/commission', { method: 'POST', body: { user_id: uid, pct: e.target.value } })
        .then(function (d) { e.target.value = d.pct; self.msg = 'Đã lưu ' + d.pct + '% — tải lại trang để tính lại hoa hồng.'; })
        .catch(function (er) { self.err = er.message; });
    },
  };
};

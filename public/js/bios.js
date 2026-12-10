// Fix BIOS: 4 tab (kiểm tra / so sánh / chép vùng / tìm chuỗi), gắn phiếu nhận máy, gửi file lên web (web chuyển sang dịch vụ BIOS)
window.biosPage = function (o) {
  var suggest = window.suggester();
  return {
    tab: o.tab, task: o.task, maxMb: o.maxMb, busy: false, err: '', res: {}, lastJob: null,
    tq: '', tItems: [], tOpen: false, timer: null,
    setTab: function (t) { this.tab = t; this.err = ''; history.replaceState(null, '', '?tab=' + t + (this.task ? '&task=' + this.task.id : '')); },
    searchTask: function () {
      var self = this; clearTimeout(this.timer);
      if (!this.tq.trim()) { suggest.cancel(); this.tItems = []; return; }
      this.timer = setTimeout(function () {
        suggest('/staff/api/bios/tasks?q=' + encodeURIComponent(self.tq.trim()), function (e, d) { if (!e) { self.tItems = d.items; self.tOpen = true; } });
      }, 200);
    },
    run: function (action, form) {
      var self = this;
      this.err = '';
      var fd = new FormData(form);
      var big = Array.prototype.some.call(form.querySelectorAll('input[type=file]'), function (i) { return i.files[0] && i.files[0].size > self.maxMb * 1048576; });
      if (big) { this.err = 'File quá lớn (tối đa ' + this.maxMb + ' MB).'; return; }
      if (this.task) fd.append('task_id', this.task.id);
      this.busy = true;
      var r = Object.assign({}, this.res); delete r[action]; this.res = r;
      api('/staff/bios/' + action, { method: 'POST', body: fd })
        .then(function (d) {
          self.lastJob = d; var x = Object.assign({}, self.res); x[action] = d; self.res = x;
          if (action === 'transplant' && d.download) window.location = d.download; // tải file kết quả
        })
        .catch(function (e) { self.err = e.message; })
        .finally(function () { self.busy = false; });
    },
    savedText: function () { return this.lastJob ? 'Đã lưu nhật ký #' + this.lastJob.job_id + (this.task ? ' — gắn phiếu ' + this.task.ticket_code : '') + '. Tải lại trang để thấy trong lịch sử.' : ''; },
    isBad: function (w) { return /toàn|rỗng|ME trống|BIOS trống/.test(w); },
    hex: function (n) { return '0x' + Number(n).toString(16).toUpperCase().padStart(6, '0'); },
    size: function (n) { return n >= 1048576 ? (Math.round(n / 104857.6) / 10) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' B'; },
    fmtNum: function (n) { return Number(n).toLocaleString('vi-VN'); },
  };
};

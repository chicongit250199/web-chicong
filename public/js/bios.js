// Fix BIOS: 4 tab (kiểm tra / so sánh / chép vùng / tìm chuỗi), gắn phiếu nhận máy, gửi file lên web (web chuyển sang dịch vụ BIOS)
window.biosPage = function (o) {
  var suggest = window.suggester();
  return {
    tab: o.tab, task: o.task, maxMb: o.maxMb, busy: false, err: '', res: {}, lastJob: null,
    tq: '', tItems: [], tOpen: false, timer: null,
    // Chuyển thông tin máy: mẫu trường theo hãng (thuật toán chung, chỉ khác tên trường / độ dài)
    VENDORS: {
      dell: { name: 'Dell', fields: [['Service Tag', '7 ký tự, VD 5CG1A23'], ['Asset Tag', 'nếu có']] },
      hp: { name: 'HP', fields: [['Serial number', '10 ký tự, VD 5CD1234ABC'], ['Product number', 'VD 2Z7B5PA']] },
      lenovo: { name: 'Lenovo', fields: [['Serial', '8 ký tự, VD PF2ABCDE'], ['MTM (Model)', 'VD 20L5S0XX00']] },
      other: { name: 'Asus / Acer / khác', fields: [['Serial number', 'SN trên tem']] },
    },
    info: { vendor: 'dell', strings: [], mac: true, mac_value: '', key: true, plan: null, read: null, hasNew: false, files: null, done: null },
    setVendor: function (k) {
      this.info.vendor = k; this.info.plan = null;
      var keep = this.info.strings.filter(function (s) { return s.label === 'Chuỗi khác' && s.value; });
      this.info.strings = this.VENDORS[k].fields.map(function (f) { return { label: f[0], hint: f[1], value: '', donor: '' }; }).concat(keep);
    },
    infoSpec: function () {
      return { mac: this.info.mac, mac_value: this.info.mac_value, key: this.info.key,
        strings: this.info.strings.map(function (s) { return { label: s.label, value: s.value.trim().toUpperCase(), donor: s.donor.trim().toUpperCase() }; }).filter(function (s) { return s.value; }) };
    },
    infoPreview: function (form) {
      var self = this; this.err = '';
      var big = Array.prototype.some.call(form.querySelectorAll('input[type=file]'), function (i) { return i.files[0] && i.files[0].size > self.maxMb * 1048576; });
      if (big) { this.err = 'File quá lớn (tối đa ' + this.maxMb + ' MB).'; return; }
      var fd = new FormData(), nf = form.querySelector('input[name=new]').files[0];
      fd.append('old', form.querySelector('input[name=old]').files[0]);
      this.busy = true; this.info.plan = null; this.info.read = null; this.info.done = null;
      if (!nf) { // chỉ có dump: đọc thông tin
        if (this.task) fd.append('task_id', this.task.id);
        fd.append('spec', JSON.stringify(this.infoSpec()));
        return api('/staff/bios/info/read', { method: 'POST', body: fd })
          .then(function (d) { self.info.read = d; self.lastJob = d; })
          .catch(function (e) { self.err = e.message; })
          .finally(function () { self.busy = false; });
      }
      fd.append('new', nf);
      fd.append('spec', JSON.stringify(this.infoSpec()));
      api('/staff/bios/info/preview', { method: 'POST', body: fd })
        .then(function (d) { self.info.files = { old: d.old_file, new: d.new_file }; self.info.plan = d; })
        .catch(function (e) { self.err = e.message; })
        .finally(function () { self.busy = false; });
    },
    infoApply: function () {
      var self = this; this.err = '';
      var body = Object.assign(this.infoSpec(), { old_id: this.info.files.old.id, new_id: this.info.files.new.id, old_name: this.info.files.old.name, new_name: this.info.files.new.name });
      if (this.task) body.task_id = this.task.id;
      this.busy = true;
      api('/staff/bios/info/apply', { method: 'POST', body: body })
        .then(function (d) { self.info.done = d; self.lastJob = d; window.location = d.download; })
        .catch(function (e) { self.err = e.message; })
        .finally(function () { self.busy = false; });
    },
    init: function () { this.setVendor('dell'); },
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

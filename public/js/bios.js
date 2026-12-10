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
    // ---- BIOS VGA ----
    VGA_FIELDS: [['tdp', 'TDP', 'W'], ['tdc', 'TDC', 'A'], ['max_power', 'Công suất tối đa', 'W'], ['power_limit_pct', 'Giới hạn OD', '%'], ['tjmax', 'Nhiệt tối đa', '°C'], ['shutdown_temp', 'Nhiệt tự tắt', '°C']],
    vga: { data: null, file: null, forms: [], result: null },
    vgaForm: function (r) {
      if (!r.editable) return null;
      var p = r.polaris, f = {};
      this.VGA_FIELDS.forEach(function (x) { f[x[0]] = p[x[0]]; });
      f.sclk = p.sclk.map(function (s) { return s.mhz; }); f.mclk = p.mclk.map(function (s) { return s.mhz; }); f.vddc = p.vddc.map(function (s) { return s.mv; });
      return f;
    },
    vgaReset: function (i) { this.vga.forms.splice(i, 1, this.vgaForm(this.vga.data.roms[i])); },
    vgaRead: function (form) {
      var self = this; this.err = '';
      var f = form.querySelector('input[type=file]').files[0];
      if (f && f.size > this.maxMb * 1048576) { this.err = 'File quá lớn (tối đa ' + this.maxMb + ' MB).'; return; }
      var fd = new FormData(form); if (this.task) fd.append('task_id', this.task.id);
      this.busy = true; this.vga = { data: null, file: null, forms: [], result: null };
      api('/staff/bios/vga/read', { method: 'POST', body: fd })
        .then(function (d) { self.vga = { data: d, file: d.file, forms: d.roms.map(self.vgaForm.bind(self)), result: null }; self.lastJob = d; })
        .catch(function (e) { self.err = e.message; })
        .finally(function () { self.busy = false; });
    },
    vgaPost: function (url, body) {
      var self = this; this.err = ''; this.busy = true; this.vga.result = null;
      if (!(body instanceof FormData)) { body = Object.assign({ file_id: this.vga.file.id, name: this.vga.file.name }, body); if (this.task) body.task_id = this.task.id; }
      api(url, { method: 'POST', body: body })
        .then(function (d) { self.vga.result = d; window.location = d.download; })
        .catch(function (e) { self.err = e.message; })
        .finally(function () { self.busy = false; });
    },
    vgaEdit: function (i) {
      var self = this, r = this.vga.data.roms[i];
      uiConfirm('Ghi BIOS VGA đã sửa cho ' + r.family + '? Kiểm tra kỹ các ô có viền (đã đổi).', { tone: 'warn' }).then(function (ok) {
        if (ok) self.vgaPost('/staff/bios/vga/edit', { offset: r.offset, changes: self.vga.forms[i] });
      });
    },
    vgaExtract: function (i) { this.vgaPost('/staff/bios/vga/extract', { offset: this.vga.data.roms[i].offset }); },
    vgaReplace: function (i) {
      var f = document.getElementById('vgarom' + i).files[0];
      if (!f) { this.err = 'Chọn file ROM VGA mới để thay.'; return; }
      var fd = new FormData();
      fd.append('rom', f); fd.append('file_id', this.vga.file.id); fd.append('name', this.vga.file.name); fd.append('offset', this.vga.data.roms[i].offset);
      if (this.task) fd.append('task_id', this.task.id);
      this.vgaPost('/staff/bios/vga/replace', fd);
    },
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
          if (d.download) window.location = d.download; // tải file kết quả (chép vùng, thay ME)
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

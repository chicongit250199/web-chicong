// Fix BIOS: 4 tab (kiểm tra / so sánh / chép vùng / tìm chuỗi), gắn phiếu nhận máy, gửi file lên web (web chuyển sang dịch vụ BIOS)
window.biosPage = function (o) {
  return {
    tab: o.tab, maxMb: o.maxMb, busy: false, err: '', res: {}, lastJob: null,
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
        fd.append('spec', JSON.stringify(this.infoSpec()));
        return api('/staff/bios/info/read', { method: 'POST', body: fd })
          .then(function (d) { self.info.read = d; self.lastJob = d; self.pushFiles(d); })
          .catch(function (e) { self.err = e.message; })
          .finally(function () { self.busy = false; });
      }
      fd.append('new', nf);
      fd.append('spec', JSON.stringify(this.infoSpec()));
      api('/staff/bios/info/preview', { method: 'POST', body: fd })
        .then(function (d) { self.info.files = { old: d.old_file, new: d.new_file }; self.info.plan = d; self.pushFiles(d); })
        .catch(function (e) { self.err = e.message; })
        .finally(function () { self.busy = false; });
    },
    infoApply: function () {
      var self = this; this.err = '';
      var body = Object.assign(this.infoSpec(), { old_id: this.info.files.old.id, new_id: this.info.files.new.id, old_name: this.info.files.old.name, new_name: this.info.files.new.name });
      this.busy = true;
      api('/staff/bios/info/apply', { method: 'POST', body: body })
        .then(function (d) { self.info.done = d; self.lastJob = d; self.pushFiles(d); window.location = d.download; })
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
      var fd = new FormData(form);
      this.busy = true; this.vga = { data: null, file: null, forms: [], result: null };
      api('/staff/bios/vga/read', { method: 'POST', body: fd })
        .then(function (d) { self.vga = { data: d, file: d.file, forms: d.roms.map(self.vgaForm.bind(self)), result: null }; self.lastJob = d; self.pushFiles(d); })
        .catch(function (e) { self.err = e.message; })
        .finally(function () { self.busy = false; });
    },
    vgaPost: function (url, body) {
      var self = this; this.err = ''; this.busy = true; this.vga.result = null;
      if (!(body instanceof FormData)) { body = Object.assign({ file_id: this.vga.file.id, name: this.vga.file.name }, body); }
      api(url, { method: 'POST', body: body })
        .then(function (d) { self.vga.result = d; self.pushFiles(d); window.location = d.download; })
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
      this.vgaPost('/staff/bios/vga/replace', fd);
    },
    setTab: function (t) { this.tab = t; this.err = ''; history.replaceState(null, '', '?tab=' + t); },
    run: function (action, form) {
      var self = this;
      this.err = '';
      var fd = new FormData(form);
      var big = Array.prototype.some.call(form.querySelectorAll('input[type=file]'), function (i) { return i.files[0] && i.files[0].size > self.maxMb * 1048576; });
      if (big) { this.err = 'File quá lớn (tối đa ' + this.maxMb + ' MB).'; return; }
      this.busy = true;
      var r = Object.assign({}, this.res); delete r[action]; this.res = r;
      api('/staff/bios/' + action, { method: 'POST', body: fd })
        .then(function (d) {
          self.lastJob = d; var x = Object.assign({}, self.res); x[action] = d; self.res = x; self.pushFiles(d);
          if (d.download) window.location = d.download; // tải file kết quả (chép vùng, thay ME)
        })
        .catch(function (e) { self.err = e.message; })
        .finally(function () { self.busy = false; });
    },
    // Đưa file vừa xử lý (gốc + kết quả) sang khung hex bên phải; kèm bảng vùng nếu có
    pushFiles: function (d) {
      var list = (d.files || []).slice();
      if (d.output && d.output.id) list.push({ id: d.output.id, name: d.output.name, size: d.output.size, role: 'kết quả' });
      if (!list.length) return;
      window.dispatchEvent(new CustomEvent('bios-files', { detail: { files: list, regions: d.regions && d.regions.length ? d.regions : null } }));
    },
    hexGo: function (r, offset, length) {
      if (!r || !r.files || !r.files.length) return;
      window.dispatchEvent(new CustomEvent('hex-goto', { detail: { id: r.files[0].id, offset: offset, length: length || 1 } }));
    },
    savedText: function () { return this.lastJob ? 'Đã lưu nhật ký #' + this.lastJob.job_id + '. Tải lại trang để thấy trong lịch sử.' : ''; },
    isBad: function (w) { return /toàn|rỗng|ME trống|BIOS trống/.test(w); },
    hex: function (n) { return '0x' + Number(n).toString(16).toUpperCase().padStart(6, '0'); },
    size: function (n) { return n >= 1048576 ? (Math.round(n / 104857.6) / 10) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' B'; },
    fmtNum: function (n) { return Number(n).toLocaleString('vi-VN'); },
  };
};

// Khung bên phải: xem hex kiểu HxD (đọc từng đoạn 16 KB từ máy chủ, cuộn ảo) + log dịch vụ BIOS
window.biosPanel = function () {
  var ROW = 18, PAGE = 16384, MAXH = 8e6;
  var h2 = function (n) { return (n < 16 ? '0' : '') + n.toString(16).toUpperCase(); };
  var escc = function (c) { return c === 38 ? '&amp;' : c === 60 ? '&lt;' : c === 62 ? '&gt;' : String.fromCharCode(c); };
  return {
    pane: 'hex', files: [], cur: null, regions: {}, sel: null, mark: null, gotoText: '', q: '', mode: 'text', msg: '', searching: false,
    cache: {}, pending: {}, logLines: [], showHealth: false, follow: true, logAt: '', timer: null, raf: 0,
    init: function () {
      var self = this;
      new ResizeObserver(function () { self.render(); }).observe(this.$refs.view);
      this.timer = setInterval(function () { if (self.pane === 'log' && !document.hidden) self.loadLog(true); }, 4000);
    },
    size: function (n) { return n >= 1048576 ? (Math.round(n / 104857.6) / 10) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' B'; },
    hex8: function (n) { return '0x' + Number(n).toString(16).toUpperCase().padStart(8, '0'); },
    addFiles: function (d) {
      var self = this;
      d.files.slice().reverse().forEach(function (f) {
        self.files = [f].concat(self.files.filter(function (x) { return x.id !== f.id; })).slice(0, 30);
      });
      if (d.regions && d.files[0]) { var r = Object.assign({}, this.regions); r[d.files[0].id] = d.regions; this.regions = r; }
      this.openFile(d.files[d.files.length - 1].role === 'kết quả' ? d.files[d.files.length - 1] : d.files[0]);
    },
    openFile: function (f) {
      if (!f) return;
      if (!this.files.some(function (x) { return x.id === f.id; })) this.files = [f].concat(this.files).slice(0, 30);
      if (this.cur && this.cur.id === f.id) return;
      this.cur = this.files.find(function (x) { return x.id === f.id; });
      this.cache = {}; this.pending = {}; this.sel = null; this.mark = null; this.msg = ''; this.pane = 'hex';
      var self = this;
      this.$nextTick(function () { self.$refs.view.scrollTop = 0; self.render(); });
    },
    gotoEvent: function (d) {
      var f = this.files.find(function (x) { return x.id === d.id; });
      if (!f) return;
      this.openFile(f);
      var self = this;
      this.$nextTick(function () { self.goto(d.offset, d.length); });
    },
    // ---- cuộn ảo (file lớn: thu nhỏ thanh cuộn) ----
    geom: function () {
      var v = this.$refs.view, vh = v.clientHeight, vis = Math.max(1, Math.floor(vh / ROW)), rows = Math.ceil(this.cur.size / 16), real = rows * ROW;
      return { v: v, vh: vh, vis: vis, rows: rows, real: real, H: Math.min(real, MAXH) };
    },
    firstRow: function (g) {
      var maxTop = g.H - g.vh;
      if (maxTop <= 0) return 0;
      if (g.real <= MAXH) return Math.floor(g.v.scrollTop / ROW);
      return Math.round(g.v.scrollTop / maxTop * Math.max(0, g.rows - g.vis));
    },
    scrollToRow: function (r) {
      var g = this.geom(), maxTop = g.H - g.vh;
      r = Math.max(0, Math.min(r, g.rows - g.vis));
      g.v.scrollTop = g.real <= MAXH ? r * ROW : (g.rows > g.vis ? r / (g.rows - g.vis) * maxTop : 0);
    },
    goto: function (off, len) {
      if (!this.cur) return;
      off = Math.max(0, Math.min(off, this.cur.size - 1));
      this.sel = off; this.mark = len > 1 ? { from: off, len: len } : null;
      this.scrollToRow(Math.floor(off / 16) - 3);
      this.render();
    },
    gotoInput: function () {
      var t = this.gotoText.trim().toLowerCase().replace(/^0x/, '').replace(/h$/, '');
      if (!/^[0-9a-f]+$/.test(t)) { this.msg = 'Offset nhập dạng hex, VD 7FFFF0 hoặc 0x1000'; return; }
      this.msg = ''; this.goto(parseInt(t, 16));
    },
    byte: function (o) { var p = this.cache[Math.floor(o / PAGE)]; return p ? p[o % PAGE] : undefined; },
    load: function (page) {
      var self = this, id = this.cur.id;
      if (this.cache[page] || this.pending[page]) return;
      this.pending[page] = true;
      fetch('/staff/bios/file/' + id + '/hex?offset=' + page * PAGE + '&length=' + PAGE, { credentials: 'same-origin' })
        .then(function (r) { if (!r.ok) return r.json().then(function (e) { throw new Error(e.error || ('Lỗi ' + r.status)); }); return r.arrayBuffer(); })
        .then(function (b) { if (self.cur && self.cur.id === id) { self.cache[page] = new Uint8Array(b); self.render(); } })
        .catch(function (e) { self.msg = e.message; })
        .finally(function () { delete self.pending[page]; });
    },
    render: function () {
      var self = this;
      if (this.raf) return;
      this.raf = requestAnimationFrame(function () { self.raf = 0; self.draw(); });
    },
    draw: function () {
      if (!this.cur || this.pane !== 'hex') return;
      var g = this.geom();
      this.$refs.spacer.style.height = g.H + 'px';
      var first = this.firstRow(g), last = Math.min(g.rows, first + g.vis + 2), html = [];
      var sel = this.sel, mk = this.mark;
      for (var r = first; r < last; r++) {
        var base = r * 16, hx = [], as = [];
        for (var i = 0; i < 16; i++) {
          var o = base + i;
          if (o >= this.cur.size) { hx.push('  '); as.push(' '); continue; }
          var b = this.byte(o);
          if (b === undefined) { this.load(Math.floor(o / PAGE)); hx.push('<span class="text-slate-300">··</span>'); as.push('·'); continue; }
          var cls = o === sel ? 'bg-brand-600 text-white' : mk && o >= mk.from && o < mk.from + mk.len ? 'bg-amber-200 dark:bg-amber-700' : b === 0 ? 'text-slate-400' : b === 255 ? 'text-slate-300 dark:text-slate-600' : '';
          hx.push('<span data-o="' + o + '"' + (cls ? ' class="' + cls + '"' : '') + '>' + h2(b) + '</span>');
          var ch = b >= 32 && b < 127 ? escc(b) : '.';
          as.push(cls && o === sel || (mk && o >= mk.from && o < mk.from + mk.len) ? '<span data-o="' + o + '" class="' + cls + '">' + ch + '</span>' : '<span data-o="' + o + '">' + ch + '</span>');
        }
        html.push('<div><span class="text-brand-700 dark:text-brand-400">' + base.toString(16).toUpperCase().padStart(8, '0') + '</span>  ' + hx.join(' ') + '  ' + as.join('') + '</div>');
      }
      this.$refs.rows.style.top = g.v.scrollTop + 'px';
      this.$refs.rows.innerHTML = html.join('');
    },
    pick: function (e) {
      var o = e.target && e.target.dataset && e.target.dataset.o;
      if (o === undefined) return;
      this.sel = +o; this.mark = null; this.render();
    },
    regionOf: function (o) {
      var rs = this.cur && this.regions[this.cur.id];
      if (!rs) return '';
      var r = rs.find(function (x) { return x.start <= o && o <= x.end; });
      return r ? r.name : '';
    },
    status: function () {
      if (!this.cur) return '';
      var parts = [this.cur.name + ' · ' + this.size(this.cur.size)];
      if (this.sel != null) {
        var o = this.sel, b = this.byte(o);
        parts.push('Offset ' + this.hex8(o) + ' (' + o.toLocaleString('vi-VN') + ')');
        if (b !== undefined) {
          parts.push('Byte ' + h2(b) + ' = ' + b);
          var b1 = this.byte(o + 1), b2 = this.byte(o + 2), b3 = this.byte(o + 3);
          if (b1 !== undefined) parts.push('u16 ' + (b | b1 << 8));
          if (b3 !== undefined) parts.push('u32 ' + ((b | b1 << 8 | b2 << 16) + b3 * 16777216));
        }
        var rg = this.regionOf(o); if (rg) parts.push('Vùng ' + rg);
      }
      return parts.join(' · ');
    },
    search: function () {
      var self = this;
      if (!this.cur || !this.q.trim()) return;
      this.searching = true; this.msg = '';
      var from = this.sel != null ? this.sel + 1 : 0;
      fetch('/staff/bios/file/' + this.cur.id + '/search?mode=' + this.mode + '&from=' + from + '&q=' + encodeURIComponent(this.q), { credentials: 'same-origin' })
        .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || ('Lỗi ' + r.status)); return d; }); })
        .then(function (d) {
          if (d.offset == null) { self.msg = 'Không thấy.'; return; }
          if (d.wrapped) self.msg = 'Đã tìm hết file, quay lại từ đầu.';
          self.goto(d.offset, d.length); self.sel = d.offset; self.render();
        })
        .catch(function (e) { self.msg = e.message; })
        .finally(function () { self.searching = false; });
    },
    // ---- log dịch vụ ----
    loadLog: function (quiet) {
      var self = this;
      fetch('/staff/api/bios/log?lines=400' + (this.showHealth ? '&health=1' : ''), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
          self.logLines = (d.lines || []).map(function (l) {
            // log PM2 ghi giờ UTC -> hiện giờ Việt Nam (+7)
            var t = l.t ? new Date(Date.parse(l.t + 'Z') + 7 * 3600e3) : null;
            var time = t && !isNaN(t) ? p2(t.getUTCDate()) + '/' + p2(t.getUTCMonth() + 1) + ' ' + p2(t.getUTCHours()) + ':' + p2(t.getUTCMinutes()) + ':' + p2(t.getUTCSeconds()) : '';
            var cls = /Traceback|Error|Exception|lỗi/i.test(l.line) ? 'text-red-400' : /" [45]\d\d /.test(l.line) ? 'text-amber-300' : /" 200 /.test(l.line) ? 'text-emerald-300' : l.kind === 'out' ? 'text-sky-300' : '';
            return { time: time, line: l.line, cls: cls };
          });
          self.logAt = new Date().toLocaleTimeString('vi-VN');
          if (self.follow) self.$nextTick(function () { var el = self.$refs.log; el.scrollTop = el.scrollHeight; });
        })
        .catch(function (e) { if (!quiet) self.logLines = [{ time: '', line: 'Không đọc được log: ' + e.message, cls: 'text-red-400' }]; });
    },
  };
};

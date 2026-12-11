// Fix BIOS: chọn 1 "file đang làm" (tải lên 1 lần) rồi chạy các chức năng trên file đó; web chuyển sang dịch vụ BIOS
// Mọi thao tác trên file đi qua bapi(): bấm "Xóa file đang làm" thì ngắt hết (máy chủ cũng ngắt yêu cầu tới dịch vụ BIOS).
var biosCtl = new AbortController(), biosXhr = null;
function bapi(url, opts) {
  var sig = biosCtl.signal;
  return api(url, Object.assign({}, opts, { signal: sig })).catch(function (e) {
    if (sig.aborted) return new Promise(function () {}); // đã hủy: bỏ kết quả, không báo lỗi
    throw e;
  });
}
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
      if (!this.needCur()) return;
      var nf = form.querySelector('input[name=new]').files[0], nid = form.querySelector('select[name=new_id]').value;
      if (nf && nf.size > this.maxMb * 1048576) { this.err = 'File quá lớn (tối đa ' + this.maxMb + ' MB).'; return; }
      var fd = new FormData();
      fd.append('old_id', this.cur.id);
      fd.append('spec', JSON.stringify(this.infoSpec()));
      this.busy = true; this.info.plan = null; this.info.read = null; this.info.done = null;
      if (!nf && !nid) { // chỉ có dump: đọc thông tin
        return bapi('/staff/bios/info/read', { method: 'POST', body: fd })
          .then(function (d) { self.info.read = d; self.lastJob = d; self.pushFiles(d); })
          .catch(function (e) { self.err = e.message; })
          .finally(function () { self.busy = false; });
      }
      if (nf) fd.append('new', nf); else fd.append('new_id', nid);
      bapi('/staff/bios/info/preview', { method: 'POST', body: fd })
        .then(function (d) { self.info.files = { old: d.old_file, new: d.new_file }; self.info.plan = d; self.pushFiles(d); })
        .catch(function (e) { self.err = e.message; })
        .finally(function () { self.busy = false; });
    },
    infoApply: function () {
      var self = this; this.err = '';
      var body = Object.assign(this.infoSpec(), { old_id: this.info.files.old.id, new_id: this.info.files.new.id, old_name: this.info.files.old.name, new_name: this.info.files.new.name });
      this.busy = true;
      bapi('/staff/bios/info/apply', { method: 'POST', body: body })
        .then(function (d) { self.info.done = d; self.lastJob = d; self.pushFiles(d); window.location = d.download; })
        .catch(function (e) { self.err = e.message; })
        .finally(function () { self.busy = false; });
    },
    init: function () {
      this.setVendor('dell');
      try {
        this.sessionFiles = JSON.parse(localStorage.getItem('bios_files') || '[]').slice(0, 20);
        this.cur = JSON.parse(localStorage.getItem('bios_cur') || 'null');
      } catch (e) { /* bỏ qua */ }
      // mở từ Hỗ trợ KT → Tra cứu (file BIOS trên Data Server): ?use=id&name=&size=
      var u = new URLSearchParams(location.search);
      if (/^\d+$/.test(u.get('use') || '')) {
        var f = { id: Number(u.get('use')), name: u.get('name') || 'file.bin', size: Number(u.get('size')) || 0 };
        this.setCur(f);
        this.sessionFiles = [f].concat(this.sessionFiles.filter(function (x) { return x.id !== f.id; })).slice(0, 20);
        try { localStorage.setItem('bios_files', JSON.stringify(this.sessionFiles)); } catch (e) { /* bỏ qua */ }
        u.delete('use'); u.delete('name'); u.delete('size');
        history.replaceState(null, '', location.pathname + (u.toString() ? '?' + u : ''));
      }
      if (this.cur) { var c = this.cur; this.$nextTick(function () { window.dispatchEvent(new CustomEvent('bios-files', { detail: { files: [c] } })); }); }
    },
    sessionFiles: [],
    // ---- Xóa file đang làm: ngắt mọi thao tác đang chạy với file đó, sẵn sàng cho file khác ----
    clearCur: function () {
      var id = this.cur && this.cur.id;
      biosCtl.abort(); biosCtl = new AbortController();
      if (biosXhr) { var x0 = biosXhr; biosXhr = null; x0.abort(); }
      this.busy = false; this.uploading = 0; this.err = '';
      if (id != null) {
        this.sessionFiles = this.sessionFiles.filter(function (x) { return x.id !== id; });
        try { localStorage.setItem('bios_files', JSON.stringify(this.sessionFiles)); } catch (e) { /* bỏ qua */ }
      }
      this.setCur(null);
      document.querySelectorAll('section input[type=file]').forEach(function (i) { i.value = ''; }); // bỏ file đã chọn ở các ô phụ (donor, file sạch…)
      window.dispatchEvent(new CustomEvent('bios-clear', { detail: { id: id } }));
    },
    // ---- Chọn file trên Data Server (thư mục BIOS, cả BIOS BACKUP) ----
    lib: { open: false, dir: '', root: '', q: '', items: [], total: 0, loading: false, err: '', opening: '', sort: 'new', target: '' },
    LIB_SORTS: { new: 'Mới nhất', old: 'Cũ nhất', name: 'Tên A→Z', namez: 'Tên Z→A', big: 'Lớn nhất', small: 'Nhỏ nhất' },
    // thư mục luôn đứng trên, rồi xếp theo lựa chọn (mặc định ngày sửa mới nhất); nhớ lựa chọn trên máy
    libSorted: function () {
      var k = this.lib.sort, byName = function (a, b) { return a.name.localeCompare(b.name, 'vi', { numeric: true }); };
      var cmp = {
        new: function (a, b) { return (b.mtime || 0) - (a.mtime || 0) || byName(a, b); },
        old: function (a, b) { return (a.mtime || 0) - (b.mtime || 0) || byName(a, b); },
        name: byName, namez: function (a, b) { return byName(b, a); },
        big: function (a, b) { return (b.size || 0) - (a.size || 0) || byName(a, b); },
        small: function (a, b) { return (a.size || 0) - (b.size || 0) || byName(a, b); },
      }[k] || byName;
      return this.lib.items.slice().sort(function (a, b) { return (b.dir ? 1 : 0) - (a.dir ? 1 : 0) || cmp(a, b); });
    },
    libSetSort: function (k) { this.lib.sort = k; try { localStorage.setItem('bios_lib_sort', k); } catch (e) { /* */ } },
    // target '' = mở làm file đang làm; 'vga' = chọn ROM VGA mới cho tab BIOS VGA (so sánh / thay)
    libShow: function (target) {
      this.lib.open = true; this.lib.target = target || ''; this.lib.err = '';
      if (target) { var p = this.$refs.libPanel; this.$nextTick(function () { if (p) p.scrollIntoView({ behavior: 'smooth', block: 'start' }); }); }
      try { var k = localStorage.getItem('bios_lib_sort'); if (k && this.LIB_SORTS[k]) this.lib.sort = k; } catch (e) { /* */ }
      if (!this.lib.items.length && !this.lib.loading) this.libLoad('');
      var self = this; this.$nextTick(function () { var i = self.$refs.libq; if (i) i.focus(); });
    },
    libFetch: function (qs) {
      var self = this, L = this.lib;
      L.loading = true; L.err = '';
      var my = (this.libSeq = (this.libSeq || 0) + 1);
      return api('/staff/bios/lib?' + qs)
        .then(function (d) { if (my !== self.libSeq) return; L.root = d.root; L.items = d.items; L.total = d.total || d.items.length; if (d.dir) L.dir = d.dir; })
        .catch(function (e) { if (my === self.libSeq) L.err = e.message; })
        .finally(function () { if (my === self.libSeq) L.loading = false; });
    },
    libLoad: function (dir) { this.lib.q = ''; return this.libFetch('dir=' + encodeURIComponent(dir || '')); },
    libSearch: function () {
      var q = this.lib.q.trim();
      if (!q) return this.libLoad(this.lib.dir);
      return this.libFetch('q=' + encodeURIComponent(q));
    },
    libCrumbs: function () {
      var parts = (this.lib.dir || '').split('/').filter(Boolean), out = [];
      parts.forEach(function (p, i) { out.push({ name: p, rel: parts.slice(0, i + 1).join('/') }); });
      return out;
    },
    libPick: function (it) {
      if (it.dir) return this.libLoad(it.rel);
      if (it.size > this.maxMb * 1048576) { this.lib.err = 'File quá lớn (tối đa ' + this.maxMb + ' MB).'; return; }
      var self = this, L = this.lib;
      L.opening = it.rel; L.err = '';
      bapi('/staff/bios/lib/use', { method: 'POST', body: { p: it.rel } })
        .then(function (d) {
          L.open = false;
          if (L.target === 'vga') { // chỉ ghi nhớ ROM đã chọn, không đổi file đang làm
            L.target = ''; self.vga.pick = d.file;
            document.querySelectorAll('.vga-rom-input').forEach(function (i) { i.value = ''; });
            var sec = self.$refs.vgaSec; if (sec) self.$nextTick(function () { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
            return;
          }
          self.startWith(d.file);
        })
        .catch(function (e) { L.err = e.message; })
        .finally(function () { L.opening = ''; });
    },
    ago: function (t) { if (!t) return ''; var d = new Date(t); return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear(); },
    // ---- File đang làm ----
    cur: null, drag: false, uploading: 0, panel: '',
    needCur: function () { if (this.cur) return true; this.err = 'Chọn file BIOS ở ô "File BIOS đang làm" phía trên trước.'; return false; },
    setCur: function (f) {
      this.cur = f ? { id: f.id, name: f.name, size: f.size } : null;
      try { localStorage.setItem('bios_cur', JSON.stringify(this.cur)); } catch (e) { /* bỏ qua */ }
      // kết quả cũ thuộc file khác -> xóa
      this.res = {}; this.lastJob = null; this.fitForm = null;
      this.vga = { data: null, file: null, forms: [], result: null };
      this.info.plan = null; this.info.read = null; this.info.done = null; this.info.files = null;
      this.uefi = { filter: '', collapsed: {}, sel: null, keys: [], vp: [], kids: {} };
    },
    dropFile: function (e) { var f = e.dataTransfer && e.dataTransfer.files[0]; if (f) this.uploadCur(f); },
    uploadCur: function (file) {
      var self = this;
      if (!file) return;
      this.err = '';
      if (file.size > this.maxMb * 1048576) { this.err = 'File quá lớn (tối đa ' + this.maxMb + ' MB).'; return; }
      var fd = new FormData(); fd.append('file', file);
      var x = new XMLHttpRequest();
      x.open('POST', '/staff/bios/upload');
      x.setRequestHeader('X-CSRF-Token', document.querySelector('meta[name="csrf-token"]').content);
      x.setRequestHeader('Accept', 'application/json');
      x.upload.onprogress = function (e) { if (e.lengthComputable) self.uploading = Math.max(1, Math.round(e.loaded / e.total * 100)); };
      x.onload = function () {
        if (biosXhr !== x) return; // đã hủy
        self.uploading = 0;
        var d = {}; try { d = JSON.parse(x.responseText); } catch (e) { /* */ }
        if (x.status >= 400 || !d.file) { self.err = d.error || ('Tải lên lỗi ' + x.status); return; }
        self.startWith(d.file);
      };
      x.onerror = function () { self.uploading = 0; self.err = 'Mất kết nối khi tải file lên'; };
      x.onloadend = function () { if (biosXhr === x) biosXhr = null; };
      biosXhr = x; // để ngoài Alpine (proxy làm hỏng gọi hàm của XHR)
      this.uploading = 1;
      x.send(fd);
    },
    useFile: function (id) {
      var f = this.sessionFiles.find(function (x) { return String(x.id) === String(id); });
      if (f) this.startWith(f);
    },
    // Đặt file đang làm + đưa sang khung hex + tự chạy Kiểm tra
    startWith: function (f) {
      this.setCur(f);
      this.pushFiles({ files: [{ id: f.id, name: f.name, size: f.size }] });
      if (['analyze', 'uefi', 'fit', 'nvram'].indexOf(this.tab) === -1) this.setTab('analyze');
      var fd = new FormData(); fd.append('file_id', f.id);
      if (this.tab === 'analyze') return this.runFd('analyze', fd);
      var form = document.querySelector('section[x-show="tab === \'' + this.tab + '\'"] form');
      if (form) form.requestSubmit();
    },
    // Gửi 1 thao tác (FormData hoặc JSON) -> res[key]; tự tải file kết quả nếu có
    post: function (url, body, key, after) {
      var self = this; this.err = '';
      if (body instanceof FormData) {
        var big = false;
        body.forEach(function (v) { if (v instanceof File && v.size > self.maxMb * 1048576) big = true; });
        if (big) { this.err = 'File quá lớn (tối đa ' + this.maxMb + ' MB).'; return; }
      }
      this.busy = true;
      var r = Object.assign({}, this.res); delete r[key]; this.res = r;
      return bapi(url, { method: 'POST', body: body })
        .then(function (d) {
          var x = Object.assign({}, self.res); x[key] = d; self.res = x; self.lastJob = d; self.pushFiles(d);
          if (after) after.call(self, d);
          if (d.download) window.location = d.download;
        })
        .catch(function (e) { self.err = e.message; })
        .finally(function () { self.busy = false; });
    },
    // ---- Xóa mật khẩu BIOS (Supervisor / Power-on) ----
    passClear: function () {
      var self = this;
      if (!this.needCur()) return;
      uiConfirm('Xóa mật khẩu BIOS trong "' + this.cur.name + '"? Sẽ tạo file _nopass.bin mới để nạp, file gốc giữ nguyên.', { tone: 'warn', ok: 'Xóa mật khẩu' }).then(function (ok) {
        if (!ok) return;
        var fd = new FormData(); fd.append('file_id', self.cur.id);
        self.post('/staff/bios/pass/clear', fd, 'passClear');
      });
    },
    // ---- Cây UEFI ----
    uefi: { filter: '', collapsed: {}, sel: null, keys: [], vp: [], kids: {} },
    uefiLoaded: function (d) {
      var vp = [], kids = {};
      d.nodes.forEach(function (n) {
        var p = n.parent;
        while (p != null && d.nodes[p].kind === 'section') p = d.nodes[p].parent;
        vp[n.id] = p;
        if (n.kind !== 'section' && p != null) kids[p] = true;
      });
      this.uefi = { filter: '', collapsed: {}, sel: null, keys: [], vp: vp, kids: kids };
      var r = Object.assign({}, this.res); delete r.uefiCmp; delete r.uefiCopy; this.res = r;
    },
    hasKids: function (id) { return !!this.uefi.kids[id]; },
    toggle: function (id) { var c = Object.assign({}, this.uefi.collapsed); if (c[id]) delete c[id]; else c[id] = true; this.uefi.collapsed = c; },
    collapseAll: function () { var c = {}; (this.res.uefi ? this.res.uefi.nodes : []).forEach(function (n) { if (n.kind === 'fv') c[n.id] = true; }); this.uefi.collapsed = c; },
    uefiRows: function () {
      var d = this.res.uefi; if (!d) return [];
      var f = this.uefi.filter.trim().toLowerCase(), vp = this.uefi.vp, col = this.uefi.collapsed, out = [];
      d.nodes.forEach(function (n) {
        if (n.kind === 'section') return;
        var depth = 0, p = vp[n.id], hidden = false;
        while (p != null) { depth++; if (col[p]) hidden = true; p = vp[p]; }
        if (f) { if (((n.name || '') + ' ' + (n.guid || '') + ' ' + n.type).toLowerCase().indexOf(f) === -1) return; }
        else if (hidden) return;
        out.push(Object.assign({}, n, { depth: depth }));
      });
      return out;
    },
    uefiNode: function () { return this.res.uefi && this.uefi.sel != null ? this.res.uefi.nodes[this.uefi.sel] : null; },
    uefiSections: function () {
      var d = this.res.uefi, id = this.uefi.sel, out = [];
      if (!d || id == null) return out;
      for (var i = id + 1; i < d.nodes.length && d.nodes[i].depth > d.nodes[id].depth; i++) if (d.nodes[i].kind === 'section') out.push(d.nodes[i]);
      return out.slice(0, 12);
    },
    uefiExtract: function (what) {
      var n = this.uefiNode(); if (!n) return;
      this.post('/staff/bios/uefi/extract', { file_id: this.res.uefi.files[0].id, id: n.id, what: what, label: n.name || n.guid }, 'uefiExtract');
    },
    uefiCompare: function (form) {
      var fd = new FormData(form); fd.append('target_id', this.res.uefi.files[0].id);
      this.post('/staff/bios/uefi/compare', fd, 'uefiCmp', function (d) {
        this.uefi.keys = d.diff.filter(function (x) { return x.copy && x.bad; }).map(function (x) { return x.key; });
      });
    },
    uefiCopy: function () {
      var c = this.res.uefiCmp.files.find(function (f) { return f.role === 'clean'; }), t = this.res.uefiCmp.files.find(function (f) { return f.role === 'target'; });
      this.post('/staff/bios/uefi/copy', { target_id: t.id, clean_id: c.id, spec: { keys: this.uefi.keys } }, 'uefiCopy');
    },
    // ---- Descriptor (FIT) ----
    fitForm: null,
    fitLoaded: function (d) {
      this.fitForm = { masters: d.masters.map(function (m) { return { id: m.id, name: m.name, value: m.value, read: m.read.slice(), write: m.write.slice() }; }), hap: !!d.hap, mac: '' };
    },
    fitPreset: function (kind) {
      var n = this.res.fit.region_count, all = [];
      for (var i = 0; i < n; i++) all.push(i);
      var LOCK = { 1: [[0, 1, 3], [1, 3]], 2: [[0, 2, 3], [2]], 3: [[0, 3], [3]] };
      this.fitForm.masters.forEach(function (m) {
        if (kind === 'unlock') { m.read = all.slice(); m.write = all.slice(); }
        else if (LOCK[m.id]) { m.read = LOCK[m.id][0].slice(); m.write = LOCK[m.id][1].slice(); }
      });
    },
    fitApply: function () {
      var f = this.fitForm, masters = {};
      f.masters.forEach(function (m) { masters[m.id] = { read: m.read, write: m.write }; });
      var spec = { masters: masters };
      if (this.res.fit.hap !== null && f.hap !== this.res.fit.hap) spec.hap = f.hap;
      if (f.mac.trim()) spec.mac = f.mac.trim();
      this.post('/staff/bios/fit/apply', { file_id: this.res.fit.files[0].id, spec: spec }, 'fitApply');
    },
    // ---- BIOS VGA ----
    VGA_FIELDS: [['tdp', 'TDP', 'W'], ['tdc', 'TDC', 'A'], ['max_power', 'Công suất tối đa', 'W'], ['power_limit_pct', 'Giới hạn OD', '%'], ['tjmax', 'Nhiệt tối đa', '°C'], ['shutdown_temp', 'Nhiệt tự tắt', '°C']],
    vga: { data: null, file: null, forms: [], result: null, cmp: null, cmpBusy: false, pick: null },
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
      if (!this.needCur()) return;
      var fd = new FormData(form);
      this.busy = true; this.vga = { data: null, file: null, forms: [], result: null, cmp: null, cmpBusy: false, pick: this.vga.pick };
      bapi('/staff/bios/vga/read', { method: 'POST', body: fd })
        .then(function (d) { self.vga = { data: d, file: d.file, forms: d.roms.map(self.vgaForm.bind(self)), result: null, cmp: null, cmpBusy: false, pick: self.vga.pick }; self.lastJob = d; self.pushFiles(d); })
        .catch(function (e) { self.err = e.message; })
        .finally(function () { self.busy = false; });
    },
    vgaPost: function (url, body) {
      var self = this; this.err = ''; this.busy = true; this.vga.result = null;
      if (!(body instanceof FormData)) { body = Object.assign({ file_id: this.vga.file.id, name: this.vga.file.name }, body); }
      bapi(url, { method: 'POST', body: body })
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
    // So sánh ROM đang có (ROM thứ i trong file đang đọc) với file ROM mới → bảng đánh giá; trả về kết quả (null nếu lỗi)
    // ROM mới: file chọn trên máy (ô input) hoặc file đã chọn từ Data Server (vga.pick)
    vgaRomSrc: function (inputId) {
      var el = document.getElementById(inputId), f = el && el.files[0];
      return f ? { file: f } : this.vga.pick ? { id: this.vga.pick.id } : null;
    },
    vgaAppendRom: function (fd, src) { if (src.file) fd.append('rom', src.file); else fd.append('rom_id', src.id); },
    vgaCmpPost: function (i, src) {
      var self = this, fd = new FormData();
      fd.append('file_id', this.vga.file.id); this.vgaAppendRom(fd, src); fd.append('offset', this.vga.data.roms[i].offset);
      this.err = ''; this.busy = true; this.vga.cmpBusy = true; this.vga.cmp = null; this.vga.result = null;
      return bapi('/staff/bios/vga/compare', { method: 'POST', body: fd })
        .then(function (d) { self.vga.cmp = { ri: i, data: d.compare, name: d.rom_name }; return d.compare; })
        .catch(function (e) { self.err = e.message; return null; })
        .finally(function () { self.busy = false; self.vga.cmpBusy = false; });
    },
    vgaCompare: function (i) {
      var src = this.vgaRomSrc('vgacmp' + i);
      if (!src) { this.err = 'Chọn file ROM mới (trên máy hoặc từ Data Server) để so sánh.'; return; }
      this.vgaCmpPost(i, src);
    },
    vgaReplace: function (i) {
      var self = this, src = this.vgaRomSrc('vgarom' + i);
      if (!src) { this.err = 'Chọn file ROM VGA mới (trên máy hoặc từ Data Server) để thay.'; return; }
      this.vgaCmpPost(i, src).then(function (c) {
        if (!c) return;
        var ask = c.verdict === 'ok' ? Promise.resolve(true)
          : uiConfirm(c.verdict === 'bad' ? 'ROM mới có ' + c.bad + ' điểm NGUY HIỂM (xem bảng so sánh) — nạp vào có thể mất hình. Vẫn thay?'
            : 'ROM mới có ' + c.warn + ' điểm cần lưu ý (xem bảng so sánh). Vẫn thay?', { tone: c.verdict === 'bad' ? 'danger' : 'warning', ok: 'Vẫn thay' });
        ask.then(function (ok) {
          if (!ok) return;
          var fd = new FormData();
          self.vgaAppendRom(fd, src); fd.append('file_id', self.vga.file.id); fd.append('name', self.vga.file.name); fd.append('offset', self.vga.data.roms[i].offset);
          self.vgaPost('/staff/bios/vga/replace', fd);
        });
      });
    },
    setTab: function (t) {
      this.tab = t; this.err = ''; history.replaceState(null, '', '?tab=' + t);
      // tab BIOS hãng: gợi ý tên máy từ tên file đang làm (VD "x415ma zin.BIN" → "x415ma")
      if (t === 'vendor' && !this.vendor.q && this.cur) this.vendor.q = this.cur.name.replace(/\.[^.]+$/, '').split(/[\s_]+/)[0].slice(0, 40);
    },
    // ---- Tìm BIOS chính hãng ----
    vendor: { q: '', kind: 'laptop', loading: false, err: '', res: null, fetching: '', note: '', filter: '' },
    vendorSearch: function () {
      var self = this, V = this.vendor, q = V.q.trim();
      if (q.length < 2) { V.err = 'Nhập tên máy / mã main / mã VGA'; return; }
      V.loading = true; V.err = ''; V.note = ''; V.filter = '';
      api('/staff/bios/vendor?kind=' + V.kind + '&q=' + encodeURIComponent(q))
        .then(function (d) { V.res = d; })
        .catch(function (e) { V.err = e.message; V.res = null; })
        .finally(function () { V.loading = false; });
    },
    vgaFind: function (ver) {
      this.vendor.kind = 'vga'; this.vendor.q = ver; this.vendor.res = null; this.vendor.filter = '';
      this.setTab('vendor'); this.vendorSearch();
    },
    vendorTpu: function () {
      var t = this.vendor.res && this.vendor.res.tpu, f = this.vendor.filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
      if (!t) return [];
      if (!f.length) return t.items;
      return t.items.filter(function (it) { var s = [it.brand, it.gpu, it.card, it.mem, it.version].join(' ').toLowerCase(); return f.every(function (w) { return s.indexOf(w) >= 0; }); });
    },
    // Lấy gói BIOS ASUS về máy chủ → bóc zip / capsule → thành file đang làm (tự chạy Kiểm tra)
    vendorOpen: function (f) {
      var self = this, V = this.vendor;
      V.fetching = f.url; V.err = ''; V.note = '';
      bapi('/staff/bios/vendor/fetch', { method: 'POST', body: { url: f.url } })
        .then(function (d) {
          V.note = 'Đã lấy ' + d.pkg + (d.member ? ' → ' + d.member : '') + (d.note ? ' · ' + d.note : '') + ' → file đang làm: ' + d.file.name;
          self.startWith(d.file);
        })
        .catch(function (e) { V.err = e.message; })
        .finally(function () { V.fetching = ''; });
    },
    run: function (action, form) {
      var self = this;
      this.err = '';
      if (form.querySelector('[data-cur]') && !this.needCur()) return;
      var big = Array.prototype.some.call(form.querySelectorAll('input[type=file]'), function (i) { return i.files[0] && i.files[0].size > self.maxMb * 1048576; });
      if (big) { this.err = 'File quá lớn (tối đa ' + this.maxMb + ' MB).'; return; }
      return this.runFd(action, new FormData(form));
    },
    runFd: function (action, fd) {
      var self = this;
      this.err = ''; this.busy = true;
      var r = Object.assign({}, this.res); delete r[action]; this.res = r;
      bapi('/staff/bios/' + action, { method: 'POST', body: fd })
        .then(function (d) {
          self.lastJob = d; var x = Object.assign({}, self.res); x[action] = d; self.res = x; self.pushFiles(d);
          if (d.download) window.location = d.download; // tải file kết quả (thay ME…)
        })
        .catch(function (e) { self.err = e.message; })
        .finally(function () { self.busy = false; });
    },
    // Đưa file vừa xử lý (gốc + kết quả) sang khung hex bên phải; kèm bảng vùng nếu có
    pushFiles: function (d) {
      var list = (d.files || []).slice();
      if (d.output && d.output.id) list.push({ id: d.output.id, name: d.output.name, size: d.output.size, role: 'kết quả' });
      if (!list.length) return;
      var self = this;
      list.forEach(function (f) { self.sessionFiles = [{ id: f.id, name: f.name, size: f.size }].concat(self.sessionFiles.filter(function (x) { return x.id !== f.id; })).slice(0, 20); });
      try { localStorage.setItem('bios_files', JSON.stringify(this.sessionFiles)); } catch (e) { /* bỏ qua */ }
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
    // Ẩn mặc định; khi ẩn: không vẽ hex, không tải dữ liệu, không hỏi log (ngủ cho nhẹ)
    open: false,
    init: function () {
      var self = this;
      new ResizeObserver(function () { if (self.open) self.render(); }).observe(this.$refs.view);
      this.timer = setInterval(function () { if (self.open && self.pane === 'log' && !document.hidden) self.loadLog(true); }, 4000);
      var p = ''; try { p = localStorage.getItem('bios_panel') || ''; } catch (e) { /* */ }
      this.$nextTick(function () { self.setOpen(p); });
    },
    setOpen: function (p) {
      var self = this;
      this.open = !!p;
      if (p) this.pane = p;
      try { localStorage.setItem('bios_panel', p || ''); } catch (e) { /* */ }
      window.dispatchEvent(new CustomEvent('bios-panel-state', { detail: { open: this.open, pane: this.pane } }));
      if (!p) return;
      this.$nextTick(function () { if (self.pane === 'hex') self.render(); else self.loadLog(); });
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
    // "Xóa file đang làm": bỏ file khỏi khung hex, ngừng tải / tìm trên file đó
    clearFile: function (d) {
      var id = d && d.id;
      this.files = this.files.filter(function (x) { return x.id !== id; });
      if (this.cur && this.cur.id === id) {
        this.cur = null; this.cache = {}; this.pending = {}; this.sel = null; this.mark = null; this.msg = ''; this.searching = false;
        if (this.$refs.rows) this.$refs.rows.innerHTML = '';
        if (this.$refs.spacer) this.$refs.spacer.style.height = '0px';
      }
    },
    openFile: function (f) {
      if (!f) return;
      if (!this.files.some(function (x) { return x.id === f.id; })) this.files = [f].concat(this.files).slice(0, 30);
      if (this.cur && this.cur.id === f.id) return;
      this.cur = this.files.find(function (x) { return x.id === f.id; });
      this.cache = {}; this.pending = {}; this.sel = null; this.mark = null; this.msg = ''; if (!this.open) this.pane = 'hex';
      var self = this;
      this.$nextTick(function () { self.$refs.view.scrollTop = 0; self.render(); });
    },
    gotoEvent: function (d) {
      var f = this.files.find(function (x) { return x.id === d.id; });
      if (!f) return;
      if (!this.open || this.pane !== 'hex') this.setOpen('hex');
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
      this.$refs.spacer.style.height = g.H + 'px';   // khung vừa mở (lúc ẩn chưa vẽ) -> dựng chiều cao trước khi cuộn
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
      if (!this.open || !this.cur || this.pane !== 'hex') return;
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
      var from = this.sel != null ? this.sel + 1 : 0, sid = this.cur.id;
      fetch('/staff/bios/file/' + this.cur.id + '/search?mode=' + this.mode + '&from=' + from + '&q=' + encodeURIComponent(this.q), { credentials: 'same-origin' })
        .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || ('Lỗi ' + r.status)); return d; }); })
        .then(function (d) {
          if (!self.cur || self.cur.id !== sid) return;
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

// Trang Hệ thống: lấy /manager/system.json mỗi 5 giây
window.systemPage = function () {
  var GB = 1024 * 1024 * 1024, MB = 1024 * 1024;
  return {
    d: null, err: '', timer: null, updated: '',
    init: function () { this.load(); },
    // Bắt đầu đo tốc độ Internet rồi hỏi kết quả mỗi giây đến khi xong
    speedTest: function () {
      var self = this;
      api('/manager/system/speedtest', { method: 'POST' }).then(function (st) {
        self.d.speedTest = st;
        var poll = function () {
          api('/manager/system.json').then(function (d) {
            self.d = d;
            if (d.speedTest && d.speedTest.running) setTimeout(poll, 1000);
          });
        };
        setTimeout(poll, 1000);
      }).catch(function (e) { self.err = e.message; });
    },
    load: function () {
      var self = this;
      api('/manager/system.json').then(function (d) { self.d = d; self.err = ''; self.updated = new Date().toLocaleTimeString('vi-VN'); })
        .catch(function (e) { self.err = e.message; })
        .finally(function () { clearTimeout(self.timer); self.timer = setTimeout(function () { self.load(); }, 5000); });
    },

    // ---- định dạng ----
    gb: function (b) { return (b / GB).toFixed(b >= 100 * GB ? 0 : 1) + ' GB'; },
    size: function (b) { return b >= GB ? (b / GB).toFixed(1) + ' GB' : b >= MB ? (b / MB).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB'; },
    dur: function (s) {
      s = Math.floor(s); var d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
      return (d ? d + ' ngày ' : '') + (d || h ? h + ' giờ ' : '') + m + ' phút';
    },
    // tốc độ mạng: byte/giây -> bit/giây (đơn vị nhà mạng hay dùng)
    bps: function (b) {
      var v = (b || 0) * 8;
      return v >= 1e9 ? (v / 1e9).toFixed(2) + ' Gbps' : v >= 1e6 ? (v / 1e6).toFixed(v >= 1e8 ? 0 : 1) + ' Mbps' : v >= 1e3 ? Math.round(v / 1e3) + ' Kbps' : Math.round(v) + ' bps';
    },
    linkSpeed: function (m) { return m == null ? '—' : m >= 1000 ? (m / 1000) + ' Gbps' : m + ' Mbps'; },
    get netUp() { return this.d && this.d.network ? this.d.network.filter(function (n) { return n.up; }) : []; },
    get netRx() { return this.netUp.reduce(function (s, n) { return s + n.rx; }, 0); },
    get netTx() { return this.netUp.reduce(function (s, n) { return s + n.tx; }, 0); },
    // thang biểu đồ mạng: đỉnh cao nhất trong 10 phút (tối thiểu 1 Mbps để đường không nhảy loạn khi mạng rảnh)
    get netMax() {
      var h = this.d ? this.d.history : [];
      return Math.max.apply(null, [125000].concat(h.map(function (p) { return Math.max(p.rx || 0, p.tx || 0); })));
    },
    time: function (iso) { return iso ? new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '—'; },

    // ---- số liệu tổng hợp ----
    get cpuTemps() { return this.d ? this.d.temps.filter(function (t) { return t.chip === 'coretemp'; }) : []; },
    get otherTemps() { return this.d ? this.d.temps.filter(function (t) { return t.chip !== 'coretemp'; }) : []; },
    get maxTemp() { var t = this.cpuTemps.length ? this.cpuTemps : (this.d ? this.d.temps : []); return t.length ? Math.max.apply(null, t.map(function (x) { return x.value; })) : null; },
    get fans() { return this.d && this.d.fans ? this.d.fans : []; },
    // quạt từng quay mà giờ đọc 0 vòng/phút = quạt dừng/hỏng
    fanLevel: function (f) { return f.rpm > 0 ? 'ok' : 'bad'; },
    get memPct() { var m = this.d.memory; return Math.round((1 - m.available / m.total) * 100); },
    get swapPct() { var m = this.d.memory; return m.swapTotal ? Math.round((1 - m.swapFree / m.swapTotal) * 100) : 0; },
    diskPct: function (k) { return Math.round((1 - k.free / k.total) * 100); },
    get loadPct() { return Math.round(this.d.cpu.load[0] / this.d.cpu.cores * 100); },

    // ---- trạng thái: ok / warn / bad (luôn kèm chữ, không chỉ dựa vào màu) ----
    level: function (v, warn, bad) { return v == null ? 'ok' : v >= bad ? 'bad' : v >= warn ? 'warn' : 'ok'; },
    tempLevel: function (v) { return this.level(v, 75, 85); },
    pctLevel: function (v) { return this.level(v, 80, 92); },
    label: function (l) { return { ok: 'Bình thường', warn: 'Cần chú ý', bad: 'Nguy hiểm' }[l]; },
    text: function (l) { return { ok: 'text-emerald-600 dark:text-emerald-400', warn: 'text-amber-600 dark:text-amber-400', bad: 'text-red-600 dark:text-red-400' }[l]; },
    bar: function (l) { return { ok: 'bg-emerald-500', warn: 'bg-amber-500', bad: 'bg-red-500' }[l]; },
    badge: function (l) { return { ok: 'badge-green', warn: 'badge-amber', bad: 'badge-red' }[l]; },
    get overall() {
      if (!this.d) return 'ok';
      var ls = [this.tempLevel(this.maxTemp), this.pctLevel(this.d.cpu.usage), this.pctLevel(this.memPct)].concat(this.fans.map(this.fanLevel)).concat(this.d.disks.map(function (k) { return this.pctLevel(this.diskPct(k)); }, this));
      return ls.indexOf('bad') >= 0 ? 'bad' : ls.indexOf('warn') >= 0 ? 'warn' : 'ok';
    },

    // ---- biểu đồ nhỏ 10 phút (SVG polyline, 1 chuỗi, có vùng tô nhạt) ----
    spark: function (key, max) {
      var h = this.d ? this.d.history.filter(function (p) { return p[key] != null; }) : [];
      if (h.length < 2) return { line: '', area: '' };
      var W = 300, H = 60, n = h.length;
      var pts = h.map(function (p, i) { return [(i / (n - 1)) * W, H - Math.min(1, p[key] / max) * (H - 4) - 2]; });
      var line = pts.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ');
      return { line: line, area: '0,' + H + ' ' + line + ' ' + W + ',' + H };
    },
    get powerMax() { var r = this.histRange('nw'); return Math.max(6, r ? r.max * 1.25 : 12); },
    get reqMax() { return this.d && this.d.requests ? Math.max.apply(null, this.d.requests.minutes) : 0; },
    num: function (n) { return new Intl.NumberFormat('vi-VN').format(n || 0); },
    histRange: function (key) {
      var v = this.d ? this.d.history.map(function (p) { return p[key]; }).filter(function (x) { return x != null; }) : [];
      return v.length ? { min: Math.min.apply(null, v), max: Math.max.apply(null, v) } : null;
    },
  };
};

// Sao lưu lên Google Drive: kết nối bằng mã thiết bị, sao lưu ngay, trạng thái
window.offsiteBackup = function () {
  return {
    s: {}, code: null, busy: false, err: '', msg: '', timer: null,
    init: function () { this.load(); },
    load: function () { var self = this; return api('/manager/system/offsite').then(function (d) { self.s = d; if (d.pending) { self.code = d.pending; self.poll(); } }).catch(function (e) { self.err = e.message; }); },
    connect: function () {
      var self = this; this.busy = true; this.err = '';
      api('/manager/system/offsite/connect', { method: 'POST' }).then(function (d) { self.code = d; self.poll(); })
        .catch(function (e) { self.err = e.message; }).finally(function () { self.busy = false; });
    },
    poll: function () {
      var self = this;
      clearTimeout(this.timer);
      this.timer = setTimeout(function () {
        api('/manager/system/offsite/poll').then(function (d) {
          if (d.status === 'waiting') return self.poll();
          self.code = null;
          if (d.status === 'connected') { self.msg = 'Đã kết nối Google Drive' + (d.account ? ' (' + d.account + ')' : '') + '. Bấm “Sao lưu ngay” để thử.'; }
          else if (d.status === 'expired') self.err = 'Mã đã hết hạn, bấm kết nối lại.';
          else if (d.status === 'error') self.err = d.error;
          self.load();
        }).catch(function (e) { self.err = e.message; self.poll(); });
      }, 5000);
    },
    runNow: function () {
      var self = this; this.busy = true; this.err = ''; this.msg = '';
      api('/manager/system/offsite/run', { method: 'POST' }).then(function (d) {
        self.s = d;
        var r = d.result || {};
        self.msg = r.skipped ? r.skipped : 'Đã sao lưu lên Drive: ' + (r.db ? r.db.name : '') + (r.images ? ' + ' + r.images + ' ảnh' : '') + '.';
      }).catch(function (e) { self.err = e.message; self.load(); }).finally(function () { self.busy = false; });
    },
    disconnect: function () {
      var self = this;
      uiConfirm('Ngắt kết nối Google Drive?\nBản sao lưu đã có trên Drive vẫn giữ nguyên.', { ok: 'Ngắt kết nối' }).then(function (ok) {
        if (ok) api('/manager/system/offsite/disconnect', { method: 'POST' }).then(function (d) { self.s = d; self.msg = 'Đã ngắt kết nối.'; });
      });
    },
  };
};

// Sao lưu ra ngoài máy lên GitHub (mã hóa)
window.taskAlertCfg = function () {
  return {
    pending: '', processing: '', busy: false, msg: '', err: '',
    init: function () { var self = this; api('/manager/system/task-alerts').then(function (d) { self.pending = d.pending; self.processing = d.processing; }); },
    save: function () {
      var self = this; this.busy = true; this.msg = ''; this.err = '';
      api('/manager/system/task-alerts', { method: 'POST', body: { pending: Number(this.pending), processing: Number(this.processing) } })
        .then(function (d) { self.pending = d.pending; self.processing = d.processing; self.msg = 'Đã lưu.'; })
        .catch(function (e) { self.err = e.message; }).finally(function () { self.busy = false; });
    },
  };
};

// Phụ kiện tặng kèm laptop: thêm từ kho (tìm theo tên), bỏ, sắp thứ tự, giá mặc định
window.laptopGiftsCfg = function (items) {
  var suggest = window.suggester();
  return {
    items: items || [], q: '', results: [], open: false, busy: false, msg: '', err: '', timer: null,
    search: function () {
      var self = this;
      clearTimeout(this.timer);
      if (!this.q.trim()) { suggest.cancel(); this.results = []; return; }
      this.timer = setTimeout(function () {
        suggest('/staff/api/inventory/suggest?q=' + encodeURIComponent(self.q.trim()), function (e, d) { if (!e) { self.results = d.items; self.open = true; } });
      }, 200);
    },
    add: function (g) {
      this.msg = ''; this.err = '';
      var dup = this.items.some(function (x) { return (x.item_code || '') === (g.item_code || '') && x.name === g.name; });
      if (dup) this.err = '"' + g.name + '" đã có trong danh sách.';
      else this.items.push({ item_code: g.item_code || null, name: g.name, price: 0, qty: g.qty });
      this.q = ''; this.results = []; this.open = false;
    },
    move: function (i, d) { var a = this.items.slice(); var t = a[i]; a[i] = a[i + d]; a[i + d] = t; this.items = a; },
    save: function () {
      var self = this; this.busy = true; this.msg = ''; this.err = '';
      var qty = {}; this.items.forEach(function (x) { qty[(x.item_code || '') + '|' + x.name] = x.qty; });
      api('/manager/system/laptop-gifts', { method: 'POST', body: { items: this.items.map(function (x) { return { item_code: x.item_code, name: x.name, price: x.price || 0 }; }) } })
        .then(function (d) { self.items = d.items.map(function (x) { x.qty = qty[(x.item_code || '') + '|' + x.name]; return x; }); self.msg = d.message; })
        .catch(function (e) { self.err = e.message; }).finally(function () { self.busy = false; });
    },
  };
};

window.installmentCfg = function (cfg) {
  return {
    terms: (cfg.terms || []).map(function (t) { return { months: t.months, factor: String(t.factor) }; }), fee: cfg.fee || 0,
    busy: false, msg: '', err: '',
    save: function () {
      var self = this; this.busy = true; this.msg = ''; this.err = '';
      api('/manager/system/installment', { method: 'POST', body: { fee: this.fee, terms: this.terms } })
        .then(function (d) { self.terms = d.cfg.terms.map(function (t) { return { months: t.months, factor: String(t.factor) }; }); self.fee = d.cfg.fee; self.msg = d.message; })
        .catch(function (e) { self.err = e.message; }).finally(function () { self.busy = false; });
    },
  };
};

window.printerAdmin = function () {
  var blank = function () { return { uri: '', name: '', info: '', driverMode: 'everywhere', model: '', makeDefault: false }; };
  return {
    s: { printers: [], jobs: [] }, loaded: false, busy: false, err: '', msg: '',
    adding: false, finding: false, found: [], foundNone: false, form: blank(), modelQ: '', modelList: [], printTo: '',
    init: function () { this.load(); },
    load: function () {
      var self = this;
      return api('/manager/system/printers').then(function (d) { self.s = d; self.loaded = true; }).catch(function (e) { self.err = e.message; self.loaded = true; });
    },
    jobsOf: function (p) { return (this.s.jobs || []).filter(function (j) { return j.printer === p.name; }); },
    call: function (url, body, okMsg) {
      var self = this; this.busy = true; this.err = ''; this.msg = '';
      return api(url, { method: 'POST', body: body || {} }).then(function (d) { if (d.printers) self.s = d; self.msg = typeof okMsg === 'function' ? okMsg(d) : okMsg || ''; return d; })
        .catch(function (e) { self.err = e.message; }).finally(function () { self.busy = false; });
    },
    act: function (p, action, confirmText) {
      var self = this;
      if (confirmText) { uiConfirm(confirmText).then(function (ok) { if (ok) self.act(p, action); }); return; }
      var msgs = { test: function (d) { return 'Đã gửi trang in thử' + (d.job ? ' (' + d.job + ')' : '') + '.'; }, default: 'Đã đặt ' + p.name + ' làm mặc định.', enable: 'Đã bật lại.', disable: 'Đã tạm dừng.', delete: 'Đã xóa ' + p.name + '.', 'cancel-all': 'Đã hủy các lệnh in.' };
      this.call('/manager/system/printers/' + encodeURIComponent(p.name) + '/' + action, {}, msgs[action]);
    },
    setSize: function (p, size) { this.call('/manager/system/printers/' + encodeURIComponent(p.name) + '/pagesize', { size: size }, 'Đã đặt khổ giấy ' + size + ' cho ' + (p.info || p.name) + '.'); },
    cancelJob: function (j) { this.call('/manager/system/print-jobs/' + encodeURIComponent(j.id) + '/cancel', {}, 'Đã hủy lệnh ' + j.id + '.'); },
    printFile: function (ev) {
      var file = ev.target.files[0]; ev.target.value = '';
      if (!file) return;
      var copies = prompt('In "' + file.name + '" ra ' + this.printTo + ' — số bản:', '1');
      if (copies === null) return;
      var fd = new FormData(); fd.append('printer', this.printTo); fd.append('copies', copies); fd.append('file', file);
      this.call('/manager/system/print-file', fd, function (d) { return 'Đã gửi lệnh in' + (d.job ? ' (' + d.job + ')' : '') + '.'; });
    },
    openAdd: function () { this.adding = true; this.form = blank(); this.found = []; this.foundNone = false; this.err = ''; this.msg = ''; this.discover(); },
    discover: function () {
      var self = this; this.finding = true; this.foundNone = false; this.err = '';
      api('/manager/system/printers/discover', { method: 'POST' }).then(function (d) { self.found = d; self.foundNone = !d.length; })
        .catch(function (e) { self.err = e.message; }).finally(function () { self.finding = false; });
    },
    pick: function (f) {
      this.form.uri = f.uri;
      if (!this.form.name) this.form.name = f.suggested;
      if (!this.form.info) this.form.info = f.label;
    },
    searchModels: function () {
      var self = this;
      if (!this.modelQ.trim()) { this.modelList = []; return; }
      api('/manager/system/printers/models?q=' + encodeURIComponent(this.modelQ)).then(function (d) { self.modelList = d; }).catch(function (e) { self.err = e.message; });
    },
    add: function () {
      var f = this.form, self = this;
      var driver = f.driverMode === 'model' ? f.model : f.driverMode;
      if (!driver) { this.err = 'Chọn driver trong danh sách.'; return; }
      this.call('/manager/system/printers/add', { name: f.name, uri: f.uri, info: f.info, driver: driver, makeDefault: f.makeDefault }, 'Đã thêm máy in ' + f.name + ' — bấm “In thử” để kiểm tra.')
        .then(function (d) { if (d && d.printers) self.adding = false; });
    },
  };
};

window.reportEmail = function () {
  return {
    s: {}, at: '', busy: false, err: '', msg: '',
    init: function () { var self = this; api('/manager/system/report-email').then(function (d) { self.s = d; self.at = d.at; }).catch(function (e) { self.err = e.message; }); },
    saveTime: function () {
      var self = this; this.busy = true; this.err = ''; this.msg = '';
      api('/manager/system/report-email/time', { method: 'POST', body: { at: this.at } }).then(function (d) {
        self.s = d; self.at = d.at; self.msg = 'Đã đổi giờ gửi thành ' + d.at + '.';
      }).catch(function (e) { self.err = e.message; }).finally(function () { self.busy = false; });
    },
  };
};

// Đồng bộ dữ liệu sang Google Sheet: link, doanh thu từ ngày, giờ tự đồng bộ, đồng bộ ngay
window.gsheetSync = function () {
  return {
    s: {}, f: { url: '', from: '', at: '' }, busy: false, syncing: false, err: '', msg: '',
    init: function () { var self = this; api('/manager/system/gsheet').then(function (d) { self.set(d); }).catch(function (e) { self.err = e.message; }); },
    set: function (d) { this.s = d; this.f = { url: d.url || '', from: d.from, at: d.at }; },
    get dirty() { return this.f.url !== (this.s.url || '') || this.f.from !== this.s.from || this.f.at !== this.s.at; },
    save: function () {
      var self = this; this.busy = true; this.err = ''; this.msg = '';
      api('/manager/system/gsheet', { method: 'POST', body: this.f }).then(function (d) { self.set(d); self.msg = 'Đã lưu cài đặt.'; })
        .catch(function (e) { self.err = e.message; }).finally(function () { self.busy = false; });
    },
    syncNow: function () {
      var self = this; this.syncing = true; this.err = ''; this.msg = '';
      api('/manager/system/gsheet/sync', { method: 'POST' }).then(function (d) { self.set(d); self.msg = 'Đã đồng bộ xong (' + d.result.seconds + ' giây).'; })
        .catch(function (e) { self.err = e.message; self.init(); }).finally(function () { self.syncing = false; });
    },
    counts: function (c) { return c ? Object.keys(c).map(function (k) { return k + ' ' + c[k]; }).join(' · ') : ''; },
  };
};

// Khởi động lại web: bấm tay (hỏi lại; đang có việc nền thì hỏi thêm lần nữa) + lịch tự khởi động lại theo giờ / thứ
window.serverRestart = function () {
  return {
    DAYS: [['1', 'T2'], ['2', 'T3'], ['3', 'T4'], ['4', 'T5'], ['5', 'T6'], ['6', 'T7'], ['0', 'CN']],
    s: {}, f: { auto: false, at: '04:00', days: '0123456' }, busy: false, waiting: false, err: '', msg: '',
    init: function () { var self = this; api('/manager/system/restart').then(function (d) { self.set(d); }).catch(function (e) { self.err = e.message; }); },
    set: function (d) { this.s = d; this.f = { auto: d.auto, at: d.at, days: d.days }; },
    get dirty() { return this.f.auto !== this.s.auto || this.f.at !== this.s.at || this.f.days !== this.s.days; },
    dt: function (iso) { return new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }); },
    toggleDay: function (d) {
      var a = this.f.days.split('').filter(function (x) { return x !== d; });
      if (a.length === this.f.days.length) a.push(d);
      this.f.days = a.sort().join('');
    },
    save: function () {
      var self = this; this.busy = true; this.err = ''; this.msg = '';
      api('/manager/system/restart/schedule', { method: 'POST', body: this.f }).then(function (d) { self.set(d); self.msg = d.auto ? 'Đã lưu lịch tự khởi động lại.' : 'Đã tắt tự khởi động lại.'; })
        .catch(function (e) { self.err = e.message; }).finally(function () { self.busy = false; });
    },
    restart: function (force) {
      if (!force && !confirm('Khởi động lại web ngay? Mọi người đang dùng sẽ bị gián đoạn khoảng 5–10 giây.')) return;
      var self = this, before = this.s.startedAt; this.busy = true; this.err = ''; this.msg = '';
      api('/manager/system/restart', { method: 'POST', body: { force: !!force } }).then(function () {
        self.waiting = true; self.msg = 'Đang khởi động lại, trang sẽ tự tải lại...';
        var t0 = Date.now();
        var poll = function () {
          api('/manager/system/restart').then(function (d) {
            if (d.startedAt !== before && !d.pending) return location.reload();
            throw new Error('chưa');
          }).catch(function () {
            if (Date.now() - t0 > 60000) { self.waiting = false; self.err = 'Sau 1 phút web vẫn chưa chạy lại — xem log PM2 trên NUC.'; return; }
            setTimeout(poll, 1500);
          });
        };
        setTimeout(poll, 3000);
      }).catch(function (e) {
        if (!force && /^Đang /.test(e.message) && confirm(e.message + '\nVẫn khởi động lại?')) { self.busy = false; return self.restart(true); }
        self.err = e.message;
      }).finally(function () { self.busy = false; });
    },
  };
};

window.gitBackup = function () {
  return {
    s: {}, busy: false, err: '', msg: '', pass: '',
    init: function () { var self = this; api('/manager/system/git-backup').then(function (d) { self.s = d; }).catch(function (e) { self.err = e.message; }); },
    runNow: function () {
      var self = this; this.busy = true; this.err = ''; this.msg = '';
      api('/manager/system/git-backup/run', { method: 'POST' }).then(function (d) {
        self.s = d; var r = d.result || {};
        self.msg = r.skipped ? r.skipped : 'Đã đẩy ' + r.file + ' lên GitHub.';
      }).catch(function (e) { self.err = e.message; self.init(); }).finally(function () { self.busy = false; });
    },
    showPass: function () { var self = this; api('/manager/system/git-backup/passphrase', { method: 'POST' }).then(function (d) { self.pass = d.passphrase || '(chưa đặt)'; }); },
  };
};

// Console máy chủ: đọc log PM2 mỗi 3 giây (chỉ tải lại khi log thay đổi)
window.serverConsole = function () {
  return {
    lines: [], sig: '', q: '', only: 'all', paused: false, open: false, stick: true, loaded: false, err: '', timer: null,
    init: function () { this.load(); },
    load: function () {
      var self = this;
      clearTimeout(this.timer);
      if (this.paused) return;
      if (document.hidden) { this.timer = setTimeout(function () { self.load(); }, 3000); return; }
      api('/manager/system/logs?limit=500' + (this.sig ? '&sig=' + encodeURIComponent(this.sig) : ''))
        .then(function (d) {
          self.err = ''; self.loaded = true;
          if (d.same) return;
          self.sig = d.sig; self.lines = d.lines;
          if (self.stick) self.$nextTick(function () { self.toBottom(); });
        })
        .catch(function (e) { self.err = e.message; })
        .finally(function () { if (!self.paused) self.timer = setTimeout(function () { self.load(); }, 3000); });
    },
    togglePause: function () { this.paused = !this.paused; if (!this.paused) this.load(); else clearTimeout(this.timer); },
    get errCount() { return this.lines.filter(function (l) { return l.s === 'err'; }).length; },
    get shown() {
      var q = this.q.trim().toLowerCase(), only = this.only;
      return this.lines.filter(function (l) { return (only === 'all' || l.s === only) && (!q || l.m.toLowerCase().indexOf(q) >= 0); });
    },
    // cuộn tay lên trên → ngừng tự cuộn xuống; về cuối → tự cuộn lại
    onScroll: function () { var b = this.$refs.box; this.stick = b.scrollHeight - b.scrollTop - b.clientHeight < 30; },
    toBottom: function () { var b = this.$refs.box; b.scrollTop = b.scrollHeight; this.stick = true; },
    // giờ PM2 là UTC → hiển thị giờ VN
    fmt: function (t) {
      if (!t) return '        ';
      var d = new Date(t + 'Z');
      return isNaN(d) ? t : d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', second: '2-digit', day: '2-digit', month: '2-digit', hour12: false });
    },
  };
};

// Data Server (HDD chia sẻ): tình trạng ổ + tài khoản chia sẻ Samba
window.dataServerAdmin = function (staff) {
  var noMark = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D'); };
  return {
    staff: staff || [], d: {}, busy: false, err: '', add: false, f: {}, edit: null, e: {}, pwFor: null, pwNew: '', pwShow: null, copied: false,
    init: function () { this.load(false); var self = this; this.timer = setInterval(function () { if (!document.hidden && !self.busy) self.load(false, true); }, 30000); },
    destroy: function () { clearInterval(this.timer); },
    load: function (force, quiet) {
      var self = this; if (!quiet) this.busy = true;
      return api('/manager/system/data-server' + (force ? '?force=1' : '')).then(function (d) { self.d = d; if (!quiet) self.err = ''; })
        .catch(function (e) { if (!quiet) self.err = e.message; }).finally(function () { if (!quiet) self.busy = false; });
    },
    get smartLevel() { return this.d.smart && !this.d.smart.error ? this.d.smart.level : 'ok'; },
    size: function (n) { if (n == null) return '—'; var u = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return (i ? n.toFixed(n < 10 ? 1 : 0) : n) + ' ' + u[i]; },
    usedPct: function () { var s = this.d.space; return s ? Math.round((s.total - s.free) / s.total * 100) : 0; },
    bad: function () { var a = (this.d.smart && this.d.smart.attrs) || {}; return (a.reallocated || 0) + (a.pending || 0) + (a.uncorrectable || 0) > 0; },
    folderRows: function () {
      var f = this.d.folders || {}, rows = [], LBL = { 'chia-se': 'Thư mục chia sẻ (chia-se)', 'he-thong': 'Hệ thống (không chia sẻ)', 'he-thong/backup': 'Bản sao lưu', 'he-thong/bios-web': 'File BIOS của web' };
      ['chia-se', 'he-thong'].forEach(function (top) {
        if (f[top] == null) return;
        rows.push({ path: top, label: LBL[top], size: f[top] });
        Object.keys(f).filter(function (k) { return k.indexOf(top + '/') === 0; }).sort().forEach(function (k) { rows.push({ path: k, label: LBL[k] || k.slice(top.length + 1), size: f[k], sub: true }); });
      });
      return rows;
    },
    online: function (name) { return (this.d.sessions || []).filter(function (s) { return s.user === name; }).length; },
    act: function (url, body, okMsg) {
      var self = this; this.busy = true; this.err = '';
      return api(url, { method: 'POST', body: body || {} }).then(function (r) { self.d = r.status || r; return r; })
        .catch(function (e) { self.err = e.message; throw e; }).finally(function () { self.busy = false; });
    },
    showPw: function (r) { if (r.password) { this.pwShow = { name: r.name, password: r.password }; this.copied = false; } },
    openAdd: function () { this.add = true; this.f = { user_id: '', name: '', full_name: '', password: '', readonly: false, note: '' }; },
    pickStaff: function () {
      var u = this.staff.find(function (x) { return String(x.id) === String(this.f.user_id); }, this);
      if (!u) return;
      this.f.full_name = u.full_name;
      var n = noMark(u.username).toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!/^[a-z]/.test(n)) n = noMark(u.full_name.split(' ').pop()).toLowerCase().replace(/[^a-z0-9]/g, '');
      this.f.name = n.slice(0, 20);
    },
    submitAdd: function () {
      var self = this;
      this.act('/manager/system/data-server/accounts', this.f).then(function (r) { self.add = false; self.showPw(r.password ? r : { name: r.name, password: self.f.password }); }).catch(function () {});
    },
    setPw: function (a) {
      var self = this;
      this.act('/manager/system/data-server/accounts/' + a.name + '/password', { password: this.pwNew }).then(function (r) { self.pwFor = null; self.showPw(r.password ? r : { name: a.name, password: self.pwNew }); }).catch(function () {});
    },
    accAct: function (a, action) {
      var self = this, msg = { delete: 'Xóa tài khoản “' + a.name + '”? Máy đang dùng tài khoản này bị ngắt ngay. File trên ổ vẫn giữ nguyên.', disable: 'Khóa tài khoản “' + a.name + '”? Máy đang kết nối bị ngắt ngay.' }[action];
      var go = function () { self.act('/manager/system/data-server/accounts/' + a.name + '/' + action, {}).catch(function () {}); };
      if (msg) uiConfirm(msg, { tone: action === 'delete' ? 'danger' : 'warning' }).then(function (ok) { if (ok) go(); }); else go();
    },
    startEdit: function (a) { this.edit = a.name; this.e = { full_name: a.full_name || '', user_id: a.user_id ? String(a.user_id) : '', note: a.note || '' }; },
    saveInfo: function (a) { var self = this; this.act('/manager/system/data-server/accounts/' + a.name + '/info', this.e).then(function () { self.edit = null; }).catch(function () {}); },
    copy: function (t) { var self = this; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { self.copied = true; }).catch(function () { self.copied = false; }); },
  };
};

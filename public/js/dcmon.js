// Trang DC Monitor (/staff/dcmon): hỏi số đo mỗi giây (live.json), vẽ biểu đồ canvas, sửa cấu hình kênh / thiết bị.
// Dùng hỏi định kỳ thay vì SSE: trình duyệt chỉ có 6 kết nối / máy chủ, SSE thông báo đã chiếm 1.
'use strict';
(function () {
  var PALETTE = ['#2563eb', '#dc2626', '#059669', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#65a30d',
    '#ea580c', '#4f46e5', '#0d9488', '#be123c', '#a16207', '#9333ea', '#0284c7', '#16a34a'];
  var POLL_MS = 1000;      // đang đo: hỏi số đo mỗi giây
  var IDLE_POLL_MS = 5000; // chưa đo: chỉ hỏi trạng thái thiết bị mỗi 5 giây
  // màu que đo thường gặp (chọn trong cài đặt kênh)
  var PROBE = [['Đỏ', '#dc2626'], ['Đen', '#111827'], ['Vàng', '#eab308'], ['Xanh dương', '#2563eb'], ['Xanh lá', '#16a34a'],
    ['Trắng', '#f8fafc'], ['Cam', '#ea580c'], ['Tím', '#9333ea'], ['Xám', '#6b7280'], ['Nâu', '#92400e']];
  function lum(hex) {
    var n = parseInt(hex.slice(1), 16);
    return (0.2126 * (n >> 16 & 255) + 0.7152 * (n >> 8 & 255) + 0.0722 * (n & 255)) / 255;
  }
  // que đen trên nền tối / que trắng trên nền sáng: đổi sang xám để vẫn nhìn thấy
  function visible(hex) {
    var dark = document.documentElement.classList.contains('dark'), l = lum(hex);
    if (dark && l < 0.15) return '#d1d5db';
    if (!dark && l > 0.9) return '#94a3b8';
    return hex;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hms(ms) { var d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
  function dmhm(ms) { var d = new Date(ms); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function numOrNull(v) { v = String(v == null ? '' : v).trim().replace(',', '.'); return v === '' ? null : Number(v); }

  // "Bước đẹp" cho trục Y
  function niceStep(span, n) {
    var raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / mag;
    return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag;
  }

  // Gộp điểm theo cột điểm ảnh: mỗi cột giữ điểm thấp + cao nhất (đúng thứ tự thời gian) và dải min..max của cả cột
  // -> vẽ tối đa ~2 điểm / px dù bản ghi có 10.000 điểm, vẫn không mất gai / sụt
  function decimate(pts, x0, pxPerT, tMin) {
    if (pts.length < 2) return pts;
    var out = [], col = null, lo = null, hi = null, bmin = 0, bmax = 0, band = pts[0].length > 3;
    function flush() {
      if (!lo) return;
      var a = lo[0] <= hi[0] ? lo : hi, b = a === lo ? hi : lo;
      out.push(band ? [a[0], a[1], bmin, bmax] : a);
      if (b !== a) out.push(band ? [b[0], b[1], bmin, bmax] : b);
    }
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i], c = Math.floor((p[0] - tMin) * pxPerT);
      if (c !== col) { flush(); col = c; lo = hi = p; bmin = band ? p[2] : 0; bmax = band ? p[3] : 0; continue; }
      if (p[1] < lo[1]) lo = p;
      if (p[1] > hi[1]) hi = p;
      if (band) { if (p[2] < bmin) bmin = p[2]; if (p[3] > bmax) bmax = p[3]; }
    }
    flush();
    return out;
  }
  // điểm gần thời điểm t nhất (pts đã sắp theo thời gian) — tìm nhị phân
  function nearest(pts, t) {
    var a = 0, b = pts.length - 1;
    if (b < 0) return null;
    while (b - a > 1) { var m = (a + b) >> 1; if (pts[m][0] < t) a = m; else b = m; }
    return Math.abs(pts[a][0] - t) <= Math.abs(pts[b][0] - t) ? pts[a] : pts[b];
  }

  // series: [{ color, pts: [[t, v, min?, max?]] }] ; opt: { tMin, tMax, fmt, hoverX }
  function drawChart(cv, series, opt) {
    if (!cv) return;
    var dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    var g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    var dark = document.documentElement.classList.contains('dark');
    var gridC = dark ? 'rgba(148,163,184,.18)' : 'rgba(100,116,139,.18)', textC = dark ? '#94a3b8' : '#64748b';
    var L = 56, R = 12, T = 10, B = 24, pw = W - L - R, ph = H - T - B;
    var full = series;
    series = series.map(function (s) {
      var a = 0, n = s.pts.length, t0 = opt.tMin - (opt.gap || 0);
      while (a < n && s.pts[a][0] < t0) a++; // bỏ phần ngoài khung (cũng nhị phân được, nhưng chỉ chạy 1 lần / lần vẽ)
      return { name: s.name, color: s.color, pts: decimate(a ? s.pts.slice(a) : s.pts, L, pw / (opt.tMax - opt.tMin), opt.tMin) };
    });

    var lo = Infinity, hi = -Infinity;
    series.forEach(function (s) { s.pts.forEach(function (p) {
      if (p[0] < opt.tMin) return;
      var a = p.length > 2 ? p[2] : p[1], b = p.length > 3 ? p[3] : p[1];
      if (a < lo) lo = a; if (b > hi) hi = b;
    }); });
    g.font = '11px ui-monospace, "JetBrains Mono", monospace';
    if (lo === Infinity) {
      g.fillStyle = textC; g.textAlign = 'center'; g.fillText(opt.empty || 'Chưa có dữ liệu', W / 2, H / 2);
      return;
    }
    var span = hi - lo, padV = Math.max(span * 0.1, Math.abs(hi) * 0.005, 0.005);
    lo -= padV; hi += padV;
    var step = niceStep(hi - lo, 5);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    var dec = Math.max(0, Math.min(4, -Math.floor(Math.log10(step))));
    var x = function (t) { return L + (t - opt.tMin) / (opt.tMax - opt.tMin) * pw; };
    var y = function (v) { return T + (hi - v) / (hi - lo) * ph; };

    // lưới + nhãn
    g.strokeStyle = gridC; g.lineWidth = 1; g.fillStyle = textC; g.textAlign = 'right'; g.textBaseline = 'middle';
    for (var v = lo; v <= hi + step / 2; v += step) {
      var yy = Math.round(y(v)) + 0.5;
      g.beginPath(); g.moveTo(L, yy); g.lineTo(W - R, yy); g.stroke();
      g.fillText(v.toFixed(dec), L - 6, yy);
    }
    g.textAlign = 'center'; g.textBaseline = 'top';
    var nx = Math.max(2, Math.floor(pw / 110));
    for (var i = 0; i <= nx; i++) {
      var t = opt.tMin + (opt.tMax - opt.tMin) * i / nx, xx = Math.round(x(t)) + 0.5;
      g.beginPath(); g.moveTo(xx, T); g.lineTo(xx, T + ph); g.stroke();
      g.fillText(opt.fmt(t), Math.min(Math.max(xx, L + 24), W - R - 24), T + ph + 6);
    }

    g.save();
    g.beginPath(); g.rect(L, T, pw, ph); g.clip();
    // gap: hở quá 3 lần khoảng cách thường -> ngắt đường (mất kết nối)
    series.forEach(function (s) {
      var pts = s.pts;
      if (!pts.length) return;
      if (pts[0].length > 3) { // dải min..max
        g.fillStyle = s.color; g.globalAlpha = 0.12;
        segments(pts, opt.gap).forEach(function (seg) {
          g.beginPath();
          seg.forEach(function (p, k) { k ? g.lineTo(x(p[0]), y(p[3])) : g.moveTo(x(p[0]), y(p[3])); });
          for (var k = seg.length - 1; k >= 0; k--) g.lineTo(x(seg[k][0]), y(seg[k][2]));
          g.closePath(); g.fill();
        });
        g.globalAlpha = 1;
      }
      g.strokeStyle = s.color; g.lineWidth = 1.75; g.lineJoin = 'round';
      segments(pts, opt.gap).forEach(function (seg) {
        g.beginPath();
        seg.forEach(function (p, k) { k ? g.lineTo(x(p[0]), y(p[1])) : g.moveTo(x(p[0]), y(p[1])); });
        if (seg.length === 1) g.arc(x(seg[0][0]), y(seg[0][1]), 1.5, 0, 7);
        g.stroke();
      });
    });
    g.restore();

    // con trỏ: đường dọc + giá trị gần nhất mỗi kênh
    if (opt.hoverX != null && opt.hoverX >= L && opt.hoverX <= W - R) {
      var th = opt.tMin + (opt.hoverX - L) / pw * (opt.tMax - opt.tMin);
      g.strokeStyle = textC; g.setLineDash([3, 3]);
      g.beginPath(); g.moveTo(opt.hoverX + 0.5, T); g.lineTo(opt.hoverX + 0.5, T + ph); g.stroke(); g.setLineDash([]);
      var rows = [];
      full.forEach(function (s) {
        var best = nearest(s.pts, th);
        if (best && Math.abs(best[0] - th) <= (opt.gap || 5000)) rows.push({ c: s.color, n: s.name, v: best[1] });
      });
      if (rows.length) {
        var lines = [opt.fmt(th)].concat(rows.map(function (r) { return r.n + '  ' + r.v.toFixed(3) + ' V'; }));
        var bw = 12 + Math.max.apply(null, lines.map(function (l) { return g.measureText(l).width; })) + 14, bh = 8 + lines.length * 16;
        var bx = opt.hoverX + 12 + bw > W ? opt.hoverX - 12 - bw : opt.hoverX + 12;
        g.fillStyle = dark ? 'rgba(15,23,42,.92)' : 'rgba(255,255,255,.95)'; g.strokeStyle = gridC;
        g.fillRect(bx, T + 4, bw, bh); g.strokeRect(bx + 0.5, T + 4.5, bw, bh);
        g.textAlign = 'left'; g.textBaseline = 'top';
        lines.forEach(function (l, k) {
          if (k) { g.fillStyle = rows[k - 1].c; g.fillRect(bx + 6, T + 10 + k * 16, 8, 8); }
          g.fillStyle = dark ? '#e2e8f0' : '#0f172a';
          g.fillText(l, bx + (k ? 20 : 6), T + 8 + k * 16);
        });
      }
    }
  }
  function segments(pts, gap) {
    var out = [], cur = [];
    pts.forEach(function (p, k) {
      if (k && gap && p[0] - pts[k - 1][0] > gap) { out.push(cur); cur = []; }
      cur.push(p);
    });
    if (cur.length) out.push(cur);
    return out;
  }

  function median(a) {
    a = a.filter(function (x) { return x != null; }).sort(function (x, y) { return x - y; });
    return a.length ? a[Math.floor(a.length / 2)] : null;
  }
  function msText(t) { return Math.abs(t) >= 1000 ? (t / 1000).toFixed(2) + ' s' : Math.round(t) + ' ms'; }

  // Phân tích bản ghi trình tự nguồn: mỗi kênh lên (90% mức ổn định) lúc nào, lên mất bao lâu, có sụt / vọt / không lên
  // mode 2 (chờ nguồn tắt): xem kênh nào xuống dưới 10% mức ban đầu lúc nào
  var UP_MIN = 0.3; // dưới 0.3 V coi như không có nguồn
  function analyze(rec) {
    var t = rec.t, n = t.length;
    var rows = rec.ch.map(function (c) {
      var v = c.v, k, r = { addr: c.addr, name: c.name, hex: c.hex, color: c.color, notes: [] };
      var head = median(v.slice(0, Math.max(3, Math.floor(n * 0.05))));
      var tail = median(v.slice(Math.floor(n * 0.95)));
      var max = -Infinity;
      v.forEach(function (x) { if (x != null && x > max) max = x; });
      r.initial = head; r.final = tail; r.max = max;
      if (rec.mode === 2) {
        if (head == null || head < UP_MIN) { r.state = 'none'; r.notes.push('không có nguồn từ đầu'); return r; }
        for (k = 0; k < n; k++) if (v[k] != null && t[k] >= 0 && v[k] <= head * 0.1) break;
        if (k < n) { r.state = 'event'; r.at = t[k]; } else { r.state = 'stay'; r.notes.push('vẫn còn (' + tail.toFixed(2) + ' V)'); }
        return r;
      }
      if (tail == null || tail < UP_MIN) { r.state = 'none'; r.notes.push(max >= UP_MIN ? 'lên rồi mất (đỉnh ' + max.toFixed(2) + ' V)' : 'không lên'); return r; }
      if (head != null && head >= tail * 0.9) { r.state = 'before'; r.notes.push('có sẵn trước lúc kích'); }
      var k10 = -1, k90 = -1;
      for (k = 0; k < n; k++) {
        if (v[k] == null) continue;
        if (k10 < 0 && v[k] >= tail * 0.1) k10 = k;
        if (v[k] >= tail * 0.9) { k90 = k; break; }
      }
      if (k90 >= 0 && r.state !== 'before') { r.state = 'event'; r.at = t[k90]; r.rise = k10 >= 0 ? t[k90] - t[k10] : 0; }
      if (k90 >= 0) { // sụt sau khi đã lên
        var mn = Infinity, tm = null;
        for (k = k90; k < n; k++) if (v[k] != null && v[k] < mn) { mn = v[k]; tm = t[k]; }
        if (mn < tail * 0.85) r.notes.push('sụt xuống ' + mn.toFixed(2) + ' V lúc ' + msText(tm));
      }
      if (max > tail * 1.1 && max - tail > 0.1) r.notes.push('vọt lên ' + max.toFixed(2) + ' V');
      return r;
    });
    var ev = rows.filter(function (r) { return r.state === 'event'; }).sort(function (a, b) { return a.at - b.at; });
    ev.forEach(function (r, i) { r.order = i + 1; r.gap = i ? r.at - ev[i - 1].at : null; });
    var rank = { before: 0, event: 1, stay: 2, none: 3 };
    return rows.sort(function (a, b) { return rank[a.state] - rank[b.state] || (a.at || 0) - (b.at || 0); });
  }

  window.dcmon = function (cfg) {
    var store = { pts: {}, mm: {}, rec: null }; // điểm biểu đồ, min/max, bản ghi: để ngoài Alpine (không bọc proxy, đỡ tốn CPU)
    return {
      cfg: cfg, loaded: false, err: '', busy: false, enabled: true,
      devices: [], devId: '', cfgVer: 0, tab: 'live',
      lv: {}, since: 0, liveWin: 5, wantRun: false, probe: PROBE, now: Date.now(), hidden: {}, hoverX: null, hoverOn: null,
      range: '6h', hist: null, logs: [],
      ed: null, edDev: null, edErr: '', calRef: '', token: '',
      mm: {},                                   // thấp / cao nhất mỗi kênh từ lúc kết nối (hoặc bấm Đặt lại)
      seq: { mode: 1, thr: '0.5', dur: 2000 },  // cài đặt ghi trình tự nguồn
      recs: [], recInfo: null, recRows: [], recNote: '', seenRec: null,
      fw: null, fwErr: '', notice: '', scanning: false,
      get dev() { var id = this.devId; return this.devices.find(function (d) { return d.id === id; }) || null; },
      // chưa bấm Kết nối = không điều khiển gì được (server cũng chặn)
      get canCtl() { return !!(this.dev && this.dev.running); },
      get wsUrl() { return 'ws://' + location.host + '/dcmon/ws?token=<token>'; },

      init: function () {
        var self = this;
        var t = (location.hash || '').slice(1);
        if (['live', 'seq', 'history', 'log'].indexOf(t) >= 0) this.tab = t;
        this.loadState().then(function () {
          if (self.dev && self.dev.running) self.wantRun = true; // người khác đang đo: xem chung
          self.poll();
          if (self.tab !== 'live') self.setTab(self.tab);
        });
        window.addEventListener('resize', function () { self.drawLive(); self.drawHistory(); self.drawRec(); });
        document.addEventListener('visibilitychange', function () { if (!document.hidden) self.poll(); });
      },
      loadState: function () {
        var self = this;
        return api('/staff/dcmon/state.json').then(function (s) {
          self.cfgVer = s.cfgVer; self.now = Date.now(); self.enabled = s.enabled !== false;
          self.devices = s.devices;
          if (!self.dev && s.devices.length) self.devId = s.devices[0].id;
          self.loaded = true; self.err = '';
        }).catch(function (e) { self.err = e.message; self.loaded = true; });
      },
      poll: function () {
        var self = this;
        clearTimeout(this._t);
        if (document.hidden) return; // tab ẩn: ngừng hỏi, hiện lại thì hỏi tiếp
        if (!this.wantRun) { // chưa đo: chỉ xem ESP có bật không, thưa hơn
          this.loadState().finally(function () {
            if (self.dev && self.dev.running) self.wantRun = true;
            self.drawLive();
            self._t = setTimeout(function () { self.poll(); }, self.wantRun ? 0 : IDLE_POLL_MS);
          });
          return;
        }
        api('/staff/dcmon/live.json?since=' + this.since).then(function (r) {
          self.err = '';
          if (r.enabled === false) { self.enabled = false; self.wantRun = false; self.devices = []; return; }
          if (r.cfgVer !== self.cfgVer) self.loadState();
          r.devices.forEach(function (d) {
            var o = self.devices.find(function (x) { return x.id === d.id; });
            if (!o) return;
            ['online', 'running', 'measuring', 'meas_since', 'run_since', 'ip', 'rssi', 'bat', 'batp', 'up', 'last_seen', 'fw', 'since', 'lost_at', 'ota', 'rec', 'rec_last'].forEach(function (k) { o[k] = d[k]; });
            d.ch.forEach(function (c) { self.lv[d.id + ':' + c.addr] = c; });
          });
          var cut = r.now - 10 * 60 * 1000;
          Object.keys(r.pts).forEach(function (k) {
            var m = store.mm[k] || (store.mm[k] = { mn: Infinity, mx: -Infinity });
            r.pts[k].forEach(function (p) { if (p[2] < m.mn) m.mn = p[2]; if (p[3] > m.mx) m.mx = p[3]; });
            self.mm[k] = { mn: m.mn, mx: m.mx };
            var a = store.pts[k] || (store.pts[k] = []);
            Array.prototype.push.apply(a, r.pts[k]);
            var drop = 0;
            while (drop < a.length && a[drop][0] < cut) drop++;
            if (drop) a.splice(0, drop);
          });
          self.since = r.now; self.now = r.now;
          // ESP vẫn nối mà phiên đo đã dừng (người khác bấm Ngắt / tự ngắt) -> về chế độ chờ
          if (self.dev && self.dev.online && !self.dev.running && !self.busy) self.wantRun = false;
          self.lv = Object.assign({}, self.lv);
          if (self.tab === 'live') self.drawLive();
          self.checkRecDone();
        }).catch(function (e) { self.err = 'Mất kết nối máy chủ: ' + e.message; })
          .finally(function () { self._t = setTimeout(function () { self.poll(); }, POLL_MS); });
      },
      pickDevice: function () { this.hist = null; this.setTab(this.tab); this.drawLive(); },
      setTab: function (t) {
        this.tab = t;
        history.replaceState(null, '', '#' + t);
        var self = this;
        if (t === 'history') this.loadHistory();
        if (t === 'log') this.loadLog();
        if (t === 'seq') { this.loadRecs(); this.$nextTick(function () { self.drawRec(); }); }
        if (t === 'live') this.$nextTick(function () { self.drawLive(); });
      },

      rawColor: function (c) { return c.color || PALETTE[(c.addr - 0x40) % PALETTE.length]; },
      color: function (c) { return visible(this.rawColor(c)); },
      probeName: function (hex) { var p = PROBE.find(function (x) { return x[1] === hex; }); return p ? p[0] : hex; },
      connect: function () {
        var self = this;
        this.post('/staff/dcmon/' + encodeURIComponent(this.dev.id) + '/start').then(function () {
          store.pts = {}; store.mm = {}; self.mm = {}; self.since = 0; self.wantRun = true; self.poll();
        }).catch(function () {});
      },
      // Quét lại bus I2C: ESP dò 0x40–0x4F rồi gửi danh sách module mới -> báo module mới cắm / đã tháo
      rescan: function () {
        var self = this, id = this.dev.id;
        var before = {};
        this.dev.channels.forEach(function (c) { before[c.addr] = c.present; });
        this.scanning = true; this.notice = '';
        this.post('/staff/dcmon/' + encodeURIComponent(id) + '/cmd/rescan').then(function () {
          return new Promise(function (r) { setTimeout(r, 1500); }); // chờ ESP quét xong + gửi danh sách
        }).then(function () { return self.loadState(); }).then(function () {
          var d = self.dev, added = [], gone = [], n = 0;
          d.channels.forEach(function (c) {
            if (c.present) n++;
            if (c.present && !before[c.addr]) added.push(c.hex);
            if (!c.present && before[c.addr]) gone.push(c.label + ' (' + c.hex + ')');
          });
          self.notice = 'Tìm thấy ' + n + ' module.' + (added.length ? ' Mới: ' + added.join(', ') + '.' : '') +
            (gone.length ? ' Đã tháo / không trả lời: ' + gone.join(', ') + '.' : '') + (!added.length && !gone.length ? ' Không có gì thay đổi.' : '');
          clearTimeout(self._nt); self._nt = setTimeout(function () { self.notice = ''; }, 10000);
        }).catch(function () {}).finally(function () { self.scanning = false; });
      },
      // công tắc server DC Monitor
      setServer: function (on) {
        var self = this;
        var go = function () {
          self.post('/staff/dcmon-server', { on: on }).then(function () {
            store.pts = {}; self.lv = {}; self.wantRun = false; self.poll();
          }).catch(function () {});
        };
        if (on) return go();
        uiConfirm('Tắt server DC Monitor? Đang đo sẽ bị ngắt, ESP không kết nối được cho tới khi bật lại.', { tone: 'danger', ok: 'Tắt' })
          .then(function (yes) { if (yes) go(); });
      },
      // 1 nút bắt đầu / dừng đo (nút BOOT trên ESP làm tương tự)
      toggleMeasure: function () {
        var self = this, on = !this.dev.measuring;
        this.post('/staff/dcmon/' + encodeURIComponent(this.dev.id) + '/measure', { on: on }).then(function () {
          if (on) { store.mm = {}; self.mm = {}; }
          self.poll();
        }).catch(function () {});
      },
      disconnect: function () {
        var self = this;
        this.post('/staff/dcmon/' + encodeURIComponent(this.dev.id) + '/stop').then(function () {
          self.wantRun = false; self.lv = {}; self.drawLive();
        }).catch(function () {});
      },
      liveOf: function (c) { return (this.dev && this.lv[this.dev.id + ':' + c.addr]) || {}; },
      mmOf: function (c) { var m = this.dev && this.mm[this.dev.id + ':' + c.addr]; return m && m.mn !== Infinity ? m : null; },
      resetMinMax: function () { store.mm = {}; this.mm = {}; },
      alarmOf: function (c) { return c.enabled ? (this.liveOf(c).alarm || 'ok') : 'ok'; },
      valueText: function (c) {
        if (!c.enabled) return 'TẮT';
        var l = this.liveOf(c);
        if (!this.dev.online || !this.dev.running || !this.dev.measuring) return '—';
        if (l.ok === false) return 'ERR';
        return l.v == null ? '—' : l.v.toFixed(3);
      },
      batClass: function (p) { return p == null ? '' : p >= 40 ? 'text-emerald-600' : p >= 15 ? 'text-amber-600' : 'text-red-600'; },
      rssiClass: function (r) { return r == null ? '' : r > -65 ? 'text-emerald-600' : r > -78 ? 'text-amber-600' : 'text-red-600'; },
      duration: function (s) {
        s = Math.round(s);
        if (s < 60) return s + ' s';
        if (s < 3600) return Math.floor(s / 60) + ' phút';
        if (s < 86400) return Math.floor(s / 3600) + ' giờ ' + Math.floor(s % 3600 / 60) + ' phút';
        return Math.floor(s / 86400) + ' ngày ' + Math.floor(s % 86400 / 3600) + ' giờ';
      },
      ago: function (iso) { return window.timeAgo ? timeAgo(iso) : new Date(iso).toLocaleString('vi-VN'); },
      hmsOf: function (ms) { return hms(ms); },
      dt: function (iso) { return new Date(iso).toLocaleString('vi-VN'); },
      logLabel: function (k) { return { connect: 'Kết nối', disconnect: 'Mất kết nối', config: 'Cấu hình', alarm: 'Cảnh báo', cmd: 'Lệnh', esp: 'ESP', session: 'Phiên đo', rec: 'Trình tự', ota: 'Firmware', server: 'Server' }[k] || k; },
      logBadge: function (k) { return { connect: 'badge-green', disconnect: 'badge-red', alarm: 'badge-amber', config: 'badge-blue', cmd: 'badge-violet', rec: 'badge-blue', ota: 'badge-violet' }[k] || 'badge-gray'; },

      seriesFor: function (src) {
        var self = this, d = this.dev;
        if (!d) return [];
        return d.channels.filter(function (c) { return c.enabled && !self.hidden[c.addr]; }).map(function (c) {
          return { name: c.label, color: self.color(c), pts: src(c) || [] };
        });
      },
      drawLive: function () {
        if (this.tab !== 'live' || !this.dev) return;
        var self = this, now = this.since || Date.now(), d = this.dev;
        // dừng đo: đứng yên biểu đồ ở điểm cuối cùng (không trôi theo giờ)
        if (!d.measuring) {
          var last = 0;
          d.channels.forEach(function (c) { var a = store.pts[d.id + ':' + c.addr]; if (a && a.length && a[a.length - 1][0] > last) last = a[a.length - 1][0]; });
          if (last) now = last + 1000;
        }
        drawChart(this.$refs.live, this.seriesFor(function (c) { return store.pts[d.id + ':' + c.addr]; }),
          { empty: d.measuring ? 'Đang chờ số đo…' : d.running ? 'Bấm Bắt đầu đo (hoặc nút BOOT trên ESP)' : d.online ? 'Bấm Kết nối rồi Bắt đầu đo' : 'ESP chưa bật', tMin: now - this.liveWin * 60000, tMax: now, fmt: hms, gap: Math.max(5000, d.interval_ms * 3), hoverX: this.hoverOn === 'live' ? this.hoverX : null });
      },
      loadHistory: function () {
        var self = this;
        if (!this.dev) return;
        api('/staff/dcmon/' + encodeURIComponent(this.dev.id) + '/history.json?range=' + this.range)
          .then(function (h) { self.hist = h; self.$nextTick(function () { self.drawHistory(); }); })
          .catch(function (e) { self.err = e.message; });
      },
      drawHistory: function () {
        if (this.tab !== 'history' || !this.hist || !this.dev) return;
        var h = this.hist, short = h.to - h.from <= 86400000;
        drawChart(this.$refs.hist, this.seriesFor(function (c) { return h.series[c.addr]; }),
          { tMin: h.from, tMax: h.to, fmt: short ? function (t) { return hms(t).slice(0, 5); } : dmhm, gap: h.step * 3000, hoverX: this.hoverOn === 'hist' ? this.hoverX : null });
      },
      // rê chuột: gộp các lần di chuột trong 1 khung hình thành 1 lần vẽ
      hover: function (e, which) {
        var self = this, r = e.target.getBoundingClientRect();
        this._hx = e.clientX - r.left; this._ho = which;
        if (this._hraf) return;
        this._hraf = requestAnimationFrame(function () {
          self._hraf = null;
          self.hoverX = self._hx; self.hoverOn = self._ho;
          self._ho === 'live' ? self.drawLive() : self._ho === 'rec' ? self.drawRec() : self.drawHistory();
        });
      },
      loadLog: function () {
        var self = this;
        if (!this.dev) return;
        api('/staff/dcmon/' + encodeURIComponent(this.dev.id) + '/log.json?limit=200').then(function (r) { self.logs = r.items; }).catch(function (e) { self.err = e.message; });
      },

      // ---------- ghi trình tự nguồn ----------
      msText: msText,
      modeText: function (m) { return ['Ghi ngay', 'Nguồn lên', 'Nguồn tắt'][m] || '?'; },
      recWaitLeft: function () { var r = this.dev && this.dev.rec; return r ? Math.max(0, Math.ceil((r.at + r.wait - this.now) / 1000)) : 0; },
      startRec: function () {
        var self = this;
        this.post('/staff/dcmon/' + encodeURIComponent(this.dev.id) + '/rec', { mode: Number(this.seq.mode), thr: numOrNull(this.seq.thr), dur: this.seq.dur })
          .then(function () { self.seenRec = null; self.poll(); }).catch(function () {});
      },
      cancelRec: function () { this.post('/staff/dcmon/' + encodeURIComponent(this.dev.id) + '/rec/cancel').catch(function () {}); },
      // ESP gửi xong bản ghi -> mở luôn
      checkRecDone: function () {
        var l = this.dev && this.dev.rec_last;
        if (!l || l.st !== 'done' || !l.id || l.id === this.seenRec) return;
        if (this.seenRec === null && this.recInfo && this.recInfo.id === l.id) { this.seenRec = l.id; return; }
        this.seenRec = l.id;
        this.openRec(l.id);
        if (this.tab === 'seq') this.loadRecs();
      },
      loadRecs: function () {
        var self = this;
        if (!this.dev) return;
        api('/staff/dcmon/' + encodeURIComponent(this.dev.id) + '/records.json').then(function (r) {
          self.recs = r.items;
          if (!self.recInfo && r.items.length) self.openRec(r.items[0].id);
        }).catch(function (e) { self.err = e.message; });
      },
      openRec: function (id) {
        var self = this;
        api('/staff/dcmon/record/' + id + '.json').then(function (r) {
          store.rec = r;
          self.recRows = analyze(r);
          self.recNote = r.note || '';
          self.recInfo = { id: r.id, created_at: r.created_at, user_name: r.user_name, mode: r.mode, thr: r.thr, period_ms: r.period_ms,
            span: r.t.length ? r.t[r.t.length - 1] - r.t[0] : 0, count: r.t.length };
          // khung biểu đồ vừa hiện (x-show) -> chờ trình duyệt dàn trang xong mới đo được kích thước canvas
          self.$nextTick(function () { requestAnimationFrame(function () { self.drawRec(); }); });
        }).catch(function (e) { self.err = e.message; });
      },
      recColor: function (c) {
        var ch = this.dev && this.dev.channels.find(function (x) { return x.addr === c.addr; });
        return ch ? this.color(ch) : visible(c.color || PALETTE[(c.addr - 0x40) % PALETTE.length]);
      },
      drawRec: function () {
        var r = store.rec, self = this;
        if (this.tab !== 'seq' || !r || !this.$refs.rec) return;
        if (!r._pts) r._pts = r.ch.map(function (c) {
          var pts = [];
          c.v.forEach(function (v, k) { if (v != null) pts.push([r.t[k], v]); });
          return pts;
        });
        var series = [];
        r.ch.forEach(function (c, j) { if (!self.hidden[c.addr]) series.push({ name: c.name, color: self.recColor(c), pts: r._pts[j] }); });
        drawChart(this.$refs.rec, series, { tMin: r.t[0], tMax: r.t[r.t.length - 1], fmt: msText, gap: r.period_ms * 20,
          hoverX: this.hoverOn === 'rec' ? this.hoverX : null });
      },
      saveRecNote: function () {
        var self = this;
        api('/staff/dcmon/record/' + this.recInfo.id + '/note', { method: 'POST', body: { note: this.recNote } })
          .then(function () { self.loadRecs(); }).catch(function (e) { self.err = e.message; });
      },
      deleteRec: function () {
        var self = this, id = this.recInfo.id;
        uiConfirm('Xóa bản ghi #' + id + '?', { tone: 'danger', ok: 'Xóa' }).then(function (yes) {
          if (!yes) return;
          api('/staff/dcmon/record/' + id + '/delete', { method: 'POST', body: {} }).then(function () {
            store.rec = null; self.recInfo = null; self.recRows = []; self.loadRecs();
          }).catch(function (e) { self.err = e.message; });
        });
      },

      // ---------- cập nhật firmware ----------
      pickFw: function (e) {
        var self = this, f = e.target.files && e.target.files[0];
        this.fw = null; this.fwErr = '';
        if (!f) return;
        f.arrayBuffer().then(function (buf) {
          var b = new Uint8Array(buf), s = '';
          for (var i = 0; i < b.length; i += 65536) s += String.fromCharCode.apply(null, b.subarray(i, Math.min(b.length, i + 65536)));
          var m = /DCMON-FW:([0-9A-Za-z.\-]{1,20})/.exec(s);
          if (b[0] !== 0xe9) self.fwErr = 'Không phải file firmware ESP32 (.bin).';
          else if (!m) self.fwErr = 'File không phải firmware DC Monitor.';
          else self.fw = { file: f, name: f.name, size: f.size, version: m[1] };
        });
      },
      uploadFw: function () {
        var self = this, fw = this.fw;
        if (!fw) return;
        uiConfirm('Cập nhật ESP từ ' + (this.dev.fw || '?') + ' lên ' + fw.version + '? ESP sẽ tải file rồi khởi động lại (khoảng 30 giây), sau đó tự đo tiếp.', { ok: 'Cập nhật' }).then(function (yes) {
          if (!yes) return;
          self.busy = true; self.fwErr = '';
          fetch('/staff/dcmon/' + encodeURIComponent(self.dev.id) + '/firmware', {
            method: 'POST', credentials: 'same-origin', body: fw.file,
            headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/json', 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content },
          }).then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (j) { if (!res.ok) throw new Error(j.error || ('Lỗi ' + res.status)); return j; });
          }).then(function () { self.edDev = null; self.fw = null; return self.loadState(); })
            .catch(function (e) { self.fwErr = e.message; })
            .finally(function () { self.busy = false; });
        });
      },

      // ---------- sửa cấu hình ----------
      post: function (url, body) {
        var self = this;
        this.busy = true; this.edErr = '';
        return api(url, { method: 'POST', body: body || {} }).then(function (r) {
          if (r && r.ok === false) throw new Error('ESP báo lỗi: ' + (r.err || 'không rõ'));
          return self.loadState().then(function () { return r; });
        }).catch(function (e) { self.edErr = e.message; self.err = self.ed || self.edDev ? '' : e.message; throw e; })
          .finally(function () { self.busy = false; });
      },
      chUrl: function (c, tail) { return '/staff/dcmon/' + encodeURIComponent(this.dev.id) + '/channel/' + c.addr + (tail || ''); },
      toggle: function (c) {
        var self = this;
        if (!this.canCtl) return;
        c.enabled = !c.enabled; // đổi ngay trên giao diện; lỗi thì loadState trả lại
        this.post(this.chUrl(c), { enabled: c.enabled }).catch(function () { self.loadState(); });
      },
      openChannel: function (c) {
        if (!this.canCtl) return;
        this.edErr = ''; this.calRef = '';
        this.ed = { addr: c.addr, hex: c.hex, present: c.present, name: c.name, label: c.label, enabled: c.enabled,
          alarm_min: c.alarm_min == null ? '' : String(c.alarm_min), alarm_max: c.alarm_max == null ? '' : String(c.alarm_max),
          gain: String(c.gain), offset: String(c.offset), color: this.rawColor(c) };
      },
      saveChannel: function () {
        var self = this, e = this.ed;
        var body = { name: e.name, enabled: e.enabled }; // nhân viên: chỉ tên + bật / tắt
        if (this.cfg.isManager) {
          body.alarm_min = numOrNull(e.alarm_min); body.alarm_max = numOrNull(e.alarm_max); body.color = e.color;
          body.gain = numOrNull(e.gain); body.offset = numOrNull(e.offset) || 0;
        }
        this.post(this.chUrl(e), body).then(function (r) {
          self.ed = null;
          if (r && r.queued) self.err = 'Đã lưu. Thiết bị đang offline — sẽ nhận cấu hình khi kết nối lại.';
        }).catch(function () {});
      },
      calibrate: function () {
        var self = this;
        this.post(this.chUrl(this.ed, '/calibrate'), { ref: numOrNull(this.calRef) }).then(function (r) {
          self.ed.gain = String(r.gain); self.calRef = '';
          self.edErr = 'Đã đặt gain ' + r.gain + ' (web đo ' + r.measured + ' V, chuẩn ' + r.ref + ' V).';
        }).catch(function () {});
      },
      forget: function () {
        var self = this;
        uiConfirm('Xóa kênh ' + (this.ed.name || this.ed.hex) + '? Lịch sử số đo vẫn giữ.', { tone: 'danger', ok: 'Xóa' }).then(function (yes) {
          if (yes) self.post(self.chUrl(self.ed, '/forget')).then(function () { self.ed = null; }).catch(function () {});
        });
      },
      openDevice: function () {
        this.edErr = '';
        this.edDev = { id: this.dev.id, name: this.dev.name, interval: String(this.dev.interval_ms / 1000) };
      },
      saveDevice: function () {
        var self = this;
        this.post('/staff/dcmon/' + encodeURIComponent(this.dev.id) + '/device',
          { name: this.edDev.name, interval_ms: Math.round((numOrNull(this.edDev.interval) || 1) * 1000) })
          .then(function () { self.edDev = null; }).catch(function () {});
      },
      cmd: function (op) {
        var self = this, msg = op === 'reboot' ? 'Khởi động lại ESP? Mất số đo khoảng 10 giây.' : 'Quét lại các module INA226 trên bus I2C?';
        uiConfirm(msg, { ok: 'Thực hiện' }).then(function (yes) {
          if (yes) self.post('/staff/dcmon/' + encodeURIComponent(self.dev.id) + '/cmd/' + op).then(function () { self.edErr = 'ESP đã nhận lệnh.'; }).catch(function () {});
        });
      },
      showToken: function () {
        var self = this;
        api('/staff/dcmon-token.json').then(function (r) { self.token = r.token; }).catch(function (e) { self.err = e.message; });
      },
      rotateToken: function () {
        var self = this;
        uiConfirm('Đổi token? ESP đang chạy sẽ bị ngắt cho tới khi nạp token mới.', { tone: 'danger', ok: 'Đổi token' }).then(function (yes) {
          if (yes) self.post('/staff/dcmon-token/rotate').then(function (r) { self.token = r.token; }).catch(function () {});
        });
      },
    };
  };
})();

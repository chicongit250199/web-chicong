// Trang Đào tạo - HTKT → tab Cầu phân áp: nhập 3 trong 4 giá trị (Vin, R1, R2, Vout), bấm ô còn thiếu để tính; gợi ý trở chuẩn E24/E96, đọc mã điện trở dán
(function () {
  // "4k7" → 4700, "10k" → 10000, "1M" → 1e6, "0R1" → 0.1, "2.2k" → 2200, "470" → 470
  function parseR(s) {
    s = String(s == null ? '' : s).trim().replace(/,/g, '.').replace(/\s|Ω|ohm/gi, '');
    if (!s) return NaN;
    var m = s.match(/^(\d*)([rkmg])(\d*)$/i);
    if (m && (m[1] || m[3])) return parseFloat((m[1] || '0') + '.' + (m[3] || '0')) * mult(m[2]);
    m = s.match(/^(\d*\.?\d+)([rkmg])?$/i);
    if (m) return parseFloat(m[1]) * (m[2] ? mult(m[2]) : 1);
    return NaN;
  }
  function mult(c) { return { r: 1, k: 1e3, m: 1e6, g: 1e9 }[c.toLowerCase()]; }
  function num(s) { return parseFloat(String(s == null ? '' : s).replace(',', '.')); }

  function fmtR(r) {
    if (!isFinite(r)) return '—';
    var u = r >= 1e6 ? ['M', 1e6] : r >= 1e3 ? ['k', 1e3] : ['', 1];
    return trim(r / u[1], 3) + (u[0] ? u[0] : '') + 'Ω';
  }
  function fmtV(v) { return isFinite(v) ? trim(v, 4) + ' V' : '—'; }
  function fmtI(a) {
    if (!isFinite(a)) return '—';
    if (Math.abs(a) >= 1) return trim(a, 3) + ' A';
    if (Math.abs(a) >= 1e-3) return trim(a * 1e3, 3) + ' mA';
    return trim(a * 1e6, 3) + ' µA';
  }
  function trim(x, sig) { return String(Number(x.toPrecision(sig))).replace('.', ','); }

  var E24 = [10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56, 62, 68, 75, 82, 91];
  var E96 = [100, 102, 105, 107, 110, 113, 115, 118, 121, 124, 127, 130, 133, 137, 140, 143, 147, 150, 154, 158, 162, 165, 169, 174,
    178, 182, 187, 191, 196, 200, 205, 210, 215, 221, 226, 232, 237, 243, 249, 255, 261, 267, 274, 280, 287, 294, 301, 309, 316, 324,
    332, 340, 348, 357, 365, 374, 383, 392, 402, 412, 422, 432, 442, 453, 464, 475, 487, 499, 511, 523, 536, 549, 562, 576, 590, 604,
    619, 634, 649, 665, 681, 698, 715, 732, 750, 768, 787, 806, 825, 845, 866, 887, 909, 931, 953, 976];
  // giá trị chuẩn gần nhất trong dãy (series nhân 10^n)
  function nearest(r, series) {
    if (!(r > 0)) return NaN;
    var base = series[0] >= 100 ? 100 : 10;
    var dec = Math.pow(10, Math.floor(Math.log10(r)) - (base === 100 ? 2 : 1));
    var best = NaN;
    [dec / 10, dec, dec * 10].forEach(function (d) {
      series.forEach(function (s) { var x = s * d; if (isNaN(best) || Math.abs(x - r) < Math.abs(best - r)) best = x; });
    });
    return Number(best.toPrecision(3));
  }

  // Mã điện trở dán: 103 → 10k, 4702 → 47k, 4R7 → 4,7Ω, R010 → 0,01Ω, EIA-96: 01C → 10k
  var EIA_M = { Z: 0.001, Y: 0.01, R: 0.01, X: 0.1, S: 0.1, A: 1, B: 10, H: 10, C: 100, D: 1e3, E: 1e4, F: 1e5 };
  function smd(code) {
    var c = String(code || '').trim().toUpperCase();
    if (!c) return null;
    var m;
    if ((m = c.match(/^(\d{2})([ZYRXSABHCDEF])$/))) {
      var i = parseInt(m[1], 10);
      if (i >= 1 && i <= 96) return { r: E96[i - 1] * EIA_M[m[2]], how: 'EIA-96: ' + m[1] + ' = ' + E96[i - 1] + ', ' + m[2] + ' = ×' + EIA_M[m[2]] };
    }
    if (/^\d*R\d*$/.test(c) && c.length > 1) return { r: parseFloat(c.replace('R', '.').replace(/^\./, '0.')), how: 'R là dấu phẩy' };
    if (/^\d{3,4}$/.test(c)) {
      var sig = c.slice(0, -1), p = parseInt(c.slice(-1), 10);
      return { r: parseInt(sig, 10) * Math.pow(10, p), how: sig + ' × 10^' + p + (c.length === 4 ? ' (1%)' : ' (5%)') };
    }
    return { r: NaN, how: 'Không đọc được mã' };
  }

  // Một cầu duy nhất: Vin —R1— Vout —R2— GND. Nhập 3 ô bất kỳ, bấm ô còn trống (hoặc nút =) → tự tính ô đó.
  // Mạch hồi tiếp IC nguồn cũng là cầu này: Vin = Vout của IC, Vout = Vref (chân FB).
  var FIELDS = ['vin', 'r1', 'r2', 'vout'];
  function val(k, s) { return k === 'r1' || k === 'r2' ? parseR(s) : num(s); }
  // giá trị chính xác (6 chữ số có nghĩa), viết lại được vào ô: 19.4118k, 3.33333
  function exactR(r) { var u = r >= 1e6 ? ['M', 1e6] : r >= 1e3 ? ['k', 1e3] : ['', 1]; return String(Number((r / u[1]).toPrecision(6))) + u[0]; }
  function exactV(v) { return String(Number(v.toPrecision(6))); }

  window.divCalc = function () {
    return {
      vin: '', r1: '', r2: '', vout: '', code: '', last: '', err: '',
      label: { vin: 'Vin', r1: 'R1', r2: 'R2', vout: 'Vout' },
      fmtR: fmtR, fmtV: fmtV,
      empty: function (k) { return !String(this[k]).trim(); },
      // bấm vào ô: ô đang trống và 3 ô kia đã có → tính luôn
      tap: function (k) { if (this.empty(k) && FIELDS.filter(function (f) { return f !== k; }).every(function (f) { return !this.empty(f); }, this)) this.solve(k); },
      solve: function (k) {
        var x = {}, self = this; this.err = '';
        var miss = FIELDS.filter(function (f) { return f !== k && (self.empty(f) || !(val(f, self[f]) >= 0)); });
        if (miss.length) { this.err = 'Nhập ' + miss.map(function (f) { return self.label[f]; }).join(', ') + ' để tính ' + this.label[k]; return; }
        FIELDS.forEach(function (f) { x[f] = val(f, self[f]); });
        var r;
        if (k === 'vout') r = x.vin * x.r2 / (x.r1 + x.r2);
        else if (k === 'vin') r = x.vout * (x.r1 + x.r2) / x.r2;
        else if (k === 'r1') r = x.r2 * (x.vin - x.vout) / x.vout;
        else r = x.r1 * x.vout / (x.vin - x.vout);
        if ((k === 'r1' || k === 'r2') && !(x.vout < x.vin)) { this.err = 'Vout phải nhỏ hơn Vin'; return; }
        if (!isFinite(r) || r <= 0) { this.err = 'Giá trị không hợp lệ (kiểm tra R2 > 0, Vout > 0)'; return; }
        this[k] = k === 'r1' || k === 'r2' ? exactR(r) : exactV(r);
        this.last = k;
      },
      clear: function (k) { if (k) this[k] = ''; else { var s = this; FIELDS.forEach(function (f) { s[f] = ''; }); } this.last = ''; this.err = ''; },
      // kết quả đầy đủ khi đủ cả 4 ô (hoặc đủ để suy ra)
      get info() {
        var vin = num(this.vin), R1 = parseR(this.r1), R2 = parseR(this.r2), vout = num(this.vout);
        if (!(vin > 0 && R1 >= 0 && R2 > 0)) return null;
        var rows = [['Tỉ lệ Vout/Vin', trim(R2 / (R1 + R2), 5)], ['Dòng qua cầu', fmtI(vin / (R1 + R2))],
          ['Công suất R1 / R2', fmtP(Math.pow(vin * R1 / (R1 + R2), 2) / (R1 || 1)) + ' / ' + fmtP(Math.pow(vin * R2 / (R1 + R2), 2) / R2)]];
        if (this.last === 'r1') rows = rows.concat(std(R1, function (x) { return 'Vout = ' + fmtV(vin * R2 / (x + R2)); }));
        if (this.last === 'r2') rows = rows.concat(std(R2, function (x) { return 'Vout = ' + fmtV(vin * x / (R1 + x)); }));
        if (vout > 0 && this.last !== 'vout') {
          var calc = vin * R2 / (R1 + R2);
          if (Math.abs(calc - vout) / vout > 1e-4) rows.push(['Lệch', 'Vin, R1, R2 này cho Vout = ' + fmtV(calc)]);
        }
        return rows;
      },
      get result() { if (!this.last) return ''; var v = String(this[this.last]).replace('.', ','); return this.last[0] === 'r' ? v + 'Ω' : v + ' V'; },
      get smd() { var s = smd(this.code); return s && { val: fmtR(s.r), how: s.how }; },
    };
  };
  function std(r, show) {
    var a = nearest(r, E24), b = nearest(r, E96);
    return [['Trở chuẩn E24 (5%)', fmtR(a) + ' → ' + show(a)], ['Trở chuẩn E96 (1%)', fmtR(b) + ' → ' + show(b)]];
  }
  function fmtP(w) { return w >= 1 ? trim(w, 3) + ' W' : trim(w * 1e3, 3) + ' mW'; }
})();

// Tab Tra cứu: chép đường dẫn mạng \\192.168.1.199\Data\… (web chạy http trong LAN → navigator.clipboard có thể không có, dùng cách cũ)
window.copyText = function (t) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t);
  return new Promise(function (resolve, reject) {
    var ta = document.createElement('textarea');
    ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* bỏ qua */ }
    document.body.removeChild(ta);
    ok ? resolve() : reject(new Error('copy'));
  });
};

// Tra cứu → kết quả trong các kênh Telegram (gọi /staff/training/tele sau khi trang hiện, không làm chậm trang)
window.teleLookup = function () {
  return {
    loading: true, channels: [],
    init: function () {
      var self = this, q = this.$el.dataset.q;
      fetch('/staff/training/tele?q=' + encodeURIComponent(q), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(function (r) { return r.json(); })
        .then(function (d) { self.channels = d.channels || []; })
        .catch(function (e) { self.channels = [{ ch: '_', name: 'Telegram', link: '#', items: [], error: 'Không tìm được: ' + e.message }]; })
        .finally(function () { self.loading = false; });
    },
    total: function () { return this.channels.reduce(function (n, c) { return n + c.items.length; }, 0); },
    day: function (iso) {
      if (!iso) return '';
      var d = new Date(iso); if (isNaN(d)) return '';
      return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + '/' + d.getFullYear();
    },
  };
};

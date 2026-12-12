// Trang Kho hóa đơn VAT → tab Tính giá: nhập giá bán gồm VAT, tự tính đơn giá trước thuế, xuất Excel cho BKAV
window.vatCalcPage = function () {
  var KEY = 'vatCalcDraft';
  var suggest = window.suggester();
  var blank = function () { return { name: '', unit: 'Cái', qty: 1, price: '', cost: 0, remaining: null }; };
  return {
    rate: 8, target: '', rows: [blank()],
    stock: [], stockQ: '', stockLoaded: false,
    active: -1, results: [], hi: -1, timer: null,

    init: function () {
      try {
        var d = JSON.parse(localStorage.getItem(KEY) || 'null');
        if (d && d.rows && d.rows.length) { this.rate = d.rate; this.target = d.target || ''; this.rows = d.rows; }
      } catch (e) {}
      var self = this;
      ['rate', 'target', 'rows'].forEach(function (k) { self.$watch(k, function () { self.save(); }, { deep: true }); });
      window.api('/manager/vat/calc/search?all=1').then(function (d) { self.stock = d.items; self.stockLoaded = true; }, function () { self.stockLoaded = true; });
    },
    save: function () {
      try { localStorage.setItem(KEY, JSON.stringify({ rate: this.rate, target: this.target, rows: this.rows })); } catch (e) {}
    },

    get res() {
      return window.vatCalc.calc(this.rows.map(function (r) { return { name: r.name, unit: r.unit, qty: r.qty, price: Number(r.price || 0), cost: r.cost }; }),
        { rate: Number(this.rate), target: Number(this.target || 0) });
    },
    // Tổng cột "Giá bán gồm VAT": cộng giá đã nhập × SL của các dòng có tên
    get sumGross() {
      return this.rows.reduce(function (s, r) {
        return String(r.name || '').trim() && Number(r.qty) > 0 ? s + Math.round(Number(r.price || 0) * Number(r.qty)) : s;
      }, 0);
    },
    // Dòng kết quả tương ứng với dòng nhập (bỏ qua dòng trống)
    lineOf: function (i) {
      var k = -1;
      for (var j = 0; j <= i; j++) { var r = this.rows[j]; if (String(r.name || '').trim() && Number(r.qty) > 0) k++; }
      var r0 = this.rows[i];
      return String(r0.name || '').trim() && Number(r0.qty) > 0 ? this.res.lines[k] : null;
    },
    get payload() {
      return JSON.stringify({ rate: Number(this.rate), target: Number(this.target || 0),
        rows: this.rows.map(function (r) { return { name: r.name, unit: r.unit, qty: Number(r.qty) || 0, price: Number(r.price || 0), cost: r.cost || 0 }; }) });
    },

    money: function (n) { return n === '' || n == null ? '' : formatVnd(n); },
    num: function (n) { return n == null ? '' : new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 }).format(n); },
    onMoney: function (e, obj, key) { obj[key] = e.target.value.replace(/\D/g, ''); e.target.value = this.money(obj[key]); },

    addRow: function () { this.rows.push(blank()); },
    removeRow: function (i) { this.rows.splice(i, 1); if (!this.rows.length) this.rows.push(blank()); },
    clearAll: function () {
      if (!confirm('Xóa hết mặt hàng?')) return;
      this.rows = [blank()]; this.target = '';
    },
    // Nếu khách trả đúng giá từng món: điền tổng mục tiêu bằng tổng hiện có để chia lại
    useSum: function () { this.target = String(this.res.target || ''); },

    // Danh sách tồn kho VAT (lọc không dấu) — bấm để thêm vào hóa đơn
    get stockShown() {
      var q = this.vn(this.stockQ), self = this;
      return q ? this.stock.filter(function (it) { return self.vn(it.name).indexOf(q) >= 0; }) : this.stock;
    },
    vn: function (s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().trim(); },
    inRows: function (it) { return this.rows.some(function (r) { return r.name === it.name; }); },
    addStock: function (it) {
      var r = this.rows.find(function (x) { return x.name === it.name; });
      if (r) { r.qty = Number(r.qty || 0) + 1; return; }
      var last = this.rows[this.rows.length - 1];
      if (last && String(last.name || '').trim()) { this.rows.push(blank()); last = this.rows[this.rows.length - 1]; }
      this.pick(this.rows.length - 1, it);
    },

    // Gợi ý mặt hàng theo chữ đang gõ: lọc ngay trên danh sách tồn kho VAT (không dấu, đủ mọi từ, thứ tự tùy ý)
    el: null, pos: { left: 0, top: 0, width: 0 },
    search: function (i, el) {
      this.active = i; this.hi = -1;
      if (el) this.el = el;
      this.place();
      var words = this.vn(this.rows[i].name).split(/\s+/).filter(Boolean), self = this;
      if (this.stockLoaded) {
        this.results = this.stock.filter(function (it) {
          var n = self.vn(it.name);
          return words.every(function (w) { return n.indexOf(w) >= 0; });
        }).slice(0, 12);
        return;
      }
      clearTimeout(this.timer); // danh sách chưa tải xong: hỏi máy chủ
      this.timer = setTimeout(function () {
        suggest('/manager/vat/calc/search?q=' + encodeURIComponent(self.rows[i].name || ''), function (err, d) {
          if (!err && self.active === i) self.results = d.items;
        });
      }, 150);
    },
    // Danh sách gợi ý nổi (position: fixed) ngay dưới ô đang gõ, không bị khung bảng cắt
    place: function () {
      if (this.active < 0 || !this.el) return;
      var r = this.el.getBoundingClientRect();
      this.pos = { left: r.left, top: r.bottom + 4, width: Math.max(r.width, 280) };
    },
    pick: function (i, it) {
      var r = this.rows[i];
      r.name = it.name; r.unit = it.unit || r.unit; r.cost = it.cost || 0; r.remaining = it.remaining;
      this.active = -1; this.results = []; this.el = null;
    },
    key: function (e, i) {
      if (this.active !== i || !this.results.length) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); this.hi = Math.min(this.hi + 1, this.results.length - 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); this.hi = Math.max(this.hi - 1, 0); }
      else if (e.key === 'Enter' && this.hi >= 0) { e.preventDefault(); this.pick(i, this.results[this.hi]); }
      else if (e.key === 'Escape') { this.active = -1; }
    },
    blur: function () { var self = this; setTimeout(function () { self.active = -1; }, 200); },
  };
};

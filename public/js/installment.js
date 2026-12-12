// Trang Tính trả góp: góp mỗi tháng = số tiền góp × hệ số + phí thu hộ
window.installmentCalc = function (cfg) {
  return {
    fee: Number(cfg.fee) || 0, terms: cfg.terms || [], price: '', down: '', copied: false,
    money: function (n) { return n === '' || n == null ? '' : formatVnd(n); },
    onMoney: function (e, key) { this[key] = e.target.value.replace(/\D/g, ''); e.target.value = this.money(this[key]); },
    get loan() { return Number(this.price || 0) - Number(this.down || 0); },
    get downPct() { var p = Number(this.price); return p ? Math.round(Number(this.down || 0) / p * 100) : -1; },
    setPct: function (p) { this.down = String(Math.round(Number(this.price || 0) * p / 100 / 1000) * 1000); },
    get rows() {
      var loan = this.loan, fee = this.fee, down = Number(this.down || 0);
      return this.terms.map(function (t) {
        var base = Math.round(loan * t.factor), monthly = base + fee, totalPaid = monthly * t.months;
        return { months: t.months, factor: t.factor, base: base, monthly: monthly, totalPaid: totalPaid, grand: down + totalPaid,
          extra: totalPaid - loan, pct: loan > 0 ? Math.round((totalPaid - loan) / loan * 1000) / 10 : 0 };
      });
    },
    copy: function () {
      var self = this;
      var lines = ['Trả góp qua HD SAISON — thủ tục chỉ cần CCCD', 'Giá sản phẩm: ' + this.money(this.price) + 'đ', 'Trả trước: ' + this.money(this.down || 0) + 'đ', 'Số tiền góp: ' + this.money(this.loan) + 'đ'];
      this.rows.forEach(function (t) { lines.push('- ' + t.months + ' tháng: góp ' + self.money(t.monthly) + 'đ/tháng (tổng ' + self.money(t.grand) + 'đ)'); });
      var text = lines.join('\n');
      var done = function () { self.copied = true; setTimeout(function () { self.copied = false; }, 2000); };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done);
      else { var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); }
    },
  };
};

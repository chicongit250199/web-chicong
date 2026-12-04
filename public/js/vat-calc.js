// Tính giá hóa đơn VAT từ giá bán đã gồm thuế — dùng chung cho trình duyệt (window.vatCalc) và máy chủ (require)
// Ví dụ: chuột bán 100.000đ gồm VAT 8% → đơn giá trước thuế 92.593đ, thuế 7.407đ.
// Đảm bảo: tổng thanh toán của hóa đơn (tiền hàng + thuế) = đúng số tiền khách trả.
(function (root) {
  'use strict';

  var round = Math.round;
  var sum = function (a, f) { return a.reduce(function (s, x) { return s + f(x); }, 0); };

  // Chia số nguyên `total` theo tỷ trọng `weights`, phần dư đồng lẻ chia cho dòng có phần thập phân lớn nhất
  function split(total, weights) {
    var W = sum(weights, function (w) { return w; });
    if (!W) weights = weights.map(function () { return 1; }), W = weights.length;
    var raw = weights.map(function (w) { return total * w / W; });
    var out = raw.map(Math.floor);
    var rest = total - sum(out, function (x) { return x; });
    raw.map(function (x, i) { return [x - Math.floor(x), i]; }).sort(function (a, b) { return b[0] - a[0]; })
      .slice(0, rest).forEach(function (p) { out[p[1]]++; });
    return out;
  }

  // rows: [{ name, unit, qty, price (đơn giá gồm VAT), cost (đơn giá nhập trước VAT, tùy chọn) }]
  // opts: { rate: 8, target: tổng tiền mong muốn (0 = cộng theo giá từng dòng) }
  function calc(rows, opts) {
    opts = opts || {};
    var rate = Number(opts.rate) || 0, r = rate / 100;
    var lines = rows.filter(function (x) { return x && String(x.name || '').trim() && Number(x.qty) > 0; }).map(function (x) {
      var qty = Number(x.qty);
      return { name: String(x.name).trim(), unit: String(x.unit || '').trim(), qty: qty, cost: Number(x.cost) || 0, gross: round(Number(x.price || 0) * qty) };
    });
    var res = { rate: rate, lines: lines, target: 0, amount: 0, tax: 0, total: 0, diff: 0, notes: [] };
    if (!lines.length) return res;

    var target = round(Number(opts.target) || 0);
    if (target > 0) {
      // Chia tổng tiền mục tiêu theo tỷ trọng giá đã nhập (dòng chưa nhập giá: theo giá nhập × SL cộng VAT; không có gì thì chia đều)
      var w = lines.map(function (l) { return l.gross || l.cost * l.qty * (1 + r); });
      split(target, w).forEach(function (g, i) { lines[i].gross = g; });
    } else target = sum(lines, function (l) { return l.gross; });
    res.target = target;

    // Đơn giá trước thuế làm tròn tới đồng, thành tiền = đơn giá × SL
    lines.forEach(function (l) { l.price = round(l.gross / l.qty / (1 + r)); l.amount = round(l.price * l.qty); });
    var total = function () { var a = sum(lines, function (l) { return l.amount; }); return a + round(a * r); };

    // Lệch vài đồng do làm tròn → chỉnh đơn giá 1 dòng số lượng 1 (dòng lớn nhất) cho khớp đúng
    if (total() !== target) {
      var one = lines.filter(function (l) { return l.qty === 1; }).sort(function (a, b) { return b.amount - a.amount; })[0];
      if (one) {
        var base = one.amount, best = null;
        for (var d = -20; d <= 20; d++) {
          one.amount = base + d;
          var diff = Math.abs(target - total());
          if (!best || diff < best[0] || (diff === best[0] && Math.abs(d) < Math.abs(best[1]))) best = [diff, d];
        }
        one.amount = base + best[1]; one.price = one.amount;
      }
    }
    // Không có dòng SL 1 (hoặc vẫn lệch) → dòng lớn nhất dùng đơn giá lẻ thập phân
    if (total() !== target) {
      var big = lines.slice().sort(function (a, b) { return b.amount - a.amount; })[0];
      var base2 = big.amount, best2 = null;
      for (var k = -20; k <= 20; k++) {
        big.amount = base2 + k;
        var df = Math.abs(target - total());
        if (!best2 || df < best2[0] || (df === best2[0] && Math.abs(k) < Math.abs(best2[1]))) best2 = [df, k];
      }
      big.amount = base2 + best2[1];
      big.price = Math.round(big.amount / big.qty * 10000) / 10000;
      if (big.price !== round(big.price)) res.notes.push('Dòng "' + big.name + '" dùng đơn giá lẻ thập phân để tổng hóa đơn khớp đúng.');
    }

    res.amount = sum(lines, function (l) { return l.amount; });
    res.tax = round(res.amount * r);
    res.total = res.amount + res.tax;
    res.diff = target - res.total;
    // Thuế từng dòng, dồn đồng lẻ vào dòng lớn nhất để cộng lại đúng thuế cả hóa đơn
    lines.forEach(function (l) { l.tax = round(l.amount * r); l.total = l.amount + l.tax; l.profit = l.cost ? l.amount - round(l.cost * l.qty) : null; });
    var lag = lines.slice().sort(function (a, b) { return b.amount - a.amount; })[0];
    lag.tax += res.tax - sum(lines, function (l) { return l.tax; }); lag.total = lag.amount + lag.tax;
    if (res.diff) res.notes.push('Thuế ' + rate + '% làm tròn nên không ra đúng ' + target.toLocaleString('vi-VN') + 'đ (lệch ' + res.diff + 'đ). Đổi tổng thêm/bớt 1đ để khớp.');
    return res;
  }

  var api = { calc: calc, split: split };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.vatCalc = api;
})(this);

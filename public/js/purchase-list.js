// In tài liệu → Bảng kê mua hàng (Mẫu 02/TNDN): thêm / sửa / xóa dòng, in ra máy in cửa hàng
window.purchaseList = function (ym, date) {
  var rows = JSON.parse(document.getElementById('pl-rows').textContent);
  var blank = function () {
    var today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    return { id: null, buy_date: today.slice(0, 7) === ym ? today : ym + '-01', seller_name: '', seller_addr: '', seller_id_no: '', seller_phone: '',
      item_name: '', quantity: '1', unit_price: '', total: '', note: '', contract_uid: null };
  };
  return {
    ym: ym, date: date, rows: rows, form: null, busy: false, err: '', msg: '', ok: true,
    money: function (n) { n = Number(n) || 0; return n ? n.toLocaleString('vi-VN') : ''; },
    setMoney: function (k, e) { this.form[k] = e.target.value.replace(/\D/g, ''); e.target.value = this.money(this.form[k]); },
    get autoTotal() {
      if (!this.form) return 0;
      var q = parseFloat(String(this.form.quantity || '').replace(',', '.'));
      return q && this.form.unit_price ? Math.round(q * Number(this.form.unit_price)) : 0;
    },
    startAdd: function () { this.err = ''; this.form = blank(); },
    startEdit: function (id) {
      var r = this.rows.find(function (x) { return x.id === id; });
      if (!r) return;
      this.err = '';
      this.form = Object.assign(blank(), r, { unit_price: r.unit_price == null ? '' : String(r.unit_price), total: r.total == null ? '' : String(r.total) });
    },
    save: async function () {
      this.busy = true; this.err = '';
      var f = this.form;
      // Ô tổng để trống → tính = số lượng × đơn giá
      var body = Object.assign({}, f);
      if (!f.total && this.autoTotal) body.total = this.autoTotal;
      try {
        await window.api(f.id ? '/staff/print/purchase-list/row/' + f.id : '/staff/print/purchase-list', { method: 'POST', body: body });
        location.href = '/staff/print/purchase-list?m=' + body.buy_date.slice(0, 7);
      } catch (e) { this.err = e.message; this.busy = false; }
    },
    remove: async function (id) {
      if (!(await window.uiConfirm('Xóa dòng này khỏi bảng kê?'))) return;
      try { await window.api('/staff/print/purchase-list/row/' + id + '/delete', { method: 'POST' }); location.reload(); }
      catch (e) { this.ok = false; this.msg = e.message; }
    },
    sendPrint: async function () {
      this.busy = true; this.msg = '';
      try {
        var r = await window.api('/staff/print/purchase-list/print', { method: 'POST', body: { m: this.ym, d: this.date } });
        this.ok = true; this.msg = '✓ Đã gửi bảng kê ra máy in ' + r.printer + '.';
      } catch (e) { this.ok = false; this.msg = '✗ ' + e.message; }
      finally { this.busy = false; }
    },
  };
};

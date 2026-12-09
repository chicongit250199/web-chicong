// In tài liệu → Bảng kê mua hàng (Mẫu 02/TNDN): trái nhập / danh sách, phải xem trước (iframe trang in), in ra máy in cửa hàng
window.purchaseList = function (ym, date) {
  var rows = JSON.parse(document.getElementById('pl-rows').textContent);
  var blank = function () {
    var today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    return { id: null, buy_date: today.slice(0, 7) === ym ? today : ym + '-01', seller_name: '', seller_addr: '', seller_id_no: '', seller_phone: '',
      item_name: '', quantity: '1', unit_price: '', total: '', note: '', contract_uid: null };
  };
  return {
    ym: ym, date: date, rows: rows, form: blank(), busy: false, err: '', msg: '', ok: true, zoom: 1,
    init: function () {
      // Thu nhỏ trang A4 ngang (1123px) vừa khung xem trước
      var self = this, frame = this.$refs.frame;
      var fit = function () { self.zoom = Math.min(1, Math.max(0.25, (frame.clientWidth - 24) / 1123)).toFixed(3); };
      if (window.ResizeObserver) new ResizeObserver(fit).observe(frame);
      fit();
    },
    docUrl: function (pdf) { return '/staff/print/purchase-list/doc?m=' + this.ym + (this.date ? '&d=' + this.date : '') + (pdf ? '&pdf=1' : ''); },
    // iframe cao bằng nội dung (ít nhất 1 trang A4 ngang)
    fitHeight: function () {
      try {
        var d = this.$refs.doc.contentDocument;
        this.$refs.doc.style.height = Math.max(794, d.documentElement.scrollHeight + 16) + 'px';
      } catch (e) {}
    },
    money: function (n) { n = Number(n) || 0; return n ? n.toLocaleString('vi-VN') : ''; },
    setMoney: function (k, e) { this.form[k] = e.target.value.replace(/\D/g, ''); e.target.value = this.money(this.form[k]); },
    get autoTotal() {
      var q = parseFloat(String(this.form.quantity || '').replace(',', '.'));
      return q && this.form.unit_price ? Math.round(q * Number(this.form.unit_price)) : 0;
    },
    reset: function () { this.err = ''; this.form = blank(); },
    startEdit: function (id) {
      var r = this.rows.find(function (x) { return x.id === id; });
      if (!r) return;
      this.err = '';
      this.form = Object.assign(blank(), r, { unit_price: r.unit_price == null ? '' : String(r.unit_price), total: r.total == null ? '' : String(r.total) });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    save: async function () {
      this.busy = true; this.err = '';
      var f = this.form, body = Object.assign({}, f);
      if (!f.total && this.autoTotal) body.total = this.autoTotal; // ô tổng để trống → số lượng × đơn giá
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

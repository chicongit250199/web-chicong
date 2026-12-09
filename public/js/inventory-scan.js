// Trang Nhập kho → "Đọc ảnh hóa đơn": gửi ảnh cho AI đọc, hiện bảng để kiểm lại, lưu cả lô
window.invScan = function () {
  var csrf = function () { return document.querySelector('meta[name="csrf-token"]').content; };
  var money = function (n) { return n == null || n === '' ? '' : window.formatVnd(n); };
  return {
    files: [], busy: false, saving: false, error: '', result: null,
    supplier: '', importDate: '', condition: 'New', rows: [],

    pick: function (e) {
      this.files = Array.prototype.slice.call(e.target.files || [], 0, 6);
      this.error = '';
    },
    get fileLabel() {
      return this.files.length ? this.files.map(function (f) { return f.name; }).join(', ') : 'Chưa chọn ảnh';
    },
    read: async function () {
      if (!this.files.length) { this.error = 'Chọn ảnh hóa đơn trước (chụp bằng điện thoại cũng được).'; return; }
      this.busy = true; this.error = '';
      var fd = new FormData();
      this.files.forEach(function (f) { fd.append('files', f); });
      try {
        var d = await window.api('/staff/inventory/scan?_csrf=' + encodeURIComponent(csrf()), { method: 'POST', body: fd });
        if (!d.items.length) { this.error = 'AI không thấy dòng hàng nào trong ảnh. Thử chụp rõ, thẳng và đủ sáng hơn.'; return; }
        this.result = d;
        this.supplier = d.supplier || '';
        this.importDate = d.import_date || '';
        this.rows = d.items.map(function (it) {
          return {
            item_code: it.item_code || '', name: it.name, quantity: it.quantity, serials: it.serials || '',
            tech_price: it.tech_price == null ? '' : String(it.tech_price), retail_price: it.retail_price == null ? '' : String(it.retail_price),
            warranty_in_months: it.warranty_in_months == null ? '' : it.warranty_in_months,
            warranty_out_months: it.warranty_out_months == null ? '' : it.warranty_out_months,
            unit_price: it.unit_price, vat_rate: it.vat_rate, known: it.known, dup: it.dup || [],
          };
        });
      } catch (e) { this.error = e.message; }
      finally { this.busy = false; }
    },

    serialCount: function (r) { return String(r.serials || '').split(/[\r\n,;]+/).filter(function (s) { return s.trim(); }).length; },
    qtyOf: function (r) { return this.serialCount(r) || Number(r.quantity) || 0; },
    get totalQty() { var self = this; return this.rows.reduce(function (s, r) { return s + self.qtyOf(r); }, 0); },
    get totalCost() { var self = this; return this.rows.reduce(function (s, r) { return s + self.qtyOf(r) * Number(r.tech_price || 0); }, 0); },
    money: money,
    setMoney: function (r, k, e) { r[k] = e.target.value.replace(/\D/g, ''); e.target.value = money(r[k]); },
    remove: function (i) { this.rows.splice(i, 1); if (!this.rows.length) this.reset(); },
    reset: function () { this.result = null; this.rows = []; this.files = []; this.error = ''; if (this.$refs.file) this.$refs.file.value = ''; },

    save: async function () {
      if (this.saving || !this.rows.length) return;
      var ok = await window.uiConfirm('Nhập ' + this.totalQty + ' món (' + this.rows.length + ' loại) vào kho?', { title: 'Lưu vào kho', ok: 'Lưu', tone: 'info' });
      if (!ok) return;
      this.saving = true; this.error = '';
      var cond = this.condition;
      try {
        var d = await window.api('/staff/inventory/batch', { method: 'POST', body: {
          supplier: this.supplier, import_date: this.importDate,
          items: this.rows.map(function (r) {
            return { item_code: r.item_code, name: r.name, quantity: r.quantity, serials: r.serials, condition: cond,
              tech_price: r.tech_price, retail_price: r.retail_price, warranty_in_months: r.warranty_in_months, warranty_out_months: r.warranty_out_months };
          }),
        } });
        location.href = d.redirect || '/staff/inventory/new';
      } catch (e) { this.error = e.message; this.saving = false; }
    },
  };
};

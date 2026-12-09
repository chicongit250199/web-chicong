// Hợp đồng - In → Biên bản bàn giao hàng hóa: chọn phiếu thanh toán - bảo hành, sửa thông tin, xem trước (iframe), in ra máy in cửa hàng
window.handover = function () {
  var init = JSON.parse(document.getElementById('ho-init').textContent);
  var BUYERS_KEY = 'handover_buyers';
  var loadBuyers = function () { try { return JSON.parse(localStorage.getItem(BUYERS_KEY) || '[]'); } catch (e) { return []; } };
  var party = function (o) { return Object.assign({ name: '', tax: '', addr: '', phone: '', rep: '', pos: '', auth: '' }, o || {}); };
  return {
    sellers: init.sellers, sellerKey: 'company', buyers: loadBuyers(),
    d: { no: '', date: init.today, place: '', order: '', ref: '', seller: party(init.sellers.company), buyer: party(), docs: '', note: '', items: [] },
    q: '', orders: [], openList: false, orderInfo: '',
    src: '', zoom: 1, copies: 2, busy: false, msg: '', ok: true, timer: null,
    init: function () {
      var self = this, frame = this.$refs.frame;
      var fit = function () { self.zoom = Math.min(1, Math.max(0.25, (frame.clientWidth - 24) / 794)).toFixed(3); };
      if (window.ResizeObserver) new ResizeObserver(fit).observe(frame);
      fit();
      if (init.order) this.apply(init.order);
      this.src = this.docUrl(true);
      this.$watch('d', function () { clearTimeout(self.timer); self.timer = setTimeout(function () { self.src = self.docUrl(true); }, 400); });
    },
    docUrl: function (pdf) { return '/staff/print/handover/doc?j=' + encodeURIComponent(JSON.stringify(this.d)) + (pdf ? '&pdf=1' : ''); },
    fitHeight: function () {
      try { this.$refs.doc.style.height = Math.max(1123, this.$refs.doc.contentDocument.documentElement.scrollHeight + 16) + 'px'; } catch (e) {}
    },
    blankItem: function () { return { name: '', unit: 'Cái', qty: '1', serial: '', cond: 'Mới 100%', note: '' }; },
    setSeller: function (k) { this.sellerKey = k; this.d.seller = party(this.sellers[k]); },
    search: async function () {
      try { var r = await window.api('/staff/print/handover/orders?q=' + encodeURIComponent(this.q.trim())); this.orders = r.orders; this.openList = true; }
      catch (e) { this.orders = []; }
    },
    pick: async function (code) {
      this.openList = false;
      try { this.apply(await window.api('/staff/print/handover/order/' + encodeURIComponent(code))); }
      catch (e) { this.ok = false; this.msg = e.message; }
    },
    // Điền từ phiếu: hàng hóa + khách (tên / SĐT / địa chỉ giao) + ngày bán
    apply: function (o) {
      this.d.order = o.code; this.d.date = o.date;
      this.d.items = o.items.map(function (i) { return Object.assign({}, i, { qty: String(i.qty) }); });
      this.orderInfo = '— ' + o.date.split('-').reverse().join('/') + (o.build ? ' · cấu hình ' + o.build : '') + ' · ' + formatVnd(o.total) + ' ₫';
      if (o.customer_name) { this.d.buyer.name = o.customer_name; this.fillBuyer(); }
      if (o.customer_phone && !this.d.buyer.phone) this.d.buyer.phone = o.customer_phone;
      if (o.address) { if (!this.d.buyer.addr) this.d.buyer.addr = o.address; this.d.place = o.address; }
      this.q = '';
    },
    fillBuyer: function () {
      var n = this.d.buyer.name.trim().toLowerCase();
      var b = this.buyers.find(function (x) { return x.name.trim().toLowerCase() === n; });
      if (b) this.d.buyer = party(b);
    },
    rememberBuyer: function () {
      var b = this.d.buyer; if (!b.name.trim()) return;
      var list = this.buyers.filter(function (x) { return x.name.trim().toLowerCase() !== b.name.trim().toLowerCase(); });
      list.unshift(Object.assign({}, b)); this.buyers = list.slice(0, 30);
      try { localStorage.setItem(BUYERS_KEY, JSON.stringify(this.buyers)); } catch (e) {}
    },
    sendPrint: async function () {
      this.busy = true; this.msg = '';
      try {
        var r = await window.api('/staff/print/handover/print', { method: 'POST', body: { data: this.d, copies: this.copies } });
        this.rememberBuyer();
        this.ok = true; this.msg = '✓ Đã gửi ' + r.copies + ' bản ra máy in ' + r.printer + '.';
      } catch (e) { this.ok = false; this.msg = '✗ ' + e.message; }
      finally { this.busy = false; }
    },
  };
};

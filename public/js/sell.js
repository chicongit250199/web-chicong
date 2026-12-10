// Form bán hàng: gợi ý hàng tồn kho, chọn serial, giỏ nhiều món, popup xác nhận
window.sellForm = function (staffName, preset, build) {
  var suggest = window.suggester(); // 1 lệnh gợi ý mỗi lúc, chỉ lấy kết quả mới nhất (app.js)
  function vn(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().trim(); }
  // Tên hàng là laptop (không tính phụ kiện laptop như RAM / sạc / balo laptop)
  function isLaptop(name) {
    var s = vn(name);
    if (/^(ram|sac|adapter|pin|balo|tui|ban phim|man hinh|o cung|ssd|hdd|de tan nhiet|chuot)\b/.test(s)) return false;
    return /^(laptop|macbook|thinkpad|thinkbook)\b/.test(s) || /\b(latitude|elitebook|probook|vostro|inspiron|insprion|ideapad|vivobook|zenbook|aspire|pavilion|zbook)\b/.test(s);
  }
  return {
    // Phụ kiện tặng kèm laptop (chuột LM106, balo): tick -> thêm dòng giá 0đ (sửa được), vẫn trừ đúng món trong kho
    gifts: [],
    loadGifts: function () {
      var self = this;
      api('/staff/api/sell/gifts').then(function (d) {
        self.gifts = d.gifts.map(function (g) { return Object.assign(g, { on: false, n: 1, price: String(g.price || 0), price0: String(g.price || 0) }); });
      }).catch(function () {});
    },
    get hasLaptop() {
      return this.cart.some(function (l) { return !l.gift && isLaptop(l.name); }) || isLaptop(this.group ? this.group.name : this.q);
    },
    get laptopCount() { return Math.max(1, this.cart.filter(function (l) { return !l.gift && isLaptop(l.name); }).length); },
    // dựng lại các dòng tặng kèm của 1 phụ kiện theo trạng thái tick / số lượng / giá
    syncGift: function (g) {
      var key = g.key;
      this.cart = this.cart.filter(function (l) { return l.gift !== key; });
      if (!g.on) return;
      var used = this.inCart;
      var free = g.units.filter(function (u) { return used.indexOf(u.id) < 0; });
      var n = Math.min(Math.max(1, Number(g.n) || 1), free.length);
      if (!n) { g.on = false; this.error = g.name + ' đã hết trong kho.'; return; }
      g.n = n;
      for (var i = 0; i < n; i++) {
        this.cart.push({ item_id: free[i].id, name: g.name + ' (tặng kèm)', serial: free[i].serial, kind: 'sale', price: String(Number(String(g.price).replace(/\D/g, '')) || 0), warranty: '0', warrantyShow: 0, gift: key });
      }
    },
    giftPrice: function (g, e) { g.price = e.target.value.replace(/\D/g, '') || '0'; e.target.value = formatVnd(g.price); this.syncGift(g); },
    staffName: staffName,
    // Mở từ trang kho (?item=ID): chọn sẵn đúng món đó
    init: function () {
      this.loadGifts();
      if (build) {
        this.buildId = build.id; this.buildCode = build.code; this.deposit = build.deposit || 0;
        this.cart = build.lines; this.discount = build.discount ? String(build.discount) : ''; this.customer_name = build.customer_name; this.customer_phone = build.customer_phone; this.delivery_address = build.delivery_address;
      }
      if (!preset) return;
      this.group = preset; this.q = preset.name; this.unitId = String(preset.selected);
      this.applyUnit();
    },
    q: '', results: [], open: false, loading: false, hi: -1, timer: null,
    group: null, unitId: '', price: '', payment: 'cash', paid: '', paid_method: 'cash',
    customer_name: '', customer_phone: '', delivery_address: '', warranty: '', kind: 'repair',
    confirm: false, sending: false, error: '', success: '', receipt: '', confirmTime: '',
    buildId: null, buildCode: '', deposit: 0, // tiền khách đã cọc cho cấu hình Build PC (trừ vào số phải thu)
    cart: [], sale_date: '', today: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10), // các món đã thêm vào đơn: { item_id, name, serial, kind, price, warranty, label }

    get paidNum() { return Number(this.paid || 0); },
    get paidDisplay() { return this.paid === '' ? '' : formatVnd(this.paid); },
    get debtAmount() { return Math.max(0, this.grand - this.deposit - this.paidNum); },
    get toCollect() { return Math.max(0, this.grand - this.deposit); },
    onPaid: function (e) { this.paid = e.target.value.replace(/\D/g, ''); e.target.value = this.paidDisplay; },
    get total() { return this.cart.reduce(function (s, l) { return s + Number(l.price || 0); }, 0); },
    // Thuế VAT — vat: '' không tính (giữ nguyên giá linh kiện) · 'in' VAT trong (cửa hàng chịu, tổng không đổi) · 'out' VAT ngoài (khách chịu, cộng thêm)
    vat: '', vatRate: 8,
    // Giảm giá / chiết khấu cả đơn (giá từng món giữ nguyên); VAT tính trên tiền sau giảm giá
    discount: '',
    get disc() { return Math.min(Number(this.discount || 0), this.total); },
    get discDisplay() { return this.discount === '' ? '' : formatVnd(this.discount); },
    onDiscount: function (e) { this.discount = e.target.value.replace(/\D/g, ''); e.target.value = this.discDisplay; },
    discPct: function (p) { this.discount = String(Math.round(this.total * p / 100 / 1000) * 1000); },
    get net() { return this.total - this.disc; },
    get vatAmount() {
      var r = Number(this.vatRate);
      return this.vat === 'out' ? Math.round(this.net * r / 100) : this.vat === 'in' ? Math.round(this.net * r / (100 + r)) : 0;
    },
    get grand() { return this.net + (this.vat === 'out' ? this.vatAmount : 0); },
    get inCart() { return this.cart.filter(function (l) { return l.item_id; }).map(function (l) { return l.item_id; }); },
    // Serial còn chọn được (bỏ món đã có trong đơn)
    get freeUnits() { var ids = this.inCart; return this.group ? this.group.units.filter(function (u) { return ids.indexOf(u.id) < 0; }) : []; },
    get draft() { return this.q.trim().length > 0; },
    get allService() { return this.cart.length > 0 && this.cart.every(function (l) { return l.kind === 'repair'; }); },

    get unit() {
      if (!this.group) return null;
      var id = Number(this.unitId);
      return this.group.units.find(function (u) { return u.id === id; }) || null;
    },
    // Không chọn từ kho mà tự gõ tên -> dịch vụ / hàng ngoài kho
    get free() { return !this.group && this.q.trim().length > 0; },
    get hasSerials() { return this.group && this.group.units.some(function (u) { return u.serial; }); },
    get priceDisplay() { return this.price === '' ? '' : formatVnd(this.price); },

    search: function () {
      var self = this;
      clearTimeout(this.timer);
      this.group = null; this.unitId = '';
      if (!this.q.trim()) { suggest.cancel(); this.results = []; this.open = false; this.loading = false; return; }
      this.timer = setTimeout(function () {
        self.loading = true;
        suggest('/staff/api/inventory/suggest?q=' + encodeURIComponent(self.q.trim()), function (e, d) {
          self.loading = false;
          if (e) { self.error = e.message; return; }
          self.results = d.items; self.open = true; self.hi = d.items.length ? 0 : -1;
        });
      }, 200);
    },
    move: function (d) { if (this.results.length) this.hi = (this.hi + d + this.results.length) % this.results.length; },
    choose: function (g) {
      g = g || this.results[this.hi];
      if (!g) return;
      var term = this.q.trim().toLowerCase();
      this.group = g; this.q = g.name; this.open = false;
      // Nếu tìm đúng serial thì chọn luôn; nếu không có serial thì lấy món nhập sớm nhất
      var units = this.freeUnits;
      if (!units.length) { this.error = 'Đã thêm hết số lượng còn trong kho của món này vào đơn.'; this.group = null; return; }
      var match = units.find(function (u) { return u.serial && u.serial.toLowerCase() === term; });
      var first = match || (this.hasSerials ? null : units[0]);
      this.unitId = first ? String(first.id) : (units.length === 1 ? String(units[0].id) : '');
      this.applyUnit();
    },
    applyUnit: function () {
      var u = this.unit;
      var p = (u && u.retail_price != null) ? u.retail_price : this.group && this.group.retail_price;
      this.price = p != null ? String(p) : '';
      var w = (u && u.warranty_out_months != null) ? u.warranty_out_months : this.group && this.group.warranty_out_months;
      this.warranty = w != null ? String(w) : '';
    },
    onPrice: function (e) { this.price = e.target.value.replace(/\D/g, ''); e.target.value = this.priceDisplay; },

    // Kiểm tra món đang nhập; trả về dòng giỏ hoặc null (kèm báo lỗi)
    currentLine: function () {
      if (this.group && !this.unit) { this.error = 'Chọn số Serial của món hàng.'; return null; }
      if (!this.group && !this.q.trim()) { this.error = 'Nhập tên hàng hóa / dịch vụ.'; return null; }
      if (this.price === '') { this.error = 'Nhập giá tiền.'; return null; }
      var u = this.unit;
      var w = this.warranty !== '' ? this.warranty : (u && u.warranty_out_months != null ? String(u.warranty_out_months) : '');
      return {
        item_id: u ? u.id : null, name: this.group ? this.group.name : this.q.trim(), serial: u ? u.serial : null,
        kind: this.group ? 'sale' : this.kind, price: this.price, warranty: this.warranty, warrantyShow: w === '' ? 0 : Number(w),
      };
    },
    clearLine: function () {
      this.q = ''; this.results = []; this.group = null; this.unitId = ''; this.price = ''; this.warranty = ''; this.open = false;
    },
    addLine: function () {
      this.error = ''; this.success = '';
      var line = this.currentLine();
      if (!line) return;
      this.cart.push(line);
      this.clearLine();
      if (this.$refs.q) this.$refs.q.focus();
    },
    removeLine: function (i) { var l = this.cart.splice(i, 1)[0]; this.afterRemove(l); },
    // Dòng từ Build PC: đổi sang serial khác cùng món (không trùng dòng khác)
    unitChoices: function (l) {
      var used = this.cart.filter(function (x) { return x !== l && x.item_id; }).map(function (x) { return x.item_id; });
      return (l.choices || []).filter(function (u) { return used.indexOf(u.id) < 0; });
    },
    changeUnit: function (l, id) {
      var u = (l.choices || []).find(function (c) { return c.id === Number(id); });
      if (u) { l.item_id = u.id; l.serial = u.serial; }
    },
    // bỏ dòng tặng kèm trong giỏ -> bỏ tick tương ứng
    afterRemove: function (l) {
      if (!l || !l.gift) return;
      var g = this.gifts.find(function (x) { return x.key === l.gift; });
      if (g) { var left = this.cart.filter(function (x) { return x.gift === g.key; }).length; g.n = left || 1; g.on = left > 0; }
    },

    openConfirm: function () {
      this.error = ''; this.success = ''; this.receipt = '';
      // Đang nhập dở 1 món -> tự thêm vào đơn
      if (this.draft || this.group) { var line = this.currentLine(); if (!line) return; this.cart.push(line); this.clearLine(); }
      if (!this.cart.length) { this.error = 'Chưa có món nào trong đơn.'; return; }
      if (this.payment === 'debt' && !String(this.customer_name || '').trim() && !String(this.customer_phone || '').trim()) { this.error = 'Ghi nợ cần tên hoặc SĐT khách.'; return; }
      this.open = false;
      this.confirmTime = new Date().toLocaleString('vi-VN');
      this.confirm = true;
    },
    submit: function () {
      var self = this;
      this.sending = true;
      api('/staff/sell', { method: 'POST', body: {
        items: this.cart.map(function (l) { return { item_id: l.item_id, name: l.item_id ? '' : l.name, kind: l.kind, price: l.price, warranty_months: l.warranty, gift: l.gift ? 1 : 0 }; }),
        payment_method: this.payment, paid_amount: this.payment === 'debt' ? this.paid : '', paid_method: this.paid_method, sale_date: this.sale_date, build_id: this.buildId, discount: this.disc || '', vat_mode: this.vat || 'none', vat_rate: this.vat ? this.vatRate : 0, customer_name: this.customer_name, customer_phone: this.customer_phone, delivery_address: this.delivery_address,
      } }).then(function (d) {
        self.success = d.message; self.receipt = d.receipt || ''; self.confirm = false; self.reset(); self.loadGifts(); if (window.liveRefresh) liveRefresh.schedule();
      }).catch(function (e) { self.error = e.message; self.confirm = false; })
        .finally(function () { self.sending = false; });
    },
    reset: function () {
      this.gifts.forEach(function (g) { g.on = false; g.n = 1; g.price = g.price0 || '0'; });
      this.q = ''; this.results = []; this.group = null; this.unitId = ''; this.price = ''; this.payment = 'cash'; this.paid = ''; this.paid_method = 'cash';
      this.customer_name = ''; this.customer_phone = ''; this.delivery_address = ''; this.warranty = ''; this.kind = 'repair';
      this.cart = []; this.sale_date = ''; this.buildId = null; this.buildCode = ''; this.deposit = 0; this.vat = ''; this.vatRate = 8; this.discount = '';
    },
  };
};

// In tài liệu → Hợp đồng mua bán: form nhập bên trái, bản xem trước A4 bên phải, nháp lưu ở localStorage
(function () {
  var KEY = 'contract-draft-v1';

  // ---- Đọc số tiền thành chữ (giống services/pcParts.js vnWords) ----
  var DIG = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
  function triple(n, full) {
    var tr = Math.floor(n / 100), ch = Math.floor((n % 100) / 10), dv = n % 10, w = [];
    if (full || tr) w.push(DIG[tr], 'trăm');
    if (ch > 1) { w.push(DIG[ch], 'mươi'); if (dv === 1) w.push('mốt'); else if (dv === 4) w.push('tư'); else if (dv === 5) w.push('lăm'); else if (dv) w.push(DIG[dv]); }
    else if (ch === 1) { w.push('mười'); if (dv === 5) w.push('lăm'); else if (dv) w.push(DIG[dv]); }
    else if (dv) { if (full || tr) w.push('lẻ'); w.push(DIG[dv]); }
    return w.join(' ');
  }
  function under1e9(n, full) {
    var g = [Math.floor(n / 1e6), Math.floor(n / 1000) % 1000, n % 1000], u = ['triệu', 'nghìn', ''], out = [];
    g.forEach(function (x, i) { if (!x) return; out.push(triple(x, full) + (u[i] ? ' ' + u[i] : '')); full = true; });
    return out.join(' ');
  }
  function read(n) {
    if (n >= 1e9) { var lo = n % 1e9; return read(Math.floor(n / 1e9)) + ' tỷ' + (lo ? ' ' + under1e9(lo, true) : ''); }
    return under1e9(n, false);
  }
  function vnWords(num) {
    var n = Math.round(Math.abs(Number(num) || 0));
    if (!n) return 'Không đồng';
    var s = read(n).replace(/\s+/g, ' ').trim();
    return s.charAt(0).toUpperCase() + s.slice(1) + ' đồng';
  }

  function today() {
    var d = new Date(Date.now() + 7 * 3600 * 1000); // giờ VN
    return d.toISOString().slice(0, 10);
  }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  // Mã riêng mỗi hợp đồng: in lại cùng hợp đồng thì bảng kê mua hàng (Mẫu 02/TNDN) cập nhật, không nhân đôi dòng
  function newUid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  window.contractPage = function () {
    var D = JSON.parse(document.getElementById('contract-data').textContent);
    function blankParty() { return { name: '', dob: '', idNo: '', addr: '', cur: '', phone: '', bank: '', bankName: '' }; }
    function blankItem() { return { name: '', cfg: '', sn: '', qty: 1, price: '' }; }
    function clauseDefaults() {
      return { bases: D.bases, intro: D.intro, clauses: clone(D.clauses).map(function (c) { c.plain = !!c.plain; return c; }), warrantyNo: D.warrantyNo, warrantyYes: D.warrantyYes };
    }
    function fresh() {
      return Object.assign({ uid: newUid(), tplVer: D.tplVer, party: 'ccc', no: '', date: today(), place: 'Đà Nẵng', aBank: '', aBankName: '', b: blankParty(), items: [blankItem()],
        kinds: { laptop: false, pc: false, part: false, other: false, otherText: '' }, warranty: 'no', months: '' }, clauseDefaults());
    }
    var f = fresh();
    // Trang dựng PDF trên NUC: dữ liệu nằm sẵn trong trang, không đọc / ghi nháp
    var fixed = document.getElementById('contract-draft');
    if (fixed) f = Object.assign(f, JSON.parse(fixed.textContent));
    else try {
      var saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved && saved.clauses) {
        // Mẫu điều khoản đã đổi (tplVer mới) → bỏ điều khoản của nháp cũ, giữ thông tin Bên B / hàng hóa
        if (saved.tplVer !== D.tplVer) ['bases', 'intro', 'clauses', 'warrantyNo', 'warrantyYes', 'tplVer'].forEach(function (k) { delete saved[k]; });
        f = Object.assign(f, saved, { b: Object.assign(blankParty(), saved.b), kinds: Object.assign(f.kinds, saved.kinds) });
        if (!f.uid) f.uid = newUid();
      }
    } catch (e) { /* nháp hỏng -> bắt đầu mới */ }

    return {
      D: D, f: f, zoom: 1, copies: 2, busy: false, msg: '', ok: true,
      blankItem: blankItem,
      init: function () {
        var self = this, t = null;
        if (fixed) return;
        this.$watch('f', function () {
          clearTimeout(t);
          t = setTimeout(function () { try { localStorage.setItem(KEY, JSON.stringify(self.f)); } catch (e) {} }, 300);
        }, { deep: true });
        // Thu nhỏ trang A4 vừa khung xem trước
        var frame = this.$refs.frame;
        var fit = function () {
          var w = frame.clientWidth - 24, paper = 210 * 96 / 25.4;
          self.zoom = Math.min(1, Math.max(0.3, w / paper)).toFixed(3);
        };
        if (window.ResizeObserver) new ResizeObserver(fit).observe(frame);
        fit();
      },
      get A() { return this.D.partyA[this.f.party] || this.D.partyA.ccc; },
      get year() { return (this.f.date || today()).slice(0, 4); },
      get mm() { return this.f.date ? this.f.date.slice(5, 7) : '……'; },
      get dd() { return this.f.date ? this.f.date.slice(8, 10) : '……'; },
      lineTotal: function (it) { return (Number(it.qty) || 0) * (Number(it.price) || 0); },
      get total() { var s = 0, self = this; this.f.items.forEach(function (it) { s += self.lineTotal(it); }); return s; },
      // Bảng trong hợp đồng: các dòng đã nhập, ít nhất 3 dòng (dòng trống để viết tay)
      get tableRows() {
        var rows = this.f.items.filter(function (it) { return it.name || it.cfg || it.sn || it.price; });
        while (rows.length < 3) rows.push({ name: '', cfg: '', sn: '', qty: '', price: '' });
        return rows;
      },
      money: function (n) { n = Number(n) || 0; return n ? n.toLocaleString('vi-VN') : ''; },
      words: vnWords,
      box: function (on) { return on ? '☑' : '☐'; },
      dots: function (v, len) { return v && String(v).trim() ? v : '…'.repeat(len ? Math.round(len / 2) : 12); },
      // Mỗi dòng = 1 mục; dòng bắt đầu bằng "-" là mục con của mục ngay trên
      lines: function (text) {
        var out = [];
        String(text || '').split('\n').forEach(function (raw) {
          var l = raw.trim();
          if (!l) return;
          if (/^[-–•]\s*/.test(l)) {
            var s = l.replace(/^[-–•]\s*/, '');
            if (out.length) out[out.length - 1].subs.push(s); else out.push({ text: s, subs: [] });
          } else out.push({ text: l, subs: [] });
        });
        return out;
      },
      move: function (i, d) {
        var c = this.f.clauses, j = i + d;
        if (j < 0 || j >= c.length) return;
        c.splice(j, 0, c.splice(i, 1)[0]);
      },
      addClause: function () {
        // chèn trước điều khoản chung (cuối cùng)
        this.f.clauses.splice(Math.max(0, this.f.clauses.length - 1), 0, { title: 'TIÊU ĐỀ ĐIỀU KHOẢN', body: '', kind: '', plain: false });
      },
      removeClause: async function (i) {
        if (await uiConfirm('Xóa "ĐIỀU ' + (i + 1) + '. ' + this.f.clauses[i].title + '" khỏi hợp đồng này?')) this.f.clauses.splice(i, 1);
      },
      restoreClauses: async function () {
        if (!(await uiConfirm('Khôi phục toàn bộ điều khoản về nội dung gốc? Các chỗ đã sửa sẽ mất.', { tone: 'warning', ok: 'Khôi phục' }))) return;
        Object.assign(this.f, clauseDefaults());
      },
      // Hợp đồng mới: xóa Bên B, hàng hóa, số HĐ… nhưng giữ điều khoản đang dùng
      newContract: async function () {
        if (!(await uiConfirm('Bắt đầu hợp đồng mới? Thông tin Bên B và hàng hóa đang nhập sẽ bị xóa (giữ nguyên điều khoản).', { tone: 'warning', ok: 'Tạo mới' }))) return;
        var keep = { party: this.f.party, aBank: this.f.aBank, aBankName: this.f.aBankName, place: this.f.place,
          bases: this.f.bases, intro: this.f.intro, clauses: this.f.clauses, warrantyNo: this.f.warrantyNo, warrantyYes: this.f.warrantyYes };
        this.f = Object.assign(fresh(), keep);
      },
      // In ra máy in A4 của cửa hàng (NUC dựng PDF -> 1 lệnh in duy nhất)
      sendPrint: function () {
        var self = this; this.busy = true; this.msg = '';
        api('/staff/print/contract', { method: 'POST', body: { data: this.f, copies: this.copies } }).then(function (r) {
          self.ok = true; self.msg = '✓ Đã gửi ' + r.copies + ' bản ra máy in ' + r.printer + '.' + self.listNote(r.list);
        }).catch(function (e) { self.ok = false; self.msg = '✗ ' + e.message; }).finally(function () { self.busy = false; });
      },
      // Bảng kê mua hàng (chỉ khi Bên A là công ty): server đã tự thêm / cập nhật / gỡ dòng
      listNote: function (l) {
        if (!l) return '';
        if (l.added) return ' Đã ghi ' + l.added + ' dòng vào Bảng kê mua hàng tháng ' + l.month.slice(5) + '/' + l.month.slice(0, 4) + '.';
        if (l.removed) return ' Đã gỡ ' + l.removed + ' dòng khỏi Bảng kê mua hàng (Bên A không còn là công ty).';
        return '';
      },
      syncList: function () {
        var self = this;
        api('/staff/print/purchase-list/from-contract', { method: 'POST', body: { data: this.f } })
          .then(function (l) { var n = self.listNote(l); if (n) { self.ok = true; self.msg = n.trim(); } }).catch(function () {});
      },
      // In: chép bản xem trước (đã dựng xong) ra 1 khối riêng ngoài khung trang rồi gọi hộp thoại in
      print: function () {
        var src = document.getElementById('contract-paper');
        var root = document.getElementById('contract-print-root');
        if (!root) { root = document.createElement('div'); root.id = 'contract-print-root'; document.body.appendChild(root); }
        var copy = src.cloneNode(true);
        copy.removeAttribute('id');
        copy.querySelectorAll('template').forEach(function (t) { t.remove(); });
        [copy].concat([].slice.call(copy.querySelectorAll('*'))).forEach(function (el) {
          [].slice.call(el.attributes).forEach(function (a) { if (/^(x-|:|@)/.test(a.name)) el.removeAttribute(a.name); });
        });
        root.replaceChildren(copy);
        var b = this.f.b.name ? ' - ' + this.f.b.name : '';
        var oldTitle = document.title;
        document.title = 'Hop dong mua ban' + (this.f.no ? ' ' + this.f.no : '') + b; // tên file khi Lưu PDF
        document.documentElement.classList.add('print-contract');
        var done = function () {
          document.documentElement.classList.remove('print-contract');
          document.title = oldTitle;
          window.removeEventListener('afterprint', done);
        };
        window.addEventListener('afterprint', done);
        this.syncList();
        setTimeout(function () { window.print(); }, 50);
      },
    };
  };
})();

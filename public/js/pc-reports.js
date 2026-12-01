// Chọn báo cáo "Kiểm tra cấu hình máy" (script /shel gửi lên). mode 'intake': điền vào form Nhận máy; 'inv': điền vào popup sửa laptop trong kho
window.pcPick = function (mode) {
  return {
    open: false, items: [], loading: false, err: '', chosen: null, timer: null, busy: false,
    show: function () { this.open = true; this.load(); var self = this; clearInterval(this.timer); this.timer = setInterval(function () { if (self.open) self.load(true); else clearInterval(self.timer); }, 5000); },
    hide: function () { this.open = false; clearInterval(this.timer); },
    load: function (quiet) {
      var self = this;
      if (!quiet) self.loading = true;
      api('/staff/pc-reports.json').then(function (d) { self.items = d.items; self.err = ''; })
        .catch(function (e) { self.err = e.message; }).finally(function () { self.loading = false; });
    },
    ago: function (s) {
      var m = Math.round((Date.now() - new Date(s)) / 60000);
      return m < 1 ? 'vừa xong' : m < 60 ? m + ' phút trước' : Math.floor(m / 60) + ' giờ trước';
    },
    pick: function (r) {
      var self = this;
      var form = self.$root;
      // Gán giá trị + báo cho x-model (popup sửa hàng trong kho dùng x-model)
      var set = function (el, val) { if (el) { el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); } };
      if (mode === 'inv') {
        var sp = form.querySelector('[name=specs]'), sn = form.querySelector('[name=serial]');
        var go = function () {
          set(sp, r.summary);
          if (sn && !sn.value.trim() && r.serial) set(sn, r.serial);
          form.querySelector('[name=pc_report_id]').value = r.id;
          self.chosen = r;
          self.hide();
        };
        if (sp.value.trim() && sp.value.trim() !== r.summary) uiConfirm('Thay Cấu hình đang có bằng thông tin của máy này?', { tone: 'warning', ok: 'Thay' }).then(function (ok) { if (ok) go(); });
        else go();
        return;
      }
      var model = form.querySelector('[name=device_model]'), specs = form.querySelector('[name=specs]');
      var apply = function () {
        if (r.model) model.value = r.model;
        specs.value = r.summary;
        specs.rows = Math.min(8, r.summary.split('\n').length);
        form.querySelector('[name=pc_report_id]').value = r.id;
        self.chosen = r;
        self.hide();
      };
      var busyFields = (model.value.trim() && model.value.trim() !== r.model) || (specs.value.trim() && specs.value.trim() !== r.summary);
      if (busyFields) uiConfirm('Thay Model / Cấu hình đang nhập bằng thông tin của máy này?', { tone: 'warning', ok: 'Thay' }).then(function (ok) { if (ok) apply(); });
      else apply();
    },
    unpick: function () { this.chosen = null; this.$root.querySelector('[name=pc_report_id]').value = ''; },
  };
};

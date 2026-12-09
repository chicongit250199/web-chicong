// Soạn bài giáo trình / HDSD web (quản lý): tải ảnh / video lên rồi chèn dòng ![chú thích](/uploads/...) vào chỗ con trỏ.
// Nhận: nút chọn file, dán ảnh chụp màn hình (Ctrl/⌘+V), kéo thả file vào ô nội dung.
window.lessonEditor = function (initial) {
  var OK = /^(image\/|video\/(mp4|webm|quicktime|x-m4v)$)/;
  return {
    body: initial || '', busy: false, pct: 0, err: '', drag: false,
    pick: function (e) { this.upload(Array.from(e.target.files || [])); e.target.value = ''; },
    drop: function (e) { this.drag = false; this.upload(Array.from((e.dataTransfer && e.dataTransfer.files) || [])); },
    paste: function (e) {
      var files = Array.from((e.clipboardData && e.clipboardData.files) || []).filter(function (f) { return OK.test(f.type); });
      if (!files.length) return; // dán chữ bình thường
      e.preventDefault();
      this.upload(files);
    },
    upload: async function (files) {
      files = files.filter(function (f) { return OK.test(f.type); });
      if (!files.length || this.busy) { if (!files.length) this.err = 'Chỉ chèn được ảnh hoặc video (mp4, webm, mov).'; return; }
      this.busy = true; this.err = '';
      try {
        for (var i = 0; i < files.length; i++) {
          var d = await this.send(files[i]);
          var cap = d.name && !/^image$/i.test(d.name) ? d.name : (d.kind === 'video' ? 'Video hướng dẫn' : 'Hình minh họa');
          this.insert('![' + cap + '](' + d.url + ')');
        }
      } catch (e) { this.err = e.message; }
      this.busy = false; this.pct = 0;
    },
    // XHR để có % tiến độ (video lớn)
    send: function (file) {
      var self = this;
      return new Promise(function (resolve, reject) {
        var fd = new FormData(); fd.append('file', file, file.name || 'anh-chup.png');
        var x = new XMLHttpRequest();
        x.open('POST', '/staff/training/media');
        x.setRequestHeader('Accept', 'application/json');
        x.setRequestHeader('X-CSRF-Token', document.querySelector('meta[name="csrf-token"]').content);
        x.upload.onprogress = function (e) { if (e.lengthComputable) self.pct = Math.round(e.loaded * 100 / e.total); };
        x.onload = function () {
          var d = {}; try { d = JSON.parse(x.responseText); } catch (e) { /* trang lỗi HTML */ }
          if (x.status >= 200 && x.status < 300 && d.url) resolve(d); else reject(new Error(d.error || ('Tải lên lỗi ' + x.status)));
        };
        x.onerror = function () { reject(new Error('Mất kết nối khi tải lên')); };
        x.send(fd);
      });
    },
    // chèn thành 1 dòng riêng tại vị trí con trỏ
    insert: function (line) {
      var ta = this.$refs.ta; var pos = ta.selectionStart != null ? ta.selectionStart : this.body.length;
      var before = this.body.slice(0, pos); var after = this.body.slice(pos);
      var text = (before && !/\n\n$/.test(before) ? (/\n$/.test(before) ? '\n' : '\n\n') : '') + line + '\n\n';
      this.body = before + text + after.replace(/^\n+/, '');
      var at = before.length + text.length;
      this.$nextTick(function () { ta.focus(); ta.setSelectionRange(at, at); });
    },
  };
};

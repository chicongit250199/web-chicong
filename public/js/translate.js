// Trang Dịch: Việt ↔ Anh / Nga / Trung bằng AI. Giọng nói: ghi âm (MediaRecorder khi trình duyệt cho micro — cần https / localhost),
// không thì mở trình ghi âm của điện thoại (input file capture) -> gửi lên server, AI chép lời + dịch. Đọc to bằng speechSynthesis.
window.translator = function () {
  var HKEY = 'translate_history';
  var loadH = function () { try { return JSON.parse(localStorage.getItem(HKEY) || '[]'); } catch (e) { return []; } };
  var csrf = function () { return document.querySelector('meta[name="csrf-token"]').content; };
  var VOICE = { vi: 'vi-VN', en: 'en-US', ru: 'ru-RU', zh: 'zh-CN' };
  return {
    names: { vi: 'Tiếng Việt', en: 'Tiếng Anh', ru: 'Tiếng Nga', zh: 'Tiếng Trung' },
    flag: { en: '🇬🇧', ru: '🇷🇺', zh: '🇨🇳' },
    speak: { en: 'Speak English', ru: 'Говорите по-русски', zh: '请说中文' },
    foreign: localStorage.getItem('translate_foreign') || 'en', from: 'vi', to: 'en',
    text: '', result: null, err: '', busy: false, copied: false, history: loadH(),
    liveMic: !!(window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder),
    recording: false, recLang: '', recSec: 0, rec: null, recTimer: null, pendingLang: '',
    init: function () {
      if (['en', 'ru', 'zh'].indexOf(this.foreign) < 0) this.foreign = 'en';
      this.to = this.foreign;
      if (window.speechSynthesis) speechSynthesis.getVoices(); // nạp sẵn danh sách giọng đọc
    },
    setForeign: function (l) {
      this.foreign = l; localStorage.setItem('translate_foreign', l);
      if (this.from === 'vi') this.to = l; else { this.from = l; this.to = 'vi'; }
    },
    swap: function () {
      var f = this.from; this.from = this.to; this.to = f;
      if (this.result && this.result.translation) { this.text = this.result.translation; this.result = null; }
    },
    dir: function (lang) { this.from = lang; this.to = lang === 'vi' ? this.foreign : 'vi'; },
    done: function (r, voice) {
      this.result = Object.assign({ from: this.from, to: this.to, voice: !!voice }, r);
      // AI nhận ra văn bản vốn đã là ngôn ngữ đích -> nó dịch sang tiếng Việt
      if (r.detected && r.detected === this.to && this.to !== 'vi') { this.result.from = r.detected; this.result.to = 'vi'; }
      if (voice) this.text = r.source_text || '';
      this.history.unshift({ at: Date.now(), from: this.result.from, to: this.result.to, source: (r.source_text || this.text).slice(0, 500), translation: r.translation, pronunciation: r.pronunciation || '' });
      this.history = this.history.slice(0, 30);
      try { localStorage.setItem(HKEY, JSON.stringify(this.history)); } catch (e) {}
      if (voice && r.translation) this.say(r.translation, this.result.to); // nói xong tự đọc bản dịch
    },
    run: async function () {
      if (!this.text.trim() || this.busy) return;
      this.busy = true; this.err = ''; this.result = null;
      try { this.done(await window.api('/staff/translate', { method: 'POST', body: { text: this.text, from: this.from, to: this.to } })); }
      catch (e) { this.err = e.message; }
      finally { this.busy = false; }
    },
    // ---- Giọng nói ----
    voice: function (lang) {
      if (this.recording) return this.stopRec();
      this.dir(lang);
      if (!this.liveMic) { this.pendingLang = lang; this.$refs.audioFile.value = ''; this.$refs.audioFile.click(); return; }
      var self = this;
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        var chunks = [];
        var rec = new MediaRecorder(stream);
        rec.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
        rec.onstop = function () {
          stream.getTracks().forEach(function (t) { t.stop(); });
          clearInterval(self.recTimer); self.recording = false;
          var type = (rec.mimeType || 'audio/webm').split(';')[0];
          self.upload(new Blob(chunks, { type: type }), 'voice.' + (type.indexOf('mp4') >= 0 ? 'm4a' : type.indexOf('ogg') >= 0 ? 'ogg' : 'webm'));
        };
        self.rec = rec; self.recording = true; self.recLang = lang; self.recSec = 0;
        self.recTimer = setInterval(function () { if (++self.recSec >= 60) self.stopRec(); }, 1000);
        rec.start();
      }).catch(function (e) { self.liveMic = false; self.err = 'Không bật được micro (' + e.message + ') — dùng trình ghi âm hoặc micro bàn phím.'; });
    },
    stopRec: function () { if (this.rec && this.rec.state !== 'inactive') this.rec.stop(); },
    sendFile: function (e) {
      var f = e.target.files && e.target.files[0];
      if (f) { this.dir(this.pendingLang || this.from); this.upload(f, f.name); }
    },
    upload: async function (blob, name) {
      this.busy = true; this.err = ''; this.result = null;
      var fd = new FormData();
      fd.append('from', this.from); fd.append('to', this.to); fd.append('audio', blob, name);
      try { this.done(await window.api('/staff/translate/voice?_csrf=' + encodeURIComponent(csrf()), { method: 'POST', body: fd }), true); }
      catch (e) { this.err = e.message; }
      finally { this.busy = false; }
    },
    // ---- Đọc to / sao chép ----
    say: function (t, lang) {
      if (!window.speechSynthesis || !t) return;
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(t);
      u.lang = VOICE[lang] || lang;
      var v = speechSynthesis.getVoices().find(function (x) { return x.lang.replace('_', '-').toLowerCase().indexOf(lang) === 0; });
      if (v) u.voice = v;
      u.rate = 0.95;
      speechSynthesis.speak(u);
    },
    copy: function (t) {
      var self = this, ok = function () { self.copied = true; setTimeout(function () { self.copied = false; }, 1500); };
      if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).then(ok);
      var ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); ok(); } catch (e) {} ta.remove();
    },
    clearHistory: function () { this.history = []; localStorage.removeItem(HKEY); },
  };
};

'use strict';
// Trang Dịch: Việt ↔ Anh / Nga / Trung bằng AI (Gemini). Nhập chữ hoặc giọng nói (ghi âm gửi lên, AI chép lại + dịch).
const express = require('express');
const multer = require('multer');
const ai = require('../../services/aiService');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
const LANGS = ['vi', 'en', 'ru', 'zh'];
const langOf = (x, auto) => (LANGS.includes(x) ? x : auto ? 'auto' : 'en');

// Định dạng ghi âm Gemini nhận: webm / ogg / mp4 (m4a) / mpeg (mp3) / wav / aac / flac
function audioMime(m, name) {
  m = String(m || '').split(';')[0].toLowerCase();
  const ext = String(name || '').split('.').pop().toLowerCase();
  if (/^audio\/(webm|ogg|wav|x-wav|mpeg|mp3|aac|flac|mp4|x-m4a|m4a|3gpp|amr)$/.test(m)) return m.replace('x-wav', 'wav').replace(/x-m4a|m4a/, 'mp4');
  if (m === 'video/webm') return 'audio/webm';
  if (m === 'video/mp4' || m === 'video/quicktime' || ext === 'm4a' || ext === 'mov') return 'audio/mp4';
  return { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', webm: 'audio/webm', aac: 'audio/aac', amr: 'audio/amr', '3gp': 'audio/3gpp' }[ext] || null;
}

router.get('/translate', (req, res) => {
  res.locals.nav = 'translate';
  res.render('staff/translate', { title: 'Dịch', aiEnabled: ai.isEnabled(), scripts: ['/js/translate.js'] });
});

router.post('/translate', async (req, res) => {
  const text = String((req.body && req.body.text) || '').trim();
  if (!text) return res.status(400).json({ error: 'Nhập nội dung cần dịch.' });
  if (text.length > 5000) return res.status(400).json({ error: 'Tối đa 5000 ký tự mỗi lần dịch.' });
  if (!ai.isEnabled()) return res.status(503).json({ error: 'Chưa cấu hình AI (Gemini).' });
  try {
    const out = await ai.translateText({ text, from: langOf(req.body.from, true), to: langOf(req.body.to) });
    res.json(out);
  } catch (e) {
    console.error('[translate]', e.message);
    res.status(502).json({ error: 'AI dịch lỗi: ' + e.message });
  }
});

router.post('/translate/voice', upload.single('audio'), async (req, res) => {
  const f = req.file;
  if (!f || !f.size) return res.status(400).json({ error: 'Chưa có đoạn ghi âm.' });
  const mimeType = audioMime(f.mimetype, f.originalname);
  if (!mimeType) return res.status(400).json({ error: 'Định dạng ghi âm không hỗ trợ (' + (f.mimetype || f.originalname) + ').' });
  if (!ai.isEnabled()) return res.status(503).json({ error: 'Chưa cấu hình AI (Gemini).' });
  try {
    const out = await ai.translateAudio({ buffer: f.buffer, mimeType, from: langOf(req.body.from, true), to: langOf(req.body.to) });
    if (!String(out.source_text || '').trim()) return res.status(422).json({ error: 'Không nghe rõ — nói lại gần micro hơn.' });
    res.json(out);
  } catch (e) {
    console.error('[translate] giọng nói:', e.message);
    res.status(502).json({ error: 'AI xử lý giọng nói lỗi: ' + e.message });
  }
});

module.exports = router;

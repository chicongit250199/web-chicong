// Dựng video minh họa từ dcmon-trinh-tu.html (canvas) bằng Chrome headless của web (~/.cache/chicong-chrome).
// Có giọng đọc: tạo dcmon-trinh-tu.voice.js bằng voice.py (trên Mac), đặt cạnh file này, rồi chạy với VOICE=dcmon-trinh-tu.voice.js
// CHROME=$(find ~/.cache/chicong-chrome -type f -name chrome-headless-shell | head -1) VOICE=dcmon-trinh-tu.voice.js node content/video/render-video.js video public/media/dcmon-trinh-tu.webm
// Xem trước khung hình: node content/video/render-video.js stills 10,30,60
// node render.js stills t1,t2,... | node render.js video out.webm
const path = require('path'), fs = require('fs');
const puppeteer = require(path.join(process.env.HOME, 'web-chicong/node_modules/puppeteer-core'));
const exe = process.env.CHROME;
const dir = __dirname;
(async () => {
  const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox', '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1280, height: 720 });
  const url = q => 'file://' + path.join(dir, 'dcmon-trinh-tu.html') + q;
  if (process.argv[2] === 'stills') {
    for (const t of process.argv[3].split(',')) {
      await p.goto(url('?t=' + t)); await p.waitForFunction('window.__state==="ready"', { timeout: 20000 });
      await p.screenshot({ path: path.join(dir, `still-${t}.png`) });
    }
  } else {
    p.on('console', m => console.log('page:', m.text()));
    await p.goto(url('?rec=1' + (process.env.VOICE ? '&voice=' + process.env.VOICE : ''))); await p.waitForFunction('window.__state==="recording"', { timeout: 20000 });
    console.log('mime', await p.evaluate('window.__mime'));
    await p.waitForFunction('window.__state==="done"', { timeout: 400000, polling: 1000 });
    const data = await p.evaluate('window.__video');
    let buf = Buffer.from(data.split(',')[1], 'base64');
    buf = fixDuration(buf, await p.evaluate('window.__TOTAL_MS'));
    fs.writeFileSync(process.argv[3], buf);
    console.log('saved', buf.length);
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });

// MediaRecorder không ghi Duration -> trình phát không tua được. Chèn Duration (float64, đơn vị TimecodeScale) vào Segment Info.
function fixDuration(buf, ms) {
  const p = buf.indexOf(Buffer.from([0x15, 0x49, 0xA9, 0x66]));
  if (p < 0) return buf;
  const first = buf[p + 4]; let L = 1; while (L <= 8 && !(first & (0x80 >> (L - 1)))) L++;
  let size = first & (0xFF >> L); for (let i = 1; i < L; i++) size = size * 256 + buf[p + 4 + i];
  const c = p + 4 + L, e = c + size;
  const content = buf.subarray(c, e);
  if (content.indexOf(Buffer.from([0x44, 0x89])) >= 0) return buf;
  let scale = 1e6; const ts = content.indexOf(Buffer.from([0x2A, 0xD7, 0xB1]));
  if (ts >= 0) { const l = content[ts + 3] & 0x7F; scale = 0; for (let i = 0; i < l; i++) scale = scale * 256 + content[ts + 4 + i]; }
  const dur = Buffer.alloc(11); dur[0] = 0x44; dur[1] = 0x89; dur[2] = 0x88; dur.writeDoubleBE(ms * 1e6 / scale, 3);
  const nc = Buffer.concat([content, dur]);
  const vs = Buffer.alloc(8); vs[0] = 0x01; let n = nc.length; for (let i = 7; i >= 1; i--) { vs[i] = n & 0xFF; n = Math.floor(n / 256); }
  return Buffer.concat([buf.subarray(0, p + 4), vs, nc, buf.subarray(e)]);
}

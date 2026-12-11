'use strict';
// Fix BIOS → tab "BIOS hãng": tìm file BIOS chính hãng theo tên máy / mã VGA.
// - ASUS: danh sách BIOS chính hãng (API công khai của trang hỗ trợ ASUS) + gợi ý model gần đúng
// - VGA: kho BIOS VGA của TechPowerUp (trang tìm công khai) — theo tên GPU hoặc đúng chuỗi phiên bản BIOS
// - Hãng khác (Dell, HP, Lenovo, MSI, Acer, Gigabyte…) chặn truy cập tự động → chỉ đưa link mở trang hỗ trợ chính hãng
// Chỉ đọc; bộ nhớ đệm 30 phút. Từ khóa (tên máy) được gửi sang trang của hãng.
const TTL = 30 * 60e3;
const cache = new Map();
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

async function get(url, type) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: type === 'json' ? 'application/json' : 'text/html' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(r.status === 403 && /techpowerup/.test(url) ? 'TechPowerUp tạm chặn vì tra nhiều lần liền — chờ vài phút rồi tìm lại, hoặc bấm “mở trang TechPowerUp”' : 'trang của hãng báo lỗi ' + r.status);
  const data = type === 'json' ? await r.json() : await r.text();
  cache.set(url, { at: Date.now(), data });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return data;
}
const errText = e => (e.name === 'TimeoutError' ? 'trang của hãng trả lời quá lâu' : e.message);

const ent = s => String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ');
const strip = s => ent(String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').trim();

// ---- ASUS ----
// Link tải ASUS chỉ nhận từ CDN chính hãng (dùng khi "Mở trong Fix BIOS")
const ASUS_CDN = /^https:\/\/dlcdnets\.asus\.com\/pub\/ASUS\/[^\s?#]+\.(zip|cap|bin|rom)(\?[^\s#]*)?$/i;

async function asus(model) {
  const m = model.trim().replace(/^asus\s+/i, '');
  const out = { files: [], suggest: [], page: `https://www.asus.com/support/searchresult/?searchType=support&searchKey=${encodeURIComponent(m)}` };
  const d = await get(`https://www.asus.com/support/api/product.asmx/GetPDBIOS?website=global&model=${encodeURIComponent(m)}&pdhashedid=&systemCode=asus`, 'json');
  for (const grp of (d && d.Result && d.Result.Obj) || []) {
    if (!/bios|firmware/i.test(grp.Name || '')) continue;
    for (const f of grp.Files || []) {
      let url = f.DownloadUrl && (f.DownloadUrl.Global || f.DownloadUrl.China);
      try { url = url && new URL(url).href; } catch { url = null; } // mã hóa dấu cách trong ?model=…
      if (!url) continue;
      out.files.push({
        group: grp.Name, version: f.Version, title: f.Title, size: f.FileSize, date: (f.ReleaseDate || '').replace(/\//g, '-'),
        url, note: strip(f.Description).split('\n').filter(Boolean).slice(0, 3).join(' ').slice(0, 300),
        open: ASUS_CDN.test(url) && /\.(zip|cap|bin|rom)(\?|$)/i.test(url), // gói EZ Flash: lấy về Fix BIOS được
      });
    }
  }
  if (!out.files.length) { // sai / thiếu tên model → gợi ý model gần đúng
    const s = await get(`https://odinapi.asus.com/recent-data/apiv2/SearchSuggestion?SystemCode=asus&WebsiteCode=global&SearchKey=${encodeURIComponent(m)}&SearchType=ProductsAll&RowLimit=8&sitelang=en-us`, 'json').catch(() => null);
    const names = new Set();
    for (const r of (s && s.Result) || []) for (const c of r.Content || []) {
      const mm = String(c.Url || '').match(/model2Name=([^&]+)/);
      const n = mm ? decodeURIComponent(mm[1]).replace(/^ASUS-(Laptop|Desktop|Vivobook|Zenbook)[-\w]*?-(?=[A-Z]{1,3}\d)/i, '') : String(c.Title || '').replace(/^ASUS\s+/i, '');
      if (n && n.toLowerCase() !== m.toLowerCase()) names.add(n);
    }
    out.suggest = [...names].slice(0, 10);
  }
  return out;
}

// ---- VGA: TechPowerUp VGA BIOS Collection ----
// Chuỗi phiên bản BIOS VGA: NVIDIA "94.06.14.00.D5", AMD "015.050.002.001.000000"… (TechPowerUp chỉ khớp đúng nguyên chuỗi)
const VERSION = /^(?:[0-9A-F]{2}\.){3,4}[0-9A-F]{2}$|^\d{2,3}(?:\.\d{2,6}){3,5}$/i;
async function tpu(q) {
  const ver = VERSION.test(q.trim());
  const page = `https://www.techpowerup.com/vgabios/?${ver ? 'version' : 'model'}=${encodeURIComponent(ver ? q.trim().toUpperCase() : q.trim())}`;
  const html = await get(page, 'html');
  if (/<title>\s*403/i.test(html)) { cache.delete(page); throw new Error('TechPowerUp tạm chặn vì tra nhiều lần liền — chờ vài phút rồi tìm lại, hoặc bấm “mở trang TechPowerUp”'); }
  const items = [];
  const body = (html.match(/<table class="bioslist">([\s\S]*?)<\/table>/) || [])[1] || '';
  for (const row of body.split('<tr>').slice(1)) {
    const td = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(x => x[1]);
    if (td.length < 8) continue;
    const det = (td[1].match(/href="(\/vgabios\/\d+\/[^"]+)"/) || [])[1];
    const dl = (td[7].match(/href="(\/vgabios\/\d+\/[^"]+\.rom)"/i) || [])[1];
    if (!det) continue;
    items.push({
      brand: strip(td[0]), gpu: strip(td[1].replace(/<div class="cardname">[\s\S]*?<\/div>/, '')), card: strip((td[1].match(/<div class="cardname">([\s\S]*?)<\/div>/) || [])[1]),
      date: strip(td[2]).slice(0, 10), version: strip(td[3]), clocks: strip(td[5]), mem: strip(td[6]),
      url: 'https://www.techpowerup.com' + det, download: dl ? 'https://www.techpowerup.com' + dl : null,
    });
  }
  const more = /href="\/vgabios\/\?[^"]*page=2/.test(html);
  return { items, more, page, by: ver ? 'version' : 'model' };
}

// ---- Link trang hỗ trợ chính hãng (mở trên trình duyệt) ----
function links(q, kind) {
  const e = encodeURIComponent(q.trim());
  const L = kind === 'vga'
    ? [['TechPowerUp VGA BIOS', `https://www.techpowerup.com/vgabios/?model=${e}`], ['ASUS', `https://www.asus.com/support/searchresult/?searchType=support&searchKey=${e}`],
      ['MSI', `https://www.msi.com/search/${e}`], ['Gigabyte', `https://www.gigabyte.com/Search?kw=${e}`], ['Google', `https://www.google.com/search?q=${e}+vga+bios+rom`]]
    : [['ASUS', `https://www.asus.com/support/searchresult/?searchType=support&searchKey=${e}`], ['Dell', `https://www.dell.com/support/search/en-us#q=${e}`],
      ['HP', `https://support.hp.com/us-en/search?q=${e}`], ['Lenovo', `https://pcsupport.lenovo.com/us/en/search?query=${e}`],
      ['Acer', 'https://www.acer.com/us-en/support/drivers-and-manuals'], ['MSI', `https://www.msi.com/search/${e}`],
      ['Gigabyte', `https://www.gigabyte.com/Search?kw=${e}`], ['Google', `https://www.google.com/search?q=${e}+bios+download`]];
  return L.map(([name, url]) => ({ name, url }));
}

async function search(q, kind) {
  const out = { q, kind, links: links(q, kind) };
  const jobs = [];
  if (kind === 'vga') jobs.push(tpu(q).then(r => { out.tpu = r; }, e => { out.tpu = { items: [], error: errText(e), page: `https://www.techpowerup.com/vgabios/?model=${encodeURIComponent(q)}` }; }));
  else jobs.push(asus(q).then(r => { out.asus = r; }, e => { out.asus = { files: [], suggest: [], error: errText(e) }; }));
  await Promise.all(jobs);
  return out;
}

module.exports = { search, ASUS_CDN };

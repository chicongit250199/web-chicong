'use strict';
// Tìm trong kênh Telegram công khai qua trang xem trước t.me/s/<kênh>?q=… (không cần đăng nhập, không cần app).
// Dùng cho Đào tạo - HTKT → Tra cứu: hiện bài / file khớp ngay trong trang. Chỉ đọc, có bộ nhớ đệm 10 phút.
const TTL = 10 * 60e3;
const cache = new Map(); // `${ch}|${q}` → { at, data }

const ent = s => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|#39|nbsp);/gi, (m, c) => {
  const k = c.toLowerCase();
  if (k === 'amp') return '&'; if (k === 'lt') return '<'; if (k === 'gt') return '>'; if (k === 'quot') return '"'; if (k === '#39') return "'"; if (k === 'nbsp') return ' ';
  const n = k.startsWith('#x') ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
  try { return String.fromCodePoint(n); } catch { return m; }
});
const text = html => ent(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();

// Kênh lấy từ link nguồn dạng https://t.me/s/<kênh>?q={q}
const channelOf = url => (String(url || '').match(/^https:\/\/t\.me\/s\/([A-Za-z0-9_]{4,64})\?q=\{q\}$/) || [])[1] || null;

function parse(html, ch) {
  const out = [];
  for (const block of html.split('tgme_widget_message_wrap').slice(1)) {
    const post = (block.match(/data-post="([A-Za-z0-9_]+\/\d+)"/) || [])[1];
    if (!post) continue;
    const docs = [];
    const re = /tgme_widget_message_document_title[^>]*>([\s\S]*?)<\/div>\s*<div class="tgme_widget_message_document_extra[^>]*>([\s\S]*?)<\/div>/g;
    let m; while ((m = re.exec(block))) docs.push({ name: text(m[1]), size: text(m[2]) });
    const t = block.match(/<div class="tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/);
    const date = (block.match(/<time[^>]+datetime="([^"]+)"/) || [])[1] || null;
    // bỏ dòng quảng cáo kênh (link, ****, #tag, emoji 👉) và dòng trùng tên file
    const names = new Set(docs.map(d => d.name.replace(/\.[a-z0-9]{2,4}$/i, '').toLowerCase()));
    const raw = t ? text(t[1]) : '';
    const paid = /NOT_FREE|VIP CHANNEL|To purchase/i.test(raw); // bài bán file (chỉ kênh VIP mới tải được)
    const lines = raw.split('\n').map(l => l.trim()).filter(l => !/^@\w+$|[┄┅❁⋆]/u.test(l)).map(l => l.replace(/^[^\p{L}\p{N}#]+/u, ''))
      .filter(l => l && !/https?:\/\/|^\*+$|^#\w+$|^#\d+$|^[^\p{L}\p{N}]*$|tested ok|working bios 100|give us|purchase|contact admin|worldwide|instant delivery|free for vip|not_free|^(ok)+$/iu.test(l)
        && !names.has(l.toLowerCase()));
    out.push({ url: 'https://t.me/' + post, docs, text: lines.join(' · ').slice(0, 300), date, paid });
  }
  return out.reverse(); // trang xem trước xếp cũ → mới; hiện mới nhất trước
}

async function search(ch, q) {
  const key = ch + '|' + q.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  const url = `https://t.me/s/${ch}?q=${encodeURIComponent(q)}`;
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64)', 'Accept-Language': 'en' }, signal: AbortSignal.timeout(10000), redirect: 'follow' });
  if (!r.ok) throw new Error('Telegram trả lỗi ' + r.status);
  const html = await r.text();
  if (!/tgme_channel_info|tgme_widget_message/.test(html)) throw new Error('Kênh không cho xem trước (kênh riêng tư hoặc đã đổi tên)');
  const data = { items: parse(html, ch) };
  cache.set(key, { at: Date.now(), data });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return data;
}

module.exports = { search, channelOf };

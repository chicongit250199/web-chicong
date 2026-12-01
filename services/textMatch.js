'use strict';
// So khớp từ khóa tìm hàng (Zalo bot / AI): bỏ dấu, gộp cách viết dung lượng + vài từ đồng nghĩa hay gặp.
//   "512g" = "512 GB" = "512GB"; "1t" = "1TB"; "m.2" = "m2"; ổ NVMe / M.2 / SATA SSD đều khớp "ssd"; "card" khớp VGA...
const db = require('../db');

function norm(t) {
  return ' ' + (db.vn(t) || '')
    .replace(/m\.2/g, 'm2')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(\d+)\s?(gb|g)\b/g, '$1gb') // 512g / 512 gb -> 512gb
    .replace(/\b(\d+)\s?(tb|t)\b/g, '$1tb')
    .replace(/\b(\d+)\s?(mhz|hz)\b/g, '$1$2')
    .replace(/\b(\d+)\s?w\b/g, '$1w')
    .trim() + ' ';
}

// Từ thêm vào nội dung món hàng để câu hỏi kiểu khác vẫn khớp (chạy lần lượt, alias sau thấy được từ alias trước thêm)
const ALIAS = [
  [/ (nvme|m2) /, ' ssd '],          // ổ NVMe / M.2 là SSD (HDD thì không)
  [/ (ssd|hdd|nvme|m2) /, ' o cung '], // "ổ cứng 512" khớp cả tên chỉ ghi SSD / HDD
  [/ (vga|card man hinh|rtx|gtx|radeon) /, ' vga card '],
  [/ (mainboard|bo mach) /, ' main '],
  [/ (nguon|psu) /, ' nguon psu '],
  [/ (tan nhiet|cooler) /, ' tan nhiet '],
  [/ (man hinh|monitor) /, ' man hinh monitor '],
];
function hay(text) {
  let s = norm(text);
  for (const [re, add] of ALIAS) if (re.test(s)) s += add.trim() + ' ';
  return s;
}

// Mọi từ khóa phải có trong nội dung (đầu từ; từ có số thì khớp cả giữa từ: "5060" khớp "rtx5060")
function hit(terms, haystack) {
  return terms.every(w => haystack.includes(' ' + w) || (/\d/.test(w) && haystack.includes(w)));
}
const terms = (text, stop) => [...new Set(norm(text).trim().split(' ').filter(w => w && !(stop && stop.has(w))))];

module.exports = { norm, hay, hit, terms };

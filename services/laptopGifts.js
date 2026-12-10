'use strict';
// Phụ kiện tặng kèm khi bán laptop (trang Bán hàng): danh sách chỉnh ở Hệ thống → Cài đặt (settings laptop_gifts, JSON)
// Mỗi món = 1 nhóm hàng trong kho (mã + tên) + giá mặc định (thường 0đ). Chưa cấu hình -> mặc định Chuột LM106 + Balo Laptop.
const db = require('../db');
const settings = require('./settings');

const DEFAULTS = ['%lm106%', '%balo%laptop%'];
const MAX = 12;

function groupLike(like) {
  return db.prepare(`SELECT item_code, name, COUNT(*) n FROM inventory_items WHERE vn(name) LIKE ? GROUP BY item_code, name ORDER BY SUM(status = 'in_stock') DESC, n DESC LIMIT 1`).get(like);
}

// [{ item_code, name, price }]
function list() {
  const raw = settings.get('laptop_gifts');
  if (raw != null && raw !== '') {
    try { const a = JSON.parse(raw); if (Array.isArray(a)) return a; } catch {}
  }
  return DEFAULTS.map(groupLike).filter(Boolean).map(g => ({ item_code: g.item_code || null, name: g.name, price: 0 }));
}

function save(items) {
  if (!Array.isArray(items)) throw new Error('Danh sách không hợp lệ');
  const seen = new Set();
  const clean = [];
  for (const it of items) {
    const name = String(it && it.name || '').trim().slice(0, 300);
    if (!name) continue;
    const item_code = String(it.item_code || '').trim().slice(0, 100) || null;
    const key = `${item_code || ''}|${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const price = Math.max(0, Math.min(1e9, Math.round(Number(String(it.price ?? 0).replace(/\D/g, '')) || 0)));
    clean.push({ item_code, name, price });
  }
  if (clean.length > MAX) throw new Error(`Tối đa ${MAX} phụ kiện`);
  settings.set({ laptop_gifts: JSON.stringify(clean) });
  return clean;
}

// Cho trang Bán hàng: kèm số còn trong kho + các món nhập sớm nhất (để trừ kho)
function withStock() {
  const qty = db.prepare(`SELECT COUNT(*) n FROM inventory_items WHERE status = 'in_stock' AND COALESCE(item_code,'') = COALESCE(?, '') AND name = ?`);
  const units = db.prepare(`SELECT id, serial FROM inventory_items WHERE status = 'in_stock' AND COALESCE(item_code,'') = COALESCE(?, '') AND name = ?
      ORDER BY import_date, id LIMIT 30`);
  return list().map((g, i) => ({ key: 'g' + i, name: g.name, item_code: g.item_code, price: g.price || 0,
    qty: qty.get(g.item_code, g.name).n, units: units.all(g.item_code, g.name) }));
}

module.exports = { list, save, withStock, MAX };

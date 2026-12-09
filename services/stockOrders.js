'use strict';
// Hàng chờ nhập cho cấu hình Build PC (bảng stock_orders / stock_order_items, migration 036).
//  - createForBuild: món trong cấu hình chưa đủ hàng (trừ hàng đã giữ cho cấu hình khác) -> tạo dòng chờ, báo quản lý
//  - fulfill(itemIds): gọi sau MỌI lần nhập kho -> món kho mới ghép được với linh kiện đang chờ thì gắn vào dòng chờ
//    cũ nhất (giữ serial cho cấu hình đó); đủ số lượng -> 'received'
//  - Khi chốt bán cấu hình: dùng trước các món đã giữ cho cấu hình (routes/staff/sales.js buildPreset)
const db = require('../db');
const pc = require('./pcParts');

const q = {
  build: db.prepare('SELECT id, code, name, items, is_template, sold_at FROM pc_builds WHERE id = ?'),
  part: db.prepare('SELECT id, name, condition FROM pc_parts WHERE id = ?'),
  pendingOfBuild: db.prepare(`SELECT o.*, (SELECT COUNT(*) FROM stock_order_items x WHERE x.order_id = o.id) AS got
                              FROM stock_orders o WHERE o.build_id = ? AND o.status = 'pending'`),
  ofBuild: db.prepare(`SELECT o.*, (SELECT COUNT(*) FROM stock_order_items x WHERE x.order_id = o.id) AS got
                       FROM stock_orders o WHERE o.build_id = ? AND o.status <> 'cancelled' ORDER BY o.id`),
  itemsOfBuild: db.prepare(`SELECT o.part_id, i.id, i.serial, i.status FROM stock_orders o JOIN stock_order_items x ON x.order_id = o.id
                            JOIN inventory_items i ON i.id = x.item_id WHERE o.build_id = ? ORDER BY i.id`),
  ins: db.prepare(`INSERT INTO stock_orders (build_id, part_id, name, condition, qty, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)`),
  // Món đang giữ (còn trong kho) cho cấu hình khác — không tính là "có sẵn" cho cấu hình này
  reservedOther: db.prepare(`SELECT x.item_id FROM stock_order_items x JOIN stock_orders o ON o.id = x.order_id
                             JOIN inventory_items i ON i.id = x.item_id
                             WHERE i.status = 'in_stock' AND o.status <> 'cancelled' AND (o.build_id IS NULL OR o.build_id <> ?)`),
  pendingForPart: db.prepare(`SELECT o.id, o.qty, o.build_id, (SELECT COUNT(*) FROM stock_order_items x WHERE x.order_id = o.id) AS got
                              FROM stock_orders o WHERE o.status = 'pending' AND o.part_id = ? ORDER BY o.id`),
  link: db.prepare('INSERT OR IGNORE INTO stock_order_items (order_id, item_id) VALUES (?, ?)'),
  done: db.prepare(`UPDATE stock_orders SET status = 'received', done_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`),
  cancel: db.prepare(`UPDATE stock_orders SET status = 'cancelled', done_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'pending'`),
  get: db.prepare('SELECT * FROM stock_orders WHERE id = ?'),
  item: db.prepare('SELECT id, name, status FROM inventory_items WHERE id = ?'),
  partOfKey: db.prepare('SELECT part_id FROM pc_part_links WHERE inv_key = ? AND part_id IS NOT NULL'),
  pendingList: db.prepare(`SELECT o.*, b.code AS build_code, b.name AS build_name, b.customer_name, p.price, p.warranty_months,
                             (SELECT COUNT(*) FROM stock_order_items x WHERE x.order_id = o.id) AS got,
                             (SELECT group_concat(COALESCE(i.serial, '—'), ', ') FROM stock_order_items x JOIN inventory_items i ON i.id = x.item_id WHERE x.order_id = o.id) AS serials
                           FROM stock_orders o LEFT JOIN pc_builds b ON b.id = o.build_id LEFT JOIN pc_parts p ON p.id = o.part_id
                           WHERE o.status = 'pending' ORDER BY o.id`),
  pendingCount: db.prepare(`SELECT COUNT(*) AS n FROM stock_orders WHERE status = 'pending'`),
};

const reservedIds = buildId => new Set(q.reservedOther.all(buildId || 0).map(r => r.item_id));

// Món kho của 1 linh kiện còn dùng được cho cấu hình buildId: món đã giữ cho chính cấu hình này trước, rồi món chưa ai giữ
function unitsFor(partId, buildId) {
  const other = reservedIds(buildId);
  const mine = new Set(buildId ? q.itemsOfBuild.all(buildId).filter(r => r.part_id === partId).map(r => r.id) : []);
  const units = pc.stockUnits(partId).filter(u => !other.has(u.id));
  return units.sort((a, b) => (mine.has(b.id) - mine.has(a.id)));
}

// Tình trạng hàng chờ của 1 cấu hình (cho trang Build PC): { [part_id]: { ordered, got, serials: [] } }
function statusOfBuild(buildId) {
  const out = {};
  if (!buildId) return out;
  for (const o of q.ofBuild.all(buildId)) {
    const s = out[o.part_id] || (out[o.part_id] = { ordered: 0, got: 0, pending: 0, serials: [] });
    s.ordered += o.qty; s.got += o.got;
    if (o.status === 'pending') s.pending += o.qty - o.got;
  }
  for (const r of q.itemsOfBuild.all(buildId)) {
    if (out[r.part_id]) out[r.part_id].serials.push(r.serial || '(không serial)');
  }
  return out;
}

// Bấm "Nhập hàng" ở cấu hình: tạo dòng chờ cho phần còn thiếu của từng linh kiện (trừ phần đã có dòng chờ)
function createForBuild(buildId, who, note) {
  const b = q.build.get(buildId);
  if (!b) throw Object.assign(new Error('Cấu hình không còn.'), { status: 404 });
  if (b.is_template) throw Object.assign(new Error('Cấu hình mẫu không đặt hàng được — lưu thành cấu hình cho khách trước.'), { status: 400 });
  if (b.sold_at) throw Object.assign(new Error('Cấu hình đã bán.'), { status: 400 });
  let items = [];
  try { items = JSON.parse(b.items || '[]'); } catch {}
  const need = new Map(); // part_id -> qty cần
  for (const it of items) if (it.part_id) need.set(it.part_id, (need.get(it.part_id) || 0) + (Number(it.qty) || 1));
  const pending = new Map();
  for (const o of q.pendingOfBuild.all(buildId)) pending.set(o.part_id, (pending.get(o.part_id) || 0) + o.qty - o.got);
  const created = [];
  db.transaction(() => {
    for (const [partId, qty] of need) {
      const part = q.part.get(partId);
      if (!part) continue;
      const have = unitsFor(partId, buildId).length;
      const miss = qty - have - (pending.get(partId) || 0);
      if (miss <= 0) continue;
      q.ins.run(buildId, partId, part.name, part.condition || null, miss, note || null, who || null);
      created.push({ name: pc.displayName(part), qty: miss });
      // hiện ở Quản lý báo giá → lọc "Chờ nhập kho" (tự xóa khi hàng về)
      db.prepare(`UPDATE pc_parts SET req_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), req_by = ?, req_qty = COALESCE(req_qty, 0) + ?,
                  req_note = ?, req_stock = ? WHERE id = ?`).run(who || null, miss, `Cấu hình ${b.code}`, have, partId);
    }
  })();
  return { build: b, created };
}

// Gọi sau khi thêm món vào kho: gắn món mới vào dòng chờ (cũ nhất trước). Trả số món đã gắn + dòng đã đủ
function fulfill(itemIds) {
  const ids = [...new Set((itemIds || []).map(Number).filter(Boolean))];
  if (!ids.length || !q.pendingCount.get().n) return { linked: 0, done: [] };
  try { pc.autoLink(); } catch (e) { console.error('[stock-orders] tự ghép:', e.message); }
  let linked = 0;
  const done = [];
  db.transaction(() => {
    const orders = new Map(); // part_id -> [{id, qty, got}]
    for (const id of ids) {
      const it = q.item.get(id);
      if (!it || it.status !== 'in_stock') continue;
      const l = q.partOfKey.get(pc.invKey(it.name));
      if (!l) continue;
      if (!orders.has(l.part_id)) orders.set(l.part_id, q.pendingForPart.all(l.part_id));
      const o = orders.get(l.part_id).find(x => x.got < x.qty);
      if (!o) continue;
      if (q.link.run(o.id, id).changes) { o.got++; linked++; }
      if (o.got >= o.qty) { q.done.run(o.id); done.push(o); }
    }
  })();
  return { linked, done };
}

// Số món đang giữ cho cấu hình KHÁC theo linh kiện (trừ khỏi "Có sẵn" khi xem 1 cấu hình): Map(part_id -> số món)
const qReservedNames = db.prepare(`SELECT o.part_id, COUNT(*) AS n FROM stock_order_items x JOIN stock_orders o ON o.id = x.order_id
                                   JOIN inventory_items i ON i.id = x.item_id
                                   WHERE i.status = 'in_stock' AND o.status <> 'cancelled' AND (o.build_id IS NULL OR o.build_id <> ?) GROUP BY o.part_id`);
function reservedCountByPart(buildId) { return new Map(qReservedNames.all(buildId || 0).map(r => [r.part_id, r.n])); }

function cancel(id) {
  const o = q.get.get(id);
  if (!o) throw Object.assign(new Error('Không tìm thấy.'), { status: 404 });
  q.cancel.run(id);
  return o;
}

module.exports = {
  createForBuild, fulfill, cancel, statusOfBuild, unitsFor, reservedIds, reservedCountByPart,
  pending: () => q.pendingList.all(),
  pendingCount: () => q.pendingCount.get().n,
  get: id => q.get.get(id),
};

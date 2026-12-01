'use strict';
// Giá linh kiện → Kho đối tác: nguồn báo giá trên Google Drive, mức cộng giá theo nhóm, cập nhật ngay
const express = require('express');
const db = require('../../db');
const feeds = require('../../services/priceFeed');
const settings = require('../../services/settings');
const drive = require('../../services/driveService');
const inv = require('../../services/inventory');

const router = express.Router();
const nav = (req, res, next) => { res.locals.nav = 'm-pc-parts'; next(); };
const BACK = '/manager/pc-parts/feeds';
const kToVnd = v => { const n = inv.parseMoney(v); return n == null ? null : Math.max(0, Math.round(n * 1000)); }; // ô nhập theo nghìn đồng

router.get('/pc-parts/feeds', nav, (req, res) => {
  const list = feeds.list().map(f => {
    const m = feeds.markupsOf(f.id);
    const cats = db.prepare(`SELECT category, COUNT(*) n, MIN(cost_price) lo, MAX(cost_price) hi, SUM(price_manual) manual
        FROM pc_parts WHERE feed_id = ? AND gone_at IS NULL GROUP BY category ORDER BY MIN(sort)`).all(f.id)
      .map(c => ({ ...c, amount: m.has(c.category) ? m.get(c.category) : null }));
    // nhóm đã đặt mức nhưng hiện không còn món
    for (const [category, amount] of m) if (!cats.some(c => c.category === category)) cats.push({ category, n: 0, amount });
    return { ...f, cats };
  });
  res.render('manager/price_feeds', {
    title: 'Kho đối tác', list, partners: db.prepare('SELECT id, name FROM partners ORDER BY name').all(),
    saEmail: drive.status().email, minutes: feeds.minutes(), autoOff: process.env.BACKUP_DISABLED === 'true',
  });
});

function feedFields(body) {
  const name = String(body.name || '').trim().slice(0, 60);
  const fileId = feeds.parseFileId(body.link);
  if (!name) throw new Error('Nhập tên kho (VD: Hà Duy)');
  if (!fileId) throw new Error('Link file Google Drive không đúng — dán link dạng https://docs.google.com/spreadsheets/d/...');
  const w = String(body.default_warranty ?? '').trim();
  return {
    name, file_id: fileId,
    partner_id: Number(body.partner_id) || null,
    default_condition: String(body.default_condition || '').trim().slice(0, 40) || 'New',
    default_warranty: w === '' ? null : Math.min(120, Math.max(0, Math.round(Number(w) || 0))),
  };
}

router.post('/pc-parts/feeds', async (req, res) => {
  let id;
  try {
    const d = feedFields(req.body);
    id = db.prepare(`INSERT INTO price_feeds (name, partner_id, file_id, default_condition, default_warranty) VALUES (@name, @partner_id, @file_id, @default_condition, @default_warranty)`).run(d).lastInsertRowid;
    // mức cộng mặc định: phím / chuột +100k, còn lại +250k (sửa ở bảng mức cộng)
    const ins = db.prepare('INSERT OR IGNORE INTO price_feed_markups (feed_id, category, amount) VALUES (?, ?, ?)');
    ['Chuột', 'Bàn Phím'].forEach(c => ins.run(id, c, 100000));
  } catch (e) { req.flash('error', e.message); return res.redirect(BACK); }
  try {
    const r = await feeds.sync(id, { force: true });
    req.flash('success', `Đã thêm kho "${req.body.name}": đọc được ${r.total} món. Đặt mức cộng giá cho từng nhóm bên dưới.`);
  } catch (e) {
    req.flash('error', `Đã thêm kho nhưng chưa đọc được file: ${e.message}`);
  }
  res.redirect(BACK + '#feed' + id);
});

router.post('/pc-parts/feeds/:id', (req, res) => {
  const f = feeds.getFeed(req.params.id);
  if (!f) return res.redirect(BACK);
  try {
    const d = feedFields(req.body);
    const round = kToVnd(req.body.round_to);
    const def = kToVnd(req.body.default_markup);
    db.transaction(() => {
      db.prepare(`UPDATE price_feeds SET name = @name, partner_id = @partner_id, file_id = @file_id, default_condition = @default_condition,
          default_warranty = @default_warranty, default_markup = @def, round_to = @round, enabled = @enabled,
          content_hash = CASE WHEN file_id = @file_id THEN content_hash ELSE NULL END WHERE id = @id`)
        .run({ ...d, def: def ?? f.default_markup, round: round || f.round_to, enabled: req.body.enabled ? 1 : 0, id: f.id });
      // đổi tình trạng / bảo hành mặc định -> áp cho các món đang theo mặc định cũ
      db.prepare('UPDATE pc_parts SET condition = ? WHERE feed_id = ? AND condition IS ?').run(d.default_condition, f.id, f.default_condition);
      db.prepare('UPDATE pc_parts SET warranty_months = ? WHERE feed_id = ? AND warranty_months IS ?').run(d.default_warranty, f.id, f.default_warranty);
    })();
    const n = feeds.reprice(f.id);
    req.flash('success', `Đã lưu cài đặt kho "${d.name}"${n ? ` — tính lại giá ${n} món` : ''}.`);
  } catch (e) { req.flash('error', e.message); }
  res.redirect(BACK + '#feed' + f.id);
});

// Bảng mức cộng theo nhóm (đơn vị nghìn đồng; để trống = dùng mức mặc định)
router.post('/pc-parts/feeds/:id/markups', (req, res) => {
  const f = feeds.getFeed(req.params.id);
  if (!f) return res.redirect(BACK);
  const cats = [].concat(req.body.cat || []);
  const amts = [].concat(req.body.amt || []);
  const del = db.prepare('DELETE FROM price_feed_markups WHERE feed_id = ? AND category = ?');
  const put = db.prepare('INSERT INTO price_feed_markups (feed_id, category, amount) VALUES (?, ?, ?) ON CONFLICT(feed_id, category) DO UPDATE SET amount = excluded.amount');
  db.transaction(() => {
    cats.forEach((c, i) => {
      const cat = String(c || '').trim();
      if (!cat) return;
      const raw = String(amts[i] ?? '').trim();
      if (raw === '') del.run(f.id, cat); else put.run(f.id, cat, kToVnd(raw) ?? 0);
    });
  })();
  const n = feeds.reprice(f.id);
  req.flash('success', `Đã lưu mức cộng giá — ${n ? `cập nhật giá bán ${n} món` : 'giá bán không đổi'}.`);
  res.redirect(BACK + '#feed' + f.id);
});

router.post('/pc-parts/feeds/:id/sync', async (req, res) => {
  const f = feeds.getFeed(req.params.id);
  if (!f) return res.redirect(BACK);
  try {
    const r = await feeds.sync(f.id, { force: true });
    if (r.busy) req.flash('error', 'Đang cập nhật, chờ chút rồi tải lại trang.');
    else req.flash('success', `Đã đọc lại file ${f.name}: ${r.total} món${r.text ? ' — ' + r.text : ', không có gì thay đổi'}.`);
  } catch (e) { req.flash('error', `Không đọc được file: ${e.message}`); }
  res.redirect(BACK + '#feed' + f.id);
});

router.post('/pc-parts/feeds/:id/delete', (req, res) => {
  const f = feeds.getFeed(req.params.id);
  if (f) db.prepare('DELETE FROM price_feeds WHERE id = ?').run(f.id); // món của kho xóa theo; cấu hình Build PC đã lưu giữ bản chụp
  req.flash('success', f ? `Đã xóa kho "${f.name}" và các món của kho.` : 'Kho không còn.');
  res.redirect(BACK);
});

router.post('/pc-parts/feeds-settings', (req, res) => {
  const m = Math.round(Number(req.body.minutes));
  if (!(m >= 5 && m <= 1440)) { req.flash('error', 'Chu kỳ từ 5 đến 1440 phút.'); return res.redirect(BACK); }
  settings.set({ price_feed_minutes: m });
  req.flash('success', `Tự kiểm tra file mỗi ${m} phút (áp dụng từ lần kiểm tra kế tiếp).`);
  res.redirect(BACK);
});

module.exports = router;

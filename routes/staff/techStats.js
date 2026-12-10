'use strict';
// Thống kê kỹ thuật — /staff/tech-stats (chỉ quản lý): số máy, thời gian sửa, bảo hành quay lại, doanh thu, hoa hồng, xếp hạng
const express = require('express');
const { requireRole } = require('../../middleware/auth');
const fmt = require('../../services/format');
const ts = require('../../services/techStats');

const router = express.Router();
const mgr = requireRole('manager');
const nav = (req, res, next) => { res.locals.nav = 'tech-stats'; next(); };

router.get('/tech-stats', mgr, nav, (req, res) => {
  const f = ts.parseFilter(req.query);
  const { ranking, total } = ts.summary(f);
  const tech = f.tech ? ranking.find(r => r.uid === f.tech) || { name: `#${f.tech}` } : null;
  res.render('staff/tech_stats', {
    title: 'Thống kê kỹ thuật', f, ranking, total, tech,
    days: ts.daily(f), list: f.tech ? ts.tasks(f) : [],
    techs: ts.technicians(), duration: ts.duration,
    scripts: ['/js/tech-stats.js'],
  });
});

// % hoa hồng từng người (sửa ngay trên bảng xếp hạng)
router.post('/tech-stats/commission', mgr, (req, res) => {
  try { res.json({ ok: true, pct: ts.setCommission(Number(req.body.user_id), req.body.pct) }); }
  catch (e) { res.status(e.status || 400).json({ error: e.message }); }
});

// Xuất Excel (.xlsx: Tổng hợp / Xếp hạng / Danh sách phiếu) hoặc CSV danh sách phiếu
router.get('/tech-stats/export', mgr, (req, res) => {
  const f = ts.parseFilter(req.query);
  const { ranking, total } = ts.summary(f);
  const list = ts.tasks(f);
  const pct = x => (x == null ? '' : Math.round(x * 1000) / 10);
  const dt = s => (s ? fmt.datetime(s) : '');
  const who = f.tech ? (ranking.find(r => r.uid === f.tech) || {}).name || '' : 'tat-ca';
  const base = `thong-ke-ky-thuat-${f.from}-${f.to}${f.tech ? '-' + String(who).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').replace(/[^\w]+/g, '-') : ''}`;
  const taskHead = ['Mã phiếu', 'Kỹ thuật viên', 'Khách', 'SĐT', 'Máy', 'Trạng thái', 'Nhận', 'Bắt đầu sửa', 'Xong', 'Trả máy', 'Thời gian sửa (giờ)', 'Tiền phiếu', 'Phiếu BH của', 'Có phiếu BH quay lại', 'Quá hạn'];
  const taskRows = list.map(t => [t.ticket_code, t.assigned_name || 'Chưa giao', t.customer_name || '', t.customer_phone || '', t.device_model, t.status_text,
    dt(t.created_at), dt(t.started_at), dt(t.done_at), dt(t.completed_at), t.repair_hours == null ? '' : Math.round(t.repair_hours * 10) / 10,
    t.status === 'completed' ? t.final_price || 0 : '', t.warranty_of_code || '', t.warranty_child || '', t.overdue ? 'x' : '']);
  if (req.query.format === 'csv') {
    const esc = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="${base}.csv"`);
    return res.send('﻿' + [taskHead, ...taskRows].map(r => r.map(esc).join(',')).join('\r\n'));
  }
  const XLSX = require('xlsx');
  const wb = XLSX.utils.book_new();
  const rankRows = (f.tech ? ranking.filter(r => r.uid === f.tech) : ranking).map(r => [r.name, r.received, r.done, r.failed, r.returned, r.backlog,
    r.avg_hours == null ? '' : Math.round(r.avg_hours * 10) / 10, r.revenue, r.pct, r.commission, r.warranty_back, pct(r.warranty_rate), r.overdue]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Thống kê kỹ thuật', `${fmt.date(f.from)} - ${fmt.date(f.to)}`, f.tech ? who : 'Tất cả kỹ thuật viên'],
    [],
    ['Máy nhận', total.received], ['Sửa xong (gồm không sửa được)', total.done], ['Không sửa được', total.failed], ['Đã trả', total.returned],
    ['Đang tồn (hiện tại)', total.backlog], ['Thời gian sửa TB (giờ)', total.avg_hours == null ? '' : Math.round(total.avg_hours * 10) / 10],
    ['Máy tồn lâu nhất', total.oldest ? `${total.oldest.ticket_code} — ${total.oldest.device_model} (nhận ${fmt.datetime(total.oldest.created_at)})` : ''],
    ['Bảo hành quay lại 30 ngày (%)', pct(total.warranty_rate)], ['Doanh thu phiếu đã trả', total.revenue], ['Hoa hồng', total.commission],
    ['Task quá hạn (hiện tại)', total.overdue],
  ]), 'Tổng hợp');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Kỹ thuật viên', 'Nhận', 'Sửa xong', 'Không sửa được', 'Đã trả', 'Đang tồn', 'TG sửa TB (giờ)',
    'Doanh thu', '% hoa hồng', 'Hoa hồng', 'BH quay lại', 'Tỉ lệ BH (%)', 'Quá hạn'], ...rankRows]), 'Xếp hạng');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([taskHead, ...taskRows]), 'Danh sách phiếu');
  res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.set('Content-Disposition', `attachment; filename="${base}.xlsx"`);
  res.send(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
});

module.exports = router;

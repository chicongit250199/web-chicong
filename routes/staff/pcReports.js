'use strict';
// Báo cáo cấu hình máy (script "Kiểm tra cấu hình máy" gửi lên qua /shel/report): chọn khi Nhận máy / sửa laptop trong kho
const express = require('express');
const pcReports = require('../../services/pcReports');

const router = express.Router();

router.get('/pc-reports.json', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ items: pcReports.recent() });
});

// Báo cáo đã gắn vào món trong kho (xem chi tiết hàng)
router.get('/inventory/:id/pc-reports.json', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ items: pcReports.forInventory(Number(req.params.id)) });
});

module.exports = router;

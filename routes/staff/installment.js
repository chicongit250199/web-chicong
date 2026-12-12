'use strict';
// Tính lãi trả góp — /staff/installment (nhóm Bán hàng & Kho). Hệ số chỉnh ở Hệ thống → Cài đặt.
const express = require('express');
const installment = require('../../services/installment');

const router = express.Router();

router.get('/installment', (req, res) => {
  res.locals.nav = 'installment';
  res.render('staff/installment', { title: 'Tính trả góp', cfg: installment.get(), scripts: ['/js/installment.js'] });
});

module.exports = router;

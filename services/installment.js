'use strict';
// Tính lãi trả góp theo hệ số: góp mỗi tháng = số tiền vay × hệ số kỳ hạn + phí thu hộ / tháng.
// Hệ số + phí lưu ở settings 'installment_cfg' (JSON), chỉnh ở Hệ thống → Cài đặt.
const settings = require('./settings');

const DEFAULT = { fee: 12000, terms: [{ months: 6, factor: 0.1981 }, { months: 9, factor: 0.1408 }, { months: 12, factor: 0.1121 }] };

function get() {
  try {
    const c = JSON.parse(settings.get('installment_cfg') || 'null');
    if (c && Array.isArray(c.terms) && c.terms.length) return { fee: Number(c.fee) || 0, terms: c.terms };
  } catch (e) { /* cấu hình hỏng -> mặc định */ }
  return DEFAULT;
}

function save(body) {
  const fee = Math.round(Number(body && body.fee));
  if (!Number.isFinite(fee) || fee < 0 || fee > 10000000) throw new Error('Phí thu hộ không hợp lệ.');
  const seen = new Set();
  const terms = (Array.isArray(body && body.terms) ? body.terms : []).map(t => {
    const months = Math.round(Number(t.months));
    const factor = Number(String(t.factor).replace(',', '.'));
    if (!(months >= 1 && months <= 60)) throw new Error('Số tháng phải từ 1 đến 60.');
    if (!(factor > 0 && factor < 2)) throw new Error(`Hệ số kỳ ${months} tháng không hợp lệ.`);
    if (seen.has(months)) throw new Error(`Kỳ ${months} tháng bị trùng.`);
    seen.add(months);
    return { months, factor };
  }).sort((a, b) => a.months - b.months);
  if (!terms.length) throw new Error('Cần ít nhất 1 kỳ hạn.');
  const cfg = { fee, terms };
  settings.set({ installment_cfg: JSON.stringify(cfg) });
  return cfg;
}

module.exports = { get, save, DEFAULT };

'use strict';
// In tài liệu từ web: nhân viên tải file (PDF/ảnh/TXT) từ máy tính / điện thoại bất kỳ trong LAN.
// File chỉ nằm trong RAM rồi đẩy thẳng vào hàng đợi CUPS — không lưu lại trên server.
const express = require('express');
const multer = require('multer');
const printers = require('../../services/printers');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024, files: 10 } });

const view = async () => {
  const s = await printers.status().catch(e => ({ available: false, error: e.message, printers: [], jobs: [] }));
  return { ...s, printers: s.printers.filter(p => p.state !== 'disabled'), all: s.printers };
};

router.get('/print', async (req, res) => {
  res.locals.nav = 'print';
  res.render('staff/print', { title: 'Hợp đồng - In', scripts: ['/js/print.js'], p: await view(), ship: shipInfo() });
});
// Hợp đồng mua bán tài sản đã qua sử dụng (mẫu "Hợp đồng mua bán.docx"): Chí Công mua máy cũ của khách.
// Nhập thông tin bên trái, xem trước khổ A4 bên phải, in bằng trình duyệt (Lưu PDF được). Không lưu vào DB —
// bản nháp nằm ở localStorage của máy đang dùng.
// tplVer: tăng khi sửa nội dung điều khoản mặc định → bản nháp cũ trên máy (localStorage) tự lấy điều khoản mới
const CONTRACT = {
  tplVer: 2,
  partyA: {
    // Cá nhân: ông Mai Chí Công trực tiếp là người mua (không có dòng "Đại diện")
    ccc: { name: 'MAI CHÍ CÔNG', nameLabel: 'Họ và tên', idLabel: 'Số CCCD', id: '044099002962', person: true },
    company: { name: 'CÔNG TY TNHH CÔNG NGHỆ CHÍ CÔNG', nameLabel: 'Tên doanh nghiệp', idLabel: 'Mã số thuế', id: '0402341190' },
    rep: 'Ông MAI CHÍ CÔNG', repSign: 'MAI CHÍ CÔNG',
    address: 'K18/9 Phan Tứ, Phường Ngũ Hành Sơn, TP. Đà Nẵng', // địa giới mới từ 01/07/2025
    phone: '0763.02.86.86',
  },
  // Mỗi dòng = 1 mục đánh số; dòng bắt đầu bằng "- " = mục con (a, b, c…)
  bases: [
    'Căn cứ Bộ luật Dân sự số 91/2015/QH13 ngày 24 tháng 11 năm 2015;',
    'Căn cứ Luật Thương mại số 36/2005/QH11 ngày 14 tháng 06 năm 2005;',
    'Căn cứ nhu cầu và sự thỏa thuận tự nguyện của các bên.',
  ].join('\n'),
  intro: 'Hai bên cùng thống nhất ký kết Hợp đồng mua bán tài sản đã qua sử dụng với các điều khoản chi tiết dưới đây:',
  clauses: [
    { title: 'ĐIỀU 1. ĐỐI TƯỢNG HỢP ĐỒNG VÀ THÔNG TIN HÀNG HÓA', body: 'Bên B đồng ý bán và Bên A đồng ý mua tài sản đã qua sử dụng bao gồm Laptop, PC hoặc linh kiện máy tính theo chi tiết danh mục sau:' },
    { title: 'ĐIỀU 2. CAM KẾT VỀ NGUỒN GỐC VÀ QUYỀN SỞ HỮU HÀNG HÓA', body: [
      'Bên B cam kết và bảo đảm rằng:',
      '- Bên B là chủ sở hữu hợp pháp đối với toàn bộ tài sản nêu tại Điều 1, có đầy đủ quyền bán tài sản này.',
      '- Tài sản không phải là tài sản trộm cắp, cướp giật, lừa đảo, chiếm đoạt bất hợp pháp hoặc do phạm tội mà có.',
      '- Tài sản không thuộc đối tượng đang thế chấp, cầm cố, tranh chấp, bị kê biên hoặc bị hạn chế giao dịch dưới bất kỳ hình thức nào.',
      '- Tài sản hoàn toàn không bị khóa tài khoản ẩn (iCloud, MDM, BIOS Password, tài khoản hãng, Firmware lock) hoặc thuộc danh sách bị nhà sản xuất/cơ quan quản lý thu hồi, báo mất.',
      'Trường hợp tài sản phát sinh tranh chấp về quyền sở hữu hoặc bị cơ quan nhà nước có thẩm quyền tạm giữ, thu hồi do vi phạm pháp luật từ phía Bên B:',
      '- Bên B chịu hoàn toàn trách nhiệm trước pháp luật.',
      '- Bên B có nghĩa vụ hoàn trả 100% số tiền đã nhận cho Bên A trong vòng 03 (ba) ngày kể từ khi nhận được thông báo của Bên A hoặc cơ quan chức năng.',
      '- Bên B phải bồi thường toàn bộ thiệt hại thực tế phát sinh cho Bên A (bao gồm nhưng không giới hạn chi phí pháp lý, uy tín kinh doanh và các tổn thất tài chính khác).',
    ].join('\n') },
    { title: 'ĐIỀU 3. GIÁ TRỊ HỢP ĐỒNG VÀ PHƯƠNG THỨC THANH TOÁN', body: [
      'Giá bán nêu trên là giá trọn gói. Bên B không được yêu cầu Bên A thanh toán thêm bất kỳ khoản phí nào khác.',
      'Phương thức thanh toán: Thanh toán bằng tiền mặt hoặc chuyển khoản vào tài khoản ngân hàng của Bên B chỉ định tại phần thông tin các bên.',
      'Thời điểm thanh toán: Bên A sẽ thanh toán cho Bên B ngay sau khi hoàn tất thủ tục kiểm tra, bàn giao hàng hóa và ký Hợp đồng này.',
      'Bên A có quyền tạm dừng hoặc từ chối thanh toán nếu phát hiện tài sản không đúng mô tả hoặc vi phạm cam kết tại Điều 2.',
    ].join('\n') },
    { title: 'ĐIỀU 4. GIAO NHẬN VÀ KIỂM TRA TÀI SẢN', body: [
      'Việc giao nhận tài sản được thực hiện ngay sau khi hai bên ký kết Hợp đồng này tại địa chỉ của Bên A.',
      'Rủi ro đối với tài sản được chuyển từ Bên B sang Bên A kể từ thời điểm hai bên hoàn tất việc giao nhận và ký xác nhận vào hợp đồng.',
      'Quyền sở hữu đối với tài sản được chuyển từ Bên B sang Bên A kể từ thời điểm hoàn tất việc giao nhận tài sản.',
      'Bên A đã tiến hành kiểm tra kỹ thuật, ngoại hình và các chức năng của tài sản trước khi tiếp nhận.',
      'Bằng việc ký Hợp đồng này, Bên B xác nhận đã nhận đủ số tiền nêu tại Điều 3 và Bên A xác nhận đã nhận đủ tài sản nêu tại Điều 1.',
    ].join('\n') },
    { title: 'ĐIỀU 5. BẢO HÀNH VÀ TRÁCH NHIỆM BẢO HÀNH (NẾU CÓ)', body: 'Hai bên thống nhất thỏa thuận về chế độ trách nhiệm sau mua bán:' },
    { title: 'ĐIỀU 6. PHẠT VI PHẠM VÀ BỒI THƯỜNG THIỆT HẠI', body: [
      'Việc một bên không thực hiện hoặc thực hiện không đúng, không đầy đủ nghĩa vụ theo hợp đồng này được coi là vi phạm hợp đồng.',
      'Bên vi phạm phải chịu mức phạt vi phạm hợp đồng bằng 8% giá trị phần nghĩa vụ hợp đồng bị vi phạm và phải bồi thường toàn bộ thiệt hại thực tế phát sinh cho bên bị vi phạm.',
    ].join('\n') },
    { title: 'ĐIỀU 7. BẢO MẬT VÀ XỬ LÝ THÔNG TIN CÁ NHÂN', body: [
      'Hai bên cam kết bảo mật toàn bộ thông tin cá nhân và thông tin giao dịch trong hợp đồng này. Không bên nào được phép tiết lộ thông tin cho bên thứ ba, trừ trường hợp có sự đồng ý bằng văn bản của bên còn lại hoặc theo yêu cầu bằng văn bản của cơ quan nhà nước có thẩm quyền theo quy định của pháp luật.',
      'Bên B đồng ý để Bên A thu thập, lưu giữ thông tin cá nhân nêu trong Hợp đồng này (kèm bản sao CCCD/Hộ chiếu) nhằm mục đích xác minh nguồn gốc tài sản, lưu hồ sơ giao dịch và cung cấp cho cơ quan nhà nước có thẩm quyền khi có yêu cầu. Bên A chỉ sử dụng thông tin đúng các mục đích này.',
    ].join('\n') },
    { title: 'ĐIỀU 8. GIẢI QUYẾT TRANH CHẤP', body: [
      'Trong quá trình thực hiện Hợp đồng, nếu phát sinh tranh chấp, hai bên cùng nhau bàn bạc, thương lượng giải quyết trên tinh thần hợp tác và tôn trọng lẫn nhau.',
      'Trường hợp không thể tự thương lượng giải quyết được trong thời hạn 15 (mười lăm) ngày kể từ ngày phát sinh tranh chấp, một trong hai bên có quyền đưa tranh chấp ra giải quyết tại Tòa án nhân dân có thẩm quyền theo quy định của pháp luật.',
      'Án phí, lệ phí Tòa án do Tòa án quyết định theo quy định của pháp luật. Bên vi phạm hợp đồng phải chịu chi phí luật sư hợp lý của bên còn lại.',
    ].join('\n') },
    { title: 'ĐIỀU 9. ĐIỀU KHOẢN CHUNG', body: [
      'Hai bên đã đọc kỹ, hiểu rõ quyền, nghĩa vụ và tự nguyện ký kết Hợp đồng này.',
      'Hợp đồng này có hiệu lực kể từ thời điểm hai bên ký kết.',
      'Mọi sửa đổi, bổ sung nội dung của Hợp đồng này đều phải được lập thành văn bản và có chữ ký xác nhận của cả hai bên.',
      'Hợp đồng được lập thành 02 (hai) bản có giá trị pháp lý như nhau, Bên A giữ 01 bản, Bên B giữ 01 bản.',
    ].join('\n') },
  ],
  warrantyNo: 'Không bảo hành: Bên A đã kiểm tra, chấp nhận tình trạng thực tế của tài sản tại thời điểm bàn giao. Bên B không chịu trách nhiệm bảo hành kỹ thuật phát sinh sau thời điểm giao nhận (ngoại trừ cam kết pháp lý về nguồn gốc tài sản tại Điều 2).',
  warrantyYes: 'Có bảo hành: Bên B cam kết bảo hành trách nhiệm kỹ thuật cho Bên A trong thời hạn {thang} tháng, kể từ ngày ký hợp đồng.',
};

// Số "ĐIỀU n." tự đánh theo thứ tự (thêm / bớt điều khoản không phải sửa số); kind: điều có phần nhập riêng
const CONTRACT_VIEW = {
  ...CONTRACT,
  clauses: CONTRACT.clauses.map((c, i) => ({ ...c, title: c.title.replace(/^ĐIỀU \d+\.\s*/, ''), kind: ['goods', '', 'price', '', 'warranty'][i] || '' })),
};

router.get('/print/contract', (req, res) => {
  res.locals.nav = 'print';
  res.render('staff/contract', { title: 'Hợp đồng mua bán', scripts: ['/js/contract.js'], contract: CONTRACT_VIEW });
});

router.get('/print/status', async (req, res) => res.set('Cache-Control', 'no-store').json(await view()));

router.post('/print', upload.array('files', 10), async (req, res) => {
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: 'Chưa chọn file.' });
  const opts = { copies: req.body.copies, fit: req.body.fit !== '0', duplex: req.body.duplex === '1' };
  // Máy in tắt / tạm dừng -> báo ngay cho người in, không gửi file nào
  try { await printers.ensureOnline(req.body.printer); } catch (e) {
    for (const f of files) f.buffer = null;
    return res.status(e.status || 400).json({ error: e.message, ...(await view()) });
  }
  const results = [];
  for (const f of files) {
    f.originalname = Buffer.from(f.originalname, 'latin1').toString('utf8'); // multer đọc tên file UTF-8 thành latin1
    try {
      const job = await printers.printFile(req.body.printer, f, { ...opts, title: `${f.originalname} (${req.user.full_name})` });
      results.push({ file: f.originalname, ok: true, job });
    } catch (e) {
      results.push({ file: f.originalname, ok: false, error: e.message });
    }
    f.buffer = null; // nhả RAM ngay
  }
  console.log(`[print] ${req.user.full_name} in ${results.filter(r => r.ok).length}/${files.length} file ra ${req.body.printer}`);
  res.json({ results, ...(await view()) });
});

// In phiếu (nhận máy / thanh toán - bảo hành / báo giá) ra máy in NUC: Chrome headless dựng trang thành PDF -> CUPS.
// Mỗi loại phiếu in ra máy đặt ở trang Hệ thống (settings print_to_*), không đặt thì máy mặc định.
// Máy in bill (Raw, khổ 80mm): dựng mẫu phiếu 80mm (?paper=80) thành ảnh rồi gửi lệnh ESC/POS.
const settings = require('../../services/settings');
const db = require('../../db');
const PRINT_BASE = /^\/staff\/(tasks\/\d+\/print|sell\/receipt\/[\w-]{1,40}|build\/\d+\/print)$/;
const PRINT_QUERY = { lang: /^(vi|en)$/, doc: /^(quote|receipt)$/, paper: /^(80|a4)$/ };
const DOC_KINDS = { intake: 'Phiếu nhận máy', return: 'Phiếu trả máy (thanh toán sửa chữa)', sale: 'Phiếu bán hàng', quote: 'Báo giá Build PC', ship: 'Phiếu gửi hàng', contract: 'Hợp đồng mua bán' };
const THERMAL_KINDS = new Set(['intake', 'return', 'sale']); // loại phiếu có mẫu 80mm

function cleanPath(raw) {
  const [base, qs = ''] = String(raw || '').split('?');
  if (!PRINT_BASE.test(base)) return null;
  const q = new URLSearchParams(qs), out = new URLSearchParams();
  for (const [k, v] of q) { if (!PRINT_QUERY[k] || !PRINT_QUERY[k].test(v)) return null; if (k !== 'paper') out.set(k, v); }
  return { base, query: out };
}
const archive = require('../../services/printArchive');
// Tên file PDF lưu trên Data Server cho trang phiếu: mã phiếu + tên khách (+ máy)
function docName(base, kind) {
  const key = base.split('/').pop();
  let r = null;
  if (kind === 'intake') r = db.prepare("SELECT ticket_code AS code, customer_name AS who, device_model AS extra FROM tasks WHERE id = ?").get(key);
  else if (kind === 'quote') r = db.prepare('SELECT code, customer_name AS who FROM pc_builds WHERE id = ?').get(key);
  else {
    const row = /^\d+$/.test(key) ? db.prepare('SELECT id, order_code, customer_name FROM revenues WHERE id = ?').get(key)
      : db.prepare('SELECT order_code, customer_name FROM revenues WHERE order_code = ? ORDER BY id LIMIT 1').get(key);
    if (row) r = { code: row.order_code || 'PT' + row.id, who: row.customer_name };
  }
  return r ? [r.code, r.who, r.extra].filter(Boolean).join(' - ') : key;
}
function docKind(base) {
  if (/^\/staff\/tasks\//.test(base)) return 'intake';
  if (/^\/staff\/build\//.test(base)) return 'quote';
  const key = base.split('/').pop();
  const row = /^\d+$/.test(key) ? db.prepare('SELECT order_code, type, ref_id FROM revenues WHERE id = ?').get(key) : { order_code: key };
  if (!row) return 'sale';
  const rep = row.order_code ? db.prepare(`SELECT 1 FROM revenues WHERE order_code = ? AND type = 'repair' AND ref_id IS NOT NULL LIMIT 1`).get(row.order_code)
    : row.type === 'repair' && row.ref_id;
  return rep ? 'return' : 'sale';
}

// Mẫu xem trước mặc định theo máy in đã chọn cho loại phiếu (Hệ thống → In): máy bill -> 80mm, còn lại A4/A5.
// ?paper=80 / ?paper=a4 ép mẫu. Trạng thái máy in nhớ 30 giây cho đỡ gọi lpstat.
let stCache = { at: 0, p: null };
function cachedStatus() {
  if (!stCache.p || Date.now() - stCache.at > 30000) stCache = { at: Date.now(), p: printers.status().catch(() => ({ printers: [] })) };
  return stCache.p;
}
async function previewPaper(req, base) {
  if (req.query.paper === '80' || req.query.paper === 'a4') return req.query.paper;
  const want = settings.get('print_to_' + docKind(base));
  if (!want) return 'a4';
  const pr = (await cachedStatus()).printers.find(x => x.name === want);
  return pr && printers.isThermal(pr) ? '80' : 'a4';
}

router.post('/print/page', async (req, res) => {
  const p = cleanPath(req.body.path);
  if (!p) return res.status(400).json({ error: 'Trang này không in ra máy in cửa hàng được.' });
  try {
    const kind = docKind(p.base);
    const st = await printers.status();
    const ready = st.printers.filter(x => x.state !== 'disabled');
    const want = settings.get('print_to_' + kind);
    const name = [req.body.printer, want].find(n => n && ready.some(x => x.name === n)) || (ready.find(x => x.isDefault) || ready[0] || {}).name;
    if (!name) throw new Error('Chưa có máy in nào sẵn sàng — báo quản lý.');
    const pr = st.printers.find(x => x.name === name);
    const thermal = printers.isThermal(pr);
    if (thermal && !THERMAL_KINDS.has(kind)) throw new Error(`${DOC_KINDS[kind]} chỉ có mẫu A4 — chọn máy in A4 cho loại phiếu này ở trang Hệ thống.`);
    await printers.ensureOnline(name); // kiểm tra trước khi dựng phiếu (mất vài giây)
    const copies = Math.min(Math.max(parseInt(req.body.copies, 10) || 1, 1), 20); // mặc định 1 bản
    const title = `${String(req.body.title || 'Phiếu').slice(0, 80)} (${req.user.full_name})`;
    const pagePdf = require('../../services/pagePdf');
    let job, saved = null;
    if (thermal) {
      p.query.set('paper', '80');
      const png = await pagePdf.screenshot(`${p.base}?${p.query}`, req.get('cookie'), 576, 2);
      const data = await require('../../services/escpos').fromPng(Buffer.from(png));
      job = await printers.printRaw(name, data, { copies, title });
    } else {
      p.query.set('paper', 'a4');
      const qs = p.query.toString();
      const pdf = await pagePdf.render(p.base + (qs ? '?' + qs : ''), req.get('cookie'));
      job = await printers.printFile(name, { mimetype: 'application/pdf', buffer: Buffer.from(pdf), originalname: title }, { copies, fit: false, title });
      saved = await archive.save(kind, docName(p.base, kind), pdf);
    }
    console.log(`[print] ${req.user.full_name} in ${DOC_KINDS[kind]} ${p.base} ra ${name}${thermal ? ' (80mm)' : ''} × ${copies}`);
    res.json({ ok: true, job, copies: Number(copies), printer: (pr && pr.info) || name, saved });
  } catch (e) {
    console.error('[print] in phiếu lỗi:', e.message);
    res.status(400).json({ error: e.message });
  }
});

// ---------- Phiếu gửi hàng (A4): nhập người nhận ở trang In tài liệu -> dựng PDF -> máy in A4 (mặc định HP P2035) ----------
const SHIP_FROM_DEFAULT = { from_name: 'CHÍ CÔNG COMPUTER', from_phone: '0763.02.86.86', from_addr: 'K18/9 Phan Tứ, P Ngũ Hành Sơn, TP Đà Nẵng.' };
const SHIP_FIELDS = { to_name: 120, to_phone: 40, to_addr: 300, from_name: 120, from_phone: 40, from_addr: 300 };
function shipLabel(src) {
  const l = {};
  for (const [k, max] of Object.entries(SHIP_FIELDS)) l[k] = String(src[k] || '').replace(/\s+/g, ' ').trim().slice(0, max);
  for (const k of ['from_name', 'from_phone', 'from_addr']) if (!l[k]) l[k] = shipFrom()[k];
  l.fragile = src.fragile === '1' || src.fragile === true || src.fragile === 1;
  return l;
}
function shipFrom() {
  return { from_name: settings.get('ship_from_name') || SHIP_FROM_DEFAULT.from_name,
    from_phone: settings.get('ship_from_phone') || SHIP_FROM_DEFAULT.from_phone,
    from_addr: settings.get('ship_from_addr') || SHIP_FROM_DEFAULT.from_addr };
}
function shipRecent() {
  try { const a = JSON.parse(settings.get('ship_recent') || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}
const shipInfo = () => ({ from: shipFrom(), recent: shipRecent(),
  partners: db.prepare('SELECT name, phones FROM partners ORDER BY name COLLATE NOCASE').all()
    .map(p => ({ n: p.name, p: String(p.phones || '').split(/[,\n]/)[0].trim() })) });

router.get('/print/ship/label', (req, res) => {
  const l = shipLabel(req.query);
  if (!l.to_name) return res.status(400).send('Thiếu tên người nhận');
  res.render('staff/ship_label', { l, pdf: req.query.pdf === '1' });
});

router.post('/print/ship', async (req, res) => {
  const l = shipLabel(req.body || {});
  if (!l.to_name) return res.status(400).json({ error: 'Nhập tên người nhận.' });
  try {
    const st = await printers.status();
    const ready = st.printers.filter(x => x.state !== 'disabled' && !printers.isThermal(x));
    const want = settings.get('print_to_ship');
    const name = [req.body.printer, want].find(n => n && ready.some(x => x.name === n))
      || (ready.find(x => /2035/.test(x.name + ' ' + (x.info || ''))) || ready.find(x => x.isDefault) || ready[0] || {}).name;
    if (!name) throw new Error('Không có máy in A4 nào sẵn sàng — báo quản lý.');
    const pr = st.printers.find(x => x.name === name);
    await printers.ensureOnline(name);
    const copies = Math.min(Math.max(parseInt(req.body.copies, 10) || 1, 1), 20);
    // nhớ người gửi + danh sách người nhận gần đây (gợi ý lần sau)
    const recent = shipRecent().filter(r => !(r.n === l.to_name && r.p === l.to_phone));
    recent.unshift({ n: l.to_name, p: l.to_phone, a: l.to_addr });
    settings.set({ ship_recent: JSON.stringify(recent.slice(0, 50)), ship_from_name: l.from_name, ship_from_phone: l.from_phone, ship_from_addr: l.from_addr });
    const q = new URLSearchParams({ ...Object.fromEntries(Object.keys(SHIP_FIELDS).map(k => [k, l[k]])), fragile: l.fragile ? '1' : '0', pdf: '1' });
    const pdf = await require('../../services/pagePdf').render('/staff/print/ship/label?' + q, req.get('cookie'));
    const title = `Phiếu gửi hàng ${l.to_name} (${req.user.full_name})`;
    const job = await printers.printFile(name, { mimetype: 'application/pdf', buffer: Buffer.from(pdf), originalname: title }, { copies, fit: false, title });
    console.log(`[print] ${req.user.full_name} in phiếu gửi hàng "${l.to_name}" ra ${name} × ${copies}`);
    res.json({ ok: true, job, copies, printer: (pr && pr.info) || name, ship: shipInfo() });
  } catch (e) {
    console.error('[print] phiếu gửi hàng lỗi:', e.message);
    res.status(400).json({ error: e.message });
  }
});

// In hợp đồng ra máy in A4 trên NUC: Chrome trên NUC dựng bản hợp đồng (dữ liệu người bấm gửi lên, giữ tạm 2 phút)
// thành 1 file PDF -> gửi 1 lệnh in duy nhất (không tách trang). Mặc định 2 bản (mỗi bên giữ 1 bản).
const contractDrafts = new Map(); // token -> { data, at }
function cleanDraft(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.clauses) || !Array.isArray(d.items) || !d.b) return null;
  if (JSON.stringify(d).length > 200000) return null;
  return d;
}
router.get('/print/contract/doc', (req, res) => {
  const hit = contractDrafts.get(String(req.query.t || ''));
  if (!hit) return res.status(404).send('Hết hạn — bấm in lại');
  res.render('staff/contract_doc', { title: 'Hợp đồng mua bán', scripts: ['/js/contract.js'], contract: CONTRACT_VIEW, draft: hit.data });
});
router.post('/print/contract', async (req, res) => {
  const data = cleanDraft(req.body && req.body.data);
  if (!data) return res.status(400).json({ error: 'Dữ liệu hợp đồng không hợp lệ.' });
  const token = require('crypto').randomBytes(16).toString('hex');
  try {
    const st = await printers.status();
    const ready = st.printers.filter(x => x.state !== 'disabled' && !printers.isThermal(x));
    const want = settings.get('print_to_contract');
    const name = [req.body.printer, want].find(n => n && ready.some(x => x.name === n))
      || (ready.find(x => /2035/.test(x.name + ' ' + (x.info || ''))) || ready.find(x => x.isDefault) || ready[0] || {}).name;
    if (!name) throw new Error('Không có máy in A4 nào sẵn sàng — báo quản lý.');
    const pr = st.printers.find(x => x.name === name);
    await printers.ensureOnline(name);
    const copies = Math.min(Math.max(parseInt(req.body.copies, 10) || 2, 1), 10);
    contractDrafts.set(token, { data, at: Date.now() });
    setTimeout(() => contractDrafts.delete(token), 120000).unref();
    const pdf = await require('../../services/pagePdf').render('/staff/print/contract/doc?t=' + token, req.get('cookie'));
    const who = String((data.b && data.b.name) || '').slice(0, 60);
    const title = `Hợp đồng mua bán${who ? ' ' + who : ''} (${req.user.full_name})`;
    const job = await printers.printFile(name, { mimetype: 'application/pdf', buffer: Buffer.from(pdf), originalname: title }, { copies, fit: false, title });
    const saved = await archive.save('contract', who || 'Hop dong', pdf, { unique: true });
    console.log(`[print] ${req.user.full_name} in hợp đồng mua bán "${who}" ra ${name} × ${copies} (job ${job})`);
    let list = null;
    try { list = purchase.fromContract(data, req.user.full_name); } catch (e) { console.error('[print] bảng kê từ hợp đồng:', e.message); }
    res.json({ ok: true, job, copies, printer: (pr && pr.info) || name, list, saved });
  } catch (e) {
    console.error('[print] hợp đồng lỗi:', e.message);
    res.status(400).json({ error: e.message });
  } finally {
    contractDrafts.delete(token);
  }
});

// ---------- Bảng kê thu mua không có hóa đơn (Mẫu 02/TNDN) của công ty ----------
const purchase = require('../../services/purchaseList');
const pcWords = () => require('../../services/pcParts').vnWords;
const COMPANY = () => ({ name: CONTRACT.partyA.company.name, taxId: CONTRACT.partyA.company.id, address: CONTRACT.partyA.address, phone: '096.154.3911' }); // SĐT riêng của bảng kê (hợp đồng vẫn dùng SĐT chung ở partyA)
const vnToday = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const ymOf = v => (/^\d{4}-(0[1-9]|1[0-2])$/.test(v || '') ? v : vnToday().slice(0, 7));
// Ngày lập bảng kê: mặc định ngày cuối tháng (tháng đang chạy thì hôm nay)
function listDate(ym, want) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(want || '')) return want;
  const today = vnToday();
  if (today.slice(0, 7) === ym) return today;
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}
const pj = fn => (req, res) => { try { res.json(fn(req) || { ok: true }); } catch (e) { res.status(e.status || 400).json({ error: e.message }); } };

router.get('/print/purchase-list', (req, res) => {
  res.locals.nav = 'print';
  const ym = ymOf(req.query.m);
  res.render('staff/purchase_list', { title: 'Bảng kê mua hàng', scripts: ['/js/purchase-list.js'], ym, rows: purchase.list(ym), months: purchase.months(), company: COMPANY(), date: listDate(ym), today: vnToday() });
});
router.get('/print/purchase-list/doc', (req, res) => {
  const ym = ymOf(req.query.m);
  const rows = purchase.list(ym);
  const total = rows.reduce((s, r) => s + (r.total || 0), 0);
  res.render('staff/purchase_list_doc', { ym, rows, total, words: total ? pcWords()(total) : '', company: COMPANY(), date: listDate(ym, req.query.d), pdf: req.query.pdf === '1' });
});
router.post('/print/purchase-list', pj(req => ({ id: purchase.add(req.body || {}, req.user.full_name) })));
router.post('/print/purchase-list/from-contract', pj(req => purchase.fromContract(cleanDraft(req.body && req.body.data) || {}, req.user.full_name)));
router.post('/print/purchase-list/row/:id', pj(req => { purchase.update(Number(req.params.id), req.body || {}); }));
router.post('/print/purchase-list/row/:id/delete', pj(req => {
  const r = purchase.get(Number(req.params.id));
  if (!r) throw Object.assign(new Error('Không tìm thấy dòng này.'), { status: 404 });
  if (req.user.role !== 'manager' && r.created_by !== req.user.full_name) throw Object.assign(new Error('Chỉ quản lý hoặc người tạo dòng mới được xóa.'), { status: 403 });
  purchase.remove(r.id);
}));
// In ra máy in A4 của cửa hàng (A4 ngang)
router.post('/print/purchase-list/print', async (req, res) => {
  const ym = ymOf(req.body && req.body.m);
  if (!purchase.list(ym).length) return res.status(400).json({ error: 'Tháng này chưa có dòng nào.' });
  try {
    const st = await printers.status();
    const ready = st.printers.filter(x => x.state !== 'disabled' && !printers.isThermal(x));
    const want = settings.get('print_to_contract');
    const name = [want].find(n => n && ready.some(x => x.name === n))
      || (ready.find(x => /2035/.test(x.name + ' ' + (x.info || ''))) || ready.find(x => x.isDefault) || ready[0] || {}).name;
    if (!name) throw new Error('Không có máy in A4 nào sẵn sàng — báo quản lý.');
    const pr = st.printers.find(x => x.name === name);
    await printers.ensureOnline(name);
    const d = /^\d{4}-\d{2}-\d{2}$/.test(req.body.d || '') ? req.body.d : '';
    const pdf = await require('../../services/pagePdf').render(`/staff/print/purchase-list/doc?pdf=1&m=${ym}${d ? '&d=' + d : ''}`, req.get('cookie'));
    const title = `Bảng kê mua hàng ${ym} (${req.user.full_name})`;
    const job = await printers.printFile(name, { mimetype: 'application/pdf', buffer: Buffer.from(pdf), originalname: title }, { copies: 1, fit: false, title });
    const saved = await archive.save('purchase', `Bang ke mua hang ${ym}`, pdf);
    console.log(`[print] ${req.user.full_name} in bảng kê mua hàng ${ym} ra ${name} (job ${job})`);
    res.json({ ok: true, job, printer: (pr && pr.info) || name, saved });
  } catch (e) {
    console.error('[print] bảng kê lỗi:', e.message);
    res.status(400).json({ error: e.message });
  }
});

// ---------- Biên bản bàn giao hàng hóa (bán cho công ty cần biên bản) — lấy hàng từ phiếu thanh toán - bảo hành ----------
// Căn cứ: BLDS 2015 (Điều 434–441 giao tài sản, chuyển rủi ro), Luật Thương mại 2005 (Điều 34–44 giao hàng, kiểm tra hàng).
const HANDOVER_SELLERS = () => ({
  company: { name: CONTRACT.partyA.company.name, tax: CONTRACT.partyA.company.id, addr: CONTRACT.partyA.address, phone: CONTRACT.partyA.phone, rep: 'MAI CHÍ CÔNG', pos: 'Giám đốc' },
  shop: { name: 'CHÍ CÔNG COMPUTER', tax: '', addr: CONTRACT.partyA.address, phone: CONTRACT.partyA.phone, rep: 'MAI CHÍ CÔNG', pos: 'Chủ cửa hàng' },
});
const NOT_GOODS = /^(Giảm giá \/ chiết khấu$|Thuế GTGT \(VAT\)|Đã gồm thuế GTGT)/;
// Các món của 1 phiếu bán (bỏ dòng giảm giá / VAT): tách "Tên — SN: x", "Tên x2"
function orderGoods(code) {
  const rows = db.prepare('SELECT * FROM revenues WHERE order_code = ? ORDER BY id').all(code);
  if (!rows.length) return null;
  const items = rows.filter(r => !NOT_GOODS.test(r.content || '')).map(r => {
    let [name, sn] = String(r.content || '').split(/\s+—\s+SN:\s+/);
    let qty = 1;
    const m = name.match(/^(.*\S)\s+x(\d{1,2})$/);
    if (m) { name = m[1]; qty = Number(m[2]); }
    const used = /\((2nd|Like New)\)\s*$/i.test(name);
    return { name, unit: r.type === 'repair' ? 'Gói' : 'Cái', qty, serial: sn || '', cond: used ? 'Đã qua sử dụng, hoạt động tốt' : 'Mới 100%',
      note: r.warranty_months ? `BH ${r.warranty_months} tháng` : '' };
  });
  const f = rows[0];
  const build = db.prepare('SELECT code FROM pc_builds WHERE order_code = ?').get(code);
  return { code, date: new Date(new Date(f.created_at).getTime() + 7 * 3600e3).toISOString().slice(0, 10),
    customer_name: f.customer_name || '', customer_phone: f.customer_phone || '', address: f.delivery_address || '',
    total: rows.reduce((s, r) => s + (r.amount || 0), 0), build: build ? build.code : '', items };
}
const str = (x, n = 300) => String(x == null ? '' : x).slice(0, n);
function cleanHandover(d) {
  if (!d || typeof d !== 'object') return null;
  const party = o => ({ name: str(o && o.name, 200), tax: str(o && o.tax, 30), addr: str(o && o.addr), phone: str(o && o.phone, 40),
    rep: str(o && o.rep, 100), pos: str(o && o.pos, 80), auth: str(o && o.auth, 150) });
  return {
    no: str(d.no, 40), date: /^\d{4}-\d{2}-\d{2}$/.test(d.date || '') ? d.date : vnToday(), place: str(d.place), order: str(d.order, 40),
    ref: str(d.ref, 200), seller: party(d.seller), buyer: party(d.buyer), docs: str(d.docs, 500), note: str(d.note, 1000),
    items: (Array.isArray(d.items) ? d.items : []).slice(0, 80).map(i => ({ name: str(i && i.name), unit: str(i && i.unit, 20),
      qty: str(i && i.qty, 20), serial: str(i && i.serial, 200), cond: str(i && i.cond, 120), note: str(i && i.note, 150) })),
  };
}
const handoverDrafts = new Map();
router.get('/print/handover', (req, res) => {
  res.locals.nav = 'print';
  const o = req.query.o ? orderGoods(String(req.query.o)) : null;
  res.render('staff/handover', { title: 'Biên bản bàn giao hàng hóa', scripts: ['/js/handover.js'], sellers: HANDOVER_SELLERS(), order: o, today: vnToday() });
});
// Phiếu bán gần đây để chọn (tìm theo số phiếu / tên / SĐT khách)
router.get('/print/handover/orders', (req, res) => {
  const q = String(req.query.q || '').trim();
  const like = `%${q}%`;
  const rows = db.prepare(`SELECT order_code code, MIN(created_at) at, MAX(customer_name) customer_name, MAX(customer_phone) customer_phone,
      SUM(amount) total, COUNT(*) n FROM revenues WHERE order_code IS NOT NULL
      ${q ? 'AND (order_code LIKE ? OR vn(customer_name) LIKE vn(?) OR customer_phone LIKE ? OR vn(content) LIKE vn(?))' : ''}
      GROUP BY order_code ORDER BY at DESC LIMIT 30`).all(...(q ? [like, like, like, like] : []));
  res.json({ orders: rows.map(r => ({ ...r, date: new Date(new Date(r.at).getTime() + 7 * 3600e3).toISOString().slice(0, 10) })) });
});
router.get('/print/handover/order/:code', (req, res) => {
  const o = orderGoods(String(req.params.code));
  if (!o) return res.status(404).json({ error: 'Không tìm thấy phiếu này.' });
  res.json(o);
});
router.get('/print/handover/doc', (req, res) => {
  let d = null;
  if (req.query.t) { const hit = handoverDrafts.get(String(req.query.t)); d = hit && hit.data; }
  else { try { d = cleanHandover(JSON.parse(String(req.query.j || '{}'))); } catch { d = null; } }
  if (!d) return res.status(400).send('Hết hạn — bấm in lại');
  res.render('staff/handover_doc', { d, pdf: req.query.pdf === '1' });
});
router.post('/print/handover/print', async (req, res) => {
  const data = cleanHandover(req.body && req.body.data);
  if (!data || !data.items.length) return res.status(400).json({ error: 'Biên bản chưa có món hàng nào.' });
  if (!data.buyer.name) return res.status(400).json({ error: 'Nhập tên bên nhận.' });
  const token = require('crypto').randomBytes(16).toString('hex');
  try {
    const st = await printers.status();
    const ready = st.printers.filter(x => x.state !== 'disabled' && !printers.isThermal(x));
    const want = settings.get('print_to_contract');
    const name = [req.body.printer, want].find(n => n && ready.some(x => x.name === n))
      || (ready.find(x => /2035/.test(x.name + ' ' + (x.info || ''))) || ready.find(x => x.isDefault) || ready[0] || {}).name;
    if (!name) throw new Error('Không có máy in A4 nào sẵn sàng — báo quản lý.');
    const pr = st.printers.find(x => x.name === name);
    await printers.ensureOnline(name);
    const copies = Math.min(Math.max(parseInt(req.body.copies, 10) || 2, 1), 10);
    handoverDrafts.set(token, { data });
    setTimeout(() => handoverDrafts.delete(token), 120000).unref();
    const pdf = await require('../../services/pagePdf').render('/staff/print/handover/doc?pdf=1&t=' + token, req.get('cookie'));
    const title = `Biên bản bàn giao ${data.buyer.name.slice(0, 60)} (${req.user.full_name})`;
    const job = await printers.printFile(name, { mimetype: 'application/pdf', buffer: Buffer.from(pdf), originalname: title }, { copies, fit: false, title });
    const saved = await archive.save('handover', [data.order, data.buyer.name].filter(Boolean).join(' - '), pdf, { unique: !data.order });
    console.log(`[print] ${req.user.full_name} in biên bản bàn giao "${data.buyer.name}" (${data.order}) ra ${name} × ${copies} (job ${job})`);
    res.json({ ok: true, job, copies, printer: (pr && pr.info) || name, saved });
  } catch (e) {
    console.error('[print] biên bản bàn giao lỗi:', e.message);
    res.status(400).json({ error: e.message });
  } finally {
    handoverDrafts.delete(token);
  }
});

// ---------- PDF đã lưu (in ra máy A4 → \\192.168.1.199\Data\PDF\<nhóm>\<tháng>) ----------
router.get('/print/pdf', async (req, res) => {
  res.locals.nav = 'print';
  const q = String(req.query.q || '').trim().slice(0, 100);
  const month = /^\d{4}-\d{2}$/.test(req.query.m || '') ? req.query.m : '';
  const group = String(req.query.g || '').slice(0, 100);
  const r = await archive.list({ group, month, q });
  res.render('staff/print_pdf', { title: 'PDF đã lưu', q, month, group, r });
});
router.get('/print/pdf/file', (req, res) => {
  const abs = archive.resolve(req.query.p);
  if (!abs) return res.status(404).send('Không thấy file');
  const name = abs.split('/').pop();
  if (req.query.dl) res.attachment(name);
  else res.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.sendFile(abs, { headers: { 'Cache-Control': 'private, no-cache' } });
});

router.post('/print/jobs/:id/cancel', async (req, res) => {
  try { await printers.cancelJob(req.params.id); res.json(await view()); } catch (e) { res.status(e.status || 400).json({ error: e.message }); }
});

module.exports = router;
module.exports.DOC_KINDS = DOC_KINDS;
module.exports.THERMAL_KINDS = THERMAL_KINDS;
module.exports.shipInfo = shipInfo;
module.exports.previewPaper = previewPaper;

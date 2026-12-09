'use strict';
// Gemini AI: viết mô tả sản phẩm, dịch đa ngôn ngữ, bóc tách hóa đơn VAT (PDF/ảnh/XML lạ)
const config = require('../config');

// Mỗi key 1 client (nạp thư viện khi cần để tiết kiệm RAM lúc khởi động)
const clients = new Map();
function clientFor(key) {
  if (!clients.has(key)) {
    const { GoogleGenAI } = require('@google/genai');
    clients.set(key, new GoogleGenAI({ apiKey: key, httpOptions: { apiVersion: 'v1beta' } }));
  }
  return clients.get(key);
}

function isEnabled() { return config.geminiApiKeys.length > 0; }

const sleep = ms => new Promise(r => setTimeout(r, ms));

const busy = e => e.timeout || [429, 500, 503].includes(Number(e.status || e.code || (String(e.message).match(/\b(429|500|503)\b/) || [])[1]));

// Model đôi lúc treo không trả lời (không báo 503) -> quá GEMINI_TIMEOUT_SEC giây (mặc định 30) thì coi như bận, đổi model.
const TIMEOUT_MS = Math.max(10, Number(process.env.GEMINI_TIMEOUT_SEC) || 30) * 1000;
function withTimeout(promise) {
  let t;
  const timer = new Promise((_, reject) => { t = setTimeout(() => reject(Object.assign(new Error(`quá ${TIMEOUT_MS / 1000} giây không trả lời`), { timeout: true, code: 'timeout' })), TIMEOUT_MS); });
  return Promise.race([promise, timer]).finally(() => clearTimeout(t));
}

// Thứ tự thử: key 1 (model chính -> dự phòng) -> key 2 (model chính -> dự phòng).
// Lỗi bận (treo quá hạn / 503 quá tải / 429 hết lượt) -> thử cặp tiếp theo ngay; tất cả đều bận -> chờ rồi thử lại cả vòng (tối đa 3 vòng).
// - Model treo / quá tải (thường bị với mọi key) -> xếp xuống cuối 15 phút để lần gọi sau không phải chờ lại.
// - Cặp key+model vừa chạy được (không phải cặp đầu) -> ưu tiên 10 phút.
const COOL_MS = 15 * 60 * 1000;
const slowModel = new Map(); // model -> hết hạn
let preferred = null; let preferredUntil = 0;
const keyName = k => 'key ' + (config.geminiApiKeys.indexOf(k) + 1);

const defaultModels = () => [config.geminiModel, ...config.geminiFallbackModels];
function orderedPairs(list) {
  const models = [...new Set(list && list.length ? list : defaultModels())];
  const pairs = config.geminiApiKeys.flatMap(key => models.map(model => ({ key, model, id: key + '|' + model })));
  const now = Date.now();
  const slow = p => (slowModel.get(p.model) || 0) > now;
  const pref = p => preferred && now < preferredUntil && p.id === preferred;
  return [...pairs.filter(pref), ...pairs.filter(p => !pref(p) && !slow(p)), ...pairs.filter(p => !pref(p) && slow(p))];
}

// models: thứ tự model riêng cho từng chức năng (bỏ trống = GEMINI_MODEL rồi GEMINI_FALLBACK_MODELS)
async function withFallback(call, models) {
  if (!isEnabled()) {
    const e = new Error('Chưa cấu hình GEMINI_API_KEY trong file .env');
    e.status = 400; e.expose = true;
    throw e;
  }
  const first = config.geminiApiKeys[0] + '|' + (models && models.length ? models[0] : config.geminiModel);
  for (let round = 1; ; round++) {
    let lastErr;
    for (const p of orderedPairs(models)) {
      try {
        const r = await withTimeout(call(p.model, clientFor(p.key)));
        if (p.id !== first) { preferred = p.id; preferredUntil = Date.now() + 10 * 60 * 1000; } else preferred = null;
        slowModel.delete(p.model);
        return r;
      } catch (e) {
        if (!busy(e)) throw e;
        lastErr = e;
        if (p.id === preferred) preferred = null;
        const code = e.status || e.code;
        if (e.timeout || Number(code) === 503) slowModel.set(p.model, Date.now() + COOL_MS); // 429 = hết lượt của riêng key đó, không phạt model
        console.warn(`[ai] ${p.model} (${keyName(p.key)}) bận (${code}), đổi sang model / key kế tiếp`);
      }
    }
    if (round >= 3) throw lastErr;
    await sleep(10000 * round);
  }
}

async function generateJson(parts, schema, systemInstruction) {
  const res = await withFallback((model, ai) => ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts }],
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseJsonSchema: schema,
      temperature: 0.2,
    },
  }));
  const text = res.text || '';
  try {
    return JSON.parse(text);
  } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error('AI trả về dữ liệu không hợp lệ');
  }
}

// ---- Sản phẩm ----
async function writeProductDescription({ name, specs, category, price }) {
  const out = await generateJson(
    [{ text: `Tên sản phẩm: ${name}\nDanh mục: ${category || ''}\nCấu hình / thông số:\n${specs || '(không có)'}\nGiá: ${price ? price + ' VNĐ' : 'liên hệ'}` }],
    { type: 'object', properties: { description: { type: 'string' } }, required: ['description'] },
    'Bạn là chuyên viên nội dung của cửa hàng máy tính Chí Công Computer tại Đà Nẵng. ' +
    'Viết mô tả sản phẩm tiếng Việt, chuẩn SEO, 120-220 từ, giọng chuyên nghiệp và thân thiện. ' +
    'Gồm: đoạn giới thiệu ngắn, 3-6 gạch đầu dòng điểm nổi bật (bắt đầu bằng "• "), câu kết mời liên hệ. ' +
    'Chỉ dùng thông tin được cung cấp, không bịa thông số. Văn bản thuần, không markdown.',
  );
  return String(out.description || '').trim();
}

// Tra cứu thông số thật của model trên Google (grounding) rồi viết bài giới thiệu chi tiết.
// Google Search không dùng chung được với responseJsonSchema -> yêu cầu JSON trong văn bản rồi tự tách.
async function researchProduct({ name, specs, category, price, condition }) {
  const prompt = [
    `Sản phẩm: ${name}`,
    category ? `Danh mục: ${category}` : '',
    condition ? `Tình trạng: ${condition}` : '',
    price ? `Giá bán tại cửa hàng: ${price} VNĐ` : '',
    specs ? `Thông tin cửa hàng đã có (ưu tiên giữ đúng, nhất là cấu hình cụ thể của máy này):\n${specs}` : '',
    '',
    'Hãy TÌM TRÊN GOOGLE thông số kỹ thuật chính thức của đúng model này (trang hãng, trang review / bán lẻ uy tín), rồi trả về DUY NHẤT một khối JSON:',
    '{"specs": "...", "description": "..."}',
    '- specs: thông số chi tiết, mỗi dòng "Tên: giá trị" (CPU, RAM, Ổ cứng, Màn hình, Card đồ họa, Cổng kết nối, Wifi/Bluetooth, Pin, Trọng lượng, Hệ điều hành...). Với máy có nhiều cấu hình, dùng cấu hình cửa hàng đã ghi; thông số không chắc thì bỏ qua, KHÔNG bịa.',
    '- description: bài giới thiệu tiếng Việt 250-400 từ, chuẩn SEO, giọng chuyên nghiệp thân thiện, gồm: đoạn mở đầu; các phần có tiêu đề ngắn viết HOA ở đầu dòng (THIẾT KẾ, HIỆU NĂNG, MÀN HÌNH, PIN & KẾT NỐI — chọn phần phù hợp loại sản phẩm); 3-5 gạch đầu dòng điểm nổi bật bắt đầu bằng "• "; đoạn "PHÙ HỢP VỚI" nói rõ đối tượng; câu kết mời liên hệ Chí Công Computer (Đà Nẵng). Văn bản thuần, không markdown, không dấu *, không link.',
  ].filter(Boolean).join('\n');

  const res = await withFallback((model, ai) => ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    config: {
      tools: [{ googleSearch: {} }],
      temperature: 0.3,
      systemInstruction: 'Bạn là chuyên viên nội dung của cửa hàng máy tính Chí Công Computer. Chỉ dùng thông tin tìm được từ nguồn đáng tin; không chắc thì không ghi.',
    },
  }));
  const text = (res.text || '').trim();
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw Object.assign(new Error('AI không trả về đúng định dạng, thử lại.'), { status: 502, expose: true });
  let out;
  try { out = JSON.parse(m[0]); } catch {
    // Một số model để xuống dòng thật trong chuỗi JSON -> thay bằng \n rồi đọc lại
    out = JSON.parse(m[0].replace(/"((?:[^"\\]|\\.)*)"/gs, (s, inner) => '"' + inner.replace(/\r?\n/g, '\\n') + '"'));
  }
  const clean = s => String(s || '').replace(/\*\*/g, '').replace(/^#+\s*/gm, '').trim();
  const chunks = (res.candidates && res.candidates[0] && res.candidates[0].groundingMetadata && res.candidates[0].groundingMetadata.groundingChunks) || [];
  const sources = [...new Map(chunks.filter(c => c.web && c.web.uri).map(c => [c.web.title || c.web.uri, { title: c.web.title || c.web.uri, uri: c.web.uri }])).values()].slice(0, 8);
  return { specs: clean(out.specs), description: clean(out.description), sources };
}

// Build PC: tra thông số chính thức của 1 linh kiện theo bộ trường của nhóm (fields: [[key, nhãn, gợi ý]])
async function researchPcPart({ name, category, condition, fields }) {
  const prompt = [
    `Linh kiện máy tính: ${name}`,
    `Nhóm: ${category}`,
    condition ? `Tình trạng: ${condition}` : '',
    '',
    'Hãy TÌM TRÊN GOOGLE thông số chính thức của đúng model này (ưu tiên trang của hãng sản xuất), rồi trả về DUY NHẤT một khối JSON:',
    '{"specs": {' + fields.map(([k]) => `"${k}": "..."`).join(', ') + '}, "summary": "...", "maker_url": "..."}',
    'Ý nghĩa các trường specs:',
    ...fields.map(([k, label, hint]) => `- ${k}: ${label}${hint ? ' (' + hint + ')' : ''}`),
    '- Giá trị ngắn gọn (VD "LGA1700", "DDR4", "650"). Trường chỉ số W/mm chỉ ghi số. Không chắc hoặc không áp dụng thì để chuỗi rỗng "", KHÔNG bịa.',
    '- Tên chung chung không rõ model (VD "RAM DDR4 8G 3200", "Main H310") thì điền thông số chung của loại đó, bỏ trống phần phụ thuộc hãng.',
    '- summary: 1-2 câu tiếng Việt giới thiệu điểm nổi bật và phù hợp nhu cầu gì (văn bản thuần, không markdown).',
    '- maker_url: link trang sản phẩm trên web hãng nếu tìm thấy, không có thì "".',
  ].filter(Boolean).join('\n');
  const res = await withFallback((model, ai) => ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    config: { tools: [{ googleSearch: {} }], temperature: 0.1, systemInstruction: 'Bạn là kỹ thuật viên phần cứng máy tính. Chỉ dùng thông tin tìm được từ nguồn đáng tin; không chắc thì để trống.' },
  }));
  const text = (res.text || '').trim();
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw Object.assign(new Error('AI không trả về đúng định dạng, thử lại.'), { status: 502, expose: true });
  let out;
  try { out = JSON.parse(m[0]); } catch {
    out = JSON.parse(m[0].replace(/"((?:[^"\\]|\\.)*)"/gs, (x, inner) => '"' + inner.replace(/\r?\n/g, ' ') + '"'));
  }
  const specs = {};
  for (const [k] of fields) {
    const v = out.specs && out.specs[k];
    if (v != null && String(v).trim() && !/^(n\/a|không rõ|unknown|-)$/i.test(String(v).trim())) specs[k] = String(v).replace(/\*\*/g, '').trim().slice(0, 200);
  }
  const chunks = (res.candidates && res.candidates[0] && res.candidates[0].groundingMetadata && res.candidates[0].groundingMetadata.groundingChunks) || [];
  const sources = [...new Map(chunks.filter(c => c.web && c.web.uri).map(c => [c.web.title || c.web.uri, { title: c.web.title || c.web.uri, uri: c.web.uri }])).values()].slice(0, 6);
  const maker = /^https?:\/\//.test(String(out.maker_url || '')) ? String(out.maker_url) : '';
  if (maker) sources.unshift({ title: 'Trang hãng', uri: maker });
  return { specs, summary: String(out.summary || '').replace(/\*\*/g, '').trim().slice(0, 600), sources };
}

// IC sửa chữa (main laptop / PC / VGA): tra chức năng + link datasheet trên Google
async function researchIc({ code, marking, note }) {
  const prompt = [
    `Mã IC: ${code}`,
    marking ? `Ký hiệu in trên chip: ${marking}` : '',
    note ? `Ghi chú của thợ: ${note}` : '',
    '',
    'Đây là IC dùng khi sửa mainboard laptop / PC / card màn hình. TÌM TRÊN GOOGLE đúng mã này (mã có thể viết tắt, sai hoa thường, thiếu tiền tố hãng như ISL/uP/RT),',
    'rồi trả về DUY NHẤT một khối JSON:',
    '{"function": "...", "maker": "...", "datasheet_url": "...", "confident": true}',
    '- function: chức năng ngắn gọn bằng tiếng Việt, tối đa ~120 ký tự, kiểu "IC sạc pin buck-boost NVDC (SMBus)", "IC điều khiển Vcore CPU Intel IMVP8 đa pha", "DrMOS 45A", "LDO 3A", "MOSFET kênh N 30V". Thêm nơi hay dùng trên main nếu biết (VD: nguồn 3V/5V, Vcore GPU, RAM).',
    '- maker: tên hãng sản xuất (VD Renesas, uPI, Richtek, onsemi, TI, MPS, GStek, Anpec, AOS), không rõ thì "".',
    '- datasheet_url: link trực tiếp tới file PDF datasheet hoặc trang sản phẩm chính thức của hãng. Chỉ ghi link bạn thực sự thấy trong kết quả tìm kiếm, KHÔNG tự đoán đường dẫn. Không có thì "".',
    '- confident: false nếu không tìm thấy thông tin khớp đúng mã này (chỉ đoán theo mã gần giống).',
    'Không bịa. Văn bản thuần, không markdown.',
  ].filter(Boolean).join('\n');
  const res = await withFallback((model, ai) => ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    config: { tools: [{ googleSearch: {} }], temperature: 0.1, systemInstruction: 'Bạn là kỹ thuật viên sửa mainboard. Chỉ dùng thông tin tìm được từ nguồn đáng tin; không chắc thì nói rõ.' },
  }));
  const m = (res.text || '').match(/\{[\s\S]*\}/);
  if (!m) throw Object.assign(new Error('AI không trả về đúng định dạng, thử lại.'), { status: 502, expose: true });
  let out;
  try { out = JSON.parse(m[0]); } catch {
    try { out = JSON.parse(m[0].replace(/"((?:[^"\\]|\\.)*)"/gs, (x, inner) => '"' + inner.replace(/\r?\n/g, ' ') + '"')); } catch {
      throw Object.assign(new Error('AI không trả về đúng định dạng, thử lại.'), { status: 502, expose: true });
    }
  }
  const clean = s => String(s || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  const chunks = (res.candidates && res.candidates[0] && res.candidates[0].groundingMetadata && res.candidates[0].groundingMetadata.groundingChunks) || [];
  const sources = [...new Map(chunks.filter(c => c.web && c.web.uri).map(c => [c.web.title || c.web.uri, { title: c.web.title || c.web.uri, uri: c.web.uri }])).values()].slice(0, 6);
  const url = clean(out.datasheet_url);
  return {
    function: clean(out.function).slice(0, 250),
    maker: clean(out.maker).slice(0, 60),
    datasheet_url: /^https?:\/\/\S+$/i.test(url) && !/vertexaisearch|google\.com\/(search|url)/i.test(url) ? url : '',
    confident: out.confident !== false,
    sources,
  };
}

// Tra cứu IC: chức năng, thông số chính, kiểu chân, datasheet, IC tương đương / thay thế được
// Chỉ có ký hiệu (marking code) thì AI xác định IC thật; ký hiệu trùng nhiều IC -> candidates
async function lookupIc({ code, marking, hint, known = [] }) {
  const prompt = [
    code ? `Mã IC cần tra: ${code}` : 'Không có mã IC — chỉ có ký hiệu in trên chip, hãy xác định đây là IC gì.',
    marking ? `Ký hiệu in trên chip (marking code / top mark): ${marking}` : '',
    hint ? `Thông tin thêm của thợ (kiểu chân, số chân, vị trí / mạch trên main, model main): ${hint}` : '',
    known.length ? `Danh sách IC của tiệm (thợ đã ghi tay) có ký hiệu này thuộc IC: ${known.join(', ')}. Kiểm tra IC này trước: nếu datasheet của nó có marking code khớp thì chọn nó; nếu không khớp thì vẫn đưa vào candidates.` : '',
    '',
    'Đây là IC trên mainboard laptop / PC / card màn hình, thợ cần tra để thay thế. Mã có thể viết tắt, sai hoa thường, thiếu tiền tố hãng, hoặc là marking code in trên chip.',
    'TÌM TRÊN GOOGLE (datasheet, trang hãng, diễn đàn sửa main như badcaps, vinafix, laptop-schematics) rồi trả về DUY NHẤT một khối JSON:',
    '{"code": "...", "maker": "...", "function": "...", "package": "...", "specs": ["..."], "usage": "...", "datasheet_url": "...",',
    ' "equivalents": [{"code": "...", "level": "drop-in|check|similar", "note": "..."}], "candidates": [{"code": "...", "maker": "...", "package": "...", "note": "..."}], "notes": "...", "confident": true}',
    '- code: mã IC đầy đủ, đúng chuẩn của hãng (VD "uP1666Q", "ISL9238HRTZ"). Nếu chỉ có ký hiệu thì ghi mã IC thật khớp nhất với ký hiệu đó (tra bảng marking code trong datasheet, các trang tra "SMD marking code"). Không xác định được thì "".',
    '- candidates: khi tra bằng ký hiệu (không có mã IC) LUÔN liệt kê các IC khác cũng có thể mang ký hiệu này (ký hiệu SMD ngắn hay trùng nhiều hãng / nhiều loại vỏ), tối đa 6, kèm kiểu vỏ và cách phân biệt (số chân, vỏ, mạch dùng) trong note. Có mã IC thì [].',
    '- Ký hiệu thường có phần mã ngày / lô sản xuất (VD "ADPJ" = AD + PJ, "7J=5A" có 7J... ) — tách phần nhận dạng ra khi tra.',
    '- function: chức năng ngắn gọn tiếng Việt (VD "IC sạc pin buck-boost NVDC, SMBus").',
    '- package: kiểu chân / vỏ (VD "TQFN-32 4x4", "WDFN-10 3x3"), không rõ thì "".',
    '- specs: 3–6 thông số chính, mỗi dòng ngắn (VD "Vào 3.8–24V", "Dòng ra 6A", "Tần số 500kHz").',
    '- usage: hay dùng ở mạch nào trên main (VD "nguồn 3V/5V ALW", "Vcore CPU", "sạc pin"), tiếng Việt.',
    '- datasheet_url: link PDF datasheet hoặc trang sản phẩm chính thức — chỉ link thực sự thấy trong kết quả tìm kiếm, KHÔNG đoán. Không có thì "".',
    '- equivalents: tối đa 8 IC thay thế được. level: "drop-in" = cùng chân cùng chức năng, thay thẳng; "check" = thường thay được nhưng cần kiểm tra (điện trở set, firmware, hậu tố); "similar" = cùng chức năng khác chân / khác thông số, chỉ để tham khảo. note: lý do / điều cần lưu ý, tiếng Việt ngắn. Chỉ ghi IC có căn cứ (datasheet ghi pin-compatible, bảng thay thế, thợ đã thay thành công); không có thì [].',
    '- notes: lưu ý khi thay (dễ chết do đâu, kiểm tra gì trước khi thay), tiếng Việt, tối đa 2 câu. Không có thì "".',
    '- confident: false nếu không tìm thấy đúng mã này.',
    'Không bịa. Văn bản thuần, không markdown.',
  ].filter(Boolean).join('\n');
  const res = await withFallback((model, ai) => ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    config: { tools: [{ googleSearch: {} }], temperature: 0.1, systemInstruction: 'Bạn là kỹ thuật viên sửa mainboard lâu năm. Chỉ dùng thông tin tìm được từ nguồn đáng tin; không chắc thì nói rõ, không bịa IC tương đương.' },
  }));
  const m = (res.text || '').match(/\{[\s\S]*\}/);
  const bad = () => Object.assign(new Error('AI không trả về đúng định dạng, thử lại.'), { status: 502, expose: true });
  if (!m) throw bad();
  let out;
  try { out = JSON.parse(m[0]); } catch {
    try { out = JSON.parse(m[0].replace(/"((?:[^"\\]|\\.)*)"/gs, (x, inner) => '"' + inner.replace(/\r?\n/g, ' ') + '"')); } catch { throw bad(); }
  }
  const clean = (s, n = 300) => String(s == null ? '' : s).replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  const chunks = (res.candidates && res.candidates[0] && res.candidates[0].groundingMetadata && res.candidates[0].groundingMetadata.groundingChunks) || [];
  const sources = [...new Map(chunks.filter(c => c.web && c.web.uri).map(c => [c.web.title || c.web.uri, { title: c.web.title || c.web.uri, uri: c.web.uri }])).values()].slice(0, 8);
  const url = clean(out.datasheet_url, 1000);
  return {
    code: clean(out.code, 80) || code || '',
    maker: clean(out.maker, 60),
    function: clean(out.function, 250),
    package: clean(out.package, 80),
    specs: (Array.isArray(out.specs) ? out.specs : []).map(x => clean(x, 120)).filter(Boolean).slice(0, 8),
    usage: clean(out.usage, 250),
    datasheet_url: /^https?:\/\/\S+$/i.test(url) && !/vertexaisearch|google\.com\/(search|url)/i.test(url) ? url : '',
    equivalents: (Array.isArray(out.equivalents) ? out.equivalents : []).map(e => ({
      code: clean(e && e.code, 80), level: ['drop-in', 'check', 'similar'].includes(e && e.level) ? e.level : 'check', note: clean(e && e.note, 250),
    })).filter(e => e.code && e.code.toLowerCase() !== String(code || out.code || '').toLowerCase()).slice(0, 8),
    candidates: (Array.isArray(out.candidates) ? out.candidates : []).map(c => ({
      code: clean(c && c.code, 80), maker: clean(c && c.maker, 60), package: clean(c && c.package, 80), note: clean(c && c.note, 250),
    })).filter(c => c.code && c.code.toLowerCase() !== String(out.code || '').toLowerCase()).slice(0, 6),
    notes: clean(out.notes, 400),
    confident: out.confident !== false,
    sources,
  };
}

async function translateProduct({ name, desc }) {
  const lang = { type: 'object', properties: { name: { type: 'string' }, desc: { type: 'string' } }, required: ['name', 'desc'] };
  return generateJson(
    [{ text: JSON.stringify({ name, desc: desc || '' }) }],
    { type: 'object', properties: { en: lang, ru: lang, zh: lang }, required: ['en', 'ru', 'zh'] },
    'Dịch tên và mô tả sản phẩm máy tính từ tiếng Việt sang tiếng Anh (en), tiếng Nga (ru), tiếng Trung giản thể (zh). ' +
    'Giữ nguyên tên thương hiệu, mã model, thông số kỹ thuật và ký tự "• ". Giữ nguyên xuống dòng.',
  );
}

// ---- Hóa đơn VAT ----
const INVOICE_SCHEMA = {
  type: 'object',
  properties: {
    invoice_symbol: { type: 'string', description: 'Ký hiệu hóa đơn, ví dụ 1C24TAA' },
    invoice_number: { type: 'string' },
    invoice_date: { type: 'string', description: 'YYYY-MM-DD' },
    seller_name: { type: 'string' }, seller_tax_id: { type: 'string' },
    buyer_name: { type: 'string' }, buyer_tax_id: { type: 'string' },
    subtotal: { type: 'number', description: 'Tổng tiền trước thuế (VNĐ)' },
    vat_amount: { type: 'number' },
    total_amount: { type: 'number', description: 'Tổng thanh toán (VNĐ)' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' }, unit: { type: 'string' },
          quantity: { type: 'number' }, unit_price: { type: 'number' },
          amount: { type: 'number', description: 'Thành tiền trước thuế' }, vat_rate: { type: 'string' },
        },
        required: ['name'],
      },
    },
  },
  required: ['invoice_number', 'items'],
};

async function extractInvoice(buffer, mimeType) {
  const parts = mimeType.includes('xml') || mimeType.startsWith('text/')
    ? [{ text: 'Nội dung XML hóa đơn:\n' + buffer.toString('utf8').slice(0, 200000) }]
    : [{ inlineData: { mimeType, data: buffer.toString('base64') } }];
  parts.push({ text: 'Bóc tách thông tin hóa đơn giá trị gia tăng (VAT) Việt Nam này.' });
  return generateJson(parts, INVOICE_SCHEMA,
    'Bạn bóc tách hóa đơn điện tử Việt Nam (MISA, Viettel, FPT, VNPT, FastCA, BKAV, EasyInvoice...). ' +
    'Số tiền là số nguyên VNĐ (bỏ dấu chấm phân cách nghìn). Ngày dạng YYYY-MM-DD. ' +
    'Chỉ liệt kê dòng hàng hóa/dịch vụ thật, bỏ dòng chiết khấu/ghi chú. Không đoán nếu không có, để trống.');
}

// ---- Hóa đơn / phiếu xuất của nhà cung cấp → nhập kho (trang Nhập kho, nút "Đọc ảnh hóa đơn") ----
const STOCK_INVOICE_SCHEMA = {
  type: 'object',
  properties: {
    supplier: { type: 'string', description: 'Tên bên bán / nhà phân phối (người xuất hóa đơn), không phải bên mua' },
    invoice_date: { type: 'string', description: 'YYYY-MM-DD' },
    prices_include_vat: { type: 'boolean', description: 'true nếu đơn giá in trên chứng từ đã gồm VAT' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Tên hàng đầy đủ như trên chứng từ (hãng, model, dung lượng...)' },
          quantity: { type: 'number' },
          unit_price: { type: 'number', description: 'Đơn giá 1 món (VNĐ) đúng như in trên chứng từ, sau chiết khấu nếu có' },
          vat_rate: { type: 'number', description: 'Thuế suất VAT % của dòng (0, 5, 8, 10); không có thì 0' },
          serials: { type: 'array', items: { type: 'string' }, description: 'Các số serial / IMEI của dòng này nếu có ghi' },
          warranty_months: { type: 'number', description: 'Thời hạn bảo hành (tháng) nếu có ghi; 1 năm = 12' },
        },
        required: ['name', 'quantity'],
      },
    },
  },
  required: ['items'],
};

// files: [{ buffer, mimeType }] — các trang của cùng 1 chứng từ
async function extractStockInvoice(files) {
  const parts = files.map(f => ({ inlineData: { mimeType: f.mimeType, data: f.buffer.toString('base64') } }));
  parts.push({ text: `Đây là ${files.length > 1 ? files.length + ' trang của 1' : '1'} chứng từ mua hàng (hóa đơn, phiếu xuất kho, phiếu giao hàng hoặc báo giá) của nhà phân phối linh kiện máy tính. Liệt kê hàng hóa để nhập kho.` });
  return generateJson(parts, STOCK_INVOICE_SCHEMA,
    'Bạn bóc tách chứng từ mua hàng Việt Nam (in, viết tay hoặc ảnh chụp màn hình) cho cửa hàng máy tính. ' +
    'Số tiền là số nguyên VNĐ (bỏ dấu chấm phân cách nghìn; "1.250k" = 1250000; "1tr2" = 1200000). Ngày dạng YYYY-MM-DD. ' +
    'Mỗi dòng hàng hóa 1 phần tử; bỏ dòng tổng cộng, chiết khấu, phí vận chuyển, ghi chú. Serial ghi dưới dòng hàng nào thì thuộc dòng đó. ' +
    'Đọc không rõ hoặc không có thì để trống, tuyệt đối không bịa.');
}

// ---- Dịch (trang Dịch): Việt ↔ Anh / Nga / Trung; nhập chữ hoặc giọng nói (file ghi âm) ----
const LANG_NAMES = { vi: 'tiếng Việt', en: 'tiếng Anh', ru: 'tiếng Nga', zh: 'tiếng Trung (giản thể)' };
const TRANSLATE_SCHEMA = {
  type: 'object',
  properties: {
    source_text: { type: 'string', description: 'Văn bản gốc (với giọng nói: lời nói đã chép lại đúng ngôn ngữ người nói)' },
    detected: { type: 'string', enum: ['vi', 'en', 'ru', 'zh', 'other'], description: 'Ngôn ngữ của văn bản gốc' },
    translation: { type: 'string', description: 'Bản dịch sang ngôn ngữ đích' },
    pronunciation: { type: 'string', description: 'Phiên âm bản dịch: pinyin có dấu thanh nếu đích là tiếng Trung, phiên âm Latin nếu đích là tiếng Nga; còn lại để trống' },
  },
  required: ['source_text', 'detected', 'translation'],
};
const translateSystem = (from, to) =>
  `Bạn là phiên dịch viên của cửa hàng máy tính / sửa chữa laptop Chí Công Computer (Đà Nẵng), dịch hội thoại với khách nước ngoài. ` +
  `Ngôn ngữ nguồn: ${from === 'auto' ? 'tự nhận biết' : LANG_NAMES[from]}. Ngôn ngữ đích: ${LANG_NAMES[to]}. ` +
  `Nếu văn bản gốc vốn đã là ${LANG_NAMES[to]} thì dịch sang tiếng Việt thay vào đó. ` +
  'Dịch tự nhiên, lịch sự, đúng ngữ cảnh mua bán và sửa chữa máy tính; giữ nguyên tên hãng, model, số serial, giá tiền, số điện thoại. ' +
  'Thuật ngữ kỹ thuật (RAM, SSD, mainboard, BIOS…) dùng cách gọi phổ biến ở ngôn ngữ đích. Chỉ trả bản dịch, không giải thích thêm.';
async function translateText({ text, from = 'auto', to = 'en' }) {
  return generateJson([{ text: String(text) }], TRANSLATE_SCHEMA, translateSystem(from, to));
}
// Giọng nói: chép lại lời nói rồi dịch (1 lần gọi). audio: { buffer, mimeType }
async function translateAudio({ buffer, mimeType, from = 'auto', to = 'en' }) {
  return generateJson([
    { inlineData: { mimeType, data: buffer.toString('base64') } },
    { text: 'Chép lại chính xác lời nói trong đoạn ghi âm (source_text, đúng ngôn ngữ người nói), rồi dịch. Không nghe rõ lời nào thì để source_text và translation trống.' },
  ], TRANSLATE_SCHEMA, translateSystem(from, to));
}

// ---- Chat có gọi công cụ (Zalo Bot): AI tự gọi hàm tra dữ liệu, ta chạy hàm rồi trả kết quả cho AI viết câu trả lời ----
// tools: [{ name, description, parameters (JSON Schema) }]; run(name, args) → object kết quả (chạy đồng bộ / async)
// history: [{ role: 'user' | 'model', text }] các lượt trước. Tối đa maxSteps lượt gọi hàm. forceTool: lượt đầu bắt buộc gọi hàm.
async function chatWithTools({ system, history = [], text, tools = [], run, maxSteps = 5, forceTool = false, models }) {
  const contents = [...history.map(h => ({ role: h.role, parts: [{ text: h.text }] })), { role: 'user', parts: [{ text }] }];
  const decl = tools.length ? [{ functionDeclarations: tools.map(t => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }] : undefined;
  const used = [];
  for (let step = 0; ; step++) {
    const last = step >= maxSteps || !decl;
    const mode = last ? 'NONE' : forceTool && step === 0 ? 'ANY' : null; // ANY = bắt buộc gọi hàm ở lượt đầu
    const res = await withFallback((model, ai) => ai.models.generateContent({
      model, contents,
      config: { systemInstruction: system, temperature: 0.2, ...(decl ? { tools: decl } : {}), ...(decl && mode ? { toolConfig: { functionCallingConfig: { mode } } } : {}) },
    }), models);
    const calls = res.functionCalls || [];
    if (!calls.length || last) return { text: (res.text || '').trim(), used };
    contents.push(res.candidates[0].content);
    const parts = [];
    for (const c of calls) {
      let result;
      try { result = await run(c.name, c.args || {}); } catch (e) { result = { loi: e.message }; }
      used.push(c.name + JSON.stringify(c.args || {}).slice(0, 120));
      parts.push({ functionResponse: { id: c.id, name: c.name, response: { result } } });
    }
    contents.push({ role: 'user', parts });
  }
}

module.exports = { isEnabled, chatWithTools, writeProductDescription, researchProduct, researchPcPart, researchIc, lookupIc, translateProduct, extractInvoice, extractStockInvoice, translateText, translateAudio, LANG_NAMES };

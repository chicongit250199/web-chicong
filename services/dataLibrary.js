'use strict';
// Thư viện BIOS / Schematic / Boardview trên Data Server (/srv/data/chia-se): chỉ mục tên file + thư mục trong RAM,
// tìm theo mã main / mã máy (bỏ dấu, bỏ ký tự đặc biệt: "LA-K491P" = "la k491p" = "LAK491P").
// Dùng cho Đào tạo - HTKT → Tra cứu. Chỉ đọc, không sửa gì trên ổ.
const fs = require('fs');
const path = require('path');

const MOUNT = process.env.DATA_MOUNT || '/srv/data';
const SHARE_DIR = path.join(MOUNT, 'chia-se');
const SHARE_UNC = '\\\\192.168.1.199\\Data';
// Chỉ mục + cho tải: mọi thư mục ở gốc Data Server trừ các thư mục dưới (đổi tên thư mục không phải sửa code)
const NOT_ROOTS = new Set(['PDF', 'Data', 'lost+found']);
function roots() {
  try { return fs.readdirSync(SHARE_DIR, { withFileTypes: true }).filter(e => e.isDirectory() && !NOT_ROOTS.has(e.name) && !HIDE.test(e.name) && !e.name.startsWith('.')).map(e => e.name).sort(); }
  catch { return []; }
}
const SKIP = new Set(['BIOS/BIOS BACKUP']);            // không đưa vào kết quả tìm ở Tra cứu (bản dump máy khách, trùng lặp) — Fix BIOS vẫn tìm được
const TTL = 10 * 60e3;                                 // chỉ mục cũ hơn 10 phút → quét lại (chạy nền)
const HIDE = /(_StatusRegVal|\.DeleteThisExt)$|^(Thumbs\.db|desktop\.ini|\.DS_Store)$|^\._/i;

const KINDS = { bios: 'BIOS', schematic: 'Schematic', boardview: 'Boardview', datasheet: 'Datasheet', other: 'Khác' };
const BV_EXT = new Set(['cad', 'brd', 'fz', 'bdv', 'bv', 'tvw', 'asc', 'gr', 'bvr', 'obdata', 'pcb', 'bom']);
const BIOS_EXT = new Set(['bin', 'rom', 'cap', 'fd', 'hex', 'wph', 'exe']);

const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]/g, '');
const ext = name => (name.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();

function kindOf(rel) {
  const e = ext(rel); const low = rel.toLowerCase();
  if (low.includes('/datasheet/')) return 'datasheet';
  if (BV_EXT.has(e) || /\/boardview\//.test(low)) return 'boardview';
  if (low.startsWith('bios/')) return 'bios';
  if (BIOS_EXT.has(e) && e !== 'exe') return 'bios';
  if (/boardview|\bbrd\b/.test(low.split('/').pop())) return 'boardview';
  return ['jpg', 'jpeg', 'png', 'txt', 'exe'].includes(e) ? 'other' : 'schematic'; // thư mục Schematic & Boardview
}

let idx = null;        // { at, files: [{rel, name, size, mtime, n, kind}], dirs: Map(rel → n), counts }
let building = null;

async function walk(rel, files, dirs, skip) {
  let ents;
  try { ents = await fs.promises.readdir(path.join(SHARE_DIR, rel), { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (HIDE.test(e.name)) continue;
    const r = rel + '/' + e.name;
    if (e.isDirectory()) { dirs.set(r, norm(r)); await walk(r, files, dirs, skip || SKIP.has(r)); }
    else if (e.isFile()) {
      let st; try { st = await fs.promises.stat(path.join(SHARE_DIR, r)); } catch { continue; }
      files.push({ rel: r, name: e.name, size: st.size, mtime: st.mtimeMs, n: norm(r), nb: norm(e.name), kind: kindOf(r), ...(skip ? { skip: true } : {}) });
    }
  }
}

function build() {
  if (building) return building;
  building = (async () => {
    const t0 = Date.now();
    if (!fs.existsSync(SHARE_DIR)) throw Object.assign(new Error('Data Server chưa gắn (' + SHARE_DIR + ')'), { status: 503 });
    const files = []; const dirs = new Map();
    const rs = roots();
    for (const r of rs) { dirs.set(r, norm(r)); await walk(r, files, dirs); }
    const counts = {}; files.forEach(f => { if (!f.skip) counts[f.kind] = (counts[f.kind] || 0) + 1; });
    idx = { at: Date.now(), ms: Date.now() - t0, files, dirs, counts, roots: rs, total: files.filter(f => !f.skip).length };
    return idx;
  })().finally(() => { building = null; });
  return building;
}

// Chỉ mục hiện có; cũ thì quét lại nền (vẫn trả bản cũ), chưa có thì chờ quét lần đầu
async function index(force) {
  if (!idx || force) return build();
  if (Date.now() - idx.at > TTL) build().catch(e => console.error('[dataLibrary]', e.message));
  return idx;
}

// Tìm: mọi từ khóa phải có trong đường dẫn. File nằm trong thư mục mà tên thư mục đã khớp đủ từ khóa → gộp thành 1 dòng thư mục.
// under: chỉ tìm trong 1 thư mục (VD 'BIOS'); withSkipped: tìm cả thư mục SKIP (BIOS BACKUP)
async function search(q, { kind = '', limit = 150, under = '', withSkipped = false } = {}) {
  const tokens = [...new Set(String(q || '').split(/\s+/).map(norm).filter(Boolean))].slice(0, 8);
  if (!tokens.length) return { items: [], total: 0 };
  const ix = await index();
  const all = s => tokens.every(t => s.includes(t));
  const folders = new Map(); const items = [];
  for (const f of ix.files) {
    if (kind && f.kind !== kind) continue;
    if (f.skip && !withSkipped) continue;
    if (under && !f.rel.startsWith(under + '/')) continue;
    if (!all(f.n)) continue;
    // thư mục cao nhất (dưới 2 cấp gốc, VD "BIOS/BIOS DOWNLOAD") mà đường dẫn của nó đã khớp đủ
    const parts = f.rel.split('/'); let top = null;
    for (let i = 3; i < parts.length; i++) { const d = parts.slice(0, i).join('/'); if (all(ix.dirs.get(d) || '')) { top = d; break; } }
    if (top) {
      let g = folders.get(top);
      if (!g) { g = { dir: true, rel: top, name: parts[top.split('/').length - 1], n: 0, size: 0, kinds: {}, mtime: 0 }; folders.set(top, g); items.push(g); }
      g.n++; g.size += f.size; g.kinds[f.kind] = (g.kinds[f.kind] || 0) + 1; g.mtime = Math.max(g.mtime, f.mtime);
    } else items.push(f);
  }
  // xếp: từ khóa nằm ngay trong tên (file / thư mục) trước, rồi đường dẫn ngắn
  const score = it => { const nb = it.dir ? norm(it.name) : it.nb; return tokens.filter(t => nb.includes(t)).length * 10 + (nb === tokens.join('') ? 5 : 0); };
  items.forEach(it => { it.score = score(it); it.folder = it.rel.split('/').slice(0, -1).join('/'); });
  items.sort((a, b) => b.score - a.score || a.rel.split('/').length - b.rel.split('/').length || a.rel.localeCompare(b.rel));
  return { items: items.slice(0, limit), total: items.length, tokens };
}

// Đường dẫn tương đối an toàn (trong ROOTS, không thoát ra ngoài, kể cả qua liên kết) → đường dẫn tuyệt đối
function resolve(rel) {
  rel = String(rel || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!rel || rel.split('/').some(p => p === '..' || p === '.' || p === '')) return null;
  const rs = roots();
  if (!rs.includes(rel.split('/')[0])) return null;
  const abs = path.join(SHARE_DIR, rel);
  try {
    const real = fs.realpathSync(abs); const base = fs.realpathSync(SHARE_DIR);
    if (!rs.some(r => real === path.join(base, r) || real.startsWith(path.join(base, r) + path.sep))) return null;
  } catch { return null; }
  return { rel, abs };
}

// Xem 1 thư mục (đọc thẳng ổ, không qua chỉ mục)
async function listDir(rel) {
  const r = resolve(rel);
  if (!r) return null;
  const ents = await fs.promises.readdir(r.abs, { withFileTypes: true });
  const out = [];
  for (const e of ents) {
    if (HIDE.test(e.name)) continue;
    const c = r.rel + '/' + e.name;
    if (e.isDirectory()) { const st = await fs.promises.stat(path.join(r.abs, e.name)).catch(() => null); out.push({ dir: true, rel: c, name: e.name, mtime: st ? st.mtimeMs : 0 }); }
    else if (e.isFile()) { const st = await fs.promises.stat(path.join(r.abs, e.name)).catch(() => null); if (st) out.push({ rel: c, name: e.name, size: st.size, mtime: st.mtimeMs, kind: kindOf(c) }); }
  }
  // ngày của thư mục = file mới nhất bên trong (theo chỉ mục; ngày thư mục trên ổ đổi khi chép dữ liệu nên không đáng tin)
  if (idx && out.some(e => e.dir)) {
    const newest = new Map(), pre = r.rel + '/', depth = r.rel.split('/').length + 1;
    for (const f of idx.files) {
      if (!f.rel.startsWith(pre)) continue;
      const d = f.rel.split('/').slice(0, depth).join('/');
      if (d !== f.rel && f.mtime > (newest.get(d) || 0)) newest.set(d, f.mtime);
    }
    out.forEach(e => { if (e.dir && newest.has(e.rel)) e.mtime = newest.get(e.rel); });
  }
  out.sort((a, b) => (b.dir ? 1 : 0) - (a.dir ? 1 : 0) || a.name.localeCompare(b.name, 'vi', { numeric: true }));
  return { rel: r.rel, items: out };
}

const unc = rel => SHARE_UNC + '\\' + String(rel).replace(/\//g, '\\');
const status = () => idx ? { files: idx.total, counts: idx.counts, at: idx.at, ms: idx.ms, roots: idx.roots } : null;

module.exports = { search, listDir, resolve, index, status, unc, norm, kindOf, ext, KINDS, roots, SHARE_DIR };

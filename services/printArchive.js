'use strict';
// Lưu bản PDF của phiếu / hợp đồng in ra máy in A4 (HP P2035) vào Data Server: \\192.168.1.199\Data\PDF\<Nhóm>\<YYYY-MM>\
// Gọi sau khi gửi lệnh in thành công; lỗi lưu chỉ ghi log, không làm hỏng lượt in.
// Ổ chưa gắn thì bỏ qua (không ghi nhầm vào thư mục trống trên ổ hệ thống). Server thử (BACKUP_DISABLED=true) không lưu,
// trừ khi đặt PRINT_ARCHIVE_DIR.
const fs = require('fs');
const path = require('path');

const MOUNT = process.env.DATA_MOUNT || '/srv/data';
const ROOT = process.env.PRINT_ARCHIVE_DIR || (process.env.BACKUP_DISABLED === 'true' ? '' : path.join(MOUNT, 'chia-se', 'PDF'));
const SHARE = '\\\\192.168.1.199\\Data\\PDF';

// loại phiếu → thư mục nhóm (không dấu cho đồng bộ với các thư mục khác trên Data Server)
const GROUPS = {
  sale: 'Hoa don thanh toan', return: 'Hoa don thanh toan',
  intake: 'Phieu nhan may', quote: 'Bao gia Build PC',
  contract: 'Hop dong mua ban', handover: 'Bien ban ban giao',
  purchase: 'Bang ke mua hang', ship: 'Phieu gui hang',
};

function mounted() {
  if (!ROOT.startsWith(MOUNT + '/')) return true; // PRINT_ARCHIVE_DIR ngoài ổ dữ liệu (thử nghiệm)
  try { return fs.readFileSync('/proc/self/mounts', 'utf8').split('\n').some(l => l.split(' ')[1] === MOUNT); } catch { return false; }
}

// Tên file hợp lệ trên Windows: bỏ ký tự cấm, gộp khoảng trắng, không kết thúc bằng dấu chấm / cách
const clean = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 120);

// Giờ VN
const vnNow = () => new Date(Date.now() + 7 * 3600e3).toISOString();

/**
 * @param {string} kind  khóa trong GROUPS
 * @param {string} name  phần tên file (mã phiếu, tên khách…)
 * @param {Buffer|Uint8Array} pdf
 * @param {{ unique?: boolean }} opt  unique: thêm giờ phút vào tên (giấy tờ không có mã riêng) — mặc định in lại cùng ngày thì ghi đè
 * @returns {Promise<string|null>} đường dẫn mạng của file đã lưu, hoặc null nếu không lưu
 */
async function save(kind, name, pdf, { unique = false } = {}) {
  if (!ROOT || !GROUPS[kind]) return null;
  try {
    if (!mounted()) { console.error('[print-pdf] Data Server chưa gắn — không lưu PDF'); return null; }
    const now = vnNow();
    const dir = path.join(ROOT, GROUPS[kind], now.slice(0, 7));
    const base = clean(`${now.slice(0, 10)}${unique ? ' ' + now.slice(11, 16).replace(':', 'h') : ''} ${clean(name) || 'Phieu'}`);
    await fs.promises.mkdir(dir, { recursive: true, mode: 0o2775 });
    const file = path.join(dir, base + '.pdf');
    const tmp = file + '.tmp-' + process.pid;
    await fs.promises.writeFile(tmp, Buffer.from(pdf), { mode: 0o664 });
    await fs.promises.chmod(tmp, 0o664); // umask có thể bớt quyền nhóm: Samba (user data) phải đọc / xóa được
    await fs.promises.rename(tmp, file);
    const rel = path.relative(ROOT, file);
    console.log(`[print-pdf] lưu ${rel}`);
    return SHARE + '\\' + rel.split(path.sep).join('\\');
  } catch (e) {
    console.error('[print-pdf] lưu PDF lỗi:', e.message);
    return null;
  }
}

module.exports = { save, GROUPS, ROOT };

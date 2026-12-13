'use strict';
// Menu chức năng, chia nhóm theo nghiệp vụ. key dùng để đánh dấu mục đang mở (res.locals.nav).
// roles: ai thấy mục đó ('staff' = nhân viên, 'manager' = quản lý). Quản lý có toàn quyền nghiệp vụ của nhân viên.
const GROUPS = [
  // Sắp theo luồng công việc của cửa hàng. Quản lý thấy nhóm Tài chính đầu tiên (trang chủ của quản lý là Doanh thu),
  // nhân viên không thấy nhóm này nên mở ra là nhóm Sửa chữa.
  {
    title: 'Tài chính',
    items: [
      // 1 mục Doanh thu gồm tab Hôm nay / Thống kê / Chi phí / Công nợ
      { key: 'm-home', also: ['m-revenue', 'm-expenses', 'm-debts'], href: '/manager', icon: 'chart', label: 'Doanh thu - Chi phí', kw: 'cong no thong ke', roles: ['manager'] },
      { key: 'm-vat', href: '/manager/vat', icon: 'receipt', label: 'Hóa đơn VAT', kw: 'kho hoa don vat thue', roles: ['manager'] },
    ],
  },
  {
    title: 'Sửa chữa',
    items: [
      // Bảng công việc = task mới + task của tôi
      { key: 'home', href: '/staff', icon: 'home', label: 'Bảng công việc', kw: 'tong quan', roles: ['staff', 'manager'] },
      // Nhận - Trả: tab Nhận máy / Trả máy
      { key: 'm-intake', also: ['task-new', 'return'], href: '/staff/tasks/new', icon: 'inbox', label: 'Nhận - Trả máy', badge: 'ready', roles: ['staff', 'manager'] },
      // 1 mục gồm các tab Chưa làm / Được giao / Đang làm / Quá hạn / Chờ trả / Đã trả / Tất cả (+ Phân task cho quản lý)
      { key: 'm-tasks', href: '/staff/tasks?view=pending', icon: 'list', label: 'Quản lý task', badge: 'taskMenu', roles: ['staff', 'manager'] },
      { key: 'partners', href: '/staff/partners', icon: 'users', label: 'Khách đối tác', roles: ['staff', 'manager'] },
      { key: 'tech-stats', href: '/staff/tech-stats', icon: 'chart', label: 'Thống kê kỹ thuật', kw: 'ky thuat vien hieu suat hoa hong thoi gian sua bao hanh xep hang', roles: ['manager'] },
    ],
  },
  {
    title: 'Bán hàng & Kho',
    items: [
      { key: 'sell', href: '/staff/sell', icon: 'cart', label: 'Bán hàng / Dịch vụ', roles: ['staff', 'manager'] },
      { key: 'installment', href: '/staff/installment', icon: 'calendar', label: 'Tính trả góp', kw: 'tra gop lai suat he so gop hang thang', roles: ['staff', 'manager'] },
      // 1 mục gồm tab Tồn kho / Đã bán / Nhập kho / Tra cứu bảo hành (also: các trang con vẫn sáng mục này)
      { key: 'm-inventory', also: ['inventory', 'inventory-new', 'search', 'ic'], href: '/staff/inventory', icon: 'archive', label: 'Quản lý kho', roles: ['staff', 'manager'] },
      // 1 mục Build PC + Giá Linh Kiện (2 trang có nút qua lại; nhân viên xem giá ở /staff/pc-parts)
      { key: 'm-build', also: ['build', 'm-pc-parts', 'pc-parts-view'], href: '/staff/build', icon: 'desktop', label: 'Build PC - Giá linh kiện', kw: 'bao gia cau hinh', roles: ['staff', 'manager'] },
      { key: 'product-new', href: '/staff/products/new', icon: 'upload', label: 'Đăng sản phẩm web', kw: 'website', roles: ['staff'] },
      // Quản lý: 1 mục gồm danh sách sửa (mặc định), Chờ duyệt, nút Đăng sản phẩm
      { key: 'm-products', href: '/manager/products', icon: 'upload', label: 'Sản phẩm website', kw: 'dang san pham duyet', badge: 'productsPending', roles: ['manager'] },
    ],
  },
  {
    title: 'Hỗ trợ KT',
    items: [
      // tab Tra cứu (thư viện + disk server + Telegram/web) / Tài liệu học / Cầu phân áp / Nguồn tra cứu (quản lý)
      { key: 'training', href: '/staff/training', icon: 'book', label: 'Hỗ trợ KT', kw: 'ho tro ky thuat htkt dao tao hoc tai lieu tra cuu bios schematic boardview data server telegram', roles: ['staff', 'manager', 'trainee'] },
    ],
  },
  {
    title: 'Công cụ',
    items: [
      { key: 'bios', href: '/staff/bios', icon: 'cpu', label: 'Fix BIOS', kw: 'bios dump me gbe mac chep vung donor so sanh flash descriptor rom bin', roles: ['staff', 'manager'] },
      { key: 'dcmon', href: '/staff/dcmon', icon: 'zap', label: 'DC Monitor', kw: 'do ap dien ap nguon dc ina226 esp32 kenh 3v3 5v 12v', roles: ['staff', 'manager'] },
      { key: 'print', href: '/staff/print/contract', icon: 'printer', label: 'Hợp đồng - In', kw: 'in tai lieu phieu gui hang in file may in hop dong bang ke', roles: ['staff', 'manager'] },
      { key: 'm-system', also: ['m-users', 'm-zalo', 'm-import'], href: '/manager/system', icon: 'cpu', label: 'Hệ thống', kw: 'cai dat quan tri', roles: ['manager'] },
    ],
  },
];

// Trang con (tab) — chỉ hiện khi gõ tìm ở ô "Tìm chức năng" đầu menu. kw: từ khóa thêm (không dấu)
const EXTRAS = [
  { label: 'Nhận máy', parent: 'Nhận - Trả máy', href: '/staff/tasks/new', icon: 'inbox', kw: 'phieu nhan may tiep nhan', roles: ['staff', 'manager'] },
  { label: 'Trả máy', parent: 'Nhận - Trả máy', href: '/staff/return', icon: 'checkCircle', kw: 'giao may tra khach', roles: ['staff', 'manager'] },
  { label: 'Task quá hạn', parent: 'Quản lý task', href: '/staff/tasks?view=overdue', icon: 'alert', kw: 'qua han tre', roles: ['staff', 'manager'] },
  { label: 'Task đang làm', parent: 'Quản lý task', href: '/staff/tasks?view=processing', icon: 'wrench', kw: 'dang sua', roles: ['staff', 'manager'] },
  { label: 'Máy đã trả', parent: 'Quản lý task', href: '/staff/tasks?view=completed', icon: 'checkCircle', kw: 'da tra lich su', roles: ['staff', 'manager'] },
  { label: 'Phân task', parent: 'Quản lý task', href: '/manager/assign', icon: 'userCheck', kw: 'giao viec phan cong', roles: ['manager'] },
  { label: 'Nhập kho', parent: 'Quản lý kho', href: '/staff/inventory/new', icon: 'plusSquare', kw: 'them hang nhap hang', roles: ['staff', 'manager'] },
  { label: 'Hàng đã bán', parent: 'Quản lý kho', href: '/staff/inventory?tab=sold', icon: 'archive', kw: 'da ban', roles: ['staff', 'manager'] },
  { label: 'IC sửa chữa', parent: 'Quản lý kho', href: '/staff/ic', icon: 'cpu', kw: 'ic chip linh kien', roles: ['staff', 'manager'] },
  { label: 'Tra cứu IC', parent: 'Quản lý kho', href: '/staff/ic/lookup', icon: 'search', kw: 'ic datasheet tuong duong ky hieu', roles: ['staff', 'manager'] },
  { label: 'Tra cứu bảo hành', parent: 'Quản lý kho', href: '/staff/search', icon: 'search', kw: 'bao hanh serial', roles: ['staff', 'manager'] },
  { label: 'Hợp đồng mua bán', parent: 'Hợp đồng - In', href: '/staff/print/contract', icon: 'edit', kw: 'hop dong mua ban thu mua may cu', roles: ['staff', 'manager'] },
  { label: 'Bảng kê mua hàng', parent: 'Hợp đồng - In', href: '/staff/print/purchase-list', icon: 'list', kw: 'bang ke thu mua khong hoa don 02/tndn 01/tndn cong ty thue', roles: ['staff', 'manager'] },
  { label: 'Biên bản bàn giao', parent: 'Hợp đồng - In', href: '/staff/print/handover', icon: 'check', kw: 'bien ban ban giao hang hoa cong ty giao nhan', roles: ['staff', 'manager'] },
  { label: 'PDF đã lưu', parent: 'Hợp đồng - In', href: '/staff/print/pdf', icon: 'archive', kw: 'pdf da luu hoa don thanh toan hop dong bien ban bang ke bao gia data server', roles: ['staff', 'manager'] },
  { label: 'Phiếu gửi hàng', parent: 'Hợp đồng - In', href: '/staff/print', icon: 'box', kw: 'phieu gui hang ship', roles: ['staff', 'manager'] },
  { label: 'In tài liệu', parent: 'Hợp đồng - In', href: '/staff/print#file', icon: 'upload', kw: 'in file pdf anh', roles: ['staff', 'manager'] },
  { label: 'Tra cứu BIOS / Schematic', parent: 'Hỗ trợ KT', href: '/staff/training?tab=lookup', icon: 'search', kw: 'bios schematic boardview datasheet data server ma main ma may telegram', roles: ['staff', 'manager', 'trainee'] },
  { label: 'Giáo trình sửa main', parent: 'Hỗ trợ KT', href: '/staff/training?tab=course', icon: 'book', kw: 'giao trinh hoc sua main tu tro mosfet nguon xung bios', roles: ['staff', 'manager', 'trainee'] },
  { label: 'Tài liệu học', parent: 'Hỗ trợ KT', href: '/staff/training?tab=docs', icon: 'book', kw: 'dao tao bai hoc huong dan', roles: ['staff', 'manager', 'trainee'] },
  { label: 'Hướng dẫn sử dụng web', parent: 'Hỗ trợ KT', href: '/staff/training?tab=guide', icon: 'book', kw: 'hdsd huong dan su dung web cach dung chuc nang video', roles: ['staff', 'manager'] },
  { label: 'Tính cầu phân áp', parent: 'Hỗ trợ KT', href: '/staff/training?tab=calc', icon: 'cpu', kw: 'cau phan ap dien tro vout feedback ma dien tro', roles: ['staff', 'manager', 'trainee'] },
  { label: 'Thống kê doanh thu', parent: 'Doanh thu - Chi phí', href: '/manager/revenue', icon: 'chart', kw: 'thong ke bao cao', roles: ['manager'] },
  { label: 'Chi phí', parent: 'Doanh thu - Chi phí', href: '/manager/expenses', icon: 'cash', kw: 'chi phi chi tieu', roles: ['manager'] },
  { label: 'Công nợ', parent: 'Doanh thu - Chi phí', href: '/manager/debts', icon: 'bank', kw: 'no cong no', roles: ['manager'] },
  { label: 'Sản phẩm chờ duyệt', parent: 'Sản phẩm website', href: '/manager/products?tab=pending', icon: 'upload', kw: 'duyet', roles: ['manager'] },
  { label: 'Trang chủ website', parent: 'Sản phẩm website', href: '/manager/homepage', icon: 'home', kw: 'website trang chu', roles: ['manager'] },
  { label: 'Máy in & phiếu', parent: 'Hệ thống', href: '/manager/system?tab=printers', icon: 'printer', kw: 'may in phieu', roles: ['manager'] },
  { label: 'Cài đặt', parent: 'Hệ thống', href: '/manager/system?tab=settings', icon: 'settings', kw: 'cai dat qr google sheet email bao cao', roles: ['manager'] },
  { label: 'Script Windows', parent: 'Hệ thống', href: '/manager/system/scripts', icon: 'terminal', kw: 'powershell script shel cai win', roles: ['manager'] },
  { label: 'Sao lưu', parent: 'Hệ thống', href: '/manager/system?tab=backup', icon: 'lock', kw: 'sao luu backup', roles: ['manager'] },
  { label: 'Import Excel', parent: 'Hệ thống', href: '/manager/import', icon: 'fileSheet', kw: 'import excel nhap file', roles: ['manager'] },
  { label: 'Nhân viên', parent: 'Hệ thống', href: '/manager/users', icon: 'key', kw: 'nhan vien tai khoan cham cong', roles: ['manager'] },
  { label: 'Zalo Bot', parent: 'Hệ thống', href: '/manager/users/zalo', icon: 'zalo', kw: 'zalo bot thong bao lien ket nhat ky', roles: ['manager'] },
  { label: 'Chấm công', parent: 'Hệ thống', href: '/manager/users/attendance', icon: 'calendar', kw: 'cham cong di lam ngay cong nghi nhan vien', roles: ['manager'] },
];

// Nhóm menu theo vai trò (bỏ nhóm rỗng)
const cache = {};
function groupsFor(role) {
  if (!cache[role]) cache[role] = GROUPS.map(g => ({ title: g.title, items: g.items.filter(i => i.roles.includes(role)) })).filter(g => g.items.length);
  return cache[role];
}

const extrasFor = (role) => EXTRAS.filter(i => i.roles.includes(role));

module.exports = { groupsFor, extrasFor };

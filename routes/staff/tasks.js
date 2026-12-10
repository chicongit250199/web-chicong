'use strict';
const express = require('express');
const db = require('../../db');
const v = require('../../services/validate');
const fmt = require('../../services/format');
const { nextTicketCode } = require('../../services/tickets');
const { notify } = require('../../services/events');
const taskAlerts = require('../../services/taskAlerts');
const partners = require('../../services/partners');
const sales = require('../../services/sales');
const debts = require('../../services/debts');
const pcReports = require('../../services/pcReports');

const { wantsJson } = require('../../middleware/auth');
const router = express.Router();

const q = {
  get: db.prepare(`SELECT t.*, u.full_name AS assigned_name, r.full_name AS received_name, p.name AS partner_name FROM tasks t
                   LEFT JOIN users u ON u.id = t.assigned_to LEFT JOIN users r ON r.id = t.received_by LEFT JOIN partners p ON p.id = t.partner_id WHERE t.id = ?`),
  histories: db.prepare('SELECT * FROM task_histories WHERE task_id = ? ORDER BY attempt_no DESC, id DESC'),
  insert: db.prepare(`INSERT INTO tasks (ticket_code, customer_name, customer_phone, device_model, specs, issue_desc, estimated_price,
                      expected_return_date, accessories, note, status, received_by, partner_id, warranty_of)
                      VALUES (@ticket_code, @customer_name, @customer_phone, @device_model, @specs, @issue_desc, @estimated_price,
                      @expected_return_date, @accessories, @note, 'pending', @received_by, @partner_id, @warranty_of)`),
  // phiếu gốc (máy đã trả) của phiếu bảo hành
  warrantySrc: db.prepare(`SELECT id, ticket_code, customer_name, customer_phone, device_model, specs, accessories, completed_at, warranty_months, status
                           FROM tasks WHERE id = ?`),
  warrantyKids: db.prepare(`SELECT id, ticket_code, status, created_at, issue_desc FROM tasks WHERE warranty_of = ? ORDER BY id`),
  staff: db.prepare(`SELECT id, full_name FROM users WHERE is_active = 1 AND trainee = 0 ORDER BY role DESC, full_name`),
  revenue: db.prepare(`SELECT * FROM revenues WHERE type = 'repair' AND ref_id = ? ORDER BY id DESC`),
};

const LIST_SQL = `SELECT t.*, u.full_name AS assigned_name, p.name AS partner_name FROM tasks t LEFT JOIN users u ON u.id = t.assigned_to LEFT JOIN partners p ON p.id = t.partner_id`;

// Hàng / dịch vụ bán kèm lúc trả máy (cùng số phiếu với dòng doanh thu sửa chữa)
function extrasOf(taskId) {
  return db.prepare(`SELECT x.* FROM revenues r JOIN revenues x ON x.order_code = r.order_code AND x.id <> r.id
                     WHERE r.type = 'repair' AND r.ref_id = ? AND r.order_code IS NOT NULL AND NOT (x.type = 'repair' AND x.ref_id IS NOT NULL) ORDER BY x.id`).all(taskId);
}

// Cách sắp xếp danh sách task (mặc định: nhận lâu nhất lên trước). Tab "Máy đã trả" mặc định ngày trả mới nhất.
const SORTS = {
  received: ['Ngày nhận — lâu nhất trước', 't.created_at ASC'],
  received_new: ['Ngày nhận — mới nhất trước', 't.created_at DESC'],
  return_date: ['Ngày hẹn trả — gần nhất trước', `t.expected_return_date IS NULL, t.expected_return_date ASC, t.created_at ASC`],
  stale: ['Lâu không cập nhật nhất', `COALESCE(t.updated_at, t.created_at) ASC`],
  updated: ['Mới cập nhật nhất', `COALESCE(t.updated_at, t.created_at) DESC`],
  completed_new: ['Ngày trả máy — mới nhất trước', `t.completed_at IS NULL, t.completed_at DESC, t.created_at DESC`],
  customer: ['Tên khách A → Z', `t.customer_name IS NULL OR t.customer_name = '', t.customer_name COLLATE NOCASE, t.created_at ASC`],
};
const defaultSort = view => (view === 'completed' ? 'completed_new' : 'received');
// Lấy cách sắp xếp: ?sort=... (nhớ theo phiên đăng nhập cho từng tab), không có thì dùng đã nhớ / mặc định
function pickSort(req, view) {
  const mem = (req.session.taskSort ||= {});
  if (SORTS[req.query.sort]) mem[view] = req.query.sort;
  return mem[view] && SORTS[mem[view]] ? mem[view] : defaultSort(view);
}

// Danh sách theo "view" của menu
function listTasks(view, user, search, sort = defaultSort(view)) {
  const where = [];
  const params = {};
  const isManager = user.role === 'manager';
  switch (view) {
    case 'pending': where.push(`t.status = 'pending'`, `t.assigned_to IS NULL`); break;
    case 'assigned': where.push(`t.status = 'pending'`, isManager ? 't.assigned_to IS NOT NULL' : 't.assigned_to = @uid'); break;
    case 'processing': where.push(`t.status = 'processing'`); if (!isManager) where.push('t.assigned_to = @uid'); break;
    case 'ready': where.push(`t.status IN ('done','unrepairable')`); break;
    case 'completed': where.push(`t.status = 'completed'`); break;
    case 'overdue': where.push(taskAlerts.OVERDUE_WHERE); if (!isManager) where.push('(t.assigned_to IS NULL OR t.assigned_to = @uid)'); break;
    default: break;
  }
  if (search) {
    where.push(`(t.customer_phone LIKE @s OR t.device_model LIKE @s OR t.ticket_code LIKE @s OR t.customer_name LIKE @s)`);
    params.s = `%${search}%`;
  }
  params.uid = user.id;
  const order = (SORTS[sort] || SORTS[defaultSort(view)])[1];
  return db.prepare(`${LIST_SQL} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT 200`).all(params);
}

const VIEW_TITLES = {
  pending: ['Task chưa làm', 'tasks-pending'], assigned: ['Task được giao', 'tasks-assigned'],
  processing: ['Task đang làm', 'tasks-processing'], ready: ['Chờ trả máy', 'return'], completed: ['Máy đã trả', 'completed'], overdue: ['Task quá hạn', 'tasks-overdue'],
  all: ['Tất cả Task', 'tasks-pending'],
};

function canWork(task, user) {
  return user.role === 'manager' || !task.assigned_to || task.assigned_to === user.id;
}
function back(req, res, id, type, msg) { req.flash(type, msg); res.redirect(`/staff/tasks/${id}${req.query.from === 'return' ? '?from=return' : ''}`); }

// ---------- Tổng quan 2 cột ----------
router.get('/', (req, res) => {
  const u = req.user;
  const isManager = u.role === 'manager';
  const LIMIT = 40; // mỗi cột hiện tối đa 40 task, còn lại xem ở danh sách đầy đủ
  const newTasksAll = listTasks('pending', u);
  const newTasks = newTasksAll.slice(0, LIMIT);
  const mine = isManager
    ? db.prepare(`${LIST_SQL} WHERE t.status = 'processing' OR (t.status = 'pending' AND t.assigned_to IS NOT NULL) ORDER BY t.status DESC, t.created_at LIMIT ${LIMIT + 1}`).all()
    : db.prepare(`${LIST_SQL} WHERE t.assigned_to = ? AND t.status IN ('pending','processing') ORDER BY t.status DESC, t.created_at LIMIT ${LIMIT + 1}`).all(u.id);
  res.locals.nav = 'home';
  res.render('staff/dashboard', { title: 'Tổng quan', newTasks, newTotal: newTasksAll.length, mine: mine.slice(0, LIMIT), mineMore: mine.length > LIMIT });
});

// ---------- Nhận máy ----------
const createSchema = v.z.object({
  customer_name: v.text(120),
  customer_phone: v.phone(false).transform(x => x || ''), // được để trống (cột NOT NULL → lưu '')
  device_model: v.reqText('Nhập Model máy / linh kiện', 200),
  specs: v.text(1000),
  issue_desc: v.reqText('Nhập mô tả lỗi', 2000),
  estimated_price: v.money,
  expected_return_date: v.date,
  accessories: v.text(500),
  note: v.text(1000),
});

// Hạn bảo hành của phiếu đã trả: ngày trả (giờ VN) + số tháng BH
function warrantyInfo(src) {
  if (!src || src.status !== 'completed' || !src.completed_at) return null;
  const vnDay = new Date(Date.parse(src.completed_at) + 7 * 3600e3).toISOString().slice(0, 10);
  const end = require('../../services/inventory').warrantyEnd(vnDay, src.warranty_months);
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  return { ...src, returned_on: vnDay, end, valid: !!end && end >= today };
}
function warrantyNote(w) {
  return `Bảo hành phiếu ${w.ticket_code} (trả ${fmt.date(w.returned_on)}, ${w.end ? (w.valid ? 'còn BH đến ' : 'HẾT BH từ ') + fmt.date(w.end) : 'không BH'})`;
}

// Trang Nhận - Trả: form nhận máy (trái) + danh sách chờ trả (phải). ioTab chọn cột hiện trên điện thoại.
function renderIntake(req, res, ioTab, { values = {}, error = null, status = 200 } = {}) {
  const search = String(req.query.q || '').trim();
  const sort = pickSort(req, 'return');
  res.locals.nav = ioTab === 'return' ? 'return' : 'task-new';
  const warranty = values.warranty_of ? warrantyInfo(q.warrantySrc.get(Number(values.warranty_of))) : null;
  res.status(status).render('staff/intake', {
    title: ioTab === 'return' ? 'Trả máy' : 'Nhận máy', ioTab, values, error, warranty, now: new Date().toISOString(), scripts: ['/js/pc-reports.js'],
    partnerNames: db.prepare('SELECT name FROM partners ORDER BY name COLLATE NOCASE').all().map(p => p.name),
    search, sort, sorts: SORTS, tasks: listTasks('ready', req.user, search, sort),
  });
}

router.get('/tasks/new', (req, res) => {
  // ?warranty=<id>: nhận lại máy đã trả để bảo hành — điền sẵn thông tin khách / máy từ phiếu cũ
  const w = req.query.warranty ? warrantyInfo(q.warrantySrc.get(Number(req.query.warranty))) : null;
  if (req.query.warranty && !w) { req.flash('error', 'Chỉ nhận bảo hành cho máy đã trả.'); return res.redirect('/staff/tasks/new'); }
  const values = w ? {
    warranty_of: w.id, customer_name: w.customer_name, customer_phone: w.customer_phone, device_model: w.device_model,
    specs: w.specs, accessories: w.accessories, note: warrantyNote(w), estimated_price: w.valid ? 0 : '',
  } : {};
  renderIntake(req, res, 'new', { values });
});

router.post('/tasks', (req, res) => {
  const { data, error } = v.parse(createSchema, req.body);
  const asJson = wantsJson(req); // nút "Lưu & in phiếu" gửi qua fetch: trang in mở ở tab mới, tab này về form trống
  if (error) return asJson ? res.status(422).json({ error }) : renderIntake(req, res, 'new', { values: req.body, error, status: 422 });
  const w = req.body.warranty_of ? warrantyInfo(q.warrantySrc.get(Number(req.body.warranty_of))) : null;
  const task = db.transaction(() => {
    const ticket_code = nextTicketCode();
    const { lastInsertRowid } = q.insert.run({ ...data, ticket_code, received_by: req.user.id, partner_id: partners.detect(data.customer_name, data.customer_phone), warranty_of: w ? w.id : null });
    return { id: lastInsertRowid, ticket_code };
  })();
  // Chọn từ báo cáo "Kiểm tra cấu hình máy" → gắn vào task (giữ luôn, không tự xóa sau 1 ngày)
  if (req.body.pc_report_id) { try { pcReports.link(Number(req.body.pc_report_id), task.id); } catch { /* báo cáo đã hết hạn */ } }
  notify('task_new', `${req.user.full_name} nhận ${w ? 'bảo hành' : 'máy'} ${data.device_model} (${task.ticket_code}${w ? ' ← ' + w.ticket_code : ''}) — KH ${data.customer_name || data.customer_phone || 'khách lẻ'}`, `/staff/tasks/${task.id}`, req.user.full_name);
  req.flash('success', `Đã lưu phiếu ${task.ticket_code}.`);
  if (asJson) return res.json({ ok: true, id: task.id, print: `/staff/tasks/${task.id}/print`, next: '/staff/tasks/new' });
  res.redirect(req.body.print ? `/staff/tasks/${task.id}/print` : '/staff/tasks/new');
});

// ---------- Danh sách ----------
router.get('/tasks', (req, res) => {
  const view = VIEW_TITLES[req.query.view] ? req.query.view : 'all';
  const search = String(req.query.q || '').trim();
  const [title, nav] = VIEW_TITLES[view];
  res.locals.nav = 'm-tasks'; // mọi nhóm task nằm chung mục "Quản lý task"
  const sort = pickSort(req, view);
  res.render('staff/tasks', { title, view, search, sort, sorts: SORTS, tasks: listTasks(view, req.user, search, sort) });
});

// ---------- Trả máy: tìm theo SĐT / Model trong các task done + unrepairable ----------
router.get('/return', (req, res) => renderIntake(req, res, 'return'));

// ---------- Chi tiết ----------
router.get('/tasks/:id', (req, res, next) => {
  const task = q.get.get(req.params.id);
  if (!task) return next();
  res.locals.nav = { done: 'return', unrepairable: 'return' }[task.status] || 'm-tasks'; // chờ trả -> Nhận - Trả, còn lại -> Quản lý task
  res.render('staff/task_detail', {
    title: task.ticket_code, task, histories: q.histories.all(task.id), biosJobs: require('../../services/biosService').jobsOfTask(task.id),
    warrantyOf: task.warranty_of ? warrantyInfo(q.warrantySrc.get(task.warranty_of)) : null, warrantyKids: q.warrantyKids.all(task.id), staffList: q.staff.all(),
    revenues: q.revenue.all(task.id), extras: extrasOf(task.id), canWork: canWork(task, req.user), canEdit: canEdit(task, req.user), canDelete: canDelete(task, req.user), warrantyOptions: v.WARRANTY_OPTIONS,
    scripts: ['/js/task-complete.js'],
    fromReturn: req.query.from === 'return', // mở từ trang Trả máy: ẩn dòng nhắc "chờ trả máy" (nút Trả máy luôn mở form xác nhận)
  });
});

router.get('/tasks/:id/print', async (req, res, next) => {
  const task = q.get.get(req.params.id);
  if (!task) return next();
  const paper = await require('./print').previewPaper(req, `/staff/tasks/${task.id}/print`); // xem trước đúng mẫu sẽ in ra
  res.render(paper === '80' ? 'staff/task_print_80' : 'staff/task_print', { title: task.ticket_code, task });
});

// ---------- Sửa thông tin task (khi chờ xử lý hoặc đang sửa) ----------
// Quản lý, người nhận máy, hoặc người được giao / task chưa giao
const EDITABLE = ['pending', 'processing'];
function canEdit(task, user) {
  return EDITABLE.includes(task.status) && (canWork(task, user) || task.received_by === user.id);
}

router.post('/tasks/:id/edit', (req, res, next) => {
  const task = q.get.get(req.params.id);
  if (!task) return next();
  if (!EDITABLE.includes(task.status)) return back(req, res, task.id, 'error', 'Chỉ sửa được task đang chờ xử lý hoặc đang sửa.');
  if (!canEdit(task, req.user)) return back(req, res, task.id, 'error', `Task đã được giao cho ${task.assigned_name}.`);
  const { data, error } = v.parse(createSchema, req.body);
  if (error) return back(req, res, task.id, 'error', error);
  const r = db.prepare(`UPDATE tasks SET customer_name = @customer_name, customer_phone = @customer_phone, device_model = @device_model, specs = @specs,
                        issue_desc = @issue_desc, estimated_price = @estimated_price, expected_return_date = @expected_return_date,
                        accessories = @accessories, note = @note, partner_id = @partner_id, updated_at = @now
                        WHERE id = @id AND status IN ('pending','processing')`)
    .run({ ...data, partner_id: partners.detect(data.customer_name, data.customer_phone), now: new Date().toISOString(), id: task.id });
  if (!r.changes) return back(req, res, task.id, 'error', 'Task không còn ở trạng thái chờ xử lý / đang sửa.');
  notify('task_edited', `${req.user.full_name} sửa thông tin ${data.device_model} (${task.ticket_code})`, `/staff/tasks/${task.id}`, req.user.full_name);
  back(req, res, task.id, 'success', 'Đã cập nhật thông tin task.');
});

// ---------- Bấm "Xử lý": pending -> processing ----------
router.post('/tasks/:id/start', (req, res, next) => {
  const task = q.get.get(req.params.id);
  if (!task) return next();
  if (!canWork(task, req.user)) return back(req, res, task.id, 'error', `Task đã được giao cho ${task.assigned_name}.`);
  const now = new Date().toISOString();
  const r = db.prepare(`UPDATE tasks SET status = 'processing', assigned_to = COALESCE(assigned_to, ?), technician_name = ?, updated_at = ?, started_at = COALESCE(started_at, ?)
                        WHERE id = ? AND status = 'pending'`).run(req.user.id, req.user.full_name, now, now, task.id);
  if (!r.changes) return back(req, res, task.id, 'error', 'Task không còn ở trạng thái chờ xử lý.');
  notify('task_processing', `${req.user.full_name} bắt đầu sửa ${task.device_model} (${task.ticket_code})`, `/staff/tasks/${task.id}`, req.user.full_name, null, { taskId: task.id });
  back(req, res, task.id, 'success', 'Đã nhận xử lý task.');
});

// ---------- "Xong": processing -> done ----------
const doneSchema = v.z.object({ repair_detail: v.text(2000), replaced_parts: v.text(1000), final_price: v.money });
router.post('/tasks/:id/done', (req, res, next) => {
  const task = q.get.get(req.params.id);
  if (!task) return next();
  if (!canWork(task, req.user)) return back(req, res, task.id, 'error', 'Bạn không phụ trách task này.');
  const { data, error } = v.parse(doneSchema, req.body);
  if (error) return back(req, res, task.id, 'error', error);
  const now = new Date().toISOString();
  const r = db.prepare(`UPDATE tasks SET status = 'done', repair_detail = ?, replaced_parts = ?, final_price = ?, technician_name = ?,
                        fail_reason = NULL, updated_at = ?, done_at = ? WHERE id = ? AND status = 'processing'`)
    .run(data.repair_detail, data.replaced_parts, data.final_price ?? task.estimated_price ?? 0, req.user.full_name, now, now, task.id);
  if (!r.changes) return back(req, res, task.id, 'error', 'Task không ở trạng thái đang sửa.');
  notify('task_done', `${req.user.full_name} sửa xong ${task.device_model} (${task.ticket_code}) — ${fmt.money(data.final_price ?? task.estimated_price ?? 0)}`, `/staff/tasks/${task.id}`, req.user.full_name, null, { taskId: task.id });
  // Sang luôn thẻ trả máy của task này (có nút Hoàn thành), khỏi phải về trang Nhận - Trả tìm lại
  req.flash('success', 'Đã cập nhật: sửa xong. Task chuyển sang chờ trả máy.');
  res.redirect(`/staff/tasks/${task.id}?from=return`);
});

// ---------- "Không sửa được": processing -> unrepairable ----------
const failSchema = v.z.object({ fail_reason: v.reqText('Nhập lý do không sửa được', 1000), note: v.text(1000) });
router.post('/tasks/:id/fail', (req, res, next) => {
  const task = q.get.get(req.params.id);
  if (!task) return next();
  if (!canWork(task, req.user)) return back(req, res, task.id, 'error', 'Bạn không phụ trách task này.');
  const { data, error } = v.parse(failSchema, req.body);
  if (error) return back(req, res, task.id, 'error', error);
  const now = new Date().toISOString();
  const r = db.prepare(`UPDATE tasks SET status = 'unrepairable', fail_reason = ?, note = COALESCE(?, note), technician_name = ?, final_price = 0,
                        updated_at = ?, done_at = ? WHERE id = ? AND status = 'processing'`)
    .run(data.fail_reason, data.note, req.user.full_name, now, now, task.id);
  if (!r.changes) return back(req, res, task.id, 'error', 'Task không ở trạng thái đang sửa.');
  notify('task_unrepairable', `${req.user.full_name}: không sửa được ${task.device_model} (${task.ticket_code}) — ${data.fail_reason}`, `/staff/tasks/${task.id}`, req.user.full_name, null, { taskId: task.id });
  req.flash('success', 'Đã cập nhật: không sửa được. Task chuyển sang chờ trả máy.');
  res.redirect(`/staff/tasks/${task.id}?from=return`);
});

// ---------- Trả máy "Hoàn thành": done/unrepairable -> completed + doanh thu ----------
// Có thể bán kèm hàng / dịch vụ (extra_items = JSON các dòng như trang Bán hàng): trừ kho + doanh thu, chung 1 số phiếu với tiền sửa máy.
const completeSchema = v.z.object({
  amount: v.money,
  payment_method: v.oneOf(['cash', 'transfer', 'debt'], 'Chọn hình thức thanh toán'),
  paid_amount: v.money, // công nợ: khách trả trước 1 phần
  paid_method: v.z.preprocess(x => (x === 'transfer' ? 'transfer' : 'cash'), v.z.enum(['cash', 'transfer'])),
  warranty_months: v.intOneOf(v.WARRANTY_OPTIONS, 'Chọn thời hạn bảo hành'),
  extra_items: v.z.preprocess(x => {
    if (x == null || x === '') return [];
    try { return JSON.parse(x); } catch { return null; }
  }, v.z.array(sales.lineSchema, { message: 'Danh sách bán kèm không hợp lệ' }).max(30, 'Tối đa 30 món bán kèm')),
}).refine(d => sales.noDupSerial(d.extra_items), { message: 'Một món (serial) bị chọn 2 lần trong đơn' });
router.post('/tasks/:id/complete', (req, res, next) => {
  const task = q.get.get(req.params.id);
  if (!task) return next();
  const { data, error } = v.parse(completeSchema, req.body);
  if (error) return back(req, res, task.id, 'error', error);
  const amount = data.amount ?? (task.status === 'unrepairable' ? 0 : task.final_price ?? 0);
  const now = new Date().toISOString();
  const orderCode = sales.newOrderCode(); // số phiếu chung: in 1 phiếu gồm tiền sửa + hàng bán kèm
  const pay = debts.split(amount + data.extra_items.reduce((s, l) => s + l.price, 0), data.payment_method, data.paid_amount, data.paid_method);
  const debtKey = pay.method === 'debt' ? debts.keyFor({ partnerId: task.partner_id, name: task.customer_name, phone: task.customer_phone }) : null;
  if (pay.method === 'debt' && !debtKey) return back(req, res, task.id, 'error', debts.NEED_CUSTOMER + ' Sửa thông tin task để thêm tên / SĐT.');
  let extras = [];
  let ok;
  try {
    ok = db.transaction(() => {
      const r = db.prepare(`UPDATE tasks SET status = 'completed', final_price = ?, payment_method = ?, warranty_months = ?, completed_at = ?, updated_at = ?
                            WHERE id = ? AND status IN ('done','unrepairable')`)
        // tasks.payment_method chỉ nhận cash/transfer: đơn công nợ để NULL (xem doanh thu của task)
        .run(amount, pay.method === 'debt' ? null : pay.method, data.warranty_months, now, now, task.id);
      if (!r.changes) return false;
      const content = task.status === 'unrepairable'
        ? `Trả máy không sửa được: ${task.device_model} (${task.ticket_code})`
        : `Sửa chữa ${task.device_model} (${task.ticket_code})${task.repair_detail ? ': ' + task.repair_detail : ''}${task.replaced_parts ? ' — Thay: ' + task.replaced_parts : ''}`;
      db.prepare(`INSERT INTO revenues (type, ref_id, customer_name, customer_phone, content, amount, payment_method, warranty_months, staff_name, created_at, order_code)
                  VALUES ('repair', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(task.id, task.customer_name, task.customer_phone, content.slice(0, 1000), amount, pay.method, data.warranty_months, req.user.full_name, now, orderCode);
      extras = sales.writeLines(data.extra_items, {
        customer_name: task.customer_name, customer_phone: task.customer_phone, payment_method: pay.method,
        staff_name: req.user.full_name, now, saleDay: fmt.todayYmd(), orderCode,
      });
      if (debtKey) debts.recordOrder({ key: debtKey, orderCode, upfront: pay.upfront, upfrontMethod: data.paid_method, staff: req.user.full_name, now });
      return true;
    })();
  } catch (e) {
    if (e.gone) return back(req, res, task.id, 'error', e.message);
    throw e;
  }
  if (!ok) return back(req, res, task.id, 'error', 'Task không ở trạng thái chờ trả máy.');
  const extraSum = extras.reduce((s, l) => s + l.price, 0);
  const extraText = extras.length ? ` + bán kèm ${extras.map(l => l.content).join('; ')} (${fmt.money(extraSum)})` : '';
  notify('task_completed', `${req.user.full_name} trả máy ${task.device_model} (${task.ticket_code}) — thu ${fmt.money(amount + extraSum)}${extraText} (${pay.method !== 'debt' ? fmt.payment(pay.method)
    : `Công nợ${pay.upfront ? ` — trả trước ${fmt.money(pay.upfront)}, nợ ${fmt.money(amount + extraSum - pay.upfront)}` : ''}`})`.slice(0, 500), `/staff/tasks/${task.id}`, req.user.full_name);
  back(req, res, task.id, 'success', `Đã trả máy, ghi nhận doanh thu ${fmt.money(amount + extraSum)}${extras.length ? ` (sửa máy ${fmt.money(amount)} + ${extras.length} món bán kèm ${fmt.money(extraSum)})` : ''}.`);
});

// ---------- Trả máy "Sửa lại": lưu lịch sử lần sửa cũ -> processing ----------
router.post('/tasks/:id/redo', (req, res, next) => {
  const task = q.get.get(req.params.id);
  if (!task) return next();
  const note = String(req.body.note || '').trim().slice(0, 1000) || null;
  const ok = db.transaction(() => {
    const cur = db.prepare(`SELECT * FROM tasks WHERE id = ? AND status IN ('done','unrepairable')`).get(task.id);
    if (!cur) return false;
    const attempt = db.prepare('SELECT COALESCE(MAX(attempt_no), 0) + 1 n FROM task_histories WHERE task_id = ?').get(task.id).n;
    db.prepare(`INSERT INTO task_histories (task_id, attempt_no, status, technician_name, repair_detail, replaced_parts, price, fail_reason, note)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(cur.id, attempt, cur.status, cur.technician_name, cur.repair_detail, cur.replaced_parts, cur.final_price, cur.fail_reason,
        [cur.note, note && `Lý do sửa lại: ${note}`].filter(Boolean).join('\n') || null);
    // Giao lại cho thợ đã sửa lần trước (người bấm "Sửa lại" thường là người ở quầy trả máy); chưa có thợ thì người bấm nhận
    const techId = cur.assigned_to || req.user.id;
    const techName = (db.prepare('SELECT full_name FROM users WHERE id = ?').get(techId) || {}).full_name || req.user.full_name;
    db.prepare(`UPDATE tasks SET status = 'processing', repair_detail = NULL, replaced_parts = NULL, fail_reason = NULL, done_at = NULL,
                technician_name = ?, assigned_to = ?, updated_at = ?, started_at = COALESCE(started_at, updated_at) WHERE id = ?`)
      .run(techName, techId, new Date().toISOString(), cur.id);
    return true;
  })();
  if (!ok) return back(req, res, task.id, 'error', 'Task không ở trạng thái chờ trả máy.');
  notify('task_redo', `${req.user.full_name} mở lại sửa ${task.device_model} (${task.ticket_code})${note ? ' — ' + note : ''}`, `/staff/tasks/${task.id}`, req.user.full_name);
  back(req, res, task.id, 'success', 'Đã lưu lịch sử lần sửa trước và chuyển task về Đang sửa.');
});

// ---------- Xóa task ----------
// Nhân viên: chỉ task do mình nhận máy và chưa trả máy. Quản lý: mọi task; máy đã trả thì xóa kèm doanh thu.
function canDelete(task, user) {
  if (user.role === 'manager') return true;
  return task.received_by === user.id && task.status !== 'completed';
}

router.post('/tasks/:id/delete', (req, res, next) => {
  const task = q.get.get(req.params.id);
  if (!task) return next();
  if (!canDelete(task, req.user)) {
    return back(req, res, task.id, 'error', task.status === 'completed'
      ? 'Máy đã trả có doanh thu — chỉ Quản lý được xóa.' : 'Bạn chỉ được xóa task do chính mình nhận máy.');
  }
  const removed = db.transaction(() => {
    const rev = db.prepare(`DELETE FROM revenues WHERE type = 'repair' AND ref_id = ? RETURNING amount, order_code`).all(task.id);
    // hàng bán kèm lúc trả máy (cùng số phiếu): xóa doanh thu + trả món về kho
    const extra = rev.reduce((s, r) => s + sales.removeOrderExtras(r.order_code), 0);
    db.prepare('DELETE FROM tasks WHERE id = ?').run(task.id); // task_histories xóa theo (ON DELETE CASCADE)
    debts.cleanupOrphans(); // tiền trả trước của đơn công nợ vừa xóa
    return rev.reduce((s, r) => s + (r.amount || 0), 0) + extra;
  })();
  notify('task_deleted', `${req.user.full_name} xóa ${task.status === 'completed' ? 'máy đã trả' : 'task'} ${task.ticket_code} (${task.device_model})${removed ? ' — kèm doanh thu ' + fmt.money(removed) : ''}`,
    null, req.user.full_name);
  req.flash('success', `Đã xóa ${task.ticket_code}${removed ? `, trừ doanh thu ${fmt.money(removed)}` : ''}.`);
  const backTo = typeof req.body.back === 'string' && /^\/(?!\/)/.test(req.body.back) ? req.body.back : (task.status === 'completed' ? '/staff/tasks?view=completed' : '/staff');
  res.redirect(backTo);
});

module.exports = router;

'use strict';
// Hỗ trợ KT: tra cứu BIOS / schematic (thư viện nội bộ + disk server + Telegram, web...), tài liệu học, công cụ tính (cầu phân áp).
// Nhân viên thêm / sửa tài liệu mình đăng; quản lý sửa mọi tài liệu và quản lý nguồn tra cứu.
// Học viên (users.trainee): chỉ xem + đánh dấu đã học; phải đồng ý Nội quy học viên trước khi dùng.
const express = require('express');
const db = require('../../db');
const v = require('../../services/validate');
const fs = require('fs');
const path = require('path');
const lessons = require('../../services/lessons');
const settings = require('../../services/settings');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../../config');
const { saveImage } = require('../../services/upload');
const lib = require('../../services/dataLibrary');
const tele = require('../../services/teleSearch');
const bios = require('../../services/biosService');

// quét sẵn danh sách file Data Server (đọc tên file, ~5 giây trên HDD) để lần tra cứu đầu không phải chờ
setTimeout(() => lib.index().catch(e => console.error('[dataLibrary]', e.message)), 20e3).unref();
lessons.seed(); // lần đầu: nạp giáo trình từ content/giao-trinh-main.md + HDSD web từ content/hdsd-web.md

const router = express.Router();
const nav = (req, res, next) => { res.locals.nav = 'training'; next(); };

const CATS = { learn: 'Bài học', guide: 'Hướng dẫn sửa', bios: 'BIOS', schematic: 'Schematic / Boardview', tool: 'Phần mềm / công cụ', other: 'Khác' };
const KINDS = { disk: 'Disk server', telegram: 'Telegram', web: 'Web' };
const TABS = ['course', 'guide', 'lookup', 'docs', 'calc', 'rules', 'sources', 'learners'];
const MANAGER_TABS = new Set(['sources', 'learners']);
const COURSES = lessons.COURSES;
const courseOfTab = t => Object.keys(COURSES).find(c => COURSES[c].tab === t);
// Học viên không xem được giáo trình staffOnly (Hướng dẫn sử dụng web)
const canSeeCourse = (u, course) => !u.trainee || !(COURSES[course] || {}).staffOnly;
const hiddenCourses = u => Object.keys(COURSES).filter(c => !canSeeCourse(u, c));

const url = v.z.preprocess(x => (x == null ? '' : String(x).trim()), v.z.string().max(1000, 'Link quá dài')
  .refine(s => !s || /^(https?|smb|ftp):\/\//i.test(s), 'Link phải bắt đầu bằng http://, https://, smb:// hoặc ftp://'))
  .transform(s => s || null);
const docSchema = v.z.object({
  category: v.oneOf(Object.keys(CATS), 'Chọn loại tài liệu'),
  title: v.reqText('Nhập tiêu đề', 200),
  url,
  note: v.text(4000),
});
const srcSchema = v.z.object({
  name: v.reqText('Nhập tên nguồn', 100),
  kind: v.oneOf(Object.keys(KINDS), 'Chọn loại nguồn'),
  url: url.transform(s => s || ''),
  note: v.text(500).transform(s => s || ''),
  sort: v.z.coerce.number().int().min(0).max(9999).catch(0),
  enabled: v.z.preprocess(x => (x ? 1 : 0), v.z.number()),
});

const canEditDoc = (req, d) => !req.user.trainee && (req.user.role === 'manager' || d.created_by === req.user.id);
const back = (res, tab, extra = '') => res.redirect(`/staff/training?tab=${tab}${extra}`);

// ---- Nội quy học viên: mặc định content/noi-quy-hoc-vien.md, quản lý sửa (settings trainee_rules / trainee_rules_at) ----
const RULES_FILE = path.join(__dirname, '..', '..', 'content', 'noi-quy-hoc-vien.md');
const rulesText = () => settings.get('trainee_rules') || (fs.existsSync(RULES_FILE) ? fs.readFileSync(RULES_FILE, 'utf8') : '');
const rulesOk = u => !u.trainee || (!!u.rules_accepted_at && u.rules_accepted_at >= (settings.get('trainee_rules_at') || ''));

// Mọi trang /training: ghi lần cuối mở (5 phút / lần) + học viên chưa đồng ý nội quy thì chỉ xem được trang Nội quy
const seen = new Map();
router.use('/training', (req, res, next) => {
  const now = Date.now();
  if ((seen.get(req.user.id) || 0) < now - 5 * 60e3) {
    seen.set(req.user.id, now);
    db.prepare('UPDATE users SET training_seen_at = ? WHERE id = ?').run(new Date(now).toISOString(), req.user.id);
  }
  if (rulesOk(req.user)) return next();
  if (req.method === 'POST' && req.path === '/rules/accept') return next();
  if (req.method === 'GET' && req.path === '/' && req.query.tab === 'rules') return next();
  if (req.method !== 'GET') return res.status(403).json({ error: 'Cần đồng ý Nội quy học viên trước' });
  res.redirect('/staff/training?tab=rules');
});
const noTrainee = (req, res, next) => {
  if (!req.user.trainee) return next();
  req.flash('error', 'Tài khoản học viên chỉ được xem tài liệu.'); back(res, 'docs');
};

router.get('/training', nav, async (req, res) => {
  // Mặc định: nhân viên mở Cầu phân áp (dùng hằng ngày), học viên mở Giáo trình
  const tab = TABS.includes(req.query.tab) ? req.query.tab : req.user.trainee ? 'course' : 'lookup'; // nhân viên: mở mục là vào Tra cứu
  const isManager = req.user.role === 'manager';
  if (MANAGER_TABS.has(tab) && !isManager) return back(res, 'course');
  const course = courseOfTab(tab) || 'main'; // giáo trình của tab đang mở (Giáo trình / HDSD web)
  if (!canSeeCourse(req.user, course)) return back(res, 'course');
  const q = String(req.query.q || '').trim().slice(0, 100);
  const cat = CATS[req.query.cat] ? req.query.cat : '';
  const sources = db.prepare(`SELECT * FROM kb_sources ${tab === 'sources' ? '' : 'WHERE enabled = 1'} ORDER BY sort, id`).all();

  let docs = [];
  if (tab === 'docs' || (tab === 'lookup' && q)) {
    const where = []; const p = {};
    if (q) {
      // mọi từ khóa đều phải có trong tiêu đề / ghi chú / link (không dấu)
      q.split(/\s+/).slice(0, 8).forEach((w, i) => { where.push(`vn(d.title || ' ' || COALESCE(d.note,'') || ' ' || COALESCE(d.url,'')) LIKE '%' || vn(@w${i}) || '%'`); p['w' + i] = w; });
    }
    if (cat && tab === 'docs') { where.push('d.category = @cat'); p.cat = cat; }
    docs = db.prepare(`SELECT d.*, u.full_name AS author FROM kb_docs d LEFT JOIN users u ON u.id = d.created_by
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${tab === 'docs' && !q ? 'd.category, d.title COLLATE NOCASE' : 'd.updated_at DESC'} LIMIT 300`).all(p);
  }
  // Tra cứu: tìm cả trong giáo trình (tiêu đề / tóm tắt / nội dung)
  let lessonHits = [];
  if (tab === 'lookup' && q) {
    const p = {}; const where = q.split(/\s+/).slice(0, 8).map((w, i) => { p['w' + i] = w; return `vn(title || ' ' || summary || ' ' || body) LIKE '%' || vn(@w${i}) || '%'`; });
    hiddenCourses(req.user).forEach((c, i) => { where.push(`course != @hc${i}`); p['hc' + i] = c; });
    lessonHits = db.prepare(`SELECT slug, title, summary, chapter, course FROM kb_lessons WHERE ${where.join(' AND ')} ORDER BY course = 'main' DESC, chapter_sort, sort LIMIT 30`).all(p);
  }
  // Tra cứu: tìm file BIOS / Schematic / Boardview trên Data Server; ?dir= xem 1 thư mục
  const kind = lib.KINDS[req.query.k] ? req.query.k : '';
  let lib_ = null;
  if (tab === 'lookup') {
    lib_ = { kind, status: lib.status() };
    try {
      if (req.query.dir) lib_.dir = await lib.listDir(req.query.dir) || { error: 'Không mở được thư mục này' };
      else if (q) lib_.res = await lib.search(q, { kind });
      lib_.status = lib.status();
    } catch (e) { lib_.error = e.status ? e.message : 'Lỗi đọc Data Server: ' + e.message; }
  }
  const counts = Object.fromEntries(db.prepare('SELECT category, COUNT(*) AS n FROM kb_docs GROUP BY category').all().map(r => [r.category, r.n]));
  // Tiến độ học của người đang xem (tab Giáo trình) / của nhân viên + học viên (tab Học viên, quản lý)
  const done = courseOfTab(tab) ? new Set(db.prepare('SELECT p.lesson_id FROM kb_progress p JOIN kb_lessons l ON l.id = p.lesson_id WHERE p.user_id = ? AND l.course = ?')
    .all(req.user.id, course).map(r => r.lesson_id)) : new Set();
  const learners = tab === 'learners' ? db.prepare(`SELECT u.id, u.username, u.full_name, u.trainee, u.rules_accepted_at, u.training_seen_at,
      (SELECT COUNT(*) FROM kb_progress p JOIN kb_lessons l ON l.id = p.lesson_id WHERE p.user_id = u.id AND l.course = 'main') AS done,
      (SELECT MAX(done_at) FROM kb_progress p JOIN kb_lessons l ON l.id = p.lesson_id WHERE p.user_id = u.id AND l.course = 'main') AS last_done
    FROM users u WHERE u.is_active = 1 AND u.role = 'staff' ORDER BY u.trainee DESC, u.full_name`).all() : [];
  res.render('staff/training', {
    title: 'Hỗ trợ KT', tab, q, cat, CATS, KINDS, sources, docs, counts, isManager, lessonHits, done, learners, course, COURSES,
    isTrainee: !!req.user.trainee, mustAccept: !rulesOk(req.user),
    totalLessons: db.prepare('SELECT COUNT(*) AS n FROM kb_lessons WHERE course = ?').get(course).n,
    rulesHtml: tab === 'rules' ? lessons.render(rulesText()) : '', rulesSrc: tab === 'rules' && isManager ? rulesText() : '',
    rulesAt: settings.get('trainee_rules_at') || '', acceptedAt: req.user.rules_accepted_at,
    toc: courseOfTab(tab) ? lessons.toc(course) : [],
    disk: sources.find(s => s.kind === 'disk' && s.url) || null,
    lib: lib_, LIB_KINDS: lib.KINDS, unc: lib.unc, ext: lib.ext, canBios: !req.user.trainee, biosMaxMb: bios.MAX_MB,
    canEdit: d => canEditDoc(req, d), scripts: ['/js/training.js'],
  });
});

// ---- File trên Data Server: mở / tải về (pdf, ảnh, txt mở ngay trên trình duyệt) ----
const INLINE = new Set(['pdf', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'txt']);
router.get('/training/files/get', (req, res) => {
  const r = lib.resolve(req.query.p);
  let st; try { st = r && fs.statSync(r.abs); } catch { st = null; }
  if (!st || !st.isFile()) { req.flash('error', 'Không thấy file trên Data Server.'); return back(res, 'lookup'); }
  const name = path.basename(r.abs);
  if (!INLINE.has(lib.ext(name))) res.attachment(name);
  else if (lib.ext(name) === 'txt') res.type('text/plain; charset=utf-8');
  res.sendFile(r.abs, { dotfiles: 'allow', headers: { 'Cache-Control': 'private, max-age=600' } });
});

// Mở file BIOS (.bin/.rom…) trên Data Server thẳng trong trang Fix BIOS (chép sang kho file BIOS, không đụng bản gốc)
// Tra cứu: kết quả trong các kênh Telegram (nguồn có link t.me/s/<kênh>?q={q}) — trang gọi sau khi tải xong
router.get('/training/tele', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (!q) return res.json({ channels: [] });
  const srcs = db.prepare("SELECT name, url FROM kb_sources WHERE enabled = 1 AND url LIKE 'https://t.me/s/%' ORDER BY sort, id").all()
    .map(s => ({ name: s.name, ch: tele.channelOf(s.url) })).filter(s => s.ch).slice(0, 6);
  const channels = await Promise.all(srcs.map(async s => {
    const link = `https://t.me/s/${s.ch}?q=${encodeURIComponent(q)}`;
    try { return { name: s.name, ch: s.ch, link, ...(await tele.search(s.ch, q)) }; }
    catch (e) { return { name: s.name, ch: s.ch, link, items: [], error: e.name === 'TimeoutError' ? 'Telegram trả lời quá lâu' : e.message }; }
  }));
  res.json({ q, channels });
});

router.post('/training/files/bios', noTrainee, async (req, res) => {
  const r = lib.resolve(req.body.p);
  let st; try { st = r && fs.statSync(r.abs); } catch { st = null; }
  if (!st || !st.isFile()) { req.flash('error', 'Không thấy file trên Data Server.'); return back(res, 'lookup'); }
  if (st.size > bios.MAX_MB * 1048576) { req.flash('error', `File quá lớn (tối đa ${bios.MAX_MB} MB).`); return back(res, 'lookup'); }
  const tmp = path.join(bios.TMP, 'lib-' + crypto.randomBytes(8).toString('hex'));
  try {
    await fs.promises.copyFile(r.abs, tmp);
    const f = await bios.store(tmp, path.basename(r.abs), 'upload');
    res.redirect(`/staff/bios?use=${f.id}&name=${encodeURIComponent(path.basename(r.abs))}&size=${f.size}`);
  } catch (e) {
    fs.promises.unlink(tmp).catch(() => {});
    console.error('[training] mở file BIOS', e);
    req.flash('error', 'Không mở được file: ' + e.message); back(res, 'lookup');
  }
});

// ---- Tài liệu ----
router.post('/training/docs', noTrainee, (req, res) => {
  const { data, error } = v.parse(docSchema, req.body);
  if (error) { req.flash('error', error); return back(res, 'docs'); }
  db.prepare('INSERT INTO kb_docs (category, title, url, note, created_by) VALUES (@category, @title, @url, @note, @by)').run({ ...data, by: req.user.id });
  req.flash('success', `Đã thêm "${data.title}".`);
  back(res, 'docs', `&cat=${data.category}`);
});

const loadDoc = (req, res, next) => {
  if (req.user.trainee) return noTrainee(req, res, next);
  const d = /^\d+$/.test(req.params.id) && db.prepare('SELECT * FROM kb_docs WHERE id = ?').get(req.params.id);
  if (!d) { req.flash('error', 'Không tìm thấy tài liệu.'); return back(res, 'docs'); }
  if (!canEditDoc(req, d)) { req.flash('error', 'Chỉ người đăng hoặc quản lý được sửa tài liệu này.'); return back(res, 'docs'); }
  req.doc = d; next();
};

router.post('/training/docs/:id', loadDoc, (req, res) => {
  const { data, error } = v.parse(docSchema, req.body);
  if (error) { req.flash('error', error); return back(res, 'docs'); }
  db.prepare(`UPDATE kb_docs SET category=@category, title=@title, url=@url, note=@note, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=@id`).run({ ...data, id: req.doc.id });
  req.flash('success', `Đã lưu "${data.title}".`);
  back(res, 'docs', `&cat=${data.category}`);
});

router.post('/training/docs/:id/delete', loadDoc, (req, res) => {
  db.prepare('DELETE FROM kb_docs WHERE id = ?').run(req.doc.id);
  req.flash('success', `Đã xóa "${req.doc.title}".`);
  back(res, 'docs', `&cat=${req.doc.category}`);
});

// ---- Nguồn tra cứu (quản lý) ----
const managerOnly = (req, res, next) => {
  if (req.user.role === 'manager') return next();
  req.flash('error', 'Chỉ quản lý được sửa nguồn tra cứu.'); back(res, 'lookup');
};

router.post('/training/sources', managerOnly, (req, res) => {
  const { data, error } = v.parse(srcSchema, req.body);
  if (error) { req.flash('error', error); return back(res, 'sources'); }
  db.prepare('INSERT INTO kb_sources (name, kind, url, note, sort, enabled) VALUES (@name, @kind, @url, @note, @sort, @enabled)').run(data);
  req.flash('success', `Đã thêm nguồn "${data.name}".`);
  back(res, 'sources');
});

router.post('/training/sources/:id', managerOnly, (req, res, next) => {
  if (!/^\d+$/.test(req.params.id)) return next();
  const { data, error } = v.parse(srcSchema, req.body);
  if (error) { req.flash('error', error); return back(res, 'sources'); }
  db.prepare('UPDATE kb_sources SET name=@name, kind=@kind, url=@url, note=@note, sort=@sort, enabled=@enabled WHERE id=@id').run({ ...data, id: req.params.id });
  req.flash('success', `Đã lưu nguồn "${data.name}".`);
  back(res, 'sources');
});

router.post('/training/sources/:id/delete', managerOnly, (req, res) => {
  db.prepare('DELETE FROM kb_sources WHERE id = ?').run(req.params.id);
  req.flash('success', 'Đã xóa nguồn.');
  back(res, 'sources');
});

// ---- Giáo trình ----
const lessonSchema = v.z.object({
  course: v.z.preprocess(x => (COURSES[x] ? x : 'main'), v.z.string()),
  chapter: v.reqText('Nhập tên chương', 120),
  chapter_sort: v.z.coerce.number().int().min(0).max(999).catch(0),
  title: v.reqText('Nhập tiêu đề bài', 200),
  summary: v.text(300).transform(s => s || ''),
  sort: v.z.coerce.number().int().min(0).max(9999).catch(0),
  body: v.z.preprocess(x => (x == null ? '' : String(x)), v.z.string().max(60000, 'Nội dung quá dài')),
});
const slugify = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'bai';
const findLesson = slug => db.prepare('SELECT l.*, u.full_name AS editor FROM kb_lessons l LEFT JOIN users u ON u.id = l.updated_by WHERE l.slug = ?').get(slug);

// Bài thuộc giáo trình học viên không được xem (HDSD web) → về Giáo trình
const hiddenFor = (req, res, l) => {
  if (canSeeCourse(req.user, l.course)) return false;
  req.flash('error', 'Tài khoản học viên không xem được mục này.'); back(res, 'course'); return true;
};

router.get('/training/lesson/:slug', nav, (req, res, next) => {
  const l = findLesson(req.params.slug);
  if (!l) return next();
  if (hiddenFor(req, res, l)) return;
  const toc = lessons.toc(l.course);
  const flat = toc.flatMap(g => g.lessons);
  const i = flat.findIndex(x => x.slug === l.slug);
  res.render('staff/lesson', {
    title: l.title, l, html: lessons.render(l.body), toc, prev: flat[i - 1] || null, next: flat[i + 1] || null,
    pos: i + 1, total: flat.length, isManager: req.user.role === 'manager', edit: false, C: COURSES[l.course] || COURSES.main,
    done: new Set(db.prepare('SELECT lesson_id FROM kb_progress WHERE user_id = ?').all(req.user.id).map(r => r.lesson_id)),
  });
});

router.get('/training/lesson/:slug/edit', nav, managerOnly, (req, res, next) => {
  const l = req.params.slug === 'new'
    ? { slug: 'new', course: COURSES[req.query.course] ? req.query.course : 'main', chapter: String(req.query.chapter || ''), chapter_sort: Number(req.query.cs) || 0, title: '', summary: '', body: '', sort: 999 }
    : findLesson(req.params.slug);
  if (!l) return next();
  const chapters = db.prepare('SELECT chapter, MIN(chapter_sort) AS cs FROM kb_lessons WHERE course = ? GROUP BY chapter ORDER BY cs').all(l.course);
  res.render('staff/lesson', { title: l.slug === 'new' ? 'Thêm bài' : 'Sửa: ' + l.title, l, chapters, toc: lessons.toc(l.course), isManager: true, edit: true,
    C: COURSES[l.course] || COURSES.main, scripts: ['/js/lesson-edit.js'] });
});

router.post('/training/lesson/:slug', managerOnly, (req, res, next) => {
  const isNew = req.params.slug === 'new';
  const old = isNew ? null : findLesson(req.params.slug);
  if (!isNew && !old) return next();
  const { data, error } = v.parse(lessonSchema, req.body);
  if (error) { req.flash('error', error); return res.redirect(`/staff/training/lesson/${req.params.slug}/edit`); }
  data.body = data.body.replace(/\r/g, '').trim();
  if (isNew) {
    let slug = slugify(data.title); const base = slug; let n = 1;
    while (db.prepare('SELECT 1 FROM kb_lessons WHERE slug = ?').get(slug)) slug = `${base}-${++n}`;
    db.prepare(`INSERT INTO kb_lessons (course, chapter, chapter_sort, slug, title, summary, body, sort, updated_by)
      VALUES (@course, @chapter, @chapter_sort, @slug, @title, @summary, @body, @sort, @by)`).run({ ...data, slug, by: req.user.id });
    req.flash('success', `Đã thêm bài "${data.title}".`);
    return res.redirect(`/staff/training/lesson/${slug}`);
  }
  db.prepare(`UPDATE kb_lessons SET chapter=@chapter, chapter_sort=@chapter_sort, title=@title, summary=@summary, body=@body, sort=@sort,
    updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_by=@by WHERE id=@id`).run({ ...data, by: req.user.id, id: old.id });
  req.flash('success', 'Đã lưu bài.');
  res.redirect(`/staff/training/lesson/${old.slug}`);
});

router.post('/training/lesson/:slug/delete', managerOnly, (req, res) => {
  const l = findLesson(req.params.slug);
  if (l) { db.prepare('DELETE FROM kb_lessons WHERE id = ?').run(l.id); req.flash('success', `Đã xóa bài "${l.title}".`); }
  res.redirect(`/staff/training?tab=${(COURSES[l && l.course] || COURSES.main).tab}`);
});

// Đánh dấu / bỏ đánh dấu đã học
router.post('/training/lesson/:slug/done', (req, res, next) => {
  const l = findLesson(req.params.slug);
  if (!l) return next();
  if (hiddenFor(req, res, l)) return;
  const has = db.prepare('SELECT 1 FROM kb_progress WHERE user_id = ? AND lesson_id = ?').get(req.user.id, l.id);
  if (has) db.prepare('DELETE FROM kb_progress WHERE user_id = ? AND lesson_id = ?').run(req.user.id, l.id);
  else db.prepare('INSERT INTO kb_progress (user_id, lesson_id) VALUES (?, ?)').run(req.user.id, l.id);
  // đánh dấu xong -> sang bài sau cho liền mạch
  if (!has && req.body.next && /^[a-z0-9-]+$/.test(req.body.next)) return res.redirect(`/staff/training/lesson/${req.body.next}`);
  res.redirect(`/staff/training/lesson/${l.slug}`);
});

// ---- Ảnh / video chèn vào bài (quản lý): ảnh → WebP (giữ nét chữ) vào uploads, video mp4/webm/mov lưu nguyên file vào public/media ----
const VIDEO_EXT = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/x-m4v': 'm4v' };
const IMAGE_RE = /^image\/(jpeg|png|webp|gif|avif|heic|heif|bmp|tiff)$/;
const VIDEO_MAX_MB = 500;
// Video để riêng public/media (không nằm trong uploads → không bị gói vào bản sao lưu GitHub, giới hạn 100 MB/file)
const MEDIA_DIR = path.join(__dirname, '..', '..', 'public', 'media');
fs.mkdirSync(MEDIA_DIR, { recursive: true });
const mediaUpload = multer({
  storage: multer.diskStorage({
    destination: (req, f, cb) => cb(null, VIDEO_EXT[f.mimetype] ? MEDIA_DIR : config.uploadDir),
    filename: (req, f, cb) => cb(null, `guide-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}.${VIDEO_EXT[f.mimetype] || 'tmp'}`),
  }),
  limits: { fileSize: VIDEO_MAX_MB * 1024 * 1024, files: 1 },
  fileFilter: (req, f, cb) => cb(null, IMAGE_RE.test(f.mimetype) || !!VIDEO_EXT[f.mimetype]),
}).single('file');

router.post('/training/media', (req, res) => {
  if (req.user.role !== 'manager') return res.status(403).json({ error: 'Chỉ quản lý được tải ảnh / video lên bài' });
  mediaUpload(req, res, async (err) => {
    const f = req.file;
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `File quá lớn (tối đa ${VIDEO_MAX_MB} MB)` : 'Tải lên lỗi: ' + err.message });
    if (!f) return res.status(400).json({ error: 'Chỉ nhận ảnh (jpg, png, webp, heic…) hoặc video (mp4, webm, mov)' });
    const name = Buffer.from(f.originalname, 'latin1').toString('utf8').replace(/\.[^.]+$/, '').replace(/[\[\]()]/g, ' ').trim().slice(0, 80);
    if (VIDEO_EXT[f.mimetype]) return res.json({ url: '/media/' + f.filename, kind: 'video', name });
    try {
      const url = await saveImage({ buffer: await fs.promises.readFile(f.path) }, 'guide');
      res.json({ url, kind: 'image', name });
    } catch (e) {
      res.status(400).json({ error: 'Không đọc được ảnh: ' + e.message });
    } finally {
      fs.promises.unlink(f.path).catch(() => {});
    }
  });
});

// ---- Nội quy học viên ----
router.post('/training/rules/accept', (req, res) => {
  db.prepare('UPDATE users SET rules_accepted_at = ? WHERE id = ?').run(new Date().toISOString(), req.user.id);
  req.flash('success', 'Đã đồng ý nội quy. Chúc bạn học tốt!');
  res.redirect('/staff/training');
});

router.post('/training/rules', managerOnly, (req, res) => {
  const text = String(req.body.rules || '').replace(/\r/g, '').trim().slice(0, 20000);
  const def = fs.existsSync(RULES_FILE) ? fs.readFileSync(RULES_FILE, 'utf8').trim() : '';
  const upd = { trainee_rules: req.body.reset || text === def ? '' : text };
  if (req.body.reaccept) upd.trainee_rules_at = new Date().toISOString(); // học viên phải đồng ý lại
  settings.set(upd);
  req.flash('success', req.body.reset ? 'Đã khôi phục nội quy mặc định.' : 'Đã lưu nội quy.' + (req.body.reaccept ? ' Học viên sẽ phải đồng ý lại.' : ''));
  back(res, 'rules');
});

module.exports = router;

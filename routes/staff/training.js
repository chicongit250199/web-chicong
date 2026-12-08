'use strict';
// Đào tạo - HTKT: tra cứu BIOS / schematic (thư viện nội bộ + disk server + Telegram, web...), tài liệu học, công cụ tính (cầu phân áp).
// Nhân viên thêm / sửa tài liệu mình đăng; quản lý sửa mọi tài liệu và quản lý nguồn tra cứu.
// Học viên (users.trainee): chỉ xem + đánh dấu đã học; phải đồng ý Nội quy học viên trước khi dùng.
const express = require('express');
const db = require('../../db');
const v = require('../../services/validate');
const fs = require('fs');
const path = require('path');
const lessons = require('../../services/lessons');
const settings = require('../../services/settings');

lessons.seed(); // lần đầu: nạp giáo trình từ content/giao-trinh-main.md

const router = express.Router();
const nav = (req, res, next) => { res.locals.nav = 'training'; next(); };

const CATS = { learn: 'Bài học', guide: 'Hướng dẫn sửa', bios: 'BIOS', schematic: 'Schematic / Boardview', tool: 'Phần mềm / công cụ', other: 'Khác' };
const KINDS = { disk: 'Disk server', telegram: 'Telegram', web: 'Web' };
const TABS = ['course', 'lookup', 'docs', 'calc', 'rules', 'sources', 'learners'];
const MANAGER_TABS = new Set(['sources', 'learners']);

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

router.get('/training', nav, (req, res) => {
  const tab = TABS.includes(req.query.tab) ? req.query.tab : 'course';
  const isManager = req.user.role === 'manager';
  if (MANAGER_TABS.has(tab) && !isManager) return back(res, 'course');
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
    lessonHits = db.prepare(`SELECT slug, title, summary, chapter FROM kb_lessons WHERE ${where.join(' AND ')} ORDER BY chapter_sort, sort LIMIT 30`).all(p);
  }
  const counts = Object.fromEntries(db.prepare('SELECT category, COUNT(*) AS n FROM kb_docs GROUP BY category').all().map(r => [r.category, r.n]));
  // Tiến độ học của người đang xem (tab Giáo trình) / của nhân viên + học viên (tab Học viên, quản lý)
  const done = tab === 'course' ? new Set(db.prepare('SELECT lesson_id FROM kb_progress WHERE user_id = ?').all(req.user.id).map(r => r.lesson_id)) : new Set();
  const learners = tab === 'learners' ? db.prepare(`SELECT u.id, u.username, u.full_name, u.trainee, u.rules_accepted_at, u.training_seen_at,
      (SELECT COUNT(*) FROM kb_progress p JOIN kb_lessons l ON l.id = p.lesson_id WHERE p.user_id = u.id) AS done,
      (SELECT MAX(done_at) FROM kb_progress p WHERE p.user_id = u.id) AS last_done
    FROM users u WHERE u.is_active = 1 AND u.role = 'staff' ORDER BY u.trainee DESC, u.full_name`).all() : [];
  res.render('staff/training', {
    title: 'Đào tạo - HTKT', tab, q, cat, CATS, KINDS, sources, docs, counts, isManager, lessonHits, done, learners,
    isTrainee: !!req.user.trainee, mustAccept: !rulesOk(req.user),
    totalLessons: db.prepare('SELECT COUNT(*) AS n FROM kb_lessons').get().n,
    rulesHtml: tab === 'rules' ? lessons.render(rulesText()) : '', rulesSrc: tab === 'rules' && isManager ? rulesText() : '',
    rulesAt: settings.get('trainee_rules_at') || '', acceptedAt: req.user.rules_accepted_at,
    toc: tab === 'course' ? lessons.toc() : [],
    disk: sources.find(s => s.kind === 'disk' && s.url) || null,
    canEdit: d => canEditDoc(req, d), scripts: ['/js/training.js'],
  });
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

router.get('/training/lesson/:slug', nav, (req, res, next) => {
  const l = findLesson(req.params.slug);
  if (!l) return next();
  const toc = lessons.toc(l.course);
  const flat = toc.flatMap(g => g.lessons);
  const i = flat.findIndex(x => x.slug === l.slug);
  res.render('staff/lesson', {
    title: l.title, l, html: lessons.render(l.body), toc, prev: flat[i - 1] || null, next: flat[i + 1] || null,
    pos: i + 1, total: flat.length, isManager: req.user.role === 'manager', edit: false,
    done: new Set(db.prepare('SELECT lesson_id FROM kb_progress WHERE user_id = ?').all(req.user.id).map(r => r.lesson_id)),
  });
});

router.get('/training/lesson/:slug/edit', nav, managerOnly, (req, res, next) => {
  const l = req.params.slug === 'new'
    ? { slug: 'new', chapter: String(req.query.chapter || ''), chapter_sort: Number(req.query.cs) || 0, title: '', summary: '', body: '', sort: 999 }
    : findLesson(req.params.slug);
  if (!l) return next();
  const chapters = db.prepare('SELECT chapter, MIN(chapter_sort) AS cs FROM kb_lessons GROUP BY chapter ORDER BY cs').all();
  res.render('staff/lesson', { title: l.slug === 'new' ? 'Thêm bài' : 'Sửa: ' + l.title, l, chapters, toc: lessons.toc(), isManager: true, edit: true });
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
    db.prepare(`INSERT INTO kb_lessons (chapter, chapter_sort, slug, title, summary, body, sort, updated_by)
      VALUES (@chapter, @chapter_sort, @slug, @title, @summary, @body, @sort, @by)`).run({ ...data, slug, by: req.user.id });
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
  res.redirect('/staff/training?tab=course');
});

// Đánh dấu / bỏ đánh dấu đã học
router.post('/training/lesson/:slug/done', (req, res, next) => {
  const l = findLesson(req.params.slug);
  if (!l) return next();
  const has = db.prepare('SELECT 1 FROM kb_progress WHERE user_id = ? AND lesson_id = ?').get(req.user.id, l.id);
  if (has) db.prepare('DELETE FROM kb_progress WHERE user_id = ? AND lesson_id = ?').run(req.user.id, l.id);
  else db.prepare('INSERT INTO kb_progress (user_id, lesson_id) VALUES (?, ?)').run(req.user.id, l.id);
  // đánh dấu xong -> sang bài sau cho liền mạch
  if (!has && req.body.next && /^[a-z0-9-]+$/.test(req.body.next)) return res.redirect(`/staff/training/lesson/${req.body.next}`);
  res.redirect(`/staff/training/lesson/${l.slug}`);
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

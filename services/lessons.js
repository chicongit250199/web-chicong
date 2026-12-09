'use strict';
// Giáo trình (Đào tạo - HTKT): nạp bài từ content/*.md lần đầu, hiển thị nội dung markdown rút gọn an toàn (escape HTML trước).
//
// File nguồn: "=== CHƯƠNG: <tên>" mở chương, "--- BÀI: <slug> | <tiêu đề> | <tóm tắt>" mở bài, phần dưới là nội dung.
// Cú pháp nội dung: ## / ### tiêu đề · "- " gạch đầu dòng (thụt 2 dấu cách = cấp 2) · "1. " danh sách số
// · "> " khung ghi chú · | bảng | (dòng 2 là |---|) · ![chú thích](/img/...) · **đậm** · *nghiêng* · `mã` · [chữ](link)
// · ![chú thích](/media/x.mp4) → video · ![chú thích](https://youtu.be/...) / link Google Drive file → khung xem video
const fs = require('fs');
const path = require('path');
const db = require('../db');

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeUrl = u => /^(https?:\/\/|\/(?!\/))/i.test(u) ? u : '#';

function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code class="rounded bg-slate-100 px-1 font-mono text-[0.9em] dark:bg-slate-800">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => {
      const href = safeUrl(u.replace(/&amp;/g, '&'));
      const ext = /^https?:/i.test(href);
      return `<a href="${esc(href)}" class="text-brand-600 underline"${ext ? ' target="_blank" rel="noopener noreferrer"' : ''}>${t}</a>`;
    });
}

// Video trong bài: file tải lên web (/media/*.mp4|webm|mov|m4v), YouTube, Google Drive (file chia sẻ) → null nếu không phải video
function mediaHtml(url, caption) {
  const cap = caption ? `<figcaption>${inline(caption)}</figcaption>` : '';
  if (/^\/(media|uploads)\/[\w.-]+\.(mp4|webm|mov|m4v)$/i.test(url)) {
    return `<figure><video src="${esc(url)}" controls preload="metadata" playsinline></video>${cap}</figure>`;
  }
  let m = url.match(/^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/i);
  let src = m && `https://www.youtube-nocookie.com/embed/${m[1]}`;
  if (!src && (m = url.match(/^https:\/\/drive\.google\.com\/file\/d\/([\w-]{10,})/))) src = `https://drive.google.com/file/d/${m[1]}/preview`;
  if (!src) return null;
  return `<figure><div class="embed"><iframe src="${esc(src)}" title="${esc(caption || 'Video')}" loading="lazy" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>${cap}</figure>`;
}

function render(md) {
  const lines = String(md || '').replace(/\r/g, '').split('\n');
  const out = [];
  let para = [];
  const flush = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t) { flush(); continue; }
    let m;
    if ((m = t.match(/^(#{2,3})\s+(.+)$/))) {
      flush();
      out.push(m[1].length === 2 ? `<h2>${inline(m[2])}</h2>` : `<h3>${inline(m[2])}</h3>`);
    } else if ((m = t.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/))) {
      flush();
      const media = mediaHtml(m[2], m[1]);
      if (media) { out.push(media); continue; }
      const src = /^\/(img|uploads)\//.test(m[2]) ? m[2] : '';
      if (src) out.push(`<figure><a href="${esc(src)}" target="_blank" title="Mở hình to"><img src="${esc(src)}" alt="${esc(m[1])}" loading="lazy"></a><figcaption>${inline(m[1])} · bấm để xem to</figcaption></figure>`);
    } else if (t.startsWith('>')) {
      flush();
      const q = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) { q.push(lines[i].trim().replace(/^>\s?/, '')); i++; }
      i--;
      out.push(`<aside class="note">${inline(q.join(' '))}</aside>`);
    } else if (t.startsWith('|')) {
      flush();
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(lines[i].trim()); i++; }
      i--;
      const cells = r => r.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const head = cells(rows[0]);
      const body = rows.slice(/^\|[\s:|-]+\|$/.test(rows[1] || '') ? 2 : 1);
      out.push(`<div class="tbl-wrap"><table class="tbl"><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${
        body.map(r => `<tr>${cells(r).map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
    } else if (/^(\s*)([-•*]|\d+\.)\s+/.test(line)) {
      flush();
      // gom cả khối danh sách (cấp 1 + cấp 2 thụt vào)
      const items = [];
      while (i < lines.length && /^(\s*)([-•*]|\d+\.)\s+/.test(lines[i])) {
        const mm = lines[i].match(/^(\s*)([-•*]|\d+\.)\s+(.*)$/);
        items.push({ sub: mm[1].length >= 2, ol: /\d/.test(mm[2]), text: mm[3] });
        i++;
      }
      i--;
      const ol = !items[0].sub && items[0].ol;
      let html = ol ? '<ol>' : '<ul>';
      let subOpen = false;
      items.forEach((it, k) => {
        if (it.sub) {
          if (!subOpen) { html += it.ol ? '<ol>' : '<ul>'; subOpen = it.ol ? 'ol' : 'ul'; }
          html += `<li>${inline(it.text)}</li>`;
        } else {
          if (subOpen) { html += `</${subOpen}>`; subOpen = false; }
          if (k) html += '</li>';
          html += `<li>${inline(it.text)}`;
        }
      });
      if (subOpen) html += `</${subOpen}>`;
      html += '</li>' + (ol ? '</ol>' : '</ul>');
      out.push(html);
    } else {
      para.push(t);
    }
  }
  flush();
  return out.join('\n');
}

// Đọc file giáo trình -> [{ chapter, chapter_sort, slug, title, summary, body, sort }] (dòng đầu "@version N": phiên bản nội dung)
function fileVersion(file) {
  const m = fs.readFileSync(file, 'utf8').match(/^@version\s+(\d+)/m);
  return m ? Number(m[1]) : 1;
}

function parseFile(file, course = 'main') {
  const lessons = [];
  let chapter = ''; let chapterSort = 0; let cur = null;
  for (const line of fs.readFileSync(file, 'utf8').replace(/\r/g, '').split('\n')) {
    let m;
    if ((m = line.match(/^=== CHƯƠNG:\s*(.+)$/))) { chapter = m[1].trim(); chapterSort++; cur = null; continue; }
    if ((m = line.match(/^--- BÀI:\s*([a-z0-9-]+)\s*\|\s*([^|]+?)\s*(?:\|\s*(.*))?$/))) {
      cur = { course, chapter, chapter_sort: chapterSort, slug: m[1], title: m[2], summary: (m[3] || '').trim(), body: '', sort: lessons.length + 1 };
      lessons.push(cur); continue;
    }
    if (cur) cur.body += line + '\n';
  }
  lessons.forEach(l => { l.body = l.body.trim(); });
  return lessons;
}

const SOURCE = path.join(__dirname, '..', 'content', 'giao-trinh-main.md');
// Các giáo trình nạp từ file. staffOnly: học viên không xem được. tab: tab trang Đào tạo chứa giáo trình đó
const COURSES = {
  main: { name: 'Giáo trình sửa main', tab: 'course', file: SOURCE, verKey: 'lessons_version' },
  hdsd: { name: 'Hướng dẫn sử dụng web', tab: 'guide', file: path.join(__dirname, '..', 'content', 'hdsd-web.md'), verKey: 'hdsd_version', staffOnly: true },
};

// Khởi động: nạp / cập nhật bài từ file khi file có @version mới hơn lần nạp trước (settings <verKey>).
// - bài chưa có -> thêm; bài có rồi mà CHƯA ai sửa trên web (updated_by NULL) -> ghi đè nội dung + vị trí
// - bài đã sửa trên web -> giữ nguyên (chỉ cập nhật thứ tự chương / bài)
function seed() {
  for (const [course, c] of Object.entries(COURSES)) seedCourse(course, c);
}

function seedCourse(course, { file, verKey }) {
  if (!fs.existsSync(file)) return;
  const settings = require('./settings');
  const ver = fileVersion(file);
  const have = db.prepare('SELECT COUNT(*) AS n FROM kb_lessons WHERE course = ?').get(course).n;
  if (have && Number(settings.get(verKey) || 1) >= ver) return;
  const list = parseFile(file, course);
  const get = db.prepare('SELECT id, updated_by FROM kb_lessons WHERE slug = ?');
  const ins = db.prepare(`INSERT INTO kb_lessons (course, chapter, chapter_sort, slug, title, summary, body, sort)
    VALUES (@course, @chapter, @chapter_sort, @slug, @title, @summary, @body, @sort)`);
  const upd = db.prepare(`UPDATE kb_lessons SET chapter=@chapter, chapter_sort=@chapter_sort, title=@title, summary=@summary, body=@body, sort=@sort,
    updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=@id`);
  const pos = db.prepare('UPDATE kb_lessons SET chapter=@chapter, chapter_sort=@chapter_sort, sort=@sort WHERE id=@id');
  const n = { add: 0, upd: 0, keep: 0 };
  db.transaction(() => {
    for (const l of list) {
      const row = get.get(l.slug);
      if (!row) { ins.run(l); n.add++; } else if (row.updated_by == null) { upd.run({ ...l, id: row.id }); n.upd++; } else { pos.run({ ...l, id: row.id }); n.keep++; }
    }
  })();
  settings.set({ [verKey]: ver });
  console.log(`[lessons] ${course} v${ver}: thêm ${n.add}, cập nhật ${n.upd}, giữ bản đã sửa trên web ${n.keep}`);
}

// Mục lục: [{ chapter, lessons: [...] }]
function toc(course = 'main') {
  const rows = db.prepare('SELECT id, chapter, chapter_sort, slug, title, summary, sort FROM kb_lessons WHERE course = ? ORDER BY chapter_sort, sort, id').all(course);
  const groups = [];
  rows.forEach(r => {
    let g = groups[groups.length - 1];
    if (!g || g.chapter !== r.chapter) { g = { chapter: r.chapter, chapter_sort: r.chapter_sort, lessons: [] }; groups.push(g); }
    g.lessons.push(r);
  });
  return groups;
}

module.exports = { render, parseFile, fileVersion, seed, toc, SOURCE, COURSES };

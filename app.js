// 影片選單：把 YouTube 影片分類存在手機上，一點就用 YouTube App 播放
'use strict';
const VERSION = '1.10.19';
window.__ytmStage = 'app.js 載入中';
const KEY = 'ytmenu.v1';
const $ = s => document.querySelector(s);
// 出錯時直接顯示在畫面上，方便截圖回報（不然只會看到一片空白）
function showErr(msg) {
  let el = document.getElementById('errBox');
  if (!el) { el = document.createElement('div'); el.id = 'errBox'; el.style.cssText = 'position:fixed;left:8px;right:8px;top:64px;z-index:99;background:#fff3f0;color:#a40000;border:1px solid #e0a0a0;border-radius:10px;padding:10px 12px;font-size:13px;white-space:pre-wrap;word-break:break-all'; document.body.appendChild(el); }
  el.textContent = `影片選單 v${typeof VERSION === 'string' ? VERSION : '?'} 發生錯誤，請截圖給我：\n` + String(msg).slice(0, 600);
}
window.addEventListener('error', e => showErr((e.message || e.error) + (e.error?.stack ? '\n' + e.error.stack.split('\n').slice(0, 4).join('\n') : '')));
window.addEventListener('unhandledrejection', e => showErr('Promise：' + (e.reason?.stack || e.reason)));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const isAndroid = /Android/i.test(navigator.userAgent);

// ---------- 資料 ----------
let S = load();
function blank() {
  return { cats: [], vids: [], cur: 'all', hideWatched: false, sort: 'new', lastCat: null, useApp: true, autoSeen: false, src: 'all', ytAuto: true };
}
function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && Array.isArray(d.vids)) return clean(Object.assign(blank(), d)); } catch (e) {}
  return blank();
}
// 清掉壞掉的項目（例如舊版排序 bug 留下的空分類），避免整個畫面出不來
function clean(st) {
  st.cats = (st.cats || []).filter(c => c && c.id && typeof c.name === 'string');
  st.vids = (st.vids || []).filter(v => v && v.id);
  if (st.gdirs) st.gdirs = st.gdirs.filter(g => g && g.id);
  return st;
}
let saveFailShown = false, lastSaved = '';
function save(quiet) {
  const txt = JSON.stringify(S);
  try { localStorage.setItem(KEY, txt); lastSaved = txt; saveFailShown = false; }
  catch (e) { // 存不進去的話，關掉再開就會回到舊的狀態（例如刪掉的檔案又出現），一定要讓人看到
    if (!saveFailShown) { saveFailShown = true; showErr(`資料存不進瀏覽器（約 ${(txt.length / 1e6).toFixed(1)} MB，可能超過上限），剛才的變更關掉 App 後會不見。請把這個畫面截圖給我。
${e.name}: ${e.message}`); }
  }
  if (!quiet && typeof cloudLater === 'function') cloudLater();
}
// 同時開了好幾個視窗／分頁時，一個視窗存的資料要讓其他視窗也換成新的，不然舊視窗一存檔就把刪除蓋回去
addEventListener('storage', e => {
  if (e.key !== KEY || !e.newValue || e.newValue === lastSaved) return;
  try { S = Object.assign(blank(), JSON.parse(e.newValue)); lastSaved = e.newValue; if (typeof render === 'function') render(); } catch (err) {}
});
let undoSnap = null;
function snap() { undoSnap = JSON.stringify(S); }
function undo() { if (!undoSnap) return; S = Object.assign(blank(), JSON.parse(undoSnap)); undoSnap = null; save(); render(); toast('已復原'); }
try { navigator.storage?.persist?.(); } catch (e) {}

const catName = id => S.cats.find(c => c.id === id)?.name || '未分類';
function catByName(name) {
  name = name.trim() || '未命名';
  let c = S.cats.find(x => x.name === name);
  if (!c) { c = { id: uid(), name }; S.cats.push(c); }
  return c;
}

// ---------- 解析連結 ----------
const RX = /(?:youtu\.be\/|[?&]v=|\/shorts\/|\/live\/|\/embed\/|\/v\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/g;
const titleHints = new Map(); // 分享文字裡帶的標題（B 站 App 分享會附【標題】）
function parseIds(text, bareIds) {
  const out = new Map();
  text = String(text);
  // B 站：BV 號、av 號、b23.tv 短網址
  const hint = (text.match(/【(.+?)】/) || [])[1]?.replace(/[-_]\s*(哔哩哔哩|嗶哩嗶哩|bilibili).*$/i, '').trim();
  const bili = [];
  for (const m of text.matchAll(/(BV1[0-9A-Za-z]{9})(?![0-9A-Za-z])/g)) bili.push('bili:' + m[1]);
  for (const m of text.matchAll(/bilibili\.com\/video\/av(\d+)/gi)) bili.push('bili:av' + m[1]);
  if (!bili.length) for (const m of text.matchAll(/b23\.tv\/([0-9A-Za-z]{4,})/g)) bili.push('bili:b23/' + m[1]);
  for (const id of bili) { if (!out.has(id)) out.set(id, 'b'); if (hint && bili.length === 1) titleHints.set(id, hint); }
  for (const m of String(text).matchAll(RX)) {
    const short = /\/shorts\/$/.test(m[0].slice(0, -11));
    if (!out.has(m[1])) out.set(m[1], short ? 's' : 'v');
  }
  if (bareIds) for (const line of String(text).split(/\r?\n/)) {
    const f = line.split(',')[0].trim().replace(/^"|"$/g, '');
    if (/^[A-Za-z0-9_-]{11}$/.test(f) && /[0-9_-]|[a-z].*[A-Z]|[A-Z].*[a-z]/.test(f) && !out.has(f)) out.set(f, 'v');
  }
  return out;
}

// 加入影片；已存在的就移到新分類
function addVideos(map, cat, keep) {
  let added = 0, moved = 0;
  const now = Date.now();
  let i = 0;
  for (const [id, kind] of map) {
    const v = S.vids.find(x => x.id === id);
    if (v) { if (!keep && v.cat !== cat) { v.cat = cat; moved++; } if (kind === 's') v.kind = 's'; }
    else { S.vids.push({ id, kind, title: titleHints.get(id) || '', author: '', cat, added: now - (i++), seen: false }); added++; }
    if (S.ytGone) S.ytGone = S.ytGone.filter(x => x !== id); // 自己再加回來就不再擋
  }
  save(); fetchTitles();
  return { added, moved };
}

// ---------- 抓標題（oEmbed） ----------
let busy = 0; const pending = new Set();
function jsonp(url) {
  return new Promise(res => {
    const cb = '__bj' + uid(), sc = document.createElement('script');
    const done = r => { clearTimeout(t); delete window[cb]; sc.remove(); res(r); };
    const t = setTimeout(() => done(null), 8000);
    window[cb] = done; sc.onerror = () => done(null);
    sc.referrerPolicy = 'no-referrer';
    sc.src = url + '&jsonp=jsonp&callback=' + cb;
    document.head.appendChild(sc);
  });
}
async function fetchBili(id) {
  const k = id.slice(5);
  if (k.startsWith('b23/')) return null; // 短網址在網頁裡解不開，標題靠分享文字
  const q = k.startsWith('av') ? 'aid=' + k.slice(2) : 'bvid=' + k;
  const j = await jsonp('https://api.bilibili.com/x/web-interface/view?' + q);
  if (!j) return null;
  if (j.code === 0 && j.data) return { title: j.data.title, author: j.data.owner?.name, pic: (j.data.pic || '').replace(/^http:/, 'https:') + '@320w_180h_1c.jpg' };
  if (j.code === -404 || j.code === 62002 || j.code === 62004) return { gone: true };
  return null;
}
async function fetchOne(v) {
  if (v.id.startsWith('bili:')) return fetchBili(v.id);
  const url = 'https://www.youtube.com/watch?v=' + v.id;
  try {
    const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(url));
    if (r.ok) { const j = await r.json(); return { title: j.title, author: j.author_name }; }
    if (r.status === 401 || r.status === 403 || r.status === 404) return { gone: true };
  } catch (e) {}
  try {
    const r = await fetch('https://noembed.com/embed?url=' + encodeURIComponent(url));
    const j = await r.json();
    if (j.title) return { title: j.title, author: j.author_name };
  } catch (e) {}
  return null;
}
let renderT;
function soon() { clearTimeout(renderT); renderT = setTimeout(render, 250); }
const needMeta = v => !v.title || (v.kind === 'b' && !v.pic && !v.id.startsWith('bili:b23/'));
function fetchTitles(force) {
  for (const v of S.vids) if (v.kind !== 'f' && v.kind !== 'g' && (force || (needMeta(v) && !v.gone && !v.tries)) && !pending.has(v.id)) pending.add(v.id);
  pump();
}
function pump() {
  while (busy < 4 && pending.size) {
    const id = pending.values().next().value; pending.delete(id);
    const v = S.vids.find(x => x.id === id); if (!v) continue;
    busy++;
    fetchOne(v).then(r => {
      if (r?.gone) { v.gone = true; }
      else if (r) { v.title = r.title || v.title || ''; v.author = r.author || ''; if (r.pic) v.pic = r.pic; v.gone = false; delete v.tries; }
      else v.tries = (v.tries || 0) + 1; // 離線：下次開 App 再試
      save(); soon();
    }).finally(() => { busy--; pump(); });
  }
}
addEventListener('online', () => { S.vids.forEach(v => delete v.tries); fetchTitles(); });

// ---------- 畫面 ----------
function shown(v) {
  if (v.hidden || (S.hideWatched && v.seen) || (v.img && S.readImg === false)) return false;
  if (S.src === 'yt' && (v.kind === 'f' || v.kind === 'b' || v.kind === 'g' || v.sub)) return false;
  if (S.src === 'sub' && !v.sub && !v.ch) return false; // 收藏過的訂閱影片在訂閱區也照樣看得到
  if (S.src === 'drive' && v.kind !== 'g') return false;
  if (S.src === 'bili' && v.kind !== 'b') return false;
  if (S.src === 'local' && v.kind !== 'f') return false;
  return true;
}
function counts() {
  const c = { all: 0, none: 0 };
  for (const v of S.vids) { if (!shown(v)) continue; c.all++; const k = v.cat && S.cats.some(x => x.id === v.cat) ? v.cat : 'none'; c[k] = (c[k] || 0) + 1; }
  return c;
}
function renderCats() { if (S.home !== false) renderHome(); }
function renderCatsOld() {
  const c = counts();
  const hasNone = S.vids.some(v => !v.hidden && (!v.cat || !S.cats.some(x => x.id === v.cat)));
  if (S.cur !== 'all' && S.cur !== 'none' && !S.cats.some(x => x.id === S.cur)) S.cur = 'all';
  if (S.cur === 'none' && !hasNone) S.cur = 'all';
  const chips = [['all', '全部'], ...S.cats.map(x => [x.id, x.name]), ...(hasNone ? [['none', '未分類']] : [])];
  $('#cats').innerHTML = chips.map(([id, n]) =>
    `<button class="chip${S.cur === id ? ' on' : ''}" data-cat="${esc(id)}">${esc(n)}<b>${c[id] || 0}</b></button>`).join('')
    + '<button class="chip add" id="addCat">＋ 分類</button>';
  $('#cats .on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function visible() {
  const q = $('#q').value.trim().toLowerCase();
  let list = S.vids.filter(v => {
    if (!shown(v)) return false;
    if (S.src === 'sub') { // 訂閱：新片總表（14 天內）或單一頻道
      if (S.cur === 'subnew' && !(v.added > Date.now() - SUB_DAYS * 864e5)) return false;
      if (String(S.cur).startsWith('ch:') && (v.sub || v.ch) !== String(S.cur).slice(3)) return false;
    } else {
      const k = v.cat && S.cats.some(x => x.id === v.cat) ? v.cat : 'none';
      if (S.cur !== 'all' && S.cur !== k) return false;
    }
    if (q && !((v.title || '') + ' ' + (v.author || '') + ' ' + (v.path || v.id)).toLowerCase().includes(q)) return false;
    return true;
  });
  const so = curSort(), nm = (a, b) => (a.title || '~').localeCompare(b.title || '~', 'zh-Hant', { numeric: true });
  if (so === 'new') list.sort((a, b) => tOf(b) - tOf(a));
  else if (so === 'old') list.sort((a, b) => tOf(a) - tOf(b));
  else if (so === 'titled') list.sort((a, b) => nm(b, a));
  else list.sort(nm);
  return list;
}
function watchUrl(v) {
  if (v.kind === 'g') return `https://drive.google.com/file/d/${v.fid}/view`;
  if (v.kind === 'b') { const k = v.id.slice(5); return k.startsWith('b23/') ? 'https://b23.tv/' + k.slice(4) : 'https://www.bilibili.com/video/' + k; }
  return v.kind === 's' ? `https://www.youtube.com/shorts/${v.id}` : `https://www.youtube.com/watch?v=${v.id}`; }
function openUrl(v) {
  const web = watchUrl(v);
  if (!(isAndroid && S.useApp)) return web;
  return `intent://${web.slice(8)}#Intent;scheme=https;package=${v.kind === 'b' ? 'tv.danmaku.bili' : v.kind === 'g' ? 'com.google.android.apps.docs' : 'com.google.android.youtube'};S.browser_fallback_url=${encodeURIComponent(web)};end`;
}
const thumb = id => id.startsWith('bili:') ? (S.vids.find(x => x.id === id)?.pic || PH) : `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
function localHtml(v) {
  const folder = [dirName(v.dir), ...v.path.split('/').slice(0, -1)].join('/');
  const sub = [v.dur ? fmtDur(v.dur) : '', fmtSize(v.size), folder, S.cur === 'all' && catName(v.cat) !== folder ? catName(v.cat) : ''].filter(Boolean).map(esc).join(' · ');
  return `<div class="item${v.seen ? ' seen' : ''}" data-id="${esc(v.id)}">
  <a href="#" data-play="${esc(v.id)}">
    <div class="th"><img loading="lazy" alt="" src="${esc(localThumb(v))}"><span class="tag">${v.img ? '圖片' : '本機'}</span></div>
    <div class="meta"><div class="t">${esc(v.title)}</div><div class="s">${v.seen ? '<span class="seenbadge">看過</span> · ' : ''}${sub}</div></div>
  </a>
  <button class="more" data-more="${esc(v.id)}" aria-label="更多"><svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="12" cy="19" r="1.3"/></svg></button>
</div>`;
}
function itemHtml(v) {
  if (v.kind === 'f') return localHtml(v);
  if (v.kind === 'g') return driveHtml(v);
  const title = v.title || (v.gone ? '（影片已刪除或設為私人）' : '讀取標題中…');
  const sub = [v.author, S.cur === 'all' ? catName(v.cat) : ''].filter(Boolean).map(esc).join(' · ');
  return `<div class="item${v.seen ? ' seen' : ''}" data-id="${esc(v.id)}">
  <a href="${esc(openUrl(v))}" data-open="${esc(v.id)}"${isAndroid ? '' : ' target="_blank"'} rel="noopener">
    <div class="th"><img loading="lazy" alt="" src="${esc(thumb(v.id))}">${v.kind === 's' ? '<span class="tag">Shorts</span>' : v.kind === 'b' ? '<span class="tag">B站</span>' : ''}</div>
    <div class="meta"><div class="t">${esc(title)}</div><div class="s">${v.seen ? '<span class="seenbadge">看過</span> · ' : ''}${sub}</div></div>
  </a>
  <button class="more" data-more="${esc(v.id)}" aria-label="更多"><svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="12" cy="19" r="1.3"/></svg></button>
</div>`;
}
// 排序：每一頁（來源＋分類）各自記住；時間＝本機／雲端檔案的修改時間，YouTube／B 站是加入時間
const tOf = v => v.mtime || v.mt || v.added || 0;
const sortKey = () => $('#q').value.trim() ? 'search' : (S.src || 'all') + '|' + S.cur;
const curSort = () => (S.sorts || {})[sortKey()] || S.sort || 'new';
function render() {
  const q = $('#q').value.trim();
  const home = S.home !== false && !q;
  $('#home').hidden = !home; $('#listHead').hidden = home; $('.bar').hidden = home; $('#list').hidden = home;
  $('#cats').hidden = true;
  renderAuthBar();
  if (home) { selMode = false; selIds.clear(); selUi([]); renderHome(); $('#empty').hidden = true; return; }
  if (q) { S.cur = 'all'; S.src = 'all'; }
  const list = visible();
  $('#list').innerHTML = list.map(itemHtml).join('');
  selUi(list);
  $('#lTitle').textContent = q ? `搜尋「${q}」` : (S.cur === 'all' ? '全部' : S.cur === 'none' ? '未分類' : S.cur === 'subnew' ? '訂閱新片' : String(S.cur).startsWith('ch:') ? ((S.subs || []).find(c => c.id === S.cur.slice(3))?.title || '頻道') : catName(S.cur));
  $('#lSub').textContent = q ? '' : srcName(S.src);
  $('#btnUnsub').hidden = !!q || !String(S.cur).startsWith('ch:');
  $('#btnYtPl').hidden = !!q || !ytPlCandidates().length;
  const nImg = list.filter(v => v.img).length;
  $('#count').textContent = nImg ? `${list.length - nImg} 部影片・${nImg} 張圖片` : `${list.length} 部影片`;
  $('#hideWatched').checked = S.hideWatched;
  $('#sort').value = curSort();
  $('#src').value = S.src;
  const e = $('#empty');
  if (!S.vids.length) {
    e.innerHTML = `<strong>還沒有影片</strong>在 YouTube App 按「分享」，選「影片選單」就能加進來。<br>也可以按右下角＋貼上連結，或到選單「匯入 Google Takeout」把現有播放清單整批搬過來。`;
    e.hidden = false;
  } else if (!list.length) { e.innerHTML = '<strong>這裡沒有影片</strong>'; e.hidden = false; }
  else e.hidden = true;
}

// ---------- 底部面板 ----------
function openSheet(html) {
  $('#sheet').innerHTML = '<div class="grab"></div>' + html;
  $('#sheet').hidden = false; $('#scrim').hidden = false;
  $('#sheet').scrollTop = 0;
}
let onClose = null;
function closeSheet() { if (onClose) { const f = onClose; onClose = null; f(); } $('#sheet').classList.remove('wide', 'pl'); $('#sheet').hidden = true; $('#scrim').hidden = true; $('#sheet').innerHTML = ''; }
$('#scrim').onclick = closeSheet;
addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

let toastT;
function toast(msg, undoable) {
  const t = $('#toast');
  t.innerHTML = esc(msg) + (undoable ? '<button id="undoBtn">復原</button>' : '');
  t.hidden = false;
  if (undoable) $('#undoBtn').onclick = () => { t.hidden = true; undo(); };
  clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, undoable ? 6000 : 2500);
}

// src：只列出這部影片所屬小區（本機／雲端／YouTube／B 站）的分類，其他的收在「更多分類」
const srcOfVid = v => v.kind === 'f' ? 'local' : v.kind === 'g' ? 'drive' : v.kind === 'b' ? 'bili' : 'yt';
function catPick(sel, extraNone, src) {
  let cats = S.cats, more = false;
  if (src) {
    const ids = srcCatIds(src) || new Set();
    if (src === 'yt') Object.values(S.ytMap || {}).forEach(id => ids.add(id));
    if (sel) ids.add(sel);
    const f = S.cats.filter(c => ids.has(c.id));
    if (f.length < S.cats.length) { cats = f; more = true; }
  }
  return `<div class="pick">${cats.map(c =>
  `<button class="chip${sel === c.id ? ' on' : ''}" data-pick="${esc(c.id)}">${esc(c.name)}</button>`).join('')}
  ${extraNone ? `<button class="chip${!sel ? ' on' : ''}" data-pick="">未分類</button>` : ''}
  ${more ? `<button class="chip add" data-allcats="1" data-sel="${esc(sel || '')}">更多分類…</button>` : ''}
  <button class="chip add" data-newcat="1">＋ 新分類</button></div>`;
}
document.addEventListener('click', e => { // 「更多分類…」展開全部
  const b = e.target.closest('[data-allcats]'); if (!b) return;
  e.stopPropagation(); e.preventDefault();
  const w = b.closest('.pick'); if (w) w.outerHTML = catPick(b.dataset.sel || null, true);
}, true);

// 加入影片面板（也用於「分享到這裡」）
function addSheet(prefill) {
  const ids = parseIds(prefill || '');
  const shared = ids.size > 0;
  let sel = S.home === false && S.cur !== 'all' && S.cur !== 'none' ? S.cur : (S.lastCat && S.cats.some(c => c.id === S.lastCat) ? S.lastCat : null);
  const first = [...ids.keys()][0];
  // 分類清單只列影片會去的那一區：全是 B 站連結 → B 站區，其他 → YouTube 區（其餘分類收在「更多分類…」）
  const addSrc = () => { const k = [...parseIds($('#links')?.value ?? prefill ?? '').keys()]; return k.length && k.every(id => id.startsWith('bili:')) ? 'bili' : 'yt'; };
  openSheet(`<h2>${shared ? '加入這部影片' : '加入影片'}</h2>
    ${shared && ids.size === 1 ? `<div class="vhead"><div class="th"><img alt="" src="${esc(thumb(first))}"></div><div class="t" id="shTitle">${esc(S.vids.find(v => v.id === first)?.title || titleHints.get(first) || '')}</div></div>` : ''}
    <textarea id="links" placeholder="貼上 YouTube 或 B 站連結，一次可以貼很多個" ${shared ? 'hidden' : ''}>${esc(prefill || '')}</textarea>
    <h3>${shared ? '點分類就加入' : '放到哪個分類'}</h3>
    <div id="pickWrap">${catPick(sel, true, addSrc())}</div>
    ${shared ? '' : '<div class="row"><button class="btn wide" data-close>取消</button><button class="btn pri wide" id="doAdd">加入</button></div>'}`);
  if (shared && ids.size === 1) {
    const v = S.vids.find(x => x.id === first);
    if (!v?.title) fetchOne({ id: first }).then(r => { const el = $('#shTitle'); if (el && r?.title) el.textContent = r.title; });
  }
  const commit = cat => {
    const map = parseIds($('#links').value);
    if (!map.size) { toast('找不到 YouTube 或 B 站連結'); return; }
    snap();
    const r = addVideos(map, cat);
    S.lastCat = cat; save(); closeSheet(); render();
    const n = catName(cat);
    toast(r.added ? `已加入「${n}」${r.added > 1 ? ` ${r.added} 部` : ''}` : r.moved ? `已移到「${n}」` : `已經在「${n}」了`, r.added || r.moved);
  };
  let lastSrc = addSrc();
  $('#links').oninput = () => { const k = addSrc(); if (k !== lastSrc) { lastSrc = k; $('#pickWrap').innerHTML = catPick(sel, true, k); } };
  $('#sheet').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (('close' in b.dataset)) return closeSheet();
    if (b.dataset.newcat) return newCatInline(c => { sel = c.id; if (shared) commit(sel); else $('#pickWrap').innerHTML = catPick(sel, true, addSrc()); }, addSrc());
    if ('pick' in b.dataset) { sel = b.dataset.pick || null; if (shared) return commit(sel); $('#pickWrap').innerHTML = catPick(sel, true, addSrc()); return; }
    if (b.id === 'doAdd') commit(sel);
  };
}
// 在面板內新增分類
const wantsDirs = src => !src || src === 'local' || src === 'drive';
function newCatInline(done, src) {
  const w = $('#pickWrap');
  w.innerHTML = `<div class="mc"><input type="text" id="ncName" placeholder="新分類名稱" maxlength="30" enterkeyhint="done"><button class="btn pri" id="ncOk">建立</button></div>`;
  const inp = $('#ncName'); inp.focus();
  const ok = () => { const n = inp.value.trim(); if (!n) return; const isNew = !S.cats.some(x => x.name === n); const c = catByName(n); if (isNew && src) c.src = src; save(); render(); if (isNew && wantsDirs(src)) { catDirsCreate(c); driveCatCreate(c); } done(c); };
  $('#ncOk').onclick = e => { e.stopPropagation(); ok(); };
  inp.onkeydown = e => { if (e.key === 'Enter') ok(); };
}

// 單部影片選單
function videoSheet(id) {
  const v = S.vids.find(x => x.id === id); if (!v) return;
  if (v.kind === 'f') return localSheet(v);
  if (v.kind === 'g') return driveSheet(v);
  openSheet(`<div class="vhead"><div class="th"><img alt="" src="${esc(thumb(v.id))}"></div><div><div class="t">${esc(v.title || v.id)}</div><div class="s" style="color:var(--sub);font-size:13px">${esc(v.author)}</div></div></div>
    <h3>移到分類</h3><div id="pickWrap">${catPick(v.cat, true, srcOfVid(v))}</div>
    <div class="menu acts">
      <button data-act="del" class="dang">刪除</button>
      <button data-act="seen">${v.seen ? '標為沒看' : '標為看過'}</button>
      <button data-act="rename">修改標題</button>
      <button data-act="copy">複製連結</button>
      <button data-act="browser">開網頁</button>
    </div>`);
  $('#sheet').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.newcat) return newCatInline(c => ytMoveTo(v, c.id), srcOfVid(v));
    if ('pick' in b.dataset) return ytMoveTo(v, b.dataset.pick || null);
    if (b.dataset.ydel) { // 刪除確認：只從選單移除，或也從 YouTube 播放清單移除
      snap(); S.vids = S.vids.filter(x => x !== v);
      if (b.dataset.ydel === 'yt') { (S.ytOps ||= []).push({ vid: v.id, from: v.yt, ypi: v.ypi || '' }); ytOpsLater(); }
      (S.ytGone ||= []).includes(v.id) || S.ytGone.push(v.id);
      save(); closeSheet(); render(); toast(b.dataset.ydel === 'yt' ? '已刪除，也會從 YouTube 播放清單移除' : '已從選單移除', true); return;
    }
    const a = b.dataset.act;
    if (a === 'seen') { v.seen = !v.seen; save(); closeSheet(); render(); }
    if (a === 'rename') {
      b.closest('.menu').innerHTML = `<div class="mc"><input type="text" id="rnInput" maxlength="200" value="${esc(v.title)}"><button class="btn pri" id="rnOk">儲存</button></div>`;
      const inp = $('#rnInput'); inp.focus(); inp.select();
      const ok = () => { v.title = inp.value.trim() || v.title; save(); closeSheet(); render(); };
      $('#rnOk').onclick = ev => { ev.stopPropagation(); ok(); }; inp.onkeydown = ev => { if (ev.key === 'Enter') ok(); };
      return;
    }
    if (a === 'copy') { try { await navigator.clipboard.writeText(watchUrl(v)); toast('已複製'); } catch (err) { toast(watchUrl(v)); } closeSheet(); }
    if (a === 'browser') { closeSheet(); if (isAndroid) location.href = watchUrl(v); else open(watchUrl(v), '_blank', 'noopener'); }
    if (a === 'del') {
      const pl = ytCanEdit(v) && (S.ytPls || []).find(p => p.id === v.yt);
      if (!pl && !v.yt) { snap(); S.vids = S.vids.filter(x => x !== v); if (v.kind !== 'b') (S.ytGone ||= []).includes(v.id) || S.ytGone.push(v.id); save(); closeSheet(); render(); toast('已刪除', true); return; }
      b.closest('.menu').innerHTML = `${pl ? `<button data-ydel="yt" class="dang">刪除，也從 YouTube 播放清單「${esc(pl.title)}」移除</button>` : ''}
        <button data-ydel="menu"${pl ? '' : ' class="dang"'}>只從選單移除（YouTube 上不動，之後同步也不會再加回來）</button>`;
      return;
    }
  };
}

// 管理分類
const newCatIds = new Set(), oldNames = {};
// 首頁某一區（本機／雲端…）顯示的分類，跟 renderHome 同一套規則
function srcCatIds(k) {
  const src = SOURCES.find(x => x.k === k); if (!src) return null;
  const base = S.vids.filter(v => !v.hidden && !(v.img && S.readImg === false));
  const ids = new Set(base.filter(src.test).map(v => v.cat));
  const used = new Set(base.map(v => v.cat));
  const roots = new Set([...dirs.map(d => d.cat), ...(S.gdirs || []).map(g => g.cat)]);
  S.cats.forEach(c => { if (!used.has(c.id) && !roots.has(c.id) && emptyHome(c) === k) ids.add(c.id); });
  return ids;
}
function emptyHome(c) {
  const emptyIn = dirs.length ? 'local' : (S.gdirs || []).length ? 'drive' : '';
  const src = c.src === 'sub' ? 'yt' : c.src;
  if (src === 'yt' || src === 'bili') return src;
  if (Object.values(S.ytMap || {}).includes(c.id)) return 'yt';
  if (src === 'local' && dirs.length) return 'local';
  if (src === 'drive' && (S.gdirs || []).length) return 'drive';
  return emptyIn;
}
let catScope = null; // 只管理某一區的分類（null = 全部）
const SRC_NAME = { local: '本機資料夾', drive: '雲端硬碟', yt: 'YouTube', bili: 'B 站' };
function catsSheet(focusId, scope) {
  if (scope !== undefined) catScope = scope;
  const ids = catScope ? srcCatIds(catScope) : null;
  if (ids) for (const id of newCatIds) ids.add(id);
  const list = ids ? S.cats.filter(c => ids.has(c.id)) : S.cats;
  openSheet(`<h2>管理分類${catScope ? `<small style="font-weight:400;color:var(--sub);font-size:14px">・${esc(SRC_NAME[catScope] || '')}</small>` : ''}</h2><p>改名直接打字；箭頭調整順序。刪除分類時，裡面的影片會移到「未分類」。${catScope ? ' <a href="#" id="mcAll">顯示全部分類</a>' : ''}</p>
    <div id="mcList">${list.map((c, i) => `<div class="mc" data-id="${esc(c.id)}">
      <input type="text" value="${esc(c.name)}" maxlength="30" aria-label="分類名稱">
      <button class="icon" data-mv="-1" aria-label="上移" ${i ? '' : 'disabled'}><svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg></button>
      <button class="icon" data-mv="1" aria-label="下移" ${i < list.length - 1 ? '' : 'disabled'}><svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button>
      <button class="icon" data-delcat="1" aria-label="刪除"><svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg></button>
    </div>`).join('') || '<p>還沒有分類。</p>'}</div>
    <div class="row"><button class="btn wide" id="mcNew">＋ 新分類</button><button class="btn pri wide" data-close>完成</button></div>`);
  if (focusId) $(`.mc[data-id="${focusId}"] input`)?.focus();
  $('#mcAll')?.addEventListener('click', e => { e.preventDefault(); catsSheet(null, null); });
  const scopeNow = catScope;
  onClose = () => { catScope = null; for (const id of newCatIds) { const c = S.cats.find(x => x.id === id); if (!c) continue; if (scopeNow && !c.src) c.src = scopeNow; if (wantsDirs(scopeNow)) { catDirsCreate(c); driveCatCreate(c); } } newCatIds.clear(); save(); };
  $('#mcList').addEventListener('focusin', e => { const r = e.target.closest('.mc'); const c = r && S.cats.find(x => x.id === r.dataset.id); if (c) oldNames[c.id] ??= c.name; });
  $('#mcList').addEventListener('change', e => { const r = e.target.closest('.mc'); const c = r && S.cats.find(x => x.id === r.dataset.id); if (!c || newCatIds.has(c.id)) return; const o = oldNames[c.id]; delete oldNames[c.id]; if (o && o !== c.name) { catDirsRename(c, o); driveCatRename(c, o); ytCatRename(c); } });
  $('#mcList').oninput = e => { const r = e.target.closest('.mc'); const c = S.cats.find(x => x.id === r.dataset.id); if (c) { c.name = e.target.value.trim() || c.name; save(); renderCats(); } };
  $('#sheet').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (('close' in b.dataset)) { closeSheet(); render(); return; }
    if (b.id === 'mcNew') { let n = '新分類', k = 2; while (S.cats.some(c => c.name === n)) n = '新分類 ' + k++; const c = catByName(n); newCatIds.add(c.id); save(); render(); catsSheet(c.id); $(`.mc[data-id="${c.id}"] input`)?.select(); return; }
    const r = b.closest('.mc'); if (!r) return;
    const i = S.cats.findIndex(x => x.id === r.dataset.id);
    if (b.dataset.mv) { // 跟清單裡相鄰的那個交換（只看這一區的分類時，跳過其他區的）
      const k = list.findIndex(x => x.id === r.dataset.id), o = list[k + +b.dataset.mv]; if (!o) return;
      const j = S.cats.findIndex(x => x.id === o.id); if (i < 0 || j < 0) return catsSheet(); // 用 id 找，清單可能被同步換過
      [S.cats[i], S.cats[j]] = [S.cats[j], S.cats[i]]; save(); render(); catsSheet(); return;
    }
    if (b.dataset.delcat) {
      snap(); const c = S.cats[i]; S.cats.splice(i, 1);
      S.vids.forEach(v => { if (v.cat === c.id) v.cat = null; });
      save(); render(); catsSheet(); toast(`已刪除「${c.name}」`, true);
    }
  };
}

// 設定選單
function menuSheet() {
  const gone = S.vids.filter(v => v.gone).length;
  $('#sheet').classList.add('wide');
  openSheet(`<h2>選單</h2><div class="msec">
    <section><h3>分類與顯示</h3><div class="menu">
      <button data-act="cats">管理分類</button>
      <label><input type="checkbox" id="optApp" ${S.useApp ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--acc)"> 用 YouTube／B 站 App 開啟（Android）</label>
      <label><input type="checkbox" id="optSeen" ${S.autoSeen ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--acc)"> 點開影片後自動標記看過</label>
    </div></section>
    <section><h3>資料夾</h3><div class="menu">
      ${FS ? '<button data-act="addDir">＋ 加入本機影片資料夾</button>' : '<button disabled style="opacity:.5">本機資料夾（請用 Chrome 或 Edge）</button>'}
      <button data-act="gpick">＋ 加入 Google 雲端硬碟資料夾</button>
      <button data-act="dirs">管理資料夾（重新掃描、移除）</button>
      <label><input type="checkbox" id="optImg" ${S.readImg !== false ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--acc)"> 資料夾也讀取圖片檔</label>
    </div></section>
    <section><h3>YouTube</h3><div class="menu">
      <button data-act="ytsync">Google 登入與自動同步${S.ytClient ? '（已設定）' : ''}</button>
      <label><input type="file" id="fTakeout" accept=".csv,.json,text/csv,application/json" multiple hidden>匯入 Google Takeout 播放清單</label>
      <button data-act="titles">重新抓所有標題</button>
      ${gone ? `<button data-act="purge" class="dang">清掉 ${gone} 部已刪除／私人影片</button>` : ''}
      <button data-act="help">怎麼搬現有收藏？</button>
    </div></section>
    <section><h3>備份</h3><div class="menu">
      <button data-act="export">下載備份檔</button>
      <label><input type="file" id="fBackup" accept=".json,application/json" hidden>從備份檔還原</label>
    </div><p style="margin:8px 0 0">資料只存在這台裝置的瀏覽器裡，換裝置或清除資料前記得先下載備份。v${VERSION}</p></section>
  </div>`);
  $('#optApp').onchange = e => { S.useApp = e.target.checked; save(); render(); };
  $('#optSeen').onchange = e => { S.autoSeen = e.target.checked; save(); };
  $('#optImg').onchange = e => { S.readImg = e.target.checked; save(); render(); if (S.readImg) { dirs.filter(d => d.ok).forEach(d => scanDir(d)); if (needDrive() && ytTok(true)) driveScanAll(false); } };
  $('#fTakeout').onchange = e => importFiles([...e.target.files]);
  $('#fBackup').onchange = e => importFiles([...e.target.files], true);
  $('#sheet').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'cats') catsSheet();
    if (a === 'export') exportBackup();
    if (a === 'titles') { S.vids.forEach(v => { delete v.tries; v.gone = false; }); fetchTitles(true); closeSheet(); toast('重新抓取中…'); }
    if (a === 'purge') { snap(); S.vids = S.vids.filter(v => !v.gone); save(); closeSheet(); render(); toast('已清除', true); }
    if (a === 'help') helpSheet();
    if (a === 'ytsync') ytSheet();
    if (a === 'addDir') addDir();
    if (a === 'dirs') foldersSheet();
    if (a === 'gpick') drivePicker();
  };
}
function helpSheet() {
  openSheet(`<h2>搬現有收藏</h2>
  <p><b>少量影片</b>：在 YouTube 打開影片 → 分享 → 選「影片選單」→ 點分類。第一次要先把這個網頁「安裝」或「加到主畫面」，分享清單才會出現它。</p>
  <p><b>整批搬</b>（播放清單、稍後觀看）：</p>
  <p>1. 用瀏覽器開 takeout.google.com，先按「取消全選」，只勾「YouTube 和 YouTube Music」。<br>
  2. 點「已包含所有 YouTube 資料」，只留「播放清單」。<br>
  3. 建立匯出，等 Google 寄信，下載 zip 並解壓縮。<br>
  4. 打開 YouTube 資料夾裡的「播放清單」資料夾，回到這裡選「匯入 Google Takeout 播放清單」，把裡面的 CSV 檔全選。</p>
  <p>每個播放清單會變成一個同名分類，標題和縮圖會自動補上。</p>
  <a class="btn pri" style="display:inline-flex;align-items:center;text-decoration:none" href="https://takeout.google.com/" rel="noopener">打開 Google Takeout</a>`);
  $('#sheet').onclick = null;
}

async function importFiles(files, backupOnly) {
  if (!files.length) return;
  snap();
  let added = 0, moved = 0, cats = 0;
  for (const f of files) {
    const text = await f.text();
    let j = null;
    if (/\.json$/i.test(f.name) || /^\s*\{/.test(text)) { try { j = JSON.parse(text); } catch (e) {} }
    if (j && Array.isArray(j.vids)) { // 本 App 的備份檔
      for (const c of j.cats || []) if (!S.cats.some(x => x.id === c.id)) { S.cats.push({ id: c.id, name: c.name }); cats++; }
      for (const v of j.vids) {
        const o = S.vids.find(x => x.id === v.id);
        if (o) Object.assign(o, v); else { S.vids.push(v); added++; }
      }
      continue;
    }
    if (backupOnly) { toast(`「${f.name}」不是備份檔`); continue; }
    const ids = parseIds(text, true);
    if (!ids.size) continue;
    const name = f.name.replace(/\.(csv|json|txt)$/i, '').replace(/[-_ ]*(videos|影片)$/i, '').trim();
    const had = S.cats.length;
    const c = catByName(name);
    if (S.cats.length > had) cats++;
    const r = addVideos(ids, c.id, true); added += r.added; moved += r.moved;
  }
  save(); closeSheet(); render(); fetchTitles();
  toast(`匯入完成：新增 ${added} 部、${cats} 個分類${moved ? `、移動 ${moved} 部` : ''}`, true);
}
function exportBackup() {
  const data = JSON.stringify({ app: 'yt-menu', version: VERSION, at: new Date().toISOString(), cats: S.cats, vids: S.vids.filter(v => v.kind !== 'f' && v.kind !== 'g') }, null, 1); // 本機影片綁定這台裝置，不放進備份
  const a = document.createElement('a');
  const d = new Date();
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  a.download = `影片選單備份-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('備份檔已下載');
}

// ---------- 本機影片（File System Access API：電腦 Chrome/Edge、Android Chrome 132+） ----------
const FS = 'showDirectoryPicker' in window;
const VIDEO_RX = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|3gp|ts|mts|m2ts|mpg|mpeg)$/i;
const IMG_RX = /\.(jpe?g|png|gif|webp|bmp|avif)$/i;
let dirs = [];            // [{id, name, handle, cat, ok}]
const thumbMem = new Map();
const PH = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#3a3836"/><path d="M68 30v30l26-15z" fill="#bbb"/></svg>');
const fmtSize = n => !n ? '' : n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + ' KB' : n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : (n / 1e6).toFixed(n > 1e8 ? 0 : 1) + ' MB';
const fmtDur = d => { d = Math.round(d); const h = d / 3600 | 0, m = (d % 3600) / 60 | 0, s = d % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
const dirName = id => dirs.find(d => d.id === id)?.name || '';
const tkey = v => v.id + '|' + v.mtime;
function localThumb(v) { return thumbMem.get(tkey(v)) || PH; }

function idb() {
  return idb.p ||= new Promise((res, rej) => {
    const r = indexedDB.open('ytmenu', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('dirs', { keyPath: 'id' }); r.result.createObjectStore('thumbs'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idbDo(store, mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode); const r = fn(t.objectStore(store));
    t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error);
  });
}
const saveDir = d => idbDo('dirs', 'readwrite', s => s.put({ id: d.id, name: d.name, handle: d.handle, cat: d.cat, link: d.link }));

async function initLocal() {
  if (!FS) return;
  try {
    dirs = (await idbDo('dirs', 'readonly', s => s.getAll())) || [];
    const keys = (await idbDo('thumbs', 'readonly', s => s.getAllKeys())) || [];
    const vals = (await idbDo('thumbs', 'readonly', s => s.getAll())) || [];
    keys.forEach((k, i) => thumbMem.set(k, vals[i]));
  } catch (e) { return; }
  for (const d of dirs) {
    d.ok = (await d.handle.queryPermission({ mode: 'readwrite' }).catch(() => 'denied')) === 'granted';
    if (d.ok) scanDir(d);
  }
  render();
}
async function grant(d) {
  try { d.ok = (await d.handle.requestPermission({ mode: 'readwrite' })) === 'granted'; } catch (e) { d.ok = false; }
  return d.ok;
}
function renderAuthBar() {
  let bar = $('#authBar');
  const need = dirs.filter(d => !d.ok);
  if (!need.length) { bar?.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'authBar'; bar.className = 'auth'; $('.bar').after(bar); }
  bar.innerHTML = `<span>本機資料夾「${esc(need.map(d => d.name).join('、'))}」要再按一次允許才能播放和更新</span><button class="btn pri" id="authBtn">允許</button>`;
  $('#authBtn').onclick = async () => { for (const d of need) if (await grant(d)) await scanDir(d); render(); };
}

async function addDir() {
  let h;
  try { h = await window.showDirectoryPicker({ id: 'videos', mode: 'readwrite' }); } catch (e) { return; }
  for (const d of dirs) if (await d.handle.isSameEntry?.(h)) { closeSheet(); toast(`「${h.name}」已經加過了，重新掃描中`); d.ok = true; return scanDir(d, true); }
  const d = { id: uid(), name: h.name, handle: h, cat: catByName(h.name).id, ok: true };
  dirs.push(d); await saveDir(d); save();
  closeSheet(); toast(`掃描「${h.name}」中…`);
  await scanDir(d, true);
}

async function* walk(h, pre, depth) {
  for await (const [name, e] of h.entries()) {
    if (name.startsWith('.')) continue;
    if (e.kind === 'directory') { if (depth < 6) yield* walk(e, pre + name + '/', depth + 1); }
    else if (VIDEO_RX.test(name) || (S.readImg !== false && IMG_RX.test(name))) yield [pre + name, e];
  }
}
async function scanDir(d, report) {
  const seen = new Set(); let added = 0, repaired = 0;
  const now = Date.now();
  try {
    for await (const [path, fh] of walk(d.handle, '', 0)) {
      const id = 'f:' + d.id + ':' + path; seen.add(id);
      let f; try { f = await fh.getFile(); } catch (e) { continue; }
      let v = S.vids.find(x => x.id === id);
      if (!v) {
        if (!S.cats.some(c => c.id === d.cat)) { d.cat = catByName(d.name).id; saveDir(d); }
        const sub = path.includes('/') ? path.split('/')[0] : '';
        const vc = sub ? (S.cats.find(c => safeName(c.name) === sub) || catByName(sub)).id : d.cat;
        v = { id, kind: 'f', dir: d.id, path, title: f.name.replace(/\.[^.]+$/, ''), cat: vc, added: now - added, seen: false, ...(IMG_RX.test(f.name) ? { img: true } : {}) };
        S.vids.push(v); added++;
      }
      v.size = f.size; v.mtime = f.lastModified;
      if (v.cat && !S.cats.some(c => c.id === v.cat)) { // 分類不見了 → 依子資料夾名稱找回
        const sub = path.includes('/') ? path.split('/')[0] : '';
        const nm = sub || d.name, twin = S.cats.find(c => c.name === nm || safeName(c.name) === nm);
        if (twin) v.cat = twin.id; else { S.cats.push({ id: v.cat, name: nm }); repaired++; }
      }
    }
  } catch (e) {
    if (e.name === 'NotFoundError') { await removeDir(d, true); return; } // 整個資料夾在硬碟上被刪了
    d.ok = false; render(); return;
  }
  if (repaired) toast(`已依資料夾名稱找回 ${repaired} 個分類`);
  const before = S.vids.length;
  const goneCats = new Set(S.vids.filter(v => v.kind === 'f' && v.dir === d.id && !seen.has(v.id)).map(v => v.cat));
  S.vids = S.vids.filter(v => v.kind !== 'f' || v.dir !== d.id || seen.has(v.id)); // 檔案已不在就移出清單
  const gone = before - S.vids.length;
  for (const id of [...goneCats]) { const c = S.cats.find(x => x.id === id); if (!c || await exists(d.handle, safeName(c.name), 'dir')) goneCats.delete(id); }
  pruneCats(goneCats); // 子資料夾被刪掉、分類也空了 → 分類一起移除
  save(); render();
  if (report) toast(`「${d.name}」：新增 ${added} 部${gone ? `、移除 ${gone} 部已不存在的` : ''}${repaired ? `、找回 ${repaired} 個分類` : ''}`);
  thumbQueue(d);
}

// 縮圖：用 <video> 取一格畫面，存在 IndexedDB
let thumbBusy = false;
async function thumbQueue() {
  if (thumbBusy) return; thumbBusy = true;
  try {
    for (;;) {
      const v = S.vids.find(x => x.kind === 'f' && !x.noThumb && !thumbMem.has(tkey(x)) && dirs.find(d => d.id === x.dir)?.ok);
      if (!v) break;
      const f = await localFile(v).catch(() => null);
      const r = f ? await (v.img ? grabImage(f) : grabFrame(f)) : null;
      if (r) {
        thumbMem.set(tkey(v), r.url); v.dur = r.dur;
        idbDo('thumbs', 'readwrite', s => s.put(r.url, tkey(v))).catch(() => {});
      } else v.noThumb = true;
      save(); soon();
    }
  } finally { thumbBusy = false; }
}
function grabFrame(file) {
  return new Promise(res => {
    const vid = document.createElement('video'); const url = URL.createObjectURL(file);
    let done = false;
    const end = r => { if (done) return; done = true; clearTimeout(t); vid.removeAttribute('src'); vid.load(); URL.revokeObjectURL(url); res(r); };
    const t = setTimeout(() => end(null), 10000);
    vid.muted = true; vid.preload = 'metadata'; vid.playsInline = true;
    vid.onloadedmetadata = () => { vid.currentTime = Math.min(2, (vid.duration || 10) / 10); };
    vid.onseeked = () => {
      try {
        const c = document.createElement('canvas'); c.width = 320; c.height = 180;
        const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 320, 180);
        const k = Math.max(320 / vid.videoWidth, 180 / vid.videoHeight); const w = vid.videoWidth * k, h = vid.videoHeight * k;
        g.drawImage(vid, (320 - w) / 2, (180 - h) / 2, w, h);
        end({ url: c.toDataURL('image/jpeg', 0.7), dur: vid.duration });
      } catch (e) { end(null); }
    };
    vid.onerror = () => end(null);
    vid.src = url;
  });
}

async function localHandle(v) {
  const d = dirs.find(x => x.id === v.dir); if (!d) throw new Error('nodir');
  if (!d.ok && !(await grant(d))) throw new Error('perm');
  const parts = v.path.split('/'); const name = parts.pop();
  let h = d.handle;
  for (const p of parts) h = await h.getDirectoryHandle(p);
  return { parent: h, name, fh: await h.getFileHandle(name) };
}
async function localFile(v) { return (await localHandle(v)).fh.getFile(); }

// 本機播放器：照影片比例顯示（不留播放器的黑底），並自動偵測、裁掉影片檔裡燒進去的黑邊
function fitPlayer(url) {
  const p = $('#player'), box = $('#pbox');
  const setAR = (w, h) => { $('#sheet').style.setProperty('--ar', w / h); box.style.aspectRatio = `${w} / ${h}`; };
  p.addEventListener('loadedmetadata', () => { if (p.videoWidth) setAR(p.videoWidth, p.videoHeight); detectBars(url, p.duration).then(c => c && applyCrop(c)).catch(() => {}); }, { once: true });
  const fmt = t => { t = Math.max(0, t | 0); const h = t / 3600 | 0, m = (t % 3600) / 60 | 0, s = t % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
  const upd = () => { if (!p.duration) return; $('#pSeek').value = p.currentTime / p.duration * 1000; $('#pTime').textContent = fmt(p.currentTime) + ' / ' + fmt(p.duration); $('#pIco').setAttribute('d', p.paused ? 'M8 5v14l11-7z' : 'M7 5h4v14H7zM13 5h4v14h-4z'); };
  ['timeupdate', 'play', 'pause', 'loadedmetadata'].forEach(ev => p.addEventListener(ev, upd));
  $('#pSeek').oninput = e => { if (p.duration) p.currentTime = e.target.value / 1000 * p.duration; };
  function applyCrop(c) {
    const W = p.videoWidth, H = p.videoHeight, cw = W - c.l - c.r, ch = H - c.t - c.b;
    setAR(cw, ch);
    Object.assign(p.style, { position: 'absolute', width: W / cw * 100 + '%', height: H / ch * 100 + '%', left: -c.l / cw * 100 + '%', top: -c.t / ch * 100 + '%', maxHeight: 'none', borderRadius: 0 });
    p.controls = false; $('#pctl').hidden = false; // 原生控制列會被裁掉，改用自己的
    p.onclick = () => { p.paused ? p.play() : p.pause(); };
    upd();
  }
}
// 在兩個時間點各取一張畫面，兩張都全黑的邊才算黑邊（避免夜景被誤判）
async function detectBars(url, dur) {
  const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = url;
  await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = no; setTimeout(no, 8000); });
  const W = v.videoWidth, H = v.videoHeight; if (!W || !H) return null;
  const sw = Math.min(320, W), sh = Math.round(H * sw / W);
  const cv = document.createElement('canvas'); cv.width = sw; cv.height = sh; const g = cv.getContext('2d', { willReadFrequently: true });
  const res = [];
  for (const f of [0.15, 0.5, 0.8]) {
    v.currentTime = Math.min((dur || v.duration || 10) * f, (v.duration || 10) - 0.5);
    await new Promise(ok => { v.onseeked = ok; setTimeout(ok, 3000); });
    g.drawImage(v, 0, 0, sw, sh);
    const d = g.getImageData(0, 0, sw, sh).data;
    const lum = (x, y) => { const i = (y * sw + x) * 4; return 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; };
    const colDark = x => { for (let y = 0; y < sh; y += 2) if (lum(x, y) > 28) return false; return true; };
    const rowDark = y => { for (let x = 0; x < sw; x += 2) if (lum(x, y) > 28) return false; return true; };
    let l = 0; while (l < sw / 2 && colDark(l)) l++;
    let r = 0; while (r < sw / 2 && colDark(sw - 1 - r)) r++;
    let t = 0; while (t < sh / 2 && rowDark(t)) t++;
    let b = 0; while (b < sh / 2 && rowDark(sh - 1 - b)) b++;
    if (l >= sw / 2 - 1) return null; // 整張黑（片頭），不判斷
    res.push({ l, r, t, b });
  }
  v.removeAttribute('src'); v.load();
  const k = W / sw, min = a => Math.min(...res.map(x => x[a]));
  const c = { l: min('l') * k, r: min('r') * k, t: min('t') * k, b: min('b') * k };
  for (const a of ['l', 'r']) c[a] = c[a] < W * 0.03 ? 0 : Math.ceil(c[a] + k);
  for (const a of ['t', 'b']) c[a] = c[a] < H * 0.03 ? 0 : Math.ceil(c[a] + k);
  return c.l || c.r || c.t || c.b ? c : null;
}
async function playLocal(id) {
  const v = S.vids.find(x => x.id === id); if (!v) return;
  if (v.img) return imageViewer(id);
  let f;
  try { f = await localFile(v); } catch (e) { toast(e.message === 'perm' ? '需要允許讀取資料夾' : '找不到這個檔案，可能已被移動或刪除'); return; }
  const url = URL.createObjectURL(f);
  $('#sheet').classList.add('pl'); $('#sheet').style.removeProperty('--ar');
  const PS = { s: '58vh', m: '70vh', l: '80vh' }; let ps = localStorage.getItem('ytmenu.psize') || 's'; if (!PS[ps]) ps = 's';
  $('#sheet').style.setProperty('--ph', PS[ps]);
  openSheet(`<div class="plv"><div class="pwrap" id="pwrap"><div class="pbox" id="pbox"><video id="player" controls autoplay playsinline src="${esc(url)}"></video></div>
    <div class="pctl" id="pctl" hidden><button class="icon" id="pPlay" aria-label="播放／暫停"><svg viewBox="0 0 24 24"><path id="pIco" d="M8 5v14l11-7z"/></svg></button><input type="range" id="pSeek" min="0" max="1000" value="0" aria-label="進度"><span id="pTime">0:00</span><button class="icon" id="pFs" aria-label="全螢幕"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button></div></div>
    <div class="pside"><h2>${esc(v.title)}</h2><p>${esc([dirName(v.dir) + '/' + v.path, fmtSize(v.size)].join(' · '))}</p>
    <div class="row"><div class="seg" id="pSize">${[['s', '小'], ['m', '中'], ['l', '大']].map(([k, t]) => `<button class="btn${k === ps ? ' on' : ''}" data-ps="${k}">${t}</button>`).join('')}</div><button class="btn" id="fsBtn">全螢幕</button><button class="btn" id="pMore">分類／刪除…</button><button class="btn wide" data-close>關閉</button></div></div></div>`);
  onClose = () => { const p = $('#player'); if (p) { p.pause(); p.removeAttribute('src'); p.load(); } URL.revokeObjectURL(url); };
  $('#player').onerror = () => toast('瀏覽器無法播放這個格式（常見於 MKV、AVI）');
  fitPlayer(url);
  if (S.autoSeen && !v.seen) { v.seen = true; save(); render(); }
  $('#sheet').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (('close' in b.dataset)) closeSheet();
    if (b.id === 'fsBtn' || b.id === 'pFs') return document.fullscreenElement ? document.exitFullscreen() : $('#pwrap').requestFullscreen?.().catch(() => {});
    if (b.dataset.ps) { // 播放框大小：小／中／大，記在這台裝置
      localStorage.setItem('ytmenu.psize', b.dataset.ps); $('#sheet').style.setProperty('--ph', PS[b.dataset.ps]);
      $('#pSize').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); return;
    }
    if (b.id === 'pPlay') { const p = $('#player'); p.paused ? p.play() : p.pause(); }
    if (b.id === 'pMore') { closeSheet(); localSheet(v); }
  };
}

function localSheet(v) {
  openSheet(`<div class="vhead"><div class="th"><img alt="" src="${esc(localThumb(v))}"></div><div><div class="t">${esc(v.title)}</div><div class="s" style="color:var(--sub);font-size:13px;overflow-wrap:anywhere">${esc(dirName(v.dir) + '/' + v.path)} · ${esc(fmtSize(v.size))}</div></div></div>
    <h3>移到分類</h3><div id="pickWrap">${catPick(v.cat, true, srcOfVid(v))}</div>
    <div class="menu acts">
      <button data-act="del" class="dang">刪除檔案</button>
      <button data-act="seen">${v.seen ? '標為沒看' : '標為看過'}</button>
      <button data-act="play">播放</button>
      <button data-act="hide">移出清單<small>保留檔案</small></button>
    </div>`);
  $('#sheet').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.newcat) return newCatInline(c => moveLocalTo(v, c.id), 'local');
    if ('pick' in b.dataset) return moveLocalTo(v, b.dataset.pick || null);
    const a = b.dataset.act;
    if (a === 'play') { closeSheet(); playLocal(v.id); }
    if (a === 'seen') { v.seen = !v.seen; save(); closeSheet(); render(); }
    if (a === 'hide') { snap(); v.hidden = true; save(); closeSheet(); render(); toast('已從清單移除，檔案還在', true); }
    if (a === 'del') confirmDelete(v);
  };
}
function confirmDelete(v) {
  openSheet(`<h2>刪除原始檔案？</h2>
    <p><b style="color:var(--ink);overflow-wrap:anywhere">${esc(dirName(v.dir) + '/' + v.path)}</b>（${esc(fmtSize(v.size))}）</p>
    <p>檔案會<b style="color:var(--acc)">永久刪除</b>，不會進資源回收筒，也不能復原。</p>
    <div class="row"><button class="btn wide" data-close>取消</button><button class="btn pri wide" id="reallyDel">永久刪除</button></div>`);
  $('#sheet').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (('close' in b.dataset)) return closeSheet();
    if (b.id !== 'reallyDel') return;
    b.disabled = true;
    try {
      const { parent, name } = await localHandle(v);
      await parent.removeEntry(name);
    } catch (err) {
      if (err.name !== 'NotFoundError') { b.disabled = false; toast(err.message === 'perm' ? '沒有刪除權限，請允許存取資料夾' : '刪除失敗：' + (err.message || err.name)); return; }
    }
    S.vids = S.vids.filter(x => x !== v); thumbMem.delete(tkey(v));
    idbDo('thumbs', 'readwrite', s => s.delete(tkey(v))).catch(() => {});
    save(); closeSheet(); render(); toast('已刪除影片和原始檔案');
  };
}

function dirsSheet() { foldersSheet(); }
// 資料夾總管：本機與雲端硬碟資料夾放在同一頁
const $$ = q => [...document.querySelectorAll(q)];
const fSel = new Set(); // 管理資料夾的多選（'dir:id' / 'gd:id'）
function foldersSheet(openSub) {
  const gd = S.gdirs || [];
  for (const k of [...fSel]) if (!(k.startsWith('dir:') ? dirs.some(d => 'dir:' + d.id === k) : gd.some(g => 'gd:' + g.id === k))) fSel.delete(k);
  const row = (attr, id, name, items, note, low) => {
    const im = items.filter(v => v.img).length, vd = items.length - im;
    const cnt = [vd ? vd + ' 部影片' : '', im ? im + ' 張圖片' : ''].filter(Boolean).join('・') || '空的';
    const key = (attr === 'data-dir' ? 'dir:' : 'gd:') + id;
    return `<div class="frow${fSel.has(key) ? ' on' : ''}" ${attr}="${esc(id)}"><label class="fchk"><input type="checkbox" data-fsel="${esc(key)}"${fSel.has(key) ? ' checked' : ''} aria-label="選取"></label><div><b>${esc(name)}</b><small>${cnt}${note}</small></div>
      <button class="btn" data-layer="${low ? 'up' : 'down'}" title="${low ? '移到上層' : '設為連結用，移到下層'}">${low ? '↑ 上層' : '↓ 下層'}</button><button class="btn" data-rescan="1">重新掃描</button><button class="btn dang" data-rm="1">移除</button></div>`;
  };
  // 兩層：有檔案的放上面；空的或你設為「連結用」的收在下面，預設收合，避免誤刪
  const layers = (list, attr, items, note, open) => {
    const rows = list.map(x => [x, items(x)]);
    const isLow = ([x, it]) => x.link === true || (x.link !== false && !it.length && !note(x));
    const full = rows.filter(r => !isLow(r)), emp = rows.filter(isLow);
    return full.map(([x, it]) => row(attr, x.id, x.name, it, note(x), false)).join('')
      + (emp.length ? `<details class="fsub"${open ? ' open' : ''}><summary>連結分類用的資料夾（${emp.length}）</summary>${emp.map(([x, it]) => row(attr, x.id, x.name, it, note(x), true)).join('')}</details>` : '');
  };
  $('#sheet').classList.add('wide');
  openSheet(`<h2>資料夾</h2><p>「移除」只會把資料夾的影片移出選單，不會刪除任何檔案。只用來連結分類的資料夾可以按「↓ 下層」收起來，避免誤刪。</p>
    <div class="msec">
      <section><h3>本機資料夾</h3>
        ${layers(dirs, 'data-dir', d => S.vids.filter(v => v.dir === d.id), d => d.ok ? '' : ' · 尚未允許', openSub === 'dir') || '<p>還沒有加入本機資料夾。</p>'}
        ${FS ? '<button class="btn wide" id="dAdd" style="margin-top:8px;width:100%">＋ 加入本機資料夾</button>' : '<p>這個瀏覽器不支援本機資料夾，請用 Chrome 或 Edge。</p>'}
      </section>
      <section><h3>Google 雲端硬碟資料夾</h3>
        ${layers(gd, 'data-gd', g => S.vids.filter(v => v.gdir === g.id), () => '', openSub === 'gd') || '<p>還沒有加入雲端硬碟資料夾。</p>'}
        <button class="btn wide" id="gAdd" style="margin-top:8px;width:100%">＋ 加入雲端硬碟資料夾</button>
      </section>
    </div>
    <div class="fselbar" id="fselBar">
      <button class="btn dang" data-fb="rm">移除</button><button class="btn" data-fb="down">↓ 下層</button><button class="btn" data-fb="up">↑ 上層</button><button class="btn" data-fb="all">全選</button><button class="btn" data-fb="none">取消</button>
      <span id="fselN"></span>
    </div>
    <div class="row"><button class="btn pri wide" data-close>完成</button></div>`);
  const fselUi = () => {
    const n = fSel.size, bar = $('#fselBar'); if (!bar) return;
    bar.classList.toggle('on', !!$$('#sheet [data-fsel]').length);
    bar.querySelectorAll('[data-fb="rm"],[data-fb="down"],[data-fb="up"],[data-fb="none"]').forEach(x => x.disabled = !n);
    $('#fselN').textContent = n ? `已選 ${n} 個資料夾` : '勾選資料夾左邊的方框，可以一次移除或換層';
    const rm = bar.querySelector('[data-fb="rm"]'); rm.textContent = !n ? '移除' : rm.dataset.sure ? `確定移除 ${n} 個？` : `移除 ${n} 個`;
    $$('#sheet .frow').forEach(r => r.classList.toggle('on', !!r.querySelector('[data-fsel]')?.checked));
  };
  fselUi();
  $('#sheet').onchange = e => {
    const c = e.target.closest('[data-fsel]'); if (!c) return;
    c.checked ? fSel.add(c.dataset.fsel) : fSel.delete(c.dataset.fsel);
    delete $('#fselBar [data-fb="rm"]').dataset.sure; fselUi();
  };
  $('#sheet').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('close' in b.dataset) { fSel.clear(); return closeSheet(); }
    if (b.dataset.fb) { // 多選列
      const pick = () => [...fSel].map(k => k.startsWith('dir:') ? { d: dirs.find(x => 'dir:' + x.id === k) } : { g: gd.find(x => 'gd:' + x.id === k) }).filter(x => x.d || x.g);
      const subOf = () => [...fSel].some(k => k.startsWith('dir:')) ? 'dir' : 'gd';
      if (b.dataset.fb === 'all') { $$('#sheet [data-fsel]').forEach(c => { if (c.closest('details:not([open])')) return; c.checked = true; fSel.add(c.dataset.fsel); }); return fselUi(); }
      if (b.dataset.fb === 'none') { fSel.clear(); $$('#sheet [data-fsel]').forEach(c => c.checked = false); delete $('#fselBar [data-fb="rm"]').dataset.sure; return fselUi(); }
      if (b.dataset.fb === 'up' || b.dataset.fb === 'down') {
        const low = b.dataset.fb === 'down';
        for (const { d, g } of pick()) { (d || g).link = low; if (d) saveDir(d); }
        save(); const sub = subOf(); fSel.clear(); return foldersSheet(low ? sub : '');
      }
      if (b.dataset.fb === 'rm') {
        if (!b.dataset.sure) { b.dataset.sure = '1'; return fselUi(); }
        const list = pick(), sub = subOf();
        for (const { d, g } of list) { if (d) await removeDir(d); else removeDriveDir(g); }
        fSel.clear(); foldersSheet(sub); toast(`已移除 ${list.length} 個資料夾（檔案都沒動）`); return;
      }
      return;
    }
    if (b.id === 'dAdd') return addDir();
    if (b.id === 'gAdd') return drivePicker();
    if (b.dataset.rm && b.closest('.fsub') && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '確定移除？'; return; }
    const sub = b.closest('.fsub') ? (b.closest('[data-dir]') ? 'dir' : 'gd') : '';
    const d = dirs.find(x => x.id === b.closest('[data-dir]')?.dataset.dir);
    if (b.dataset.layer) {
      const x = d || gd.find(y => y.id === b.closest('[data-gd]')?.dataset.gd); if (!x) return;
      x.link = b.dataset.layer === 'down';
      if (d) saveDir(d); else save();
      return foldersSheet(x.link ? (d ? 'dir' : 'gd') : '');
    }
    if (d) {
      if (b.dataset.rescan) { closeSheet(); if (d.ok || await grant(d)) { S.vids.forEach(v => { if (v.dir === d.id) delete v.hidden; }); scanDir(d, true); } }
      if (b.dataset.rm) { await removeDir(d); foldersSheet(sub); }
      return;
    }
    const g = gd.find(x => x.id === b.closest('[data-gd]')?.dataset.gd); if (!g) return;
    if (b.dataset.rescan) { closeSheet(); if (ytTok(true)) driveScan(g, true); else ytAuth(false, 'drivescan'); }
    if (b.dataset.rm) { removeDriveDir(g); foldersSheet(sub); }
  };
}

// ---------- YouTube 播放清單自動同步（YouTube Data API v3，OAuth 重新導向流程，不需後端） ----------
const YT_SCOPE = 'https://www.googleapis.com/auth/youtube'; // 可管理播放清單（刪除、搬移）
const REDIRECT = location.origin + location.pathname.replace(/index\.html$/, '');
const TOK = 'ytmenu.tok';
function ytTok(drive) { try { const t = JSON.parse(localStorage.getItem(TOK)); if (t && t.exp > Date.now() + 60000 && (!drive || (t.scope || '').includes(DRIVE_SCOPE))) return t.t; } catch (e) {} return null; }
function ytAuth(silent, after) {
  const st = uid();
  try { sessionStorage.setItem('ytst', st); sessionStorage.setItem('gAfter', after || ''); if (silent) sessionStorage.setItem('ytSilentAt', Date.now()); } catch (e) {}
  const scope = [YT_SCOPE, ...(needDrive() || /^drive/.test(after || '') ? [DRIVE_SCOPE] : []), ...(syncOn() ? [APP_SCOPE] : [])].join(' ');
  const p = new URLSearchParams({ client_id: S.ytClient, redirect_uri: REDIRECT, response_type: 'token', scope, state: st, include_granted_scopes: 'true' });
  if (silent) p.set('prompt', 'none');
  location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + p;
}
// 從 Google 登入回來：網址 # 後面帶 access_token 或 error
function ytReturn() {
  if (!/access_token=|error=/.test(location.hash)) return null;
  const h = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search);
  let st = null; try { st = sessionStorage.getItem('ytst'); } catch (e) {}
  if (h.get('state') !== st) return 'bad';
  if (h.get('access_token')) {
    localStorage.setItem(TOK, JSON.stringify({ t: h.get('access_token'), scope: h.get('scope') || '', exp: Date.now() + (+h.get('expires_in') || 3600) * 1000 }));
    return 'ok';
  }
  return h.get('error') || 'err';
}
async function ytGet(path, params) {
  const tok = ytTok(); if (!tok) throw new Error('auth');
  const r = await fetch('https://www.googleapis.com/youtube/v3/' + path + '?' + new URLSearchParams(params), { headers: { Authorization: 'Bearer ' + tok } });
  if (r.status === 401) { localStorage.removeItem(TOK); throw new Error('auth'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.errors?.[0]?.reason || j.error?.message || 'HTTP ' + r.status);
  return j;
}
async function ytAll(path, params) {
  const out = []; let pageToken = '';
  do {
    const j = await ytGet(path, { ...params, maxResults: 50, ...(pageToken ? { pageToken } : {}) });
    out.push(...(j.items || [])); pageToken = j.nextPageToken || '';
  } while (pageToken && out.length < 5000);
  return out;
}
// ---------- 改 YouTube 播放清單：刪除、搬到另一個清單（先排隊，6 秒內可復原） ----------
const ytCanEdit = v => !!(S.ytClient && ytOn() && (v.kind === 'v' || v.kind === 's'));
const plOfCat = cat => cat && Object.keys(S.ytMap || {}).find(k => S.ytMap[k] === cat && k !== 'LL' && (S.ytPls || []).some(p => p.id === k));
function ytMoveTo(v, catId) {
  snap(); v.cat = catId; if (v.sub) { v.ch = v.sub; delete v.sub; } // 不改時間，清單裡位置不跳 // 記住來自哪個頻道，頻道卡片裡還看得到 // 訂閱的影片移到分類＝收藏
  const to = ytCanEdit(v) && plOfCat(catId);
  const q = !!(to && to !== v.yt);
  if (q) { (S.ytOps ||= []).push({ vid: v.id, to, from: v.yt && v.yt !== 'LL' ? v.yt : '', ypi: v.ypi || '' }); ytOpsLater(); }
  save(); closeSheet(); render();
  toast(`已移到「${catName(catId)}」${q ? '，YouTube 播放清單也會跟著搬' : ''}`, true);
}
let ytOpsT = 0;
function ytOpsLater() { clearTimeout(ytOpsT); ytOpsT = setTimeout(() => ytRun(false), 6500); }
async function ytReq(method, path, params, body) {
  const tok = tokAll(); if (!tok) throw new Error('auth');
  const r = await fetch('https://www.googleapis.com/youtube/v3/' + path + '?' + new URLSearchParams(params), { method, headers: { Authorization: 'Bearer ' + tok, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { localStorage.removeItem(TOK); throw new Error('auth'); }
  if (r.status === 204) return {};
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error?.errors?.[0]?.reason || j.error?.message || 'HTTP ' + r.status); e.status = r.status; throw e; }
  return j;
}
let ytRunning = false;
async function ytRun(inSync) {
  if (ytRunning || !(S.ytOps || []).length || quotaLeft()) return;
  if (!tokAll()) { if (!inSync) ytBar('要再登入一次，才能更新 YouTube 播放清單', '登入並更新'); return; }
  ytRunning = true; let ok = 0, fail = 0;
  try {
    while (S.ytOps.length) {
      const op = S.ytOps[0];
      try {
        if (op.to) {
          const j = await ytReq('POST', 'playlistItems', { part: 'snippet' }, { snippet: { playlistId: op.to, resourceId: { kind: 'youtube#video', videoId: op.vid } } });
          const v = S.vids.find(x => x.id === op.vid); if (v) { v.yt = op.to; v.ypi = j.id || ''; }
        }
        if (op.from) {
          let ypi = op.ypi;
          if (!ypi) { const j = await ytGet('playlistItems', { part: 'id', playlistId: op.from, videoId: op.vid, maxResults: 5 }); ypi = j.items?.[0]?.id; }
          if (ypi) await ytReq('DELETE', 'playlistItems', { id: ypi }).catch(e => { if (e.status !== 404) throw e; });
        }
        ok++;
      } catch (e) {
        if (e.message === 'auth' || isQuota(e)) throw e;
        fail++; console.warn('YouTube 更新失敗', op, e);
      }
      S.ytOps.shift(); save();
    }
    if (fail) toast(`YouTube 播放清單有 ${fail} 項更新失敗`);
    else if (ok && !inSync) toast('YouTube 播放清單已更新');
  } catch (e) {
    if (isQuota(e)) { quotaHit(); ytBar(quotaMsg() + `，還有 ${S.ytOps.length} 項播放清單更新會到時再做`); }
    else ytBar('要再登入一次，才能更新 YouTube 播放清單', '登入並更新');
  } finally { ytRunning = false; }
}

// ---------- YouTube 訂閱頻道：每個頻道最新 15 部（不放進分類；移到分類就變成一般收藏） ----------
const SUB_DAYS = 14, SUB_PER = 15;
async function ytSubsSync() {
  const subs = await ytAll('subscriptions', { part: 'snippet', mine: 'true' });
  S.subs = subs.map(x => ({ id: x.snippet?.resourceId?.channelId, title: x.snippet?.title || '', sid: x.id })).filter(c => c.id);
  const ids = new Set(S.subs.map(c => c.id));
  const gone = new Set(S.ytGone || []);
  const fresh = new Map(); // channelId -> items
  let i = 0;
  const worker = async () => {
    while (i < S.subs.length) {
      const c = S.subs[i++];
      try {
        const j = await ytGet('playlistItems', { part: 'snippet,contentDetails', playlistId: 'UU' + c.id.slice(2), maxResults: SUB_PER });
        fresh.set(c.id, j.items || []);
      } catch (e) { if (e.message === 'auth' || isQuota(e)) throw e; } // 沒有上傳影片的頻道會 404，略過
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  let added = 0;
  const keep = new Set();
  for (const [cid, items] of fresh) {
    const c = S.subs.find(x => x.id === cid);
    for (const it of items) {
      const sn = it.snippet || {}, id = sn.resourceId?.videoId;
      if (!id || /^(Deleted|Private) video$/.test(sn.title) || gone.has(id)) continue;
      const ex = S.vids.find(v => v.id === id);
      if (ex && !ex.sub) continue; // 已經收藏在選單裡
      keep.add(id);
      const at = Date.parse(it.contentDetails?.videoPublishedAt || sn.publishedAt) || Date.now();
      if (ex) { ex.added = at; continue; }
      S.vids.push({ id, kind: 'v', title: sn.title || '', author: c?.title || sn.channelTitle || '', cat: null, added: at, seen: false, sub: cid });
      if (at > Date.now() - SUB_DAYS * 864e5) added++;
    }
  }
  // 退訂的頻道、或已經不在最新 15 部的舊片 → 移出（有讀到的頻道才清，避免網路失敗時全刪）
  S.vids = S.vids.filter(v => !v.sub || (ids.has(v.sub) && (!fresh.has(v.sub) || keep.has(v.id))));
  return added;
}

// YouTube 每天的免費額度（10,000 點）在太平洋時間午夜重置，約台灣時間下午 4 點
const isQuota = e => /quotaExceeded|dailyLimitExceeded|rateLimitExceeded/.test(e?.message || '');
function quotaHit() { const d = new Date(); d.setUTCHours(8, 0, 0, 0); if (d <= Date.now()) d.setUTCDate(d.getUTCDate() + 1); S.ytQuotaUntil = +d; save(); }
const quotaLeft = () => (S.ytQuotaUntil || 0) > Date.now();
const quotaMsg = () => `今天的 YouTube 免費額度用完了，${new Date(S.ytQuotaUntil).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })} 後會自動恢復`;
const ytErrText = e => e.message === 'auth' ? 'Google 登入過期，請重新登入後再試' : isQuota(e) ? (quotaHit(), quotaMsg()) : e.message;
let ytBusy = false;
async function ytSync(manual) {
  if (ytBusy) return;
  if (quotaLeft()) { ytBar(quotaMsg()); if (manual) toast(quotaMsg()); return; }
  ytBusy = true;
  ytBar('正在同步 YouTube 播放清單…');
  try {
    await ytRun(true);
    const pls = await ytAll('playlists', { part: 'snippet,contentDetails', mine: 'true' });
    const oldTitle = new Map((S.ytPls || []).map(p => [p.id, p.title]));
    const oldN = new Map((S.ytPls || []).map(p => [p.id, p.n]));
    const full = manual || Date.now() - (S.ytFullAt || 0) > 24 * 3600e3;
    S.ytPls = pls.map(p => ({ id: p.id, title: p.snippet.title, n: p.contentDetails?.itemCount || 0 }));
    if (S.ytLiked) S.ytPls.push({ id: 'LL', title: '喜歡的影片', n: 0 });
    S.ytMap ||= {}; S.ytOff ||= [];
    let added = 0, newCats = 0; const renamed = [];
    for (const p of S.ytPls) {
      if (S.ytOff.includes(p.id)) continue;
      if (!S.ytMap[p.id] || !S.cats.some(c => c.id === S.ytMap[p.id])) {
        const had = S.cats.length; S.ytMap[p.id] = catByName(p.title).id; if (S.cats.length > had) newCats++;
      }
      const cat = S.ytMap[p.id];
      // 在 YouTube 上改了播放清單名稱 → 分類（和本機／雲端子資料夾）也跟著改名；你在 App 裡另外取過名字的分類不動
      const was = oldTitle.get(p.id), c = S.cats.find(x => x.id === cat);
      if (c && p.id !== 'LL' && was && was !== p.title && c.name === was && !S.cats.some(x => x !== c && x.name === p.title)) {
        c.name = p.title; renamed.push(p.title);
        catDirsRename(c, was).catch(() => {}); driveCatRename(c, was).catch(() => {});
      }
      let items;
      if (!full && p.id !== 'LL' && oldN.get(p.id) === p.n) continue; // 數量沒變，跳過（省額度）
      try { items = await ytAll('playlistItems', { part: 'snippet', playlistId: p.id }); } catch (e) { if (e.message === 'auth') throw e; continue; }
      for (const it of items) {
        const sn = it.snippet || {}; const id = sn.resourceId?.videoId;
        if (!id || /^(Deleted|Private) video$/.test(sn.title)) continue;
        const ex = S.vids.find(v => v.id === id);
        if (ex) { if (ex.yt === p.id && !ex.ypi) ex.ypi = it.id; continue; } // 已在選單裡的不動，保留你自己的分類
        if ((S.ytGone || []).includes(id) || (S.ytOps || []).some(o => o.vid === id)) continue;
        S.vids.push({ id, kind: 'v', title: sn.title || '', author: sn.videoOwnerChannelTitle || '', cat, added: Date.parse(sn.publishedAt) || Date.now(), seen: false, yt: p.id, ypi: it.id });
        added++;
      }
    }
    // 訂閱頻道每個都要查一次，最耗額度：手動同步或距離上次超過 3 小時才更新
    let subN = 0; if (S.ytSubs !== false && (manual || Date.now() - (S.subsAt || 0) > 3 * 3600e3)) try { subN = await ytSubsSync(); S.subsAt = Date.now(); } catch (e) { if (e.message === 'auth' || isQuota(e)) throw e; console.warn('訂閱讀取失敗', e); }
    if (full) S.ytFullAt = Date.now();
    S.ytLast = Date.now(); save(); render(); fetchTitles();
    ytBar(null);
    if (manual || added || newCats || renamed.length) toast(`YouTube 同步完成：新增 ${added} 部${newCats ? `、${newCats} 個新分類` : ''}${renamed.length ? `、分類改名為「${renamed.join('、')}」` : ''}${subN ? `、訂閱新片 ${subN} 部` : ''}`);
  } catch (e) {
    if (e.message === 'auth') ytBar('YouTube 登入已過期', '重新登入並同步');
    else if (isQuota(e)) { quotaHit(); ytBar(quotaMsg()); if (manual) toast(quotaMsg()); }
    else ytBar('YouTube 同步失敗：' + e.message, '再試一次');
  } finally { ytBusy = false; }
}
function ytBar(msg, btn) {
  let bar = $('#ytBar');
  if (!msg) { bar?.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'ytBar'; bar.className = 'auth'; $('.bar').after(bar); }
  bar.innerHTML = `<span>${esc(msg)}</span>${btn ? `<button class="btn pri" id="ytBarBtn">${esc(btn)}</button>` : ''}`;
  if (btn) $('#ytBarBtn').onclick = () => { if (!tokAll()) return ytAuth(false); ytBar(null); cloudSync(false); if (ytOn()) ytSync(true); else ytRun(false); if (needDrive()) driveScanAll(true); };
}
function ytAutoStart(sharing) {
  const r = ytReturn();
  if (r === 'ok') {
    let after = ''; try { after = sessionStorage.getItem('gAfter') || ''; sessionStorage.removeItem('gAfter'); } catch (e) {}
    if (after === 'drivePick') drivePicker();
    cloudSync(after === 'cloud').then(() => {
      if (ytOn() && after !== 'drivePick' && after !== 'drivescan' && after !== 'cloud') ytSync(after === 'ytsync');
      if (needDrive()) driveScanAll(after === 'drivescan');
    });
    return;
  }
  if (r && r !== 'bad') { // 靜默登入失敗（需要再按一次同意）
    if (S.ytClient) ytBar(r === 'access_denied' ? '你取消了 Google 登入' : 'Google 需要再登入一次才能同步', '登入並同步');
    return;
  }
  if (!S.ytClient || sharing) return;
  const stale = t => Date.now() - (t || 0) > 30 * 60000; // 30 分鐘內同步過就不再跑
  const wantYT = ytOn() && S.ytAuto !== false && stale(S.ytLast);
  const wantDrive = needDrive() && stale(S.gLast);
  const wantSync = syncOn();
  if (tokAll()) { cloudSync(false).then(() => { if (wantYT) ytSync(false); if (wantDrive) driveScanAll(false); }); return; }
  if (!wantYT && !wantDrive && !(wantSync && Date.now() - (S.cLast || 0) > 10 * 60000)) return;
  let last = 0; try { last = +sessionStorage.getItem('ytSilentAt') || 0; } catch (e) {}
  if (Date.now() - last > 10 * 60000) ytAuth(true);
  else ytBar('Google 需要再登入一次才能同步', '登入並同步');
}

function ytSheet() {
  const pls = S.ytPls || [], off = S.ytOff || [];
  const last = S.ytLast ? new Date(S.ytLast).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '還沒同步過';
  openSheet(`<h2>Google 登入與 YouTube 同步</h2>
    <p>登入你的 Google 帳號後，App 會自動抓你所有 YouTube 播放清單（含之後新建的），每個清單變成一個分類。每次打開 App（間隔超過 30 分鐘）會自動補上新加的影片。</p>
    <p>「稍後觀看」YouTube 不開放讀取，請改存到自己建的播放清單，或用分享加入。</p>
    <h3>Google OAuth 用戶端 ID</h3>
    <input type="text" id="ytCid" value="${esc(S.ytClient || '')}" placeholder="xxxx.apps.googleusercontent.com" autocomplete="off" spellcheck="false">
    <div class="menu" style="margin-top:8px">
      <label><input type="checkbox" id="ytOnChk" ${ytOn() && S.ytClient ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--acc)"> 同步 YouTube 播放清單</label>
      <label><input type="checkbox" id="ytAutoChk" ${S.ytAuto !== false ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--acc)"> 打開 App 時自動同步</label>
      <label><input type="checkbox" id="ytLikedChk" ${S.ytLiked ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--acc)"> 也同步「喜歡的影片」</label>
      <label><input type="checkbox" id="ytSubsChk" ${S.ytSubs !== false ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--acc)"> 讀取訂閱頻道的新片（每頻道最新 ${SUB_PER} 部）</label>
      <label><input type="checkbox" id="cloudChk" ${syncOn() || !S.ytClient && S.cloud !== false ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--acc)"> 桌機手機自動同步（分類、影片、看過紀錄）</label>
    </div>
    <p style="margin-top:6px">裝置同步：${esc(S.cLast ? fmtTime(S.cLast) : '還沒同步過')}。資料存在你自己雲端硬碟的 App 專用隱藏空間，不會出現在檔案清單，也不佔你的資料夾。本機資料夾的影片只在各自裝置。</p>
    <div class="row"><button class="btn pri wide" id="ytGo">${ytTok() ? '立即同步' : '登入並同步'}</button><button class="btn wide" id="ytHelp">設定教學</button></div>
    <p style="margin-top:8px">上次同步：${esc(last)}</p>
    ${pls.length ? `<h3>要同步的播放清單</h3><div class="menu">${pls.map(p => `<label><input type="checkbox" data-pl="${esc(p.id)}" ${off.includes(p.id) ? '' : 'checked'} style="width:20px;height:20px;accent-color:var(--acc)"> ${esc(p.title)}${p.n ? `<small style="color:var(--sub)">（${p.n}）</small>` : ''}</label>`).join('')}</div>` : ''}
    ${S.ytClient ? '<div class="menu" style="margin-top:12px"><button class="dang" id="ytOut">登出並停用同步</button></div>' : ''}`);
  const keep = () => { S.ytClient = $('#ytCid').value.trim(); save(); };
  $('#ytCid').onchange = keep;
  $('#ytAutoChk').onchange = e => { S.ytAuto = e.target.checked; save(); };
  $('#ytOnChk').onchange = e => { S.ytOn = e.target.checked; save(); };
  $('#ytLikedChk').onchange = e => { S.ytLiked = e.target.checked; save(); };
  $('#ytSubsChk').onchange = e => { S.ytSubs = e.target.checked; if (!S.ytSubs) { S.vids = S.vids.filter(v => !v.sub); S.subs = []; render(); } save(); };
  $('#cloudChk').onchange = e => { S.cloud = e.target.checked; save(true); if (S.cloud && S.ytClient) { if (tokAll()) cloudSync(true); else ytAuth(false, 'cloud'); } };
  $('#sheet').onchange = e => {
    const id = e.target.dataset?.pl; if (!id) return;
    S.ytOff = (S.ytOff || []).filter(x => x !== id); if (!e.target.checked) S.ytOff.push(id); save();
  };
  $('#sheet').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'ytHelp') return ytHelp();
    if (b.id === 'ytOut') { localStorage.removeItem(TOK); S.ytClient = ''; save(); closeSheet(); toast('已停用 YouTube 同步（已加入的影片會保留）'); return; }
    if (b.id === 'ytGo') {
      keep();
      if (!/\.apps\.googleusercontent\.com$/.test(S.ytClient)) { toast('請先貼上用戶端 ID（結尾是 .apps.googleusercontent.com）'); return; }
      S.ytOn = true; save();
      if (tokAll()) { closeSheet(); cloudSync(false).then(() => ytSync(true)); } else ytAuth(false, 'ytsync');
    }
  };
}
function ytHelp() {
  const origin = location.origin, redir = REDIRECT;
  openSheet(`<h2>設定 YouTube 同步（只要做一次）</h2>
  <p>1. 電腦開 <a href="https://console.cloud.google.com/projectcreate" rel="noopener">Google Cloud 建立專案</a>，名稱隨意（例如 yt-menu）。</p>
  <p>2. 到 <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" rel="noopener">YouTube Data API v3</a>，按「啟用」。要用雲端硬碟資料夾的話，也到 <a href="https://console.cloud.google.com/apis/library/drive.googleapis.com" rel="noopener">Google Drive API</a> 按「啟用」。</p>
  <p>3. 到 <a href="https://console.cloud.google.com/auth/overview" rel="noopener">Google Auth Platform</a> 按「開始」：應用程式名稱填「影片選單」、填你的 Gmail；目標對象選「外部」。建立後到「目標對象」→「測試使用者」把你自己的 Gmail 加進去。</p>
  <p>4. 到 <a href="https://console.cloud.google.com/auth/clients" rel="noopener">用戶端</a> →「建立用戶端」→ 類型選「網頁應用程式」：<br>
   ・已授權的 JavaScript 來源：<b style="color:var(--ink)">${esc(origin)}</b><br>
   ・已授權的重新導向 URI：<b style="color:var(--ink)">${esc(redir)}</b></p>
  <p>5. 建立後複製「用戶端 ID」，貼到上一頁，按「登入並同步」。Google 會提醒「應用程式未經驗證」，按「繼續」即可（這是你自己建的）。</p>
  <p>電腦和手機各登入一次就好。</p>
  <div class="row"><button class="btn pri wide" id="ytBack">回上一頁</button></div>`);
  $('#sheet').onclick = e => { if (e.target.closest('#ytBack')) ytSheet(); };
}

// 移除沒有影片、也不是其他資料夾或 YouTube 清單在用的分類
function pruneCats(ids) {
  const used = new Set([...S.vids.map(v => v.cat), ...dirs.map(x => x.cat), ...(S.gdirs || []).map(x => x.cat), ...Object.values(S.ytMap || {})]);
  const rm = S.cats.filter(c => ids.has(c.id) && !used.has(c.id));
  S.cats = S.cats.filter(c => !rm.includes(c));
  if (rm.length) { save(); render(); }
  return rm.length;
}
// 從選單移除一個本機資料夾（不刪檔），連帶清掉它留下的空分類
async function removeDir(d, vanished) {
  const cands = new Set([d.cat].filter(Boolean)); // 只清掉跟根資料夾同名的空分類；子資料夾的分類（例如 A、B 裡都有的 C）保留
  dirs = dirs.filter(x => x !== d);
  await idbDo('dirs', 'readwrite', s => s.delete(d.id)).catch(() => {});
  S.vids = S.vids.filter(v => v.dir !== d.id);
  const n = pruneCats(cands);
  save(); render();
  toast(vanished ? `找不到資料夾「${d.name}」，已從選單移除${n ? `，也清掉 ${n} 個空分類` : ''}` : `已移除「${d.name}」（檔案沒動）${n ? `，也清掉 ${n} 個空分類` : ''}`);
}
// ---------- 分類 ↔ 本機資料夾連動 ----------
// 規則：每個本機根資料夾裡，分類 = 同名子資料夾；根資料夾本身的分類（與根資料夾同名）= 根目錄。「未分類」不搬檔。
const safeName = n => n.replace(/[\\/:*?"<>|]/g, '_').replace(/[. ]+$/, '').trim() || '未命名';
async function exists(dirH, name, kind) {
  try { await (kind === 'dir' ? dirH.getDirectoryHandle(name) : dirH.getFileHandle(name)); return true; } catch (e) { return false; }
}
function repath(v, newPath) {
  const ok = tkey(v);
  v.path = newPath; v.id = 'f:' + v.dir + ':' + newPath;
  const nk = tkey(v);
  if (thumbMem.has(ok)) {
    const u = thumbMem.get(ok); thumbMem.set(nk, u); thumbMem.delete(ok);
    idbDo('thumbs', 'readwrite', s => { s.put(u, nk); s.delete(ok); }).catch(() => {});
  }
}
// 新分類：在每個已允許的本機資料夾裡建立同名子資料夾
async function catDirsCreate(c) {
  for (const d of dirs) {
    if (!d.ok || d.cat === c.id) continue;
    try { await d.handle.getDirectoryHandle(safeName(c.name), { create: true }); } catch (e) {}
  }
}
// 分類改名：資料夾一起改名（不支援改名的瀏覽器就建新資料夾，檔案留在舊資料夾）
async function catDirsRename(c, oldName) {
  const from = safeName(oldName), to = safeName(c.name);
  if (from === to) return;
  let warn = false;
  for (const d of dirs) {
    if (!d.ok || d.cat === c.id) continue;
    if (!(await exists(d.handle, from, 'dir')) || (await exists(d.handle, to, 'dir'))) { try { await d.handle.getDirectoryHandle(to, { create: true }); } catch (e) {} continue; }
    try {
      const h = await d.handle.getDirectoryHandle(from);
      await h.move(d.handle, to);
      S.vids.forEach(v => { if (v.dir === d.id && v.path.startsWith(from + '/')) repath(v, to + v.path.slice(from.length)); });
    } catch (e) { // 不支援資料夾改名：建新資料夾，把裡面的影片一部部搬過去，舊資料夾空了就刪掉
      try {
        await d.handle.getDirectoryHandle(to, { create: true });
        const list = S.vids.filter(v => v.dir === d.id && v.path.startsWith(from + '/') && !v.path.slice(from.length + 1).includes('/'));
        if (list.length) toast(`把「${from}」的影片搬到「${to}」中…`);
        for (const v of list) await moveFile(v, d, to);
        const old = await d.handle.getDirectoryHandle(from);
        let empty = true; for await (const _ of old.keys()) { empty = false; break; }
        if (empty) await d.handle.removeEntry(from); else warn = true;
      } catch (e2) { warn = true; }
    }
  }
  save(); render();
  if (warn) toast(`「${from}」資料夾裡還有其他檔案，影片已搬到「${to}」，舊資料夾保留`);
  else toast(`分類和資料夾都改名為「${to}」`);
}
// 把一部本機影片的檔案搬到根資料夾 d 的 sub 子資料夾（'' = 根目錄）
async function moveFile(v, d, sub) {
  const { parent, fh, name } = await localHandle(v);
  const dest = sub ? await d.handle.getDirectoryHandle(sub, { create: true }) : d.handle;
  let nn = name, k = 2; const m = name.match(/^(.*?)(\.[^.]*)?$/);
  while (await exists(dest, nn)) nn = `${m[1]} (${k++})${m[2] || ''}`;
  let moved = false;
  try { if (fh.move) { await fh.move(dest, nn); moved = true; } } catch (e) {}
  if (!moved) { // 瀏覽器不支援直接搬：複製一份，確認大小相同再刪掉原檔
    const src = await fh.getFile();
    const nf = await dest.getFileHandle(nn, { create: true });
    const w = await nf.createWritable(); await src.stream().pipeTo(w);
    if ((await nf.getFile()).size !== src.size) { await dest.removeEntry(nn).catch(() => {}); throw new Error('複製不完整'); }
    await parent.removeEntry(name);
  }
  repath(v, (sub ? sub + '/' : '') + nn);
}
// 本機影片換分類：檔案搬到對應的資料夾
async function moveLocalTo(v, catId) {
  const prev = v.cat;
  v.cat = catId; save(); closeSheet(); render();
  const c = S.cats.find(x => x.id === catId);
  if (!c) { toast('已移到「未分類」（檔案位置沒變）'); return; }
  const d = dirs.find(x => x.id === v.dir);
  const targetSub = d && d.cat === c.id ? '' : safeName(c.name);
  const parts = v.path.split('/'); const name = parts.pop(); const curSub = parts.join('/');
  if (curSub === targetSub) { toast(`已移到「${c.name}」`); return; }
  toast(`搬移檔案到「${targetSub || d.name}」中…`);
  try {
    await moveFile(v, d, targetSub);
    save(); render();
    toast(`已移到「${c.name}」，檔案也搬到「${targetSub || d.name}」資料夾`);
  } catch (e) {
    v.cat = prev; save(); render();
    toast('搬移檔案失敗：' + (e.message === 'perm' ? '需要允許存取資料夾' : e.message || e.name));
  }
}

// ---------- 桌機手機同步（存在使用者雲端硬碟的 appDataFolder，三方合併） ----------
const APP_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const BASE = 'ytmenu.base';
const SYNC_FILE = 'ytmenu-sync.json';
const syncOn = () => !!S.ytClient && S.cloud !== false;
function tokScopes() { try { const t = JSON.parse(localStorage.getItem(TOK)); if (t && t.exp > Date.now() + 60000) return t; } catch (e) {} return null; }
function tokAll() {
  const t = tokScopes(); if (!t) return null;
  const sc = t.scope || '';
  if (needDrive() && !sc.includes(DRIVE_SCOPE)) return null;
  if (ytOn() && !sc.split(' ').includes(YT_SCOPE)) return null;
  if (syncOn() && !sc.includes(APP_SCOPE) && !sc.split(' ').includes(DRIVE_SCOPE)) return null;
  return t.t;
}
const appTok = () => { const t = tokScopes(); return t && /drive\.appdata|auth\/drive(\s|$)/.test(t.scope || '') ? t.t : null; };
// 只同步「資料」，不含畫面狀態與本機資料夾影片
function pick(st) {
  return { cats: (st.cats || []).filter(c => c && c.id), vids: (st.vids || []).filter(v => v && v.id && v.kind !== 'f' && !v.sub), gdirs: (st.gdirs || []).filter(g => g && g.id), ytMap: st.ytMap || {}, ytOff: st.ytOff || [], ytLiked: !!st.ytLiked, readImg: st.readImg !== false, ytGone: st.ytGone || [] };
}
const stable = o => JSON.stringify(o, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((a, x) => (a[x] = v[x], a), {}) : v);
function merge3(b, l, r, key) { // 以 id 合併陣列：只有一邊改就用那邊，兩邊都改以本機為準，一邊刪一邊改則保留
  const bm = new Map(b.map(x => [key(x), x])), lm = new Map(l.map(x => [key(x), x])), rm = new Map(r.map(x => [key(x), x]));
  const ids = [...new Set([...r.map(key), ...l.map(key)])];
  const out = [];
  for (const id of ids) {
    const B = bm.get(id), L = lm.get(id), R = rm.get(id);
    const sB = B && stable(B), sL = L && stable(L), sR = R && stable(R);
    let v;
    if (sL === sB) v = R;            // 本機沒改 → 用雲端（含刪除）
    else if (sR === sB) v = L;       // 雲端沒改 → 用本機
    else v = L || R;                 // 兩邊都改 → 本機優先；刪 vs 改 → 保留改的
    if (v) out.push(v);
  }
  return out;
}
// 分類順序：本機調過順序就用本機的，否則用雲端的
function keepOrder(list, b, l, r) {
  const ids = a => a.map(x => x.id).join('|');
  const ref = (ids(l) !== ids(b) ? l : r).map(x => x.id);
  const pos = id => { const i = ref.indexOf(id); return i < 0 ? 1e9 : i; };
  return list.map((x, i) => [x, i]).sort((p, q) => pos(p[0].id) - pos(q[0].id) || p[1] - q[1]).map(p => p[0]);
}
function mergeVal(b, l, r) { return stable(l) === stable(b) ? r : l; }
function mergeAll(base, loc, rem) {
  // 兩台各自建了同名分類（例如 YouTube 同步）→ 統一用雲端的 id
  const bIds = new Set(base.cats.map(c => c.id));
  for (const c of loc.cats) {
    if (bIds.has(c.id) || rem.cats.some(x => x.id === c.id)) continue;
    const twin = rem.cats.find(x => x.name === c.name); if (!twin) continue;
    const old = c.id; c.id = twin.id;
    for (const v of S.vids) if (v.cat === old) v.cat = twin.id;
    for (const v of loc.vids) if (v.cat === old) v.cat = twin.id;
    for (const k in loc.ytMap) if (loc.ytMap[k] === old) loc.ytMap[k] = twin.id;
    if (S.cur === old) S.cur = twin.id; if (S.lastCat === old) S.lastCat = twin.id;
  }
  const ytMap = {};
  for (const k of new Set([...Object.keys(rem.ytMap), ...Object.keys(loc.ytMap)])) { const v = mergeVal(base.ytMap[k], loc.ytMap[k], rem.ytMap[k]); if (v) ytMap[k] = v; }
  return {
    cats: keepOrder(merge3(base.cats, loc.cats, rem.cats, c => c.id), base.cats, loc.cats, rem.cats),
    vids: merge3(base.vids, loc.vids, rem.vids, v => v.id),
    gdirs: merge3(base.gdirs, loc.gdirs, rem.gdirs, g => g.id),
    ytMap, ytOff: mergeVal(base.ytOff, loc.ytOff, rem.ytOff), ytLiked: mergeVal(base.ytLiked, loc.ytLiked, rem.ytLiked), readImg: mergeVal(base.readImg, loc.readImg, rem.readImg), ytGone: [...new Set([...(rem.ytGone || []), ...(loc.ytGone || [])])].filter(x => !(base.ytGone || []).includes(x) || (loc.ytGone || []).includes(x) && (rem.ytGone || []).includes(x)),
  };
}
async function cApi(method, url, body, type) {
  const tok = appTok(); if (!tok) throw new Error('auth');
  const r = await fetch(url, { method, headers: { Authorization: 'Bearer ' + tok, ...(type ? { 'Content-Type': type } : {}) }, body });
  if (r.status === 401) { localStorage.removeItem(TOK); throw new Error('auth'); }
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error?.message || 'HTTP ' + r.status); }
  return r.json().catch(() => ({}));
}
let cloudBusy = false, cloudAgain = false, cloudTimer = 0;
function cloudLater() {
  if (!syncOn() || !appTok()) return;
  clearTimeout(cloudTimer); cloudTimer = setTimeout(() => cloudSync(false), 4000);
}
async function cloudSync(manual) {
  if (!syncOn()) return;
  if (!appTok()) { if (manual) ytAuth(false, 'cloud'); return; }
  if (cloudBusy) { cloudAgain = true; return; }
  cloudBusy = true; clearTimeout(cloudTimer);
  try {
    const D = 'https://www.googleapis.com/drive/v3/files', U = 'https://www.googleapis.com/upload/drive/v3/files';
    const list = await cApi('GET', D + '?' + new URLSearchParams({ spaces: 'appDataFolder', q: `name='${SYNC_FILE}' and trashed=false`, fields: 'files(id,modifiedTime)', pageSize: 10 }));
    const f = (list.files || [])[0];
    let rem = null;
    if (f) { const j = await cApi('GET', D + '/' + f.id + '?alt=media'); rem = j && j.data ? pick(Object.assign(pick({}), j.data)) : null; }
    let base = pick({}); try { const b = JSON.parse(localStorage.getItem(BASE)); if (b) base = pick(Object.assign(pick({}), b)); } catch (e) {}
    // 注意：從這裡到寫回 S 之間不能有 await，否則同時掃描資料夾新增的分類會被蓋掉
    const loc = JSON.parse(JSON.stringify(pick(S)));
    const merged = rem ? mergeAll(base, loc, rem) : loc;
    const before = stable(pick(S));
    // 寫回本機（保留本機資料夾的影片）
    const locals = S.vids.filter(v => v.kind === 'f' || v.sub); // 本機檔案與訂閱新片各台自己抓，不同步
    const need = new Set([...locals.map(v => v.cat), ...dirs.map(d => d.cat)].filter(Boolean));
    for (const c of S.cats) if (need.has(c.id) && !merged.cats.some(x => x.id === c.id)) merged.cats.push(c); // 本機資料夾還在用的分類不能被其他裝置刪掉
    Object.assign(S, { cats: merged.cats, gdirs: merged.gdirs, ytMap: merged.ytMap, ytOff: merged.ytOff, ytLiked: merged.ytLiked, readImg: merged.readImg, ytGone: merged.ytGone });
    S.vids = [...merged.vids, ...locals];
    const special = S.cur === 'all' || S.cur === 'none' || S.cur === 'subnew' || String(S.cur).startsWith('ch:'); // 訂閱頻道等畫面不是分類，別被同步重設
    if (!special && !S.cats.some(c => c.id === S.cur)) S.cur = 'all';
    const changed = stable(pick(S)) !== before;
    if (!rem || stable(merged) !== stable(rem)) {
      const body = JSON.stringify({ app: 'yt-menu', v: 1, at: Date.now(), data: merged });
      if (f) await cApi('PATCH', U + '/' + f.id + '?uploadType=media', body, 'application/json');
      else {
        const bd = 'ytm' + uid();
        const mp = `--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: SYNC_FILE, parents: ['appDataFolder'] })}\r\n--${bd}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${bd}--`;
        await cApi('POST', U + '?uploadType=multipart', mp, 'multipart/related; boundary=' + bd);
      }
    }
    localStorage.setItem(BASE, JSON.stringify(merged));
    S.cLast = Date.now(); save(true);
    if (changed) { render(); fetchTitles(); }
    if (manual) toast(changed ? '已和其他裝置同步' : '裝置同步完成，沒有新變更');
    else if (changed && rem) toast('已載入其他裝置的變更');
  } catch (e) {
    if (e.message === 'auth') { if (manual) ytAuth(false, 'cloud'); }
    else if (manual) toast('裝置同步失敗：' + e.message);
  } finally {
    cloudBusy = false;
    if (cloudAgain) { cloudAgain = false; cloudLater(); }
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && syncOn() && appTok() && Date.now() - (S.cLast || 0) > 60000) cloudSync(false); });

// ---------- Google 雲端硬碟資料夾（Drive API v3，手機電腦都能用） ----------
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
const needDrive = () => !!(S.gdirs && S.gdirs.length);
const ytOn = () => S.ytOn !== false;
const FOLDER = 'application/vnd.google-apps.folder';
async function dApi(method, path, params, body) {
  const tok = ytTok(true); if (!tok) throw new Error('auth');
  const r = await fetch('https://www.googleapis.com/drive/v3/' + path + (params ? '?' + new URLSearchParams({ supportsAllDrives: 'true', ...params }) : ''), {
    method, headers: { Authorization: 'Bearer ' + tok, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { localStorage.removeItem(TOK); throw new Error('auth'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error?.message || 'HTTP ' + r.status); e.status = r.status; throw e; }
  return j;
}
async function dList(q, fields) {
  const out = []; let pageToken = '';
  do {
    const j = await dApi('GET', 'files', { q, fields: `nextPageToken,files(${fields})`, pageSize: 1000, includeItemsFromAllDrives: 'true', orderBy: 'folder,name', ...(pageToken ? { pageToken } : {}) });
    out.push(...(j.files || [])); pageToken = j.nextPageToken || '';
  } while (pageToken);
  return out;
}
const qEsc = s => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
function driveErr(e) {
  if (e.message === 'auth') ytBar('Google 登入已過期', '重新登入');
  else toast('雲端硬碟錯誤：' + e.message);
}

// 選資料夾：自己做的資料夾瀏覽器
async function drivePicker(stack) {
  if (!S.ytClient) { toast('請先設定 Google 用戶端 ID'); return ytSheet(); }
  if (!ytTok(true)) return ytAuth(false, 'drivePick');
  stack ||= [{ id: 'root', name: '我的雲端硬碟' }];
  const cur = stack[stack.length - 1];
  const crumbs = `<nav class="crumbs">${stack.map((s, i) => `<button data-depth="${i}"${i === stack.length - 1 ? ' class="on"' : ''}>${esc(s.name)}</button>`).join('<span>›</span>')}</nav>`;
  $('#sheet').classList.add('wide');
  openSheet(`<h2>選擇雲端硬碟資料夾</h2>${crumbs}<p>讀取中…</p>`);
  let folders;
  try {
    folders = cur.id === 'shared'
      ? await dList(`sharedWithMe and mimeType='${FOLDER}' and trashed=false`, 'id,name')
      : await dList(`'${qEsc(cur.id)}' in parents and mimeType='${FOLDER}' and trashed=false`, 'id,name');
  } catch (e) { closeSheet(); return driveErr(e); }
  const fico = '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
  openSheet(`<h2>選擇雲端硬碟資料夾</h2>${crumbs}
    <div class="fgrid">
      ${stack.length > 1 ? `<button data-up="1">${'<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>'}<span>上一層</span></button>` : `<button data-fid="shared" data-fname="與我共用">${fico}<span>與我共用的資料夾</span></button>`}
      ${folders.map(f => `<button data-fid="${esc(f.id)}" data-fname="${esc(f.name)}">${fico}<span>${esc(f.name)}</span></button>`).join('')}
    </div>
    ${folders.length ? '' : '<p style="margin-top:12px">這裡沒有子資料夾。</p>'}
    <div class="sbar">${cur.id === 'shared' ? '<span>請點一個共用資料夾進去</span>' : `<button class="btn pri" id="pickThis">選這個資料夾：${esc(cur.name)}</button>`}<button class="btn" data-close>取消</button></div>`);
  $('#sheet').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('close' in b.dataset) return closeSheet();
    if (b.dataset.up) return drivePicker(stack.slice(0, -1));
    if (b.dataset.depth) return drivePicker(stack.slice(0, +b.dataset.depth + 1));
    if (b.dataset.fid) return drivePicker([...stack, { id: b.dataset.fid, name: b.dataset.fname }]);
    if (b.id === 'pickThis') addDriveDir(cur);
  };
}
async function addDriveDir(f) {
  S.gdirs ||= [];
  let gd = S.gdirs.find(x => x.id === f.id);
  if (!gd) { gd = { id: f.id, name: f.name, cat: catByName(f.name).id, subs: {} }; S.gdirs.push(gd); }
  save(); closeSheet(); toast(`掃描雲端資料夾「${f.name}」中…`);
  await driveScan(gd, true);
}

async function driveScan(gd, report) {
  const seen = new Set(); let added = 0; const now = Date.now();
  const fields = 'id,name,mimeType,size,thumbnailLink,videoMediaMetadata(durationMillis),parents,modifiedTime';
  try {
    const queue = [[gd.id, '', 0]]; gd.subs = {};
    while (queue.length) {
      const [fid, pre, depth] = queue.shift();
      const files = await dList(`'${qEsc(fid)}' in parents and trashed=false`, fields);
      for (const f of files) {
        if (f.mimeType === FOLDER) { if (depth === 0) gd.subs[f.name] = f.id; if (depth < 6) queue.push([f.id, pre + f.name + '/', depth + 1]); continue; }
        const isImg = /^image\//.test(f.mimeType || '');
        if (!/^video\//.test(f.mimeType || '') && !(isImg && S.readImg !== false)) continue;
        const id = 'g:' + f.id; seen.add(id);
        const path = pre + f.name;
        let v = S.vids.find(x => x.id === id);
        if (!v) {
          if (!S.cats.some(c => c.id === gd.cat)) gd.cat = catByName(gd.name).id;
          const sub = pre ? pre.split('/')[0] : '';
          const cat = sub ? (S.cats.find(c => safeName(c.name) === sub || c.name === sub) || catByName(sub)).id : gd.cat;
          v = { id, kind: 'g', fid: f.id, gdir: gd.id, title: f.name.replace(/\.[^.]+$/, ''), cat, added: now - added, seen: false, ...(isImg ? { img: true } : {}) };
          S.vids.push(v); added++;
        }
        Object.assign(v, { path, parent: (f.parents || [])[0], size: +f.size || 0, pic: f.thumbnailLink ? f.thumbnailLink.replace(/=s\d+$/, '=s320') : '', dur: (+f.videoMediaMetadata?.durationMillis || 0) / 1000, mt: Date.parse(f.modifiedTime) || 0 });
      }
    }
  } catch (e) {
    if (e.status === 404) { removeDriveDir(gd, true); return; }
    return driveErr(e);
  }
  const goneCats = new Set(S.vids.filter(v => v.kind === 'g' && v.gdir === gd.id && !seen.has(v.id)).map(v => v.cat));
  const before = S.vids.length;
  S.vids = S.vids.filter(v => v.kind !== 'g' || v.gdir !== gd.id || seen.has(v.id));
  const gone = before - S.vids.length;
  for (const id of [...goneCats]) { const c = S.cats.find(x => x.id === id); if (!c || gd.subs[safeName(c.name)] || gd.subs[c.name]) goneCats.delete(id); }
  pruneCats(goneCats);
  S.gLast = Date.now(); save(); render();
  if (report) toast(`雲端「${gd.name}」：新增 ${added} 部${gone ? `、移除 ${gone} 部已不在的` : ''}`);
}
let driveBusy = false;
async function driveScanAll(manual) {
  if (driveBusy) return; driveBusy = true;
  try { for (const gd of [...(S.gdirs || [])]) await driveScan(gd, manual); } finally { driveBusy = false; }
}
function removeDriveDir(gd, vanished) {
  const cands = new Set([gd.cat].filter(Boolean)); // 子資料夾的分類保留
  S.gdirs = (S.gdirs || []).filter(x => x !== gd);
  S.vids = S.vids.filter(v => v.gdir !== gd.id);
  const n = pruneCats(cands);
  save(); render();
  toast((vanished ? `找不到雲端資料夾「${gd.name}」，已從選單移除` : `已移除雲端資料夾「${gd.name}」（雲端檔案沒動）`) + (n ? `，也清掉 ${n} 個空分類` : ''));
}
function driveDirsSheet() { foldersSheet(); }

// 雲端影片：分類 ↔ 雲端子資料夾
const subPending = new Map();
function driveSub(gd, name) {
  if (gd.subs?.[name]) return Promise.resolve(gd.subs[name]);
  const k = gd.id + '/' + name;
  if (!subPending.has(k)) subPending.set(k, driveSubMake(gd, name).finally(() => subPending.delete(k)));
  return subPending.get(k);
}
async function driveSubMake(gd, name) {
  const found = await dList(`'${qEsc(gd.id)}' in parents and name='${qEsc(name)}' and mimeType='${FOLDER}' and trashed=false`, 'id');
  const id = found[0]?.id || (await dApi('POST', 'files', { fields: 'id' }, { name, mimeType: FOLDER, parents: [gd.id] })).id;
  (gd.subs ||= {})[name] = id; save();
  return id;
}
async function driveCatCreate(c) {
  if (!needDrive() || !ytTok(true)) return;
  for (const gd of S.gdirs) if (gd.cat !== c.id) await driveSub(gd, safeName(c.name)).catch(() => {});
}
// 分類改名 → 對應的 YouTube 播放清單也改名（保留原本的說明）
async function ytCatRename(c) {
  const pl = S.ytClient && ytOn() && plOfCat(c.id); if (!pl) return;
  if (!tokAll()) { ytBar('要再登入一次，才能把 YouTube 播放清單也改名', '登入並同步'); return; }
  try {
    const j = await ytGet('playlists', { part: 'snippet', id: pl });
    const sn = j.items?.[0]?.snippet || {};
    await ytReq('PUT', 'playlists', { part: 'snippet' }, { id: pl, snippet: { title: c.name, description: sn.description || '', defaultLanguage: sn.defaultLanguage } });
    const p = (S.ytPls || []).find(x => x.id === pl); if (p) p.title = c.name;
    save(); toast(`YouTube 播放清單也改名為「${c.name}」`);
  } catch (e) { toast(e.message === 'auth' ? 'Google 登入過期，YouTube 播放清單沒改名' : 'YouTube 播放清單改名失敗：' + (isQuota(e) ? ytErrText(e) : e.message)); }
}
async function driveCatRename(c, oldName) {
  if (!needDrive() || !ytTok(true)) return;
  const from = safeName(oldName), to = safeName(c.name);
  for (const gd of S.gdirs) {
    if (gd.cat === c.id) continue;
    const id = gd.subs?.[from];
    try {
      if (id && !gd.subs[to]) { await dApi('PATCH', 'files/' + id, { fields: 'id' }, { name: to }); delete gd.subs[from]; gd.subs[to] = id;
        S.vids.forEach(v => { if (v.gdir === gd.id && v.path?.startsWith(from + '/')) v.path = to + v.path.slice(from.length); }); }
      else await driveSub(gd, to);
    } catch (e) {}
  }
  save(); render();
}
async function moveDriveTo(v, catId) {
  const prev = v.cat; v.cat = catId; save(); closeSheet(); render();
  const c = S.cats.find(x => x.id === catId);
  if (!c) { toast('已移到「未分類」（雲端位置沒變）'); return; }
  const gd = (S.gdirs || []).find(x => x.id === v.gdir); if (!gd) return;
  try {
    const target = gd.cat === c.id ? gd.id : await driveSub(gd, safeName(c.name));
    if (target === v.parent) { toast(`已移到「${c.name}」`); return; }
    await dApi('PATCH', 'files/' + v.fid, { addParents: target, removeParents: v.parent, fields: 'id,parents' }, {});
    v.parent = target; v.path = (target === gd.id ? '' : safeName(c.name) + '/') + v.path.split('/').pop();
    save(); render(); toast(`已移到「${c.name}」，雲端檔案也搬到「${target === gd.id ? gd.name : safeName(c.name)}」`);
  } catch (e) { v.cat = prev; save(); render(); driveErr(e); }
}
function driveSheet(v) {
  openSheet(`<div class="vhead"><div class="th"><img alt="" data-fid="${esc(v.fid || '')}" src="${esc(v.pic || gThumb(v.fid))}"></div><div><div class="t">${esc(v.title)}</div><div class="s" style="color:var(--sub);font-size:13px;overflow-wrap:anywhere">雲端：${esc(((S.gdirs || []).find(g => g.id === v.gdir)?.name || '') + '/' + v.path)} · ${esc(fmtSize(v.size))}</div></div></div>
    <h3>移到分類</h3><div id="pickWrap">${catPick(v.cat, true, srcOfVid(v))}</div>
    <div class="menu acts">
      <button data-act="trash" class="dang">刪除<small>丟到雲端垃圾桶</small></button>
      <button data-act="seen">${v.seen ? '標為沒看' : '標為看過'}</button>
      <button data-act="rename">修改標題</button>
      <button data-act="hide">移出清單<small>保留雲端檔案</small></button>
    </div>`);
  $('#sheet').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.newcat) return newCatInline(c => moveDriveTo(v, c.id), 'drive');
    if ('pick' in b.dataset) return moveDriveTo(v, b.dataset.pick || null);
    const a = b.dataset.act;
    if (a === 'seen') { v.seen = !v.seen; save(); closeSheet(); render(); }
    if (a === 'hide') { snap(); v.hidden = true; save(); closeSheet(); render(); toast('已從清單移除，雲端檔案還在', true); }
    if (a === 'rename') {
      b.closest('.menu').innerHTML = `<div class="mc"><input type="text" id="rnInput" maxlength="200" value="${esc(v.title)}"><button class="btn pri" id="rnOk">儲存</button></div>`;
      const inp = $('#rnInput'); inp.focus(); inp.select();
      const ok = () => { v.title = inp.value.trim() || v.title; save(); closeSheet(); render(); };
      $('#rnOk').onclick = ev => { ev.stopPropagation(); ok(); }; inp.onkeydown = ev => { if (ev.key === 'Enter') ok(); };
    }
    if (a === 'trash') {
      openSheet(`<h2>移到雲端硬碟垃圾桶？</h2><p><b style="color:var(--ink);overflow-wrap:anywhere">${esc(v.path)}</b>（${esc(fmtSize(v.size))}）</p>
        <p>會移到 Google 雲端硬碟的垃圾桶，30 天內可以到雲端硬碟救回。</p>
        <div class="row"><button class="btn wide" data-close>取消</button><button class="btn pri wide" id="reallyTrash">移到垃圾桶</button></div>`);
      $('#sheet').onclick = async ev => {
        const bb = ev.target.closest('button'); if (!bb) return;
        if ('close' in bb.dataset) return closeSheet();
        if (bb.id !== 'reallyTrash') return;
        bb.disabled = true;
        try { await dApi('PATCH', 'files/' + v.fid, { fields: 'id' }, { trashed: true }); }
        catch (err) { if (err.status !== 404) { bb.disabled = false; return driveErr(err); } }
        S.vids = S.vids.filter(x => x !== v); save(); closeSheet(); render(); toast('已移到雲端硬碟垃圾桶');
      };
    }
  };
}
function driveHtml(v) {
  const gd = (S.gdirs || []).find(g => g.id === v.gdir);
  const folder = [gd?.name || '', ...(v.path || '').split('/').slice(0, -1)].join('/');
  const sub = [v.dur ? fmtDur(v.dur) : '', fmtSize(v.size), folder, S.cur === 'all' && catName(v.cat) !== folder ? catName(v.cat) : ''].filter(Boolean).map(esc).join(' · ');
  return `<div class="item${v.seen ? ' seen' : ''}" data-id="${esc(v.id)}">
  <a href="${v.img ? '#' : esc(openUrl(v))}" ${v.img ? `data-play="${esc(v.id)}"` : `data-open="${esc(v.id)}" target="_blank"`} rel="noopener">
    <div class="th"><img loading="lazy" alt="" data-fid="${esc(v.fid || '')}" src="${esc(v.pic || gThumb(v.fid))}"><span class="tag">${v.img ? '雲端圖片' : '雲端'}</span></div>
    <div class="meta"><div class="t">${esc(v.title)}</div><div class="s">${v.seen ? '<span class="seenbadge">看過</span> · ' : ''}${sub}</div></div>
  </a>
  <button class="more" data-more="${esc(v.id)}" aria-label="更多"><svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="12" cy="19" r="1.3"/></svg></button>
</div>`;
}
// 縮圖載入失敗（雲端縮圖連結會過期）→ 換成預設圖
// 雲端縮圖：Drive 給的縮圖連結幾小時就過期，失敗時依序改用 drive.google.com/thumbnail（用瀏覽器的 Google 登入）、重新向 API 要新連結，最後才用預設圖
const gThumb = fid => fid ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(fid)}&sz=w320` : PH;
const gFresh = new Map();
function gRefresh(fid) {
  if (!gFresh.has(fid)) gFresh.set(fid, (ytTok(true) ? dApi('GET', 'files/' + fid, { fields: 'thumbnailLink' }) : Promise.reject())
    .then(j => { const u = j.thumbnailLink ? j.thumbnailLink.replace(/=s\d+$/, '=s320') : ''; const v = S.vids.find(x => x.fid === fid); if (v && u) { v.pic = u; saveSoon(); } return u; })
    .catch(() => ''));
  return gFresh.get(fid);
}
let saveSoonT = 0; function saveSoon() { clearTimeout(saveSoonT); saveSoonT = setTimeout(() => save(), 1500); }
addEventListener('error', e => {
  const t = e.target; if (t.tagName !== 'IMG' || t.dataset.fb) return;
  const fid = t.dataset.fid;
  if (fid) {
    const st = +(t.dataset.st || 0); t.dataset.st = st + 1;
    if (st === 0 && !t.src.startsWith('https://drive.google.com/thumbnail')) { t.src = gThumb(fid); return; }
    if (st <= 1) { gRefresh(fid).then(u => { if (u && u !== t.src) t.src = u; else { t.dataset.fb = '1'; t.src = PH; } }); return; }
  }
  t.dataset.fb = '1'; t.src = PH;
}, true);

// ---------- 首頁：依來源分區的分類格子 ----------
const SOURCES = [ // 依重要性排序（電腦版由左至右、手機版由上到下）
  { k: 'local', name: '本機資料夾', test: v => v.kind === 'f' },
  { k: 'drive', name: '雲端硬碟', test: v => v.kind === 'g' },
  { k: 'yt', name: 'YouTube', test: v => (v.kind === 'v' || v.kind === 's') && !v.sub },
  { k: 'sub', name: 'YouTube 訂閱', test: v => !!v.sub },
  { k: 'bili', name: 'B 站', test: v => v.kind === 'b' },
];
const srcName = k => SOURCES.find(s => s.k === k)?.name || '全部來源';
function thumbOf(v) {
  if (v.kind === 'f') return localThumb(v);
  if (v.kind === 'g') return v.pic || gThumb(v.fid);
  if (v.kind === 'b') return v.pic || PH;
  return `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`;
}
const fmtTime = t => t ? new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
function srcStatus(k) {
  if (k === 'yt') return S.ytClient && ytOn()
    ? [`自動同步${S.ytLast ? '・' + fmtTime(S.ytLast) : '・還沒同步過'}`, '同步', 'ytnow']
    : ['未設定自動同步', '設定', 'ytset'];
  if (k === 'local') return dirs.length ? [`${dirs.length} 個資料夾`, '管理', 'dirs'] : ['還沒加入資料夾', '＋ 加入', 'addlocal'];
  if (k === 'drive') return (S.gdirs || []).length ? [`${S.gdirs.length} 個資料夾${S.gLast ? '・' + fmtTime(S.gLast) : ''}`, '管理', 'dirs'] : ['還沒加入資料夾', '＋ 加入', 'adddrive'];
  if (k === 'sub') return [`${(S.subs || []).length} 個頻道${S.ytLast ? '・' + fmtTime(S.ytLast) : ''}`, '同步', 'ytnow'];
  return ['用分享或貼上連結加入', '', ''];
}
function tileHtml(src, catId, name, items) {
  const imgs = items.filter(v => v.img).length, vids = items.length - imgs;
  const cnt = [vids ? `${vids} 部影片` : '', imgs ? `${imgs} 張圖片` : ''].filter(Boolean).join('・') || '空的';
  return `<button class="tile" data-open-cat="${esc(catId)}" data-src="${esc(src)}">
    <span class="tname">${esc(name)}</span><span class="tcnt">${esc(cnt)}</span></button>`;
}
function renderHome() {
  // 分類歸屬看全部影片（看過的也算），卡片上的數量才套用「隱藏看過的」
  const base = S.vids.filter(v => !v.hidden && !(v.img && S.readImg === false));
  const vis = v => !(S.hideWatched && v.seen);
  const catOf = v => v.cat && S.cats.some(c => c.id === v.cat) ? v.cat : 'none';
  const used = new Set(base.map(catOf));
  const roots = new Set([...dirs.map(d => d.cat), ...(S.gdirs || []).map(g => g.cat)]);
  const empty = S.cats.filter(c => !used.has(c.id) && !roots.has(c.id)); // 根資料夾本身（A～Y）沒有直接放檔案就不顯示
  // 還沒有影片的分類：有本機資料夾就放本機區（新分類會在資料夾裡建同名子資料夾），否則放雲端區，都沒有才放「其他分類」
  const emptyIn = dirs.length ? 'local' : (S.gdirs || []).length ? 'drive' : '';
  let html = '';
  for (const s of SOURCES) {
    const items = base.filter(s.test);
    const show = s.k === 'sub' ? items.length || (S.subs || []).length : items.length || s.k !== 'bili' || false;
    if (!show) continue;
    if (s.k === 'sub') { // 訂閱：新片總表＋每個頻道一張卡（依最新上傳排序）
      // 每個訂閱頻道都顯示（含已收藏的影片），就算新片都收藏完了，卡片也不會消失
      const ch = new Map(); base.forEach(v => { const k = v.sub || v.ch; if (!k) return; if (!ch.has(k)) ch.set(k, []); ch.get(k).push(v); });
      const latest = id => Math.max(0, ...(ch.get(id) || []).map(v => v.added));
      const chans = [...(S.subs || [])].sort((a, b) => latest(b.id) - latest(a.id));
      const tiles = [tileHtml('sub', 'subnew', '訂閱新片', base.filter(v => (v.sub || v.ch) && v.added > Date.now() - SUB_DAYS * 864e5).filter(vis)),
        ...chans.map(c => tileHtml('sub', 'ch:' + c.id, c.title, (ch.get(c.id) || []).filter(vis)))];
      const [st, btn, act] = srcStatus('sub');
      html += `<section class="hsec src"><div class="hhead"><h2>${esc(s.name)}<small>${chans.length}</small></h2><span>${esc(st)}</span>${btn ? `<button class="btn" data-hact="${act}">${esc(btn)}</button>` : ''}</div>
        <div class="tiles">${tiles.join('')}</div></section>`;
      continue;
    }
    const by = new Map(); items.forEach(v => { const c = catOf(v); if (!by.has(c)) by.set(c, []); by.get(c).push(v); });
    empty.forEach(c => { if (emptyHome(c) === s.k) by.set(c.id, []); });
    const tiles = [tileHtml(s.k, 'all', '全部', items.filter(vis)),
      ...S.cats.filter(c => by.has(c.id)).map(c => tileHtml(s.k, c.id, c.name, by.get(c.id).filter(vis))),
      ...(by.has('none') ? [tileHtml(s.k, 'none', '未分類', by.get('none').filter(vis))] : [])];
    const [st, btn, act] = srcStatus(s.k);
    const catBtns = (s.k === 'local' && dirs.length) || (s.k === 'drive' && (S.gdirs || []).length) ? `<button class="btn" data-hact="newcat" data-src="${s.k}">＋ 分類</button><button class="btn" data-hact="cats" data-src="${s.k}">管理分類</button>` : '';
    html += `<section class="hsec src"><div class="hhead"><h2>${esc(s.name)}<small>${items.length}</small></h2><span>${esc(st)}</span>${catBtns}${btn ? `<button class="btn" data-hact="${act}">${esc(btn === '管理' ? '資料夾' : btn)}</button>` : ''}</div>
      <div class="tiles">${tiles.join('')}</div></section>`;
  }
  html = `<div class="hgrid">${html}</div>`;
  const shown = new Set(SOURCES.filter(s => s.k === 'bili' ? base.some(s.test) : s.k !== 'sub').map(s => s.k));
  const rest = empty.filter(c => !shown.has(emptyHome(c)));
  html += `<section class="hsec"><div class="hhead"><h2>${rest.length ? '其他分類' : '分類'}</h2><span>${rest.length ? '還沒有影片的分類' : ''}</span><button class="btn" data-hact="newcat">＋ 新分類</button><button class="btn" data-hact="cats">管理分類（排序、改名）</button></div>
    ${rest.length ? `<div class="pick">${rest.map(c => `<button class="chip" data-open-cat="${esc(c.id)}" data-src="all">${esc(c.name)}</button>`).join('')}</div>` : ''}</section>`;
  if (!S.vids.length) html = `<div class="empty"><strong>還沒有影片</strong>在 YouTube 或 B 站 App 按「分享」選「影片選單」，或按右上角資料夾圖示加入本機／雲端資料夾，也可以按右下角＋貼上連結。</div>` + html;
  $('#home').innerHTML = html;
}
function openCat(catId, src) {
  S.cur = catId; S.src = src; S.home = false; save();
  if (location.hash !== '#list') history.pushState({ list: 1 }, '', '#list');
  render(); scrollTo({ top: 0 });
}
function goHome() { S.home = true; $('#q').value = ''; $('#searchBar').hidden = true; save(); render(); }
addEventListener('popstate', () => { if (location.hash !== '#list' && !S.home) goHome(); });
$('#home').addEventListener('click', e => {
  const t = e.target.closest('[data-open-cat]');
  if (t) return openCat(t.dataset.openCat, t.dataset.src);
  const b = e.target.closest('[data-hact]'); if (!b) return;
  const a = b.dataset.hact;
  if (a === 'ytnow') { if (tokAll()) { cloudSync(false); ytSync(true); } else ytAuth(false, 'ytsync'); }
  if (a === 'ytset') ytSheet();
  if (a === 'dirs') foldersSheet();
  if (a === 'addlocal') FS ? addDir() : toast('這個瀏覽器不支援本機資料夾，請用 Chrome 或 Edge');
  if (a === 'adddrive') drivePicker();
  const sc = b.dataset.src || null;
  if (a === 'cats') catsSheet(null, sc);
  if (a === 'newcat') { catsSheet(null, sc); $('#mcNew').click(); }
});
$('#btnBack').onclick = () => { if (location.hash === '#list') history.back(); else goHome(); };

// ---------- 看圖（本機與雲端圖片） ----------
let viewUrl = null;
async function imageViewer(id) {
  const list = visible().filter(v => v.img);
  let i = Math.max(0, list.findIndex(v => v.id === id));
  $('#sheet').classList.add('wide');
  openSheet(`<div class="viewer"><img id="vImg" alt=""><button class="vnav prev" id="vPrev" aria-label="上一張"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button><button class="vnav next" id="vNext" aria-label="下一張"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></button></div>
    <h2 id="vTitle" style="margin-top:12px"></h2><p id="vSub"></p>
    <div class="row"><button class="btn" id="vMore">分類／刪除…</button><a class="btn" id="vOpen" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;text-decoration:none" hidden>用雲端硬碟開啟</a><button class="btn wide" data-close>關閉</button></div>`);
  const show = async () => {
    const v = list[i]; if (!v) return;
    if (viewUrl) { URL.revokeObjectURL(viewUrl); viewUrl = null; }
    $('#vTitle').textContent = v.title; $('#vSub').textContent = `${i + 1} / ${list.length}・${fmtSize(v.size)}`;
    $('#vPrev').hidden = i === 0; $('#vNext').hidden = i === list.length - 1;
    $('#vOpen').hidden = v.kind !== 'g'; if (v.kind === 'g') $('#vOpen').href = watchUrl(v);
    const img = $('#vImg'); delete img.dataset.fb;
    if (v.kind === 'g') img.src = (v.pic || PH).replace(/=s\d+$/, '=s2000');
    else { try { viewUrl = URL.createObjectURL(await localFile(v)); img.src = viewUrl; } catch (e) { img.src = PH; toast('讀不到這張圖片'); } }
    if (S.autoSeen && !v.seen) { v.seen = true; save(); }
  };
  const go = d => { const n = i + d; if (n >= 0 && n < list.length) { i = n; show(); } };
  const key = e => { if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); };
  addEventListener('keydown', key);
  let x0 = null; const vw = $('.viewer');
  vw.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  vw.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); x0 = null; });
  onClose = () => { removeEventListener('keydown', key); if (viewUrl) { URL.revokeObjectURL(viewUrl); viewUrl = null; } render(); };
  $('#sheet').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('close' in b.dataset) return closeSheet();
    if (b.id === 'vPrev') go(-1);
    if (b.id === 'vNext') go(1);
    if (b.id === 'vMore') { const v = list[i]; closeSheet(); videoSheet(v.id); }
  };
  show();
}
async function grabImage(file) {
  try {
    const bm = await createImageBitmap(file);
    const c = document.createElement('canvas'); c.width = 320; c.height = 180;
    const g = c.getContext('2d'); const k = Math.max(320 / bm.width, 180 / bm.height);
    g.drawImage(bm, (320 - bm.width * k) / 2, (180 - bm.height * k) / 2, bm.width * k, bm.height * k);
    bm.close?.();
    return { url: c.toDataURL('image/jpeg', 0.7), dur: 0 };
  } catch (e) { return null; }
}

// ---------- 事件 ----------
let pressT, pressed = false;
$('#cats').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (pressed) { pressed = false; return; }
  if (b.id === 'addCat') return catsSheet(), $('#mcNew').click();
  S.cur = b.dataset.cat; save(); render(); scrollTo({ top: 0 });
});
// 長按分類 → 管理
$('#cats').addEventListener('pointerdown', e => {
  const b = e.target.closest('[data-cat]'); if (!b || b.dataset.cat === 'all' || b.dataset.cat === 'none') return;
  pressT = setTimeout(() => { pressed = true; catsSheet(b.dataset.cat); }, 550);
});
['pointerup', 'pointercancel', 'pointerleave', 'scroll'].forEach(t => $('#cats').addEventListener(t, () => clearTimeout(pressT), true));
$('#cats').addEventListener('contextmenu', e => e.preventDefault());

$('#list').addEventListener('click', e => {
  if (selMode) { // 多選模式：點一下＝勾選／取消
    const it = e.target.closest('.item'); if (!it) return;
    e.preventDefault(); e.stopPropagation();
    const id = it.dataset.id; selIds.has(id) ? selIds.delete(id) : selIds.add(id);
    it.classList.toggle('sel', selIds.has(id)); selUi(); return;
  }
  const m = e.target.closest('[data-more]');
  if (m) { e.preventDefault(); return videoSheet(m.dataset.more); }
  const pl = e.target.closest('[data-play]');
  if (pl) { e.preventDefault(); return playLocal(pl.dataset.play); }
  const a = e.target.closest('[data-open]');
  if (a && S.autoSeen) { const v = S.vids.find(x => x.id === a.dataset.open); if (v && !v.seen) { v.seen = true; save(); setTimeout(render, 800); } }
});
$('#list').addEventListener('contextmenu', e => { const it = e.target.closest('.item'); if (it) { e.preventDefault(); videoSheet(it.dataset.id); } });
$('#fab').onclick = () => addSheet('');
$('#btnMenu').onclick = menuSheet;
$('#btnFolders').onclick = foldersSheet;
$('#btnAddDir').onclick = () => FS ? addDir() : drivePicker();
$('#btnSearch').onclick = () => { const s = $('#searchBar'); s.hidden = !s.hidden; if (!s.hidden) $('#q').focus(); else { $('#q').value = ''; render(); } };
$('#q').oninput = render;
$('#hideWatched').onchange = e => { S.hideWatched = e.target.checked; save(); render(); };
$('#sort').onchange = e => { (S.sorts ||= {})[sortKey()] = e.target.value; S.sort = e.target.value; save(); render(); };
$('#src').onchange = e => { S.src = e.target.value; save(); render(); };

// ---------- 多選：全選、批次刪除／移到分類／標為看過（每一區的清單都能用） ----------
let selMode = false; const selIds = new Set();
function selUi(list) {
  const cur = list || visible();
  for (const id of [...selIds]) if (!cur.some(v => v.id === id)) selIds.delete(id);
  $('#list').classList.toggle('selmode', selMode);
  document.querySelectorAll('#list .item').forEach(it => it.classList.toggle('sel', selIds.has(it.dataset.id)));
  $('#selBar').hidden = !selMode; $('#fab').hidden = selMode;
  $('#btnSel').textContent = selMode ? '取消多選' : '多選';
  const n = selIds.size;
  $('#selN').textContent = `已選 ${n} 項`;
  $('#selAll').textContent = n && n === cur.length ? '全不選' : '全選';
  ['#selDel', '#selMove', '#selSeen'].forEach(k => $(k).disabled = !n);
  $('#selDel').textContent = n ? `刪除 ${n} 項` : '刪除';
  $('#selSeen').textContent = n && [...selIds].every(id => S.vids.find(v => v.id === id)?.seen) ? '標為沒看' : '標為看過';
}
const selVids = () => S.vids.filter(v => selIds.has(v.id));
function selExit() { selMode = false; selIds.clear(); selUi(); }
$('#btnSel').onclick = () => { selMode = !selMode; selIds.clear(); selUi(); };
$('#selExit').onclick = selExit;
$('#selAll').onclick = () => { const l = visible(); if (selIds.size === l.length) selIds.clear(); else l.forEach(v => selIds.add(v.id)); selUi(l); };
$('#selSeen').onclick = () => { const vs = selVids(), to = !vs.every(v => v.seen); snap(); vs.forEach(v => v.seen = to); save(); selExit(); render(); toast(`${vs.length} 項已標為${to ? '看過' : '沒看'}`, true); };
$('#selMove').onclick = () => {
  const vs = selVids(); if (!vs.length) return;
  const srcs = [...new Set(vs.map(srcOfVid))];
  openSheet(`<h2>把 ${vs.length} 項移到分類</h2><div id="pickWrap">${catPick('__', true, srcs.length === 1 ? srcs[0] : null)}</div>`);
  $('#sheet').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.newcat) return newCatInline(c => batchMove(vs, c.id), srcs.length === 1 ? srcs[0] : undefined);
    if ('pick' in b.dataset) batchMove(vs, b.dataset.pick || null);
  };
};
async function batchMove(vs, catId) {
  closeSheet(); selExit();
  const loc = vs.filter(v => v.kind === 'f'), drv = vs.filter(v => v.kind === 'g'), yt = vs.filter(v => v.kind !== 'f' && v.kind !== 'g');
  if (yt.length) {
    snap(); let q = 0;
    for (const v of yt) {
      v.cat = catId; if (v.sub) { v.ch = v.sub; delete v.sub; }
      const to = ytCanEdit(v) && plOfCat(catId);
      if (to && to !== v.yt) { (S.ytOps ||= []).push({ vid: v.id, to, from: v.yt && v.yt !== 'LL' ? v.yt : '', ypi: v.ypi || '' }); q++; }
    }
    if (q) ytOpsLater(); save(); render();
  }
  if (loc.length || drv.length) toast(`搬移中…（${loc.length + drv.length} 個檔案）`);
  for (const v of loc) await moveLocalTo(v, catId);
  for (const v of drv) await moveDriveTo(v, catId);
  render(); toast(`已把 ${vs.length} 項移到「${catName(catId)}」`, !loc.length && !drv.length);
}
$('#selDel').onclick = () => {
  const vs = selVids(); if (!vs.length) return;
  const loc = vs.filter(v => v.kind === 'f'), drv = vs.filter(v => v.kind === 'g'), oth = vs.filter(v => v.kind !== 'f' && v.kind !== 'g');
  const inPl = oth.filter(v => ytCanEdit(v) && (S.ytPls || []).some(p => p.id === v.yt && p.id !== 'LL'));
  openSheet(`<h2>刪除 ${vs.length} 項？</h2>
    ${loc.length ? `<p>本機 ${loc.length} 個檔案會<b style="color:#b5574d">永久刪除</b>，不會進資源回收筒，也不能復原。</p>` : ''}
    ${drv.length ? `<p>雲端硬碟 ${drv.length} 個檔案會丟到雲端垃圾桶，30 天內可以到雲端硬碟救回。</p>` : ''}
    ${oth.length ? `<p>YouTube／B 站 ${oth.length} 部影片會從選單移除，之後同步也不會再加回來。</p>` : ''}
    ${inPl.length ? `<label class="tog" style="margin:4px 0 12px"><input type="checkbox" id="delPl" checked style="width:20px;height:20px;accent-color:var(--acc)"> 其中 ${inPl.length} 部也從 YouTube 播放清單移除</label>` : ''}
    <div class="row"><button class="btn wide" data-close>取消</button><button class="btn pri wide" id="selDelOk" style="background:#b5574d;border-color:#b5574d">刪除 ${vs.length} 項</button></div>`);
  $('#sheet').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('close' in b.dataset) return closeSheet();
    if (b.id !== 'selDelOk') return;
    const alsoPl = !!$('#delPl')?.checked;
    b.disabled = true; b.textContent = '刪除中…';
    let fail = 0, authErr = null;
    if (oth.length) {
      snap();
      for (const v of oth) {
        if (alsoPl && inPl.includes(v)) (S.ytOps ||= []).push({ vid: v.id, from: v.yt, ypi: v.ypi || '' });
        if (v.kind !== 'b') (S.ytGone ||= []).includes(v.id) || S.ytGone.push(v.id);
      }
      S.vids = S.vids.filter(v => !oth.includes(v)); if (alsoPl && inPl.length) ytOpsLater(); save();
    }
    for (const v of loc) {
      try { const { parent, name } = await localHandle(v); await parent.removeEntry(name); }
      catch (err) { if (err.name !== 'NotFoundError') { fail++; continue; } }
      S.vids = S.vids.filter(x => x !== v); thumbMem.delete(tkey(v)); idbDo('thumbs', 'readwrite', st => st.delete(tkey(v))).catch(() => {});
    }
    for (const v of drv) {
      try { await dApi('PATCH', 'files/' + v.fid, { fields: 'id' }, { trashed: true }); }
      catch (err) { if (err.message === 'auth') { authErr = err; fail += drv.length - drv.indexOf(v); break; } if (err.status !== 404) { fail++; continue; } }
      S.vids = S.vids.filter(x => x !== v);
    }
    save(); closeSheet(); selExit(); render();
    if (authErr) return driveErr(authErr);
    toast(fail ? `刪除了 ${vs.length - fail} 項，${fail} 項失敗（可能沒有權限）` : `已刪除 ${vs.length} 項`, !fail && !loc.length && !drv.length);
  };
};

// 自建分類 → 在 YouTube 建立同名播放清單（私人），把分類裡的 YouTube 影片加進去，之後換分類就會連動
function ytPlCandidates() {
  const c = S.cats.find(x => x.id === S.cur);
  if (!c || !S.ytClient || !ytOn() || plOfCat(c.id)) return [];
  return S.vids.filter(v => v.cat === c.id && (v.kind === 'v' || v.kind === 's') && !v.sub);
}
$('#btnYtPl').onclick = () => {
  const c = S.cats.find(x => x.id === S.cur), vids = ytPlCandidates(); if (!c || !vids.length) return;
  const many = vids.length > 150;
  openSheet(`<h2>在 YouTube 建立播放清單「${esc(c.name)}」？</h2>
    <p>會在你的 YouTube 建一個<b>私人</b>播放清單，並把這個分類裡的 ${vids.length} 部 YouTube 影片加進去。之後在 App 把影片換進或換出這個分類，YouTube 播放清單也會跟著更新。</p>
    ${many ? `<p style="color:#b5574d">YouTube 每天的免費額度大約只能加 190 部影片，超過的部分會在明天打開 App 時繼續加。</p>` : ''}
    <div class="row"><button class="btn wide" data-close>取消</button><button class="btn pri wide" id="plOk">建立</button></div>`);
  $('#sheet').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('close' in b.dataset) return closeSheet();
    if (b.id !== 'plOk') return;
    if (!tokAll()) { closeSheet(); return ytAuth(false, 'ytsync'); }
    b.disabled = true; b.textContent = '建立中…';
    try {
      const j = await ytReq('POST', 'playlists', { part: 'snippet,status' }, { snippet: { title: c.name }, status: { privacyStatus: 'private' } });
      (S.ytMap ||= {})[j.id] = c.id; (S.ytPls ||= []).push({ id: j.id, title: c.name, n: 0 });
      for (const v of vids) (S.ytOps ||= []).push({ vid: v.id, to: j.id, from: '' });
      save(); closeSheet(); render(); toast(`已建立播放清單「${c.name}」，正在加入 ${vids.length} 部影片…`);
      ytRun(false);
    } catch (err) {
      b.disabled = false; b.textContent = '建立';
      toast(isQuota(err) || err.message === 'auth' ? ytErrText(err) : '建立失敗：' + err.message);
    }
  };
};

// 退訂頻道（YouTube 上也取消訂閱，先確認）
$('#btnUnsub').onclick = () => {
  const cid = String(S.cur).slice(3), c = (S.subs || []).find(x => x.id === cid); if (!c) return;
  const kept = S.vids.filter(v => v.sub === cid).length;
  openSheet(`<h2>退訂「${esc(c.title)}」？</h2><p>會在 YouTube 上取消訂閱這個頻道，它的 ${kept} 部新片會從選單移除（已經移到分類收藏的不受影響）。之後要再看，需要到 YouTube 重新訂閱。</p>
    <div class="row"><button class="btn wide" data-close>取消</button><button class="btn pri wide" id="unsubOk" style="background:#b5574d;border-color:#b5574d">確定退訂</button></div>`);
  $('#sheet').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('close' in b.dataset) return closeSheet();
    if (b.id !== 'unsubOk') return;
    if (!tokAll()) { closeSheet(); return ytAuth(false, 'ytsync'); }
    b.disabled = true; b.textContent = '退訂中…';
    try {
      let sid = c.sid;
      if (!sid) { const j = await ytGet('subscriptions', { part: 'id', mine: 'true', forChannelId: cid }); sid = j.items?.[0]?.id; }
      if (sid) await ytReq('DELETE', 'subscriptions', { id: sid }).catch(err => { if (err.status !== 404) throw err; });
      S.subs = S.subs.filter(x => x.id !== cid); S.vids = S.vids.filter(v => v.sub !== cid);
      save(); closeSheet(); history.back(); goHome(); toast(`已退訂「${c.title}」`);
    } catch (err) {
      b.disabled = false; b.textContent = '確定退訂';
      toast(isQuota(err) || err.message === 'auth' ? ytErrText(err) : '退訂失敗：' + err.message);
    }
  };
};

// ---------- 啟動 ----------
$('#ver').textContent = 'v' + VERSION; // 抬頭顯示版次，方便確認是否已更新
window.__ytmStage = '啟動中：畫首頁';
S.home = true; if (location.hash === '#list') history.replaceState(null, '', location.pathname + location.search);
render();
window.__ytmStage = '啟動中：讀資料夾與同步';
fetchTitles();
initLocal();
{
  const p = new URLSearchParams(location.search);
  const shared = [p.get('title'), p.get('text'), p.get('url')].filter(Boolean).join('\n');
  if (shared) {
    history.replaceState(null, '', location.pathname);
    if (parseIds(shared).size) addSheet(shared); else toast('分享的內容裡沒有 YouTube 或 B 站連結');
  }
  ytAutoStart(!!shared);
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__ytmOk = true;

// 回到頁首（放左下角，方便左手）
{ const b = document.createElement('button'); b.id = 'toTop'; b.className = 'totop'; b.hidden = true; b.setAttribute('aria-label', '回到頁首');
  b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 14l6-6 6 6"/><path d="M5 4h14"/></svg>';
  b.onclick = e => { e.stopPropagation(); document.documentElement.scrollTop = 0; document.body.scrollTop = 0; scrollTo(0, 0); }; document.body.appendChild(b);
  const upd = () => { b.hidden = scrollY < 400; }; addEventListener('scroll', upd, { passive: true }); }

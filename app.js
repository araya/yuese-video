/* 月色视频 · 静态站前端 v2
 * 关键优化:
 *   - 严格分页: 每页 50 条, 只渲染当前页 DOM
 *   - 分片懒加载 + 内存缓存
 *   - 搜索: 索引分片流式扫描, 支持中断与进度
 *   - 播放: 实时调 switch_line 取 m3u8
 */
const API = 'https://api.yueseglobal.com';
const KEY = new TextEncoder().encode('LqzCOd16vnYhOHTz');
const PAGE_SIZE = 50;

let IDX = null;
let chunkCache = {};
let allTags = [], allCats = [];
let mode = 'latest';
let page = 1;              // 当前页(1 起)
let searchHits = null;     // 搜索结果数组(命中时用)
let searchKW = '';
let curTag = null;
let suppressHash = false;

/* ---------- 加解密 & 请求 ---------- */
async function aesDec(b64) {
  const raw = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const k = await crypto.subtle.importKey('raw', KEY, { name: 'AES-CBC' }, false, ['decrypt']);
  const buf = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: KEY }, k, raw);
  return JSON.parse(new TextDecoder().decode(buf));
}

async function api(path, data) {
  const r = await fetch(API + '/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
    body: new URLSearchParams(data || {})
  });
  const j = await r.json();
  let c = j.content;
  if (c && typeof c === 'object' && c.encrypt === 1) {
    try { c = await aesDec(c.encryptData); } catch (e) { c = null; }
  }
  return { error: j.error, message: j.message, content: c };
}

/* ---------- 工具 ---------- */
const fmt = s => { s = +s || 0; return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const esc = s => String(s || '').replace(/[<>&"]/g, m => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[m]));

async function chunk(n) {
  if (chunkCache[n]) return chunkCache[n];
  const r = await fetch('data/' + n + '.json');
  if (!r.ok) return [];
  const d = await r.json();
  chunkCache[n] = d;
  return d;
}

/* 取全局第 idx 条(0 起) */
async function getByIndex(idx) {
  if (idx < 0 || idx >= IDX.total) return null;
  const ci = Math.floor(idx / IDX.chunk_size);
  const rows = await chunk(ci);
  return rows[idx % IDX.chunk_size] || null;
}

/* ---------- 列表渲染(仅当前页) ---------- */
function renderPage(rows, baseIndex) {
  const list = document.getElementById('list');
  const frag = document.createDocumentFragment();
  rows.forEach((v, k) => {
    if (!v) return;
    const d = document.createElement('div');
    d.className = 'item';
    const n = baseIndex + k + 1;
    d.innerHTML = '<span class="no">' + n + '</span>'
      + '<span class="ttl">' + esc(v.t) + (v.h ? '<span class="hd">HD</span>' : '') + '</span>'
      + '<span class="dur">' + fmt(v.d) + '</span>';
    d.onclick = () => play(v.i, v.t);
    frag.appendChild(d);
  });
  list.innerHTML = '';
  list.appendChild(frag);
  renderPager();
}

function renderPager() {
  const el = document.getElementById('pager');
  const total = searchHits ? searchHits.length : IDX.total;
  const maxPage = Math.ceil(total / PAGE_SIZE) || 1;
  const cur = page;

  let btns = '';
  const push = p => { btns += '<button class="pg' + (p === cur ? ' on' : '') + '" data-p="' + p + '">' + p + '</button>'; };
  if (maxPage <= 9) {
    for (let p = 1; p <= maxPage; p++) push(p);
  } else {
    push(1);
    if (cur > 4) btns += '<span class="dots">…</span>';
    for (let p = Math.max(2, cur - 2); p <= Math.min(maxPage - 1, cur + 2); p++) push(p);
    if (cur < maxPage - 3) btns += '<span class="dots">…</span>';
    push(maxPage);
  }

  el.innerHTML =
    '<button class="pg nav" id="pPrev"' + (cur <= 1 ? ' disabled' : '') + '>上一页</button>'
    + '<span class="pgs">' + btns + '</span>'
    + '<button class="pg nav" id="pNext"' + (cur >= maxPage ? ' disabled' : '') + '>下一页</button>'
    + '<div class="pmeta">第 ' + cur + ' / ' + maxPage + ' 页 · 共 ' + total.toLocaleString() + ' 部</div>';

  el.querySelectorAll('.pg[data-p]').forEach(b => {
    b.onclick = () => gotoPage(+b.dataset.p);
  });
  const prev = document.getElementById('pPrev');
  const next = document.getElementById('pNext');
  if (prev) prev.onclick = () => { if (cur > 1) gotoPage(cur - 1); };
  if (next) next.onclick = () => { if (cur < maxPage) gotoPage(cur + 1); };
}

async function gotoPage(p) {
  page = p;
  if (!suppressHash && history.replaceState) {
    history.replaceState(null, '', searchHits ? ('#q=' + encodeURIComponent(searchKW)) : ('#page=' + p));
  }
  const list = document.getElementById('list');
  if (p > 1 || !suppressHash) window.scrollTo({ top: 0, behavior: 'smooth' });
  list.innerHTML = '<div class="load">加载第 ' + p + ' 页…</div>';

  if (searchHits) {
    const s = (p - 1) * PAGE_SIZE;
    renderPage(searchHits.slice(s, s + PAGE_SIZE), s);
    return;
  }

  const start = (p - 1) * PAGE_SIZE;
  const ci = Math.floor(start / IDX.chunk_size);
  const rows = await chunk(ci);
  const off = start % IDX.chunk_size;
  let slice = rows.slice(off, off + PAGE_SIZE);
  /* 跨分片补齐 */
  if (slice.length < PAGE_SIZE) {
    const more = await chunk(ci + 1);
    slice = slice.concat(more.slice(0, PAGE_SIZE - slice.length));
  }
  renderPage(slice, start);
}

/* ---------- 搜索 ---------- */
async function doSearch(kw) {
  searchKW = kw;
  const key = kw.toLowerCase();
  const list = document.getElementById('list');
  document.getElementById('pager').innerHTML = '';

  /* 纯数字 -> 直接播放 */
  if (/^\d{4,}$/.test(kw)) { play(+kw, '视频 #' + kw); return; }

  list.innerHTML = '<div class="load">搜索中…<div id="sprog" style="font-size:12px;color:#6b7280;margin-top:8px"></div></div>';
  const hits = [];
  const t0 = performance.now();

  for (let ci = 0; ci < IDX.chunks; ci++) {
    const rows = await chunk(ci);
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].t.toLowerCase().indexOf(key) >= 0) hits.push(rows[i]);
    }
    const pg = document.getElementById('sprog');
    if (pg && ci % 5 === 0) {
      pg.textContent = '已扫描 ' + ci + '/' + IDX.chunks + ' 片 · 命中 ' + hits.length
        + (hits.length >= 500 ? '（已达上限，可加长关键词）' : '');
    }
    if (hits.length >= 500) break;
  }

  const ms = Math.round(performance.now() - t0);
  if (hits.length) {
    searchHits = hits;
    page = 1;
    renderPage(hits.slice(0, PAGE_SIZE), 0);
    document.getElementById('pager').insertAdjacentHTML('beforeend',
      '<div class="pmeta">搜索「' + esc(kw) + '」命中 ' + hits.length + ' 部 · ' + ms + 'ms</div>');
    return;
  }

  /* 本地没结果 -> 线上放大搜索 */
  list.innerHTML = '<div class="load">本地无结果，转在线搜索…</div>';
  const r = await api('videos/search', { keyword: kw, page: 1, size: 100 });
  const rows = ((r.content || {}).data || []).map(x => ({ i: x.video_id, t: x.title, d: x.duration, h: x.is_hd }));
  if (rows.length) {
    searchHits = rows;
    page = 1;
    renderPage(rows.slice(0, PAGE_SIZE), 0);
    document.getElementById('pager').insertAdjacentHTML('beforeend',
      '<div class="pmeta">在线命中 ' + rows.length + ' 部</div>');
  } else {
    searchHits = null;
    list.innerHTML = '<div class="empty">没有找到「' + esc(kw) + '」</div>';
    document.getElementById('pager').innerHTML = '';
  }
}

function exitSearch() {
  searchHits = null;
  searchKW = '';
  document.getElementById('kw').value = '';
}

/* ---------- 播放 ---------- */
let hls = null, curLine = 0, curVid = null;

async function play(id, title) {
  curVid = id; curLine = 0;
  document.getElementById('ptitle').textContent = title || ('#' + id);
  document.getElementById('pinfo').textContent = '取播放地址中…';
  document.getElementById('player').classList.add('on');
  document.body.style.overflow = 'hidden';
  await loadLine(0);
  if (history.replaceState) history.replaceState(null, '', '#play=' + id);
}

async function loadLine(line) {
  document.getElementById('pinfo').textContent = '线路 ' + (line + 1) + ' 取地址中…';
  const r = await api('videos/switch_line', { video_id: curVid, line_idx: line });
  const url = r.content && r.content.video_url;
  if (!url) {
    if (line < 2) return loadLine(line + 1);
    document.getElementById('pinfo').textContent = '取地址失败: ' + (r.message || '所有线路不可用');
    return;
  }
  curLine = line;
  document.getElementById('btnLine').textContent = '线路' + (line + 1);
  document.getElementById('pinfo').textContent = url;

  const v = document.getElementById('v');
  if (hls) { hls.destroy(); hls = null; }
  v.removeAttribute('src');
  v.load();

  if (window.Hls && Hls.isSupported()) {
    hls = new Hls({ maxBufferLength: 30 });
    hls.loadSource(url);
    hls.attachMedia(v);
    hls.on(Hls.Events.MANIFEST_PARSED, () => v.play().catch(() => {}));
    hls.on(Hls.Events.ERROR, (e, d) => {
      if (d && d.fatal) document.getElementById('pinfo').textContent = '播放错误(' + d.type + ')，请换线路';
    });
  } else {
    v.src = url;
    v.play().catch(() => {});
  }
}

function closePlayer() {
  const v = document.getElementById('v');
  v.pause(); v.removeAttribute('src'); v.load();
  if (hls) { hls.destroy(); hls = null; }
  document.getElementById('player').classList.remove('on');
  document.body.style.overflow = '';
  if (history.replaceState) history.replaceState(null, '', location.pathname);
}

/* ---------- 标签/分类 ---------- */
function showChips(items, label) {
  const el = document.getElementById('chips');
  el.innerHTML = '<span class="chip-hd">' + label + '</span>' + items.map(x =>
    '<span class="chip" data-n="' + esc(x.n) + '" data-id="' + (x.id || '') + '">'
    + esc(x.n) + (x.c ? '<i>' + x.c + '</i>' : '') + '</span>').join('');
  el.querySelectorAll('.chip').forEach(c => {
    c.onclick = () => {
      el.querySelectorAll('.chip').forEach(z => z.classList.remove('on'));
      c.classList.add('on');
      filterTag(c.dataset.id, c.dataset.n);
    };
  });
}

async function filterTag(tagId, name) {
  curTag = { id: tagId, n: name };
  searchHits = null;
  page = 1;
  document.getElementById('list').innerHTML = '<div class="load">筛选「' + esc(name) + '」…</div>';
  document.getElementById('pager').innerHTML = '';
  const r = await api('videos/list_bytags', { tag_id: tagId, page: 1, size: 100 });
  let rows = (r.content || {}).data || [];
  if (!rows.length) {
    const r2 = await api('videos/search', { keyword: name, page: 1, size: 100 });
    rows = (r2.content || {}).data || [];
  }
  const m = rows.map(x => ({ i: x.video_id, t: x.title, d: x.duration, h: x.is_hd }));
  if (m.length) {
    searchHits = m;
    renderPage(m.slice(0, PAGE_SIZE), 0);
    document.getElementById('pager').insertAdjacentHTML('beforeend',
      '<div class="pmeta">「' + esc(name) + '」' + m.length + ' 部</div>');
  } else {
    document.getElementById('list').innerHTML = '<div class="empty">该标签暂无数据</div>';
  }
}

/* ---------- 启动 ---------- */
async function handleHash() {
  const h = location.hash;
  let m = h.match(/play=(\d+)/);
  if (m) { await play(+m[1], '视频 #' + m[1]); return; }
  m = h.match(/(?:page|p)=(\d+)/);
  if (m) {
    const p = Math.min(Math.max(1, +m[1]), Math.ceil((searchHits ? searchHits.length : IDX.total) / PAGE_SIZE));
    await gotoPage(p);
    return;
  }
  m = h.match(/q=([^&]+)/);
  if (m) {
    const kw = decodeURIComponent(m[1].replace(/\+/g, ' '));
    document.getElementById('kw').value = kw;
    await doSearch(kw);
  }
}

async function boot() {
  try {
    IDX = await (await fetch('data/index.json')).json();
  } catch (e) {
    document.getElementById('list').innerHTML = '<div class="empty">数据加载失败</div>';
    return;
  }

  document.querySelector('nav').addEventListener('click', async e => {
    const t = e.target.closest('.tab');
    if (!t) return;
    document.querySelectorAll('.tab').forEach(x => x.classList.remove('on'));
    t.classList.add('on');
    mode = t.dataset.v;
    document.getElementById('chips').innerHTML = '';
    exitSearch();
    page = 1;

    if (mode === 'latest') {
      await gotoPage(1);
    } else if (mode === 'random') {
      document.getElementById('pager').innerHTML = '';
      const picks = new Set();
      while (picks.size < 60) picks.add(Math.floor(Math.random() * IDX.total));
      const need = new Map();
      picks.forEach(i => {
        const ci = Math.floor(i / IDX.chunk_size);
        if (!need.has(ci)) need.set(ci, []);
        need.get(ci).push(i);
      });
      const out = [];
      for (const [ci, idxs] of need) {
        const rows = await chunk(ci);
        idxs.forEach(i => { const r = rows[i % rows.length]; if (r) out.push(r); });
      }
      renderPage(out, 0);
      document.getElementById('pager').innerHTML = '<div class="pmeta">随机 60 部 · 刷新再抽</div>';
    } else if (mode === 'tags') {
      if (!allTags.length) allTags = await (await fetch('data/tags.json')).json();
      document.getElementById('list').innerHTML = '';
      document.getElementById('pager').innerHTML = '';
      showChips(allTags.map(t => ({ id: t.id, n: t.n, c: t.c })), '全部标签 ' + allTags.length + ' 个');
    } else if (mode === 'cats') {
      if (!allCats.length) allCats = await (await fetch('data/categories.json')).json();
      document.getElementById('list').innerHTML = '';
      document.getElementById('pager').innerHTML = '';
      showChips(allCats.map(c => ({ id: c.category_id, n: c.title })), '全部分类 ' + allCats.length + ' 个');
    }
  });

  document.getElementById('btnSearch').onclick = () => {
    const kw = document.getElementById('kw').value.trim();
    if (kw) doSearch(kw); else { exitSearch(); gotoPage(1); }
  };
  document.getElementById('kw').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const kw = e.target.value.trim();
      if (kw) doSearch(kw);
    }
  });
  document.getElementById('btnClose').onclick = closePlayer;
  document.getElementById('btnLine').onclick = () => loadLine((curLine + 1) % 3);
  window.addEventListener('hashchange', handleHash);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.getElementById('player').classList.contains('on')) closePlayer();
  });

  // 有 hash 时优先按 hash 渲染, 否则默认第 1 页
  if (location.hash && /play=|page=|p=|q=/.test(location.hash)) {
    await handleHash();
  } else {
    await gotoPage(1);
  }
}

boot();

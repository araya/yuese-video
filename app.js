/* 月色视频 · 静态站前端
 * 数据: 本地 data/*.json
 * 播放: 实时调 api.yueseglobal.com/videos/switch_line 取 m3u8
 */
const API = 'https://api.yueseglobal.com';
const KEY = new TextEncoder().encode('LqzCOd16vnYhOHTz');

let IDX = null;
let chunkCache = {};
let allTags = [];
let allCats = [];
let curMode = 'latest';
let shown = 0;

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

const fmt = function (s) {
  s = +s || 0;
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
const esc = function (s) {
  return String(s || '').replace(/[<>&"]/g, function (m) {
    return { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[m];
  });
};

async function loadChunk(n) {
  if (chunkCache[n]) return chunkCache[n];
  const r = await fetch('data/' + n + '.json');
  if (!r.ok) return [];
  const d = await r.json();
  chunkCache[n] = d;
  return d;
}

function addItems(rows, startIdx) {
  const list = document.getElementById('list');
  const frag = document.createDocumentFragment();
  rows.forEach(function (v, k) {
    const d = document.createElement('div');
    d.className = 'item';
    d.innerHTML = '<span class="no">' + (startIdx + k + 1) + '</span>'
      + '<span class="ttl">' + esc(v.t) + (v.h ? '<span class="hd">HD</span>' : '') + '</span>'
      + '<span class="dur">' + fmt(v.d) + '</span>';
    d.onclick = function () { play(v.i, v.t); };
    frag.appendChild(d);
  });
  list.appendChild(frag);
}

function clearList(html) {
  document.getElementById('list').innerHTML = html || '';
  document.getElementById('more').innerHTML = '';
  shown = 0;
}

async function renderFeed() {
  document.getElementById('list').innerHTML = '';
  shown = 0;
  const el = document.getElementById('more');
  el.innerHTML = '<div class="load">加载中…</div>';
  let loaded = 0, ci = 0;
  while (loaded < 40 && ci < IDX.chunks) {
    const rows = await loadChunk(ci++);
    addItems(rows, shown);
    shown += rows.length;
    loaded += rows.length;
  }
  renderMore();
}

function renderMore() {
  const el = document.getElementById('more');
  if (shown >= IDX.total) {
    el.innerHTML = '<div class="empty">已经到底 · 共 ' + IDX.total + ' 部</div>';
    return;
  }
  el.innerHTML = '<button id="btnMore">加载更多</button>';
  document.getElementById('btnMore').onclick = async function () {
    el.innerHTML = '<div class="load">加载中…</div>';
    const ci = Math.floor(shown / IDX.chunk_size);
    const rows = await loadChunk(ci);
    const off = shown % IDX.chunk_size;
    const slice = rows.slice(off, off + 60);
    addItems(slice, shown);
    shown += slice.length;
    renderMore();
  };
}

async function renderRandom() {
  clearList();
  const picks = new Set();
  while (picks.size < 60) picks.add(Math.floor(Math.random() * IDX.total));
  const need = new Map();
  picks.forEach(function (i) {
    const ci = Math.floor(i / IDX.chunk_size);
    if (!need.has(ci)) need.set(ci, []);
    need.get(ci).push(i);
  });
  const out = [];
  for (const entry of need) {
    const rows = await loadChunk(entry[0]);
    entry[1].forEach(function (i) {
      const r = rows[i % rows.length];
      if (r) out.push(r);
    });
  }
  addItems(out, 0);
}

async function doSearch(kw) {
  document.getElementById('list').innerHTML = '<div class="load">搜索中…</div>';
  document.getElementById('more').innerHTML = '';
  const key = kw.toLowerCase();
  const hits = [];
  for (let ci = 0; ci < IDX.chunks && hits.length < 120; ci++) {
    const rows = await loadChunk(ci);
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].t.toLowerCase().indexOf(key) >= 0) hits.push(rows[i]);
      if (hits.length >= 120) break;
    }
  }
  document.getElementById('list').innerHTML = '';
  if (hits.length) {
    addItems(hits, 0);
    document.getElementById('more').innerHTML =
      '<div class="empty">本地命中 ' + hits.length + ' 部</div>';
    return;
  }
  const r = await api('videos/search', { keyword: kw, page: 1, size: 60 });
  const rows = ((r.content || {}).data || []).map(function (x) {
    return { i: x.video_id, t: x.title, d: x.duration, h: x.is_hd };
  });
  if (rows.length) {
    addItems(rows, 0);
    document.getElementById('more').innerHTML =
      '<div class="empty">线上命中 ' + rows.length + ' 部</div>';
  } else {
    document.getElementById('list').innerHTML =
      '<div class="empty">没有找到「' + esc(kw) + '」</div>';
  }
}

let hls = null, curLine = 0, curVid = null;

async function play(id, title) {
  curVid = id;
  curLine = 0;
  document.getElementById('ptitle').textContent = title || ('#' + id);
  document.getElementById('pinfo').textContent = '取播放地址中…';
  document.getElementById('player').classList.add('on');
  await loadLine(0);
  if (history.replaceState) history.replaceState(null, '', '#play=' + id);
}

async function loadLine(line) {
  document.getElementById('player').classList.add('on');
  document.getElementById('pinfo').textContent = '线路 ' + (line + 1) + ' 取地址中…';
  const r = await api('videos/switch_line', { video_id: curVid, line_idx: line });
  const url = r.content && r.content.video_url;
  if (!url) {
    if (line < 2) return loadLine(line + 1);
    document.getElementById('pinfo').textContent =
      '取地址失败: ' + (r.message || '所有线路不可用');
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
    hls.on(Hls.Events.MANIFEST_PARSED, function () { v.play().catch(function () {}); });
    hls.on(Hls.Events.ERROR, function (e, d) {
      if (d && d.fatal) {
        document.getElementById('pinfo').textContent = '播放错误(' + d.type + ')，试试换线路';
      }
    });
  } else {
    v.src = url;
    v.play().catch(function () {});
  }
}

function closePlayer() {
  const v = document.getElementById('v');
  v.pause();
  v.removeAttribute('src');
  v.load();
  if (hls) { hls.destroy(); hls = null; }
  document.getElementById('player').classList.remove('on');
  if (history.replaceState) history.replaceState(null, '', location.pathname);
}

function showChips(items) {
  const el = document.getElementById('chips');
  el.innerHTML = items.map(function (x) {
    return '<span class="chip" data-n="' + esc(x.n) + '" data-id="' + (x.id || '') + '">'
      + esc(x.n) + (x.c ? ' ' + x.c : '') + '</span>';
  }).join('');
  const chips = el.querySelectorAll('.chip');
  for (let i = 0; i < chips.length; i++) {
    chips[i].onclick = function () {
      for (let j = 0; j < chips.length; j++) chips[j].classList.remove('on');
      this.classList.add('on');
      filterByTag(this.dataset.id, this.dataset.n);
    };
  }
}

async function filterByTag(tagId, name) {
  document.getElementById('list').innerHTML = '<div class="load">筛选「' + esc(name) + '」…</div>';
  document.getElementById('more').innerHTML = '';
  const r = await api('videos/list_bytags', { tag_id: tagId, page: 1, size: 60 });
  let rows = (r.content || {}).data || [];
  if (!rows.length) {
    const r2 = await api('videos/search', { keyword: name, page: 1, size: 60 });
    rows = (r2.content || {}).data || [];
  }
  const m = rows.map(function (x) {
    return { i: x.video_id, t: x.title, d: x.duration, h: x.is_hd };
  });
  document.getElementById('list').innerHTML = '';
  if (m.length) {
    addItems(m, 0);
    document.getElementById('more').innerHTML =
      '<div class="empty">「' + esc(name) + '」' + m.length + ' 部</div>';
  } else {
    document.getElementById('list').innerHTML = '<div class="empty">该标签暂无数据</div>';
  }
}

async function handleHash() {
  const m = location.hash.match(/play=(\d+)/);
  if (m) await play(+m[1], '视频 #' + m[1]);
}

async function boot() {
  try {
    const r = await fetch('data/index.json');
    IDX = await r.json();
  } catch (e) {
    document.getElementById('list').innerHTML = '<div class="empty">数据加载失败</div>';
    return;
  }

  document.querySelector('nav').addEventListener('click', async function (e) {
    const t = e.target.closest('.tab');
    if (!t) return;
    const tabs = document.querySelectorAll('.tab');
    for (let i = 0; i < tabs.length; i++) tabs[i].classList.remove('on');
    t.classList.add('on');
    curMode = t.dataset.v;
    document.getElementById('chips').innerHTML = '';
    document.getElementById('more').innerHTML = '';

    if (curMode === 'latest') {
      await renderFeed();
    } else if (curMode === 'random') {
      await renderRandom();
    } else if (curMode === 'tags') {
      if (!allTags.length) {
        allTags = await (await fetch('data/tags.json')).json();
      }
      clearList();
      showChips(allTags.slice(0, 120).map(function (t) {
        return { id: t.id, n: t.n, c: t.c };
      }));
    } else if (curMode === 'cats') {
      if (!allCats.length) {
        allCats = await (await fetch('data/categories.json')).json();
      }
      clearList();
      showChips(allCats.map(function (c) {
        return { id: c.category_id, n: c.title };
      }));
    }
  });

  document.getElementById('btnSearch').onclick = function () {
    const kw = document.getElementById('kw').value.trim();
    if (kw) doSearch(kw);
  };
  document.getElementById('kw').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      const kw = e.target.value.trim();
      if (/^\d{3,}$/.test(kw)) play(+kw, '视频 #' + kw);
      else if (kw) doSearch(kw);
    }
  });
  document.getElementById('btnClose').onclick = closePlayer;
  document.getElementById('btnLine').onclick = function () { loadLine((curLine + 1) % 3); };
  window.addEventListener('hashchange', handleHash);

  await renderFeed();
  await handleHash();
}

boot();

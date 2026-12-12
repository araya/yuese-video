/* 月色视频 · v4
 * 功能: 访问密钥 / 封面图 / AI分类 / 分页 / 清晰度选择 / 线路切换(0,1,3) /
 *       观看历史 / 时间显示 / 随机20条 / 搜索
 */
const API = 'https://api.yueseglobal.com';
const KEY_RESP = new TextEncoder().encode('LqzCOd16vnYhOHTz');
const KEY_IMG = new TextEncoder().encode('yuese!niubia!666');
const PAGE_SIZE = 50;
const GATE_KEY = '666';
const AVAILABLE_LINES = [0];   // 仅 usa-playstation 可用(you-hu 分片伪装 jpg, 浏览器无法解码)


/* ================= 版本与视口 ================= */
const APP_VERSION = '1.1.0';
const BUILD_DATE = '2026-11-29';

function initViewport() {
  /* 移动端动态视口高度(解决地址栏遮挡) */
  const setVh = () => {
    document.documentElement.style.setProperty('--vh', (window.innerHeight * 0.01) + 'px');
  };
  setVh();
  window.addEventListener('resize', setVh);
  window.addEventListener('orientationchange', () => setTimeout(setVh, 120));

  /* 版本号写入 */
  const v = document.getElementById('ver');
  if (v) v.textContent = 'v' + APP_VERSION;
  const fv = document.getElementById('ftVer');
  if (fv) fv.textContent = 'v' + APP_VERSION + ' · ' + BUILD_DATE;
}

/* ================= 启动门禁 ================= */
const GATE_DAILY_LIMIT = 200;      // 今日访问超过此值则锁站
const GATE_MASTER = '870419';      // 二级密码
const CNT_BASE_G = 'https://abacus.jasoncameron.dev';
const CNT_NS_G = 'yuese-video-2026';

function todayKeyG() {
  return new Date().toISOString().slice(0, 10);
}

/* 显示门禁界面 */
function showGate(mode) {
  const locked = mode === 'locked';
  document.documentElement.innerHTML =
    '<head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<meta name="robots" content="noindex,nofollow">'
    + '<title>' + (locked ? '已限制访问' : '需要访问密钥') + '</title><style>'
    + 'body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;'
    + 'background:#0b0b14;font-family:system-ui,-apple-system,sans-serif;color:#e5e7eb;padding:20px}'
    + '.box{width:100%;max-width:340px;text-align:center}'
    + '.t{font-size:20px;font-weight:800;color:#fbbf24;margin-bottom:6px;letter-spacing:1px}'
    + '.s{font-size:12px;color:#4b5563;margin-bottom:26px;line-height:1.6}'
    + 'input{width:100%;background:#171726;border:1px solid #26263a;color:#e5e7eb;'
    + 'border-radius:10px;padding:14px;font-size:18px;text-align:center;letter-spacing:6px;'
    + 'outline:none;box-sizing:border-box}'
    + 'input:focus{border-color:#fbbf24}'
    + 'button{width:100%;margin-top:12px;background:linear-gradient(135deg,#fbbf24,#f59e0b);'
    + 'color:#111;border:0;border-radius:10px;padding:13px;font-size:15px;font-weight:700;'
    + 'cursor:pointer}'
    + '.err{color:#f43f5e;font-size:12px;height:18px;margin-top:10px}'
    + '</style></head><body><div class="box">'
    + '<div class="t">' + (locked ? '今日访问已达上限' : '月色视频') + '</div>'
    + '<div class="s">' + (locked
        ? '本站今日访问量已超过限制<br>需要管理密码才能继续访问'
        : '请输入访问密钥') + '</div>'
    + '<input id="gk" type="password" inputmode="numeric" placeholder="••••••" autofocus>'
    + '<div class="err" id="ge"></div>'
    + '<button id="gb">' + (locked ? '验证管理密码' : '进入') + '</button>'
    + '</div></body>';

  const tryGo = () => {
    const v = (document.getElementById('gk').value || '').trim();
    if (locked) {
      if (v === GATE_MASTER) {
        localStorage.setItem('ys_master', todayKeyG());
        location.reload();
      } else {
        document.getElementById('ge').textContent = '密码错误';
        document.getElementById('gk').value = '';
      }
      return;
    }
    if (v === GATE_KEY) {
      localStorage.setItem('ys_gate', GATE_KEY);
      location.reload();
    } else {
      document.getElementById('ge').textContent = '密钥错误';
      document.getElementById('gk').value = '';
    }
  };
  document.getElementById('gb').onclick = tryGo;
  document.getElementById('gk').addEventListener('keydown', e => {
    if (e.key === 'Enter') tryGo();
  });
}

/* 查询今日访问数 */
async function fetchDailyCount() {
  try {
    const r = await fetch(CNT_BASE_G + '/get/' + CNT_NS_G + '/' + todayKeyG());
    if (!r.ok) return 0;
    const j = await r.json();
    return typeof j.value === 'number' ? j.value : 0;
  } catch (e) { return 0; }
}

/* 门禁主流程, 返回 Promise<boolean> */
async function gateCheck() {
  /* 1) 管理密码当日有效 → 直接放行 */
  if (localStorage.getItem('ys_master') === todayKeyG()) return true;

  /* 2) 检查今日访问量 */
  const cnt = await fetchDailyCount();
  if (cnt > GATE_DAILY_LIMIT) {
    showGate('locked');
    return false;
  }

  /* 3) 普通密钥 */
  if (localStorage.getItem('ys_gate') === GATE_KEY) return true;

  showGate('normal');
  return false;
}

let GATE_OK = false;


/* ================= 状态 ================= */
let IDX = null, TAX = null;
let chunkCache = {};
let allTags = [];
let mode = 'latest';
let page = 1;
let pool = null, poolBase = 'idx';
let curCat = null;
let suppressHash = false;

/* ================= 解密 ================= */
async function aesDec(keyBytes, ivBytes, data) {
  const k = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-CBC' }, false, ['decrypt']);
  const buf = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: ivBytes }, k, data);
  return new Uint8Array(buf);
}
async function decResp(b64) {
  const raw = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const out = await aesDec(KEY_RESP, KEY_RESP, raw);
  return JSON.parse(new TextDecoder().decode(out));
}

/* 图片解密 + 缓存 */
const imgCache = new Map();
const imgPending = new Map();
let imgQueue = [], imgRunning = 0;
const IMG_CONCURRENCY = 5;

async function decryptImg(url) {
  if (imgCache.has(url)) return imgCache.get(url);
  if (imgPending.has(url)) return imgPending.get(url);
  const p = (async () => {
    try {
      const r = await fetch(url);
      if (!r.ok) return null;
      const buf = new Uint8Array(await r.arrayBuffer());
      if (buf.length < 32) return null;
      const iv = buf.slice(0, 16);
      let body = buf.slice(16);
      body = body.slice(0, Math.floor(body.length / 16) * 16);
      const s = await aesDec(KEY_IMG, iv, body);
      let end = s.length;
      const pad = s[end - 1];
      if (pad > 0 && pad <= 16 && pad <= end) end -= pad;
      const plain = s.slice(0, end);
      if (plain[0] !== 0xFF || plain[1] !== 0xD8) return null;
      const objUrl = URL.createObjectURL(new Blob([plain], { type: 'image/jpeg' }));
      imgCache.set(url, objUrl);
      if (imgCache.size > 500) {
        const k = imgCache.keys().next().value;
        URL.revokeObjectURL(imgCache.get(k));
        imgCache.delete(k);
      }
      return objUrl;
    } catch (e) { return null; }
    finally { imgPending.delete(url); }
  })();
  imgPending.set(url, p);
  return p;
}

const imgObserver = new IntersectionObserver(es => {
  es.forEach(en => {
    if (en.isIntersecting) { imgObserver.unobserve(en.target); loadImgInto(en.target); }
  });
}, { rootMargin: '600px' });

function loadImgInto(el) {
  const url = el.dataset.src;
  if (!url || el.classList.contains('loaded') || el.dataset.loading === '1') return;
  el.dataset.loading = '1';
  imgQueue.push({ el, url });
  pumpImg();
}
function pumpImg() {
  while (imgRunning < IMG_CONCURRENCY && imgQueue.length) {
    const job = imgQueue.shift();
    imgRunning++;
    decryptImg(job.url).then(u => {
      if (u && job.el.isConnected) {
        job.el.style.backgroundImage = 'url("' + u + '")';
        job.el.classList.add('loaded');
      }
      imgRunning--;
      pumpImg();
    });
  }
}
function eagerLoad(n) {
  const els = document.querySelectorAll('.thumb[data-src]');
  for (let i = 0; i < Math.min(n, els.length); i++) loadImgInto(els[i]);
}

/* ================= 接口 ================= */
async function api(path, data) {
  const r = await fetch(API + '/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
    body: new URLSearchParams(data || {})
  });
  const j = await r.json();
  let c = j.content;
  if (c && typeof c === 'object' && c.encrypt === 1) {
    try { c = await decResp(c.encryptData); } catch (e) { c = null; }
  }
  return { error: j.error, message: j.message, content: c };
}

/* ================= 工具 ================= */
const fmt = s => {
  s = +s || 0;
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), ss = s % 60;
  return h ? (h + ':' + String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0'))
           : (m + ':' + String(ss).padStart(2, '0'));
};
const esc = s => String(s || '').replace(/[<>&"]/g, m => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[m]));
const IMG_HOST = 'https://tp.fdhxwp.com/contents/';
const imgUrl = v => (v && v.g) ? IMG_HOST + v.g : '';

async function chunk(n) {
  if (chunkCache[n]) return chunkCache[n];
  const r = await fetch('data/' + n + '.json');
  if (!r.ok) return [];
  const d = await r.json();
  chunkCache[n] = d;
  return d;
}
async function getByIdx(i) {
  const ci = Math.floor(i / IDX.chunk_size);
  const rows = await chunk(ci);
  return rows[i % IDX.chunk_size] || null;
}

/* ================= 历史记录 ================= */
const HIS_KEY = 'ys_history';
function getHistory() {
  try { return JSON.parse(localStorage.getItem(HIS_KEY) || '[]'); } catch (e) { return []; }
}
function saveHistory(v) {
  if (!v) return;
  let h = getHistory().filter(x => x.i !== v.i);
  h.unshift({ i: v.i, t: v.t, d: v.d, g: v.g, ts: Date.now() });
  h = h.slice(0, 200);
  try { localStorage.setItem(HIS_KEY, JSON.stringify(h)); } catch (e) {}
}
function clearHistory() {
  localStorage.removeItem(HIS_KEY);
  if (mode === 'history') renderHistory();
}
function relTime(ts) {
  const d = Date.now() - ts;
  const m = Math.floor(d / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return m + ' 分钟前';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' 小时前';
  const dd = Math.floor(h / 24);
  if (dd < 30) return dd + ' 天前';
  return new Date(ts).toLocaleDateString('zh-CN');
}
async function renderHistory() {
  const h = getHistory();
  document.getElementById('pager').innerHTML = '';
  const list = document.getElementById('list');
  if (!h.length) {
    list.innerHTML = '<div class="empty">还没有观看记录<br><span style="font-size:12px;color:#374151">播放过的视频会出现在这里</span></div>';
    return;
  }
  pool = h; poolBase = 'obj';
  const start = (page - 1) * PAGE_SIZE;
  renderCards(h.slice(start, start + PAGE_SIZE), start, true);
  document.getElementById('pager').insertAdjacentHTML('beforeend',
    '<div class="pmeta">共 ' + h.length + ' 条记录</div>'
    + '<button class="catclear" id="hisClear" style="margin-top:10px">清空记录</button>');
  const b = document.getElementById('hisClear');
  if (b) b.onclick = clearHistory;
}


/* ================= 复制链接 ================= */
function shareUrl(vid) {
  return location.origin + location.pathname + '#play=' + vid;
}

async function copyText(txt) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(txt);
      return true;
    }
  } catch (e) {}
  /* 降级方案 */
  try {
    const ta = document.createElement('textarea');
    ta.value = txt;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) { return false; }
}

function toast(msg) {
  const t = document.createElement('div');
  t.textContent = msg;
  t.style.cssText = 'position:fixed;left:50%;bottom:14%;transform:translateX(-50%);'
    + 'background:rgba(0,0,0,.88);color:#fff;padding:11px 20px;border-radius:9px;'
    + 'font-size:13.5px;z-index:2147483647;pointer-events:none;'
    + 'box-shadow:0 4px 20px rgba(0,0,0,.5)';
  document.body.appendChild(t);
  setTimeout(() => {
    t.style.transition = 'opacity .3s';
    t.style.opacity = '0';
    setTimeout(() => t.remove(), 350);
  }, 1600);
}

async function shareVideo(vid, title) {
  const url = shareUrl(vid);
  /* 手机优先调系统分享 */
  if (navigator.share) {
    try {
      await navigator.share({ title: title || ('视频 #' + vid), url: url });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const ok = await copyText(url);
  toast(ok ? '链接已复制' : '复制失败，请手动复制');
}

/* 卡片右键/长按 = 复制链接 */
function bindShare(card, v) {
  let timer = null;
  card.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    shareVideo(v.i, v.t);
  });
  card.addEventListener('touchstart', () => {
    timer = setTimeout(() => shareVideo(v.i, v.t), 620);
  }, { passive: true });
  card.addEventListener('touchend', () => { if (timer) clearTimeout(timer); });
  card.addEventListener('touchmove', () => { if (timer) clearTimeout(timer); });
}

/* ================= 卡片渲染 ================= */
function renderCards(rows, baseIndex, showTime, showDate) {
  const list = document.getElementById('list');
  const frag = document.createDocumentFragment();
  rows.forEach((v, k) => {
    if (!v) return;
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML =
      '<div class="thumb" data-src="' + esc(imgUrl(v)) + '">'
      + '<span class="dur-badge">' + fmt(v.d) + '</span>'
      + (v.h ? '<span class="hd-badge">HD</span>' : '')
      + '</div>'
      + '<div class="cbody"><div class="cttl">' + esc(v.t) + '</div>'
      + '<div class="cmeta">'
      + '<button class="sh" data-i="' + v.i + '">复制链接</button>'
      + (showTime && v.ts ? '<span class="tm">' + relTime(v.ts) + '</span>'
         : showDate && v.p ? '<span class="tm">' + v.p + '</span>' : ('#' + (baseIndex + k + 1)))
      + '</div></div>';
    card.onclick = (ev) => {
      if (ev.target.closest('.sh')) { ev.stopPropagation(); shareVideo(v.i, v.t); return; }
      playWithSeq(v.i, v.t, currentSequence(), baseIndex + k);
    };
    bindShare(card, v);
    /* 桌面悬停 400ms 预取播放地址 */
    if (window.matchMedia && window.matchMedia('(hover: hover)').matches) {
      let hovTimer = null;
      card.addEventListener('mouseenter', () => {
        hovTimer = setTimeout(() => { prefetchAddr(v.i); }, 250);
      });
      card.addEventListener('mouseleave', () => { if (hovTimer) clearTimeout(hovTimer); });
    }
    const th = card.querySelector('.thumb');
    if (th && th.dataset.src) imgObserver.observe(th);
    frag.appendChild(card);
  });
  list.innerHTML = '';
  list.appendChild(frag);
  renderPager();
  setTimeout(() => eagerLoad(24), 20);
}



/* ================= 演员合集 ================= */
let starsData = null;

async function loadStars() {
  if (starsData !== null) return starsData;
  try {
    const r = await fetch('data/stars.json', { cache: 'force-cache' });
    if (!r.ok) { starsData = false; return false; }
    starsData = await r.json();
    return starsData;
  } catch (e) { starsData = false; return false; }
}

async function renderStars() {
  mode = 'stars';
  curCat = null; pool = null; page = 1;
  document.getElementById('chips').innerHTML = '';
  document.getElementById('pager').innerHTML = '';
  const list = document.getElementById('list');
  const catbar = document.getElementById('catbar');

  list.innerHTML = '<div class="load">加载演员列表…</div>';
  const d = await loadStars();
  if (!d) {
    list.innerHTML = '<div class="empty">演员数据未生成</div>';
    return;
  }

  const arr = Object.values(d).sort((a, b) => b.count - a.count);

  /* 顶部: 按数量筛选 */
  catbar.innerHTML =
    '<span class="catnow">' + arr.length + ' 位演员 · ' +
    arr.reduce((s, x) => s + x.count, 0) + ' 部作品</span>';

  /* 卡片墙 */
  list.innerHTML = '';
  const grid = document.createElement('div');
  grid.className = 'star-grid';

  arr.forEach(st => {
    const card = document.createElement('div');
    card.className = 'star-card';
    const first = st.ids && st.ids.length ? st.items[0] : null;
    const img = first && first.g ? IMG_HOST + first.g : '';
    card.innerHTML =
      '<div class="star-thumb" data-src="' + esc(img) + '">'
      + '<span class="star-badge">' + st.count + '</span>'
      + '</div>'
      + '<div class="star-name">' + esc(st.name) + '</div>';
    card.onclick = () => openStar(st.name);
    const th = card.querySelector('.star-thumb');
    if (th && th.dataset.src) imgObserver.observe(th);
    grid.appendChild(card);
  });

  list.appendChild(grid);
  setTimeout(() => eagerLoad(20), 30);
  if (!suppressHash && history.replaceState) history.replaceState(null, '', '#stars');
}

async function openStar(name) {
  mode = 'star';
  const d = await loadStars();
  if (!d || !d[name]) { toast('未找到该演员'); return; }
  const st = d[name];
  curCat = null;
  pool = st.items; poolBase = 'obj'; page = 1;
  document.getElementById('chips').innerHTML = '';
  document.getElementById('catbar').innerHTML =
    '<span class="catnow">' + esc(name) + ' · ' + st.count + ' 部</span>'
    + '<button class="catclear" id="starBack">返回演员</button>';
  const b = document.getElementById('starBack');
  if (b) b.onclick = () => renderStars();

  renderCards(st.items.slice(0, PAGE_SIZE), 0, false);
  document.getElementById('pager').innerHTML =
    '<div class="pmeta">' + esc(name) + ' · 共 ' + st.count + ' 部</div>';

  if (!suppressHash && history.replaceState) {
    history.replaceState(null, '', '#star=' + encodeURIComponent(name));
  }
}

/* ================= 每日更新 ================= */
let dailyCache = null;

async function renderRecent(dayIdx) {
  mode = 'recent';
  pool = null; poolBase = 'obj';
  document.getElementById('chips').innerHTML = '';
  const list = document.getElementById('list');
  const pager = document.getElementById('pager');

  if (!dailyCache) {
    list.innerHTML = '<div class="load">加载更新列表…</div>';
    try { dailyCache = await (await fetch('data/daily.json')).json(); }
    catch (e) { list.innerHTML = '<div class="empty">更新数据缺失</div>'; return; }
  }

  const days = dailyCache;
  const g = days[dayIdx];
  if (!g) { list.innerHTML = '<div class="empty">没有数据</div>'; return; }

  /* 日期导航条(显示 14 天, 超过用横滑) */
  const start = Math.max(0, dayIdx - 3);
  const win = days.slice(start, start + 14);
  document.getElementById('catbar').innerHTML =
    '<div class="daynav">'
    + '<button class="dnav" id="dPrev"' + (dayIdx >= days.length - 1 ? ' disabled' : '') + '>‹ 更早</button>'
    + '<div class="dayscroll">'
    + win.map((x, i) => {
        const real = start + i;
        return '<button class="daybtn' + (real === dayIdx ? ' on' : '') + '" data-d="' + real + '">'
          + x.date.slice(5) + '<i>' + x.count + '</i></button>';
      }).join('')
    + '</div>'
    + '<button class="dnav" id="dNext"' + (dayIdx <= 0 ? ' disabled' : '') + '>更新 ›</button>'
    + '</div>';

  document.getElementById('catbar').querySelectorAll('.daybtn').forEach(b => {
    b.onclick = () => renderRecent(+b.dataset.d);
  });
  const pv = document.getElementById('dPrev');
  const nx = document.getElementById('dNext');
  if (pv) pv.onclick = () => { if (dayIdx < days.length - 1) renderRecent(dayIdx + 1); };
  if (nx) nx.onclick = () => { if (dayIdx > 0) renderRecent(dayIdx - 1); };

  /* 当天列表 */
  if (!g.items || !g.items.length) {
    list.innerHTML = '<div class="empty">' + g.date + ' · 共 ' + g.count + ' 部'
      + '<br><span style="font-size:12px;color:#374151">该日明细已归档，可用搜索查找</span></div>';
    pager.innerHTML = '<div class="pmeta">' + g.date + ' · ' + g.count + ' 部</div>';
  } else {
    const rows = g.items.map(x => ({ i: x.i, t: x.t, d: x.d, h: x.h, g: x.g, p: g.date }));
    pool = rows; poolBase = 'obj'; page = 1;
    renderCards(rows, 0, false, true);
    pager.innerHTML = '<div class="pmeta">' + g.date + ' · 共 ' + g.count + ' 部'
      + (g.count > rows.length ? '（显示前 ' + rows.length + ' 部）' : '') + '</div>';
  }

  if (!suppressHash && history.replaceState) {
    history.replaceState(null, '', '#recent=' + dayIdx);
  }
}

/* ================= 分页 ================= */
function renderPager() {
  const el = document.getElementById('pager');
  const total = pool ? pool.length : IDX.total;
  const maxPage = Math.ceil(total / PAGE_SIZE) || 1;
  const cur = page;
  let btns = '';
  const push = p => { btns += '<button class="pg' + (p === cur ? ' on' : '') + '" data-p="' + p + '">' + p + '</button>'; };
  if (maxPage <= 9) { for (let p = 1; p <= maxPage; p++) push(p); }
  else {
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
    + '<div class="pmeta">第 ' + cur + ' / ' + maxPage.toLocaleString() + ' 页 · 共 '
    + total.toLocaleString() + ' 部</div>';
  el.querySelectorAll('.pg[data-p]').forEach(b => { b.onclick = () => gotoPage(+b.dataset.p); });
  const pv = document.getElementById('pPrev'), nx = document.getElementById('pNext');
  if (pv) pv.onclick = () => { if (cur > 1) gotoPage(cur - 1); };
  if (nx) nx.onclick = () => { if (cur < maxPage) gotoPage(cur + 1); };
}

async function gotoPage(p) {
  page = p;
  if (!suppressHash && history.replaceState) {
    let h = '#page=' + p;
    if (curCat) h = '#cat=' + curCat + '&page=' + p;
    if (mode === 'history') h = '#history&page=' + p;
    if (mode === 'random') h = '#random';
    history.replaceState(null, '', h);
  }
  if (p > 1) window.scrollTo({ top: 0, behavior: 'smooth' });
  const list = document.getElementById('list');
  list.innerHTML = '<div class="load">加载中…</div>';

  if (mode === 'history') { await renderHistory(); return; }

  const start = (p - 1) * PAGE_SIZE;
  if (pool && poolBase === 'obj') {
    renderCards(pool.slice(start, start + PAGE_SIZE), start, mode === 'history');
    return;
  }
  const rows = [];
  if (pool) {
    for (let i = start; i < Math.min(start + PAGE_SIZE, pool.length); i++) {
      const v = await getByIdx(pool[i]);
      if (v) rows.push(v);
    }
  } else {
    const ci = Math.floor(start / IDX.chunk_size);
    const off = start % IDX.chunk_size;
    const ch = await chunk(ci);
    let sl = ch.slice(off, off + PAGE_SIZE);
    if (sl.length < PAGE_SIZE) {
      const more = await chunk(ci + 1);
      sl = sl.concat(more.slice(0, PAGE_SIZE - sl.length));
    }
    rows.push(...sl);
  }
  renderCards(rows, start, false);
}

/* ================= 分类 ================= */
async function openCat(key) {
  curCat = key;
  mode = 'cat';
  const c = TAX && TAX[key];
  if (!c) { document.getElementById('list').innerHTML = '<div class="empty">分类数据缺失</div>'; return; }
  pool = c.idx; poolBase = 'idx'; page = 1;
  document.getElementById('chips').innerHTML = '';
  document.getElementById('catbar').innerHTML =
    '<span class="catnow">' + esc(c.name) + ' · ' + c.idx.length.toLocaleString() + ' 部</span>'
    + '<button class="catclear" id="catClear">全部</button>';
  document.getElementById('catClear').onclick = () => {
    curCat = null; pool = null; poolBase = 'idx'; mode = 'latest';
    document.getElementById('catbar').innerHTML = '';
    renderCatChips(); gotoPage(1);
  };
  await gotoPage(1);
}

function renderCatChips() {
  if (!TAX) return;
  const order = ['ai', 'anime', 'cg3d', 'cn', 'jp', 'west', 'selfie', 'gossip', 'amateur', 'pro', 'hd', 'long', 'short'];
  const el = document.getElementById('catbar');
  el.innerHTML = order.filter(k => TAX[k] && TAX[k].idx.length)
    .map(k => '<button class="catbtn' + (k === 'ai' ? ' ai' : '') + '" data-c="' + k + '">'
      + esc(TAX[k].name) + '<i>' + TAX[k].idx.length.toLocaleString() + '</i></button>').join('');
  el.querySelectorAll('.catbtn').forEach(b => { b.onclick = () => openCat(b.dataset.c); });
}


/* ================= 搜索缓存 ================= */
let searchIndex = null;    // {hash: {kw, total}}
let searchAll = null;      // {hash: {kw, total, items:[[i,t,d,h,g]]}}
let searchPending = null;

async function loadSearchIndex() {
  if (searchIndex !== null) return searchIndex;
  try {
    const r = await fetch('data/search_index.json', { cache: 'force-cache' });
    if (!r.ok) { searchIndex = false; return false; }
    searchIndex = await r.json();
    return searchIndex;
  } catch (e) { searchIndex = false; return false; }
}

async function loadSearchAll() {
  if (searchAll !== null) return searchAll;
  if (!searchPending) {
    searchPending = (async () => {
      try {
        const r = await fetch('data/search_all.json', { cache: 'force-cache' });
        if (!r.ok) return false;
        return await r.json();
      } catch (e) { return false; }
    })();
  }
  searchAll = await searchPending;
  return searchAll;
}

/* 按关键词查缓存 */
async function cachedSearch(kw) {
  const idx = await loadSearchIndex();
  if (!idx) return null;
  let hash = null;
  for (const h in idx) {
    if (idx[h] && idx[h].kw === kw) { hash = h; break; }
  }
  if (!hash) return null;

  const all = await loadSearchAll();
  if (!all || !all[hash]) return null;
  const v = all[hash];
  const items = (v.items || []).map(x => ({
    i: x[0], t: x[1], d: x[2], h: x[3], g: x[4]
  }));
  return { total: v.total, data: items, from: 'cache' };
}

/* 本地索引搜索(171,118 条标题) */
async function localSearch(kw) {
  const key = kw.toLowerCase();
  const hits = [];
  for (let ci = 0; ci < IDX.chunks; ci++) {
    const rows = await chunk(ci);
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].t.toLowerCase().indexOf(key) >= 0) hits.push(rows[i]);
      if (hits.length >= 800) return hits;
    }
  }
  return hits;
}

/* ================= 搜索 ================= */
async function doSearch(kw) {
  mode = 'search';
  curCat = null;
  document.getElementById('catbar').innerHTML = '';
  document.getElementById('pager').innerHTML = '';
  const list = document.getElementById('list');

  if (/^\d{4,}$/.test(kw)) { play(+kw, '视频 #' + kw); return; }

  list.innerHTML = '<div class="load">搜索中…</div>';
  const t0 = performance.now();

  /* 1. 本地索引(最快, 171,118 条全在本地) */
  const hits = await localSearch(kw);
  if (hits.length) {
    const ms = Math.round(performance.now() - t0);
    pool = hits; poolBase = 'obj'; page = 1;
    renderCards(hits.slice(0, PAGE_SIZE), 0, false);
    document.getElementById('pager').insertAdjacentHTML('beforeend',
      '<div class="pmeta">「' + esc(kw) + '」本地命中 ' + hits.length + ' 部 · ' + ms + 'ms</div>');
    return;
  }

  /* 2. 搜索缓存(预抓的 500+ 关键词) */
  const cached = await cachedSearch(kw);
  if (cached && cached.data && cached.data.length) {
    const ms = Math.round(performance.now() - t0);
    pool = cached.data; poolBase = 'obj'; page = 1;
    renderCards(cached.data.slice(0, PAGE_SIZE), 0, false);
    document.getElementById('pager').insertAdjacentHTML('beforeend',
      '<div class="pmeta">「' + esc(kw) + '」缓存命中 ' + cached.data.length
      + ' 部 / 共 ' + (cached.total || cached.data.length) + ' 部 · ' + ms + 'ms</div>');
    return;
  }

  /* 3. 线上搜索(最后兜底) */
  const r = await api('videos/search', { keyword: kw, page: 1, size: 100 });
  const rows = ((r.content || {}).data || []).map(x => ({
    i: x.video_id, t: x.title, d: x.duration, h: x.is_hd,
    g: (x.video_img || '').replace(/^https?:\/\/[^/]+\/contents\//, '')
  }));
  if (rows.length) {
    pool = rows; poolBase = 'obj'; page = 1;
    renderCards(rows.slice(0, PAGE_SIZE), 0, false);
    document.getElementById('pager').insertAdjacentHTML('beforeend',
      '<div class="pmeta">「' + esc(kw) + '」在线命中 ' + rows.length + ' 部</div>');
  } else {
    list.innerHTML = '<div class="empty">没有找到「' + esc(kw) + '」</div>';
  }
}


/* ================= 上一部 / 下一部 ================= */
let playSeq = [];        // 当前播放序列(卡片对象数组)
let playPos = -1;        // 当前在序列中的位置

/* 从当前列表取出播放序列 */
function currentSequence() {
  try {
    /* 1) 对象池(搜索结果 / 分类 / 每日更新 / 历史)
     * 这些模式下列表已整段展开, 直接用 */
    if (pool && poolBase === 'obj' && pool.length) return pool.slice();

    /* 2) 索引池(分类点入) */
    if (pool && poolBase === 'idx' && pool.length) {
      const st = Math.max(0, (page - 1) * PAGE_SIZE);
      const ed = Math.min(pool.length, page * PAGE_SIZE + PAGE_SIZE);
      const out = [];
      for (let i = st; i < ed; i++) {
        const gi = pool[i];
        const ci = Math.floor(gi / IDX.chunk_size);
        const ch = chunkCache[ci];
        if (ch) {
          const item = ch[gi % IDX.chunk_size];
          if (item) out.push(item);
        }
      }
      if (out.length) return out;
    }

    /* 3) 最新页: 直接从分片展开当前页 ± 1 页 */
    if (IDX && IDX.chunk_size) {
      const st = Math.max(0, (page - 1) * PAGE_SIZE - PAGE_SIZE);
      const ed = Math.min(IDX.total, page * PAGE_SIZE + PAGE_SIZE);
      const out = [];
      for (let gi = st; gi < ed; gi++) {
        const ci = Math.floor(gi / IDX.chunk_size);
        const ch = chunkCache[ci];
        if (ch) {
          const item = ch[gi % IDX.chunk_size];
          if (item) out.push(item);
        }
      }
      if (out.length) return out;
    }
  } catch (e) { console.warn('seq', e); }
  return [];
}

function playWithSeq(id, title, seq, pos) {
  playSeq = (seq && seq.length) ? seq : [];
  if (!playSeq.length) playSeq = [{ i: id, t: title || ('#' + id) }];
  let p = playSeq.findIndex(x => String(x.i) === String(id));
  if (p < 0 && pos !== undefined && pos >= 0 && pos < playSeq.length) p = pos;
  playPos = p < 0 ? 0 : p;
  play(id, title);
}

async function gotoRelative(delta) {
  if (!playSeq.length) {
    const q = currentSequence();
    if (q.length) {
      const idx = q.findIndex(x => String(x.i) === String(curVid));
      if (idx >= 0) { playSeq = q; playPos = idx; }
    }
  }
  if (!playSeq.length) { toast('当前列表无更多内容'); return; }
  let np = playPos + delta;
  if (np < 0) { toast('已经是第一个了'); return; }
  if (np >= playSeq.length) { toast('已经是最后一个了'); return; }
  const v = playSeq[np];
  if (!v) return;
  playPos = np;
  hideNextCard();
  try {
    const vd = document.getElementById('v');
    vd.pause();
    vd.removeAttribute('src');
    vd.load();
    vd.currentTime = 0;
  } catch (e) {}
  window.__seekToStart = true;
  await play(v.i, v.t);
  toast(delta > 0 ? '下一部' : '上一部');
}

/* ---------- 滑动手势 ---------- */
function bindSwipe() {
  const player = document.getElementById('player');
  if (!player || player.dataset.swipeBound === '1') return;
  player.dataset.swipeBound = '1';

  let sy = 0, sx = 0, st = 0, tracking = false;

  const isUI2 = (el) => !!(el && el.closest &&
    el.closest('button, select, input, .pbar, .pbtns, #nextCard, .set-body, .sh'));

  const start = (e) => {
    if (isUI2(e.target)) { tracking = false; return; }
    const t = e.touches ? e.touches[0] : e;
    sy = t.clientY; sx = t.clientX; st = Date.now();
    tracking = true;
  };

  const end = (e) => {
    if (!tracking) return;
    tracking = false;
    if (isUI2(e.target)) return;
    const t = e.changedTouches ? e.changedTouches[0] : e;
    const dy = t.clientY - sy;
    const dx = t.clientX - sx;
    const dt = Date.now() - st;
    /* 只处理快速、明显的纵向滑动 */
    if (dt > 800) return;
    if (Math.abs(dy) < 70) return;
    if (Math.abs(dy) < Math.abs(dx) * 1.6) return;
    /* 避免在视频控件区误触 */
    const tag = (e.target && e.target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'SELECT') return;

    if (dy < 0) gotoRelative(1);    // 上滑 = 下一部
    else gotoRelative(-1);          // 下滑 = 上一部
  };

  player.addEventListener('touchstart', start, { passive: true });
  player.addEventListener('touchend', end, { passive: true });

  /* 桌面端: 鼠标滚轮 + 方向键 */
  player.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) < 60) return;
    e.preventDefault();
    gotoRelative(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });
}


/* ================= 连播 ================= */
const AUTONEXT_KEY = 'ys_autonext';
let autoNextOn = (function () {
  try {
    const v = getSet().autoNext;
    return v === undefined ? true : !!v;
  } catch (e) { return true; }
})();
let nextTimer = null;

function setAutoNext(on) {
  autoNextOn = on;
  localStorage.setItem(AUTONEXT_KEY, on ? '1' : '0');
  try { saveSet({ autoNext: on }); } catch (e) {}
  const b = document.getElementById('btnAuto');
  if (b) {
    b.textContent = on ? '连播' : '单集';
    b.classList.toggle('on', on);
  }
}

/* 倒计时卡片 */
function showNextCard(seconds) {
  hideNextCard();
  const v = playSeq[playPos + 1];
  if (!v) return;
  let left = seconds;

  const el = document.createElement('div');
  el.id = 'nextCard';
  el.innerHTML =
    '<div class="nc-body">'
    + '<div class="nc-label">即将播放下一部</div>'
    + '<div class="nc-title">' + esc(v.t || '') + '</div>'
    + '<div class="nc-row">'
    + '<span class="nc-count" id="ncCount">' + left + '</span>'
    + '<button class="nc-btn go" id="ncGo">立即播放</button>'
    + '<button class="nc-btn" id="ncCancel">取消</button>'
    + '</div></div>';
  document.getElementById('player').appendChild(el);

  const tick = setInterval(() => {
    left--;
    const c = document.getElementById('ncCount');
    if (c) c.textContent = left;
    if (left <= 0) {
      clearInterval(tick);
      hideNextCard();
      gotoRelative(1);
    }
  }, 1000);

  el.querySelector('#ncGo').onclick = () => {
    clearInterval(tick); hideNextCard(); gotoRelative(1);
  };
  el.querySelector('#ncCancel').onclick = () => {
    clearInterval(tick); hideNextCard(); toast('已取消连播');
  };
  nextTimer = tick;
}

function hideNextCard() {
  if (nextTimer) { clearInterval(nextTimer); nextTimer = null; }
  const el = document.getElementById('nextCard');
  if (el) el.remove();
}

function initAutoNext() {
  setAutoNext(autoNextOn);
  const b = document.getElementById('btnAuto');
  if (b) b.onclick = () => {
    setAutoNext(!autoNextOn);
    toast(autoNextOn ? '连播已开启' : '连播已关闭');
    if (!autoNextOn) hideNextCard();
  };

  /* 监听播放结束 */
  const v = document.getElementById('v');
  if (v && v.dataset.aeBound !== '1') {
    v.dataset.aeBound = '1';
    v.addEventListener('ended', () => {
      if (!autoNextOn) return;
      if (playSeq.length && playPos >= playSeq.length - 1) {
        toast('已经是最后一个了');
        return;
      }
      showNextCard(5);
    });
    /* 手动拖动/暂停时取消倒计时 */
    v.addEventListener('play', () => {});
    v.addEventListener('seeking', () => hideNextCard());
  }
}



/* ---------- 设置读取 ---------- */
function curHoldSpeed() {
  try { return Number(getSet().holdSpeed) || 2; } catch (e) { return 2; }
}
function curSeekSec() {
  try { return Number(getSet().seekSec) || 15; } catch (e) { return 15; }
}
function curQuality() {
  try { return getSet().defaultQuality; } catch (e) { return -2; }
}

function showSpeedBadge(sp) {
  let el = document.getElementById('speedBadge');
  if (!el) {
    el = document.createElement('div');
    el.id = 'speedBadge';
    document.getElementById('player').appendChild(el);
  }
  el.textContent = sp + '× 倍速播放中';
  el.classList.add('on');
}
function hideSpeedBadge() {
  const el = document.getElementById('speedBadge');
  if (el) el.classList.remove('on');
}

/* ================= 长按 (±15s) ================= */
function initHoldSeek() {
  const player = document.getElementById('player');
  const v = document.getElementById('v');
  if (!player || !v || player.dataset.holdBound === '1') return;
  player.dataset.holdBound = '1';

  const SEC = curSeekSec();   // 每次跳转秒数(来自设置)
  const HOLD_MS = 320;     // 长按判定时间
  let timer = null, holding = false, sx = 0, sy = 0, zone = null, wasPlaying = false;
  let suppressClickUntil = 0;
  let speedBefore = 1;

  /* 判定点击区域: 左 40% 快退, 右 40% 快进, 中间不动 */
  const zoneOf = (clientX) => {
    const r = v.getBoundingClientRect();
    const rel = (clientX - r.left) / r.width;
    if (rel < 0.4) return -1;
    if (rel > 0.6) return 1;
    return 0;
  };

  const begin = (e) => {
    const t = e.touches ? e.touches[0] : e;
    sx = t.clientX; sy = t.clientY;
    const z = zoneOf(t.clientX);
    if (!z) return;
    zone = z;
    timer = setTimeout(() => {
      holding = true;
      wasPlaying = !v.paused;
      v.controls = false;
      startSpeed();            /* 长按 = 倍速播放 */
    }, HOLD_MS);
  };

  const doSeek = (dir, sec) => {
    try {
      let nt = v.currentTime + dir * sec;
      if (nt < 0) nt = 0;
      if (v.duration && nt > v.duration - 0.5) nt = v.duration - 0.5;
      v.currentTime = nt;
      showSeekTip(dir * sec, nt);
    } catch (e) {}
  };

  /* 长按 = 倍速播放(不跳转) */
  const startSpeed = () => {
    speedBefore = v.playbackRate || 1;
    try { v.playbackRate = curHoldSpeed(); } catch (e) {}
    v.play().catch(function () {});
    showSpeedBadge(curHoldSpeed());
  };

  const stopSpeed = () => {
    try { v.playbackRate = speedBefore || 1; } catch (e) {}
    hideSpeedBadge();
  };

  const end = (e) => {
    if (timer) { clearTimeout(timer); clearInterval(timer); timer = null; }
    const wasHolding = holding;
    holding = false;
    zone = null;
    if (wasHolding) {
      stopSpeed();             /* 恢复原速 */
      try { e.preventDefault(); e.stopPropagation(); } catch (err) {}
      /* 原生控件可能在松开时暂停, 强制恢复播放 */
      setTimeout(() => {
        if (v.paused) v.play().catch(function () {});
        v.controls = true;
      }, 60);
      /* 吞掉紧随其后的 click 事件 */
      suppressClickUntil = Date.now() + 400;
    }
    hideSeekTip();
  };

  /* 双击跳转 (桌面 + 手机都支持) */
  let lastTap = 0, lastZone = 0;
  const tapHandler = (e) => {
    const t = e.changedTouches ? e.changedTouches[0] : e;
    /* 静音中: 单击任意位置恢复声音 */
    if (v.muted) {
      v.muted = false;
      toast('声音已开启');
      return;
    }
    const z = zoneOf(t.clientX);
    if (!z) return;
    const now = Date.now();
    if (now - lastTap < 320 && z === lastZone) {
      doSeek(z, SEC);
      lastTap = 0;
    } else {
      lastTap = now; lastZone = z;
    }
  };

  /* 触屏: 不 passive, 长按生效后可阻止默认控件 */
  /* 判断是否点在 UI 控件上 */
  const isUI = (el) => !!(el && el.closest &&
    el.closest('button, select, input, .pbar, .pbtns, #nextCard, .set-body, #seekTip, .sh'));

  player.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    /* 点在顶栏按钮上: 完全不干预 */
    if (isUI(e.target)) return;
    if (zoneOf(t.clientX)) {
      e.preventDefault();          // 阻止原生控件弹出
    }
    begin(e);
  }, { passive: false });
  player.addEventListener('touchend', (e) => {
    if (isUI(e.target)) return;
    end(e);
  }, { passive: false });
  player.addEventListener('touchcancel', end, { passive: false });
  player.addEventListener('touchend', (e) => {
    if (isUI(e.target)) return;
    tapHandler(e);
  }, { passive: true });
  player.addEventListener('touchmove', (e) => {
    /* 长按中手指轻微移动不打断 */
    if (holding) e.preventDefault();
  }, { passive: false });

  /* 桌面: 鼠标长按 */
  player.addEventListener('mousedown', (e) => {
    if (isUI(e.target)) return;
    begin(e);
  });
  player.addEventListener('mouseup', end);
  player.addEventListener('mouseleave', end);

  /* 吞掉长按后产生的 click(防原生控件暂停) */
  player.addEventListener('click', function (e) {
    if (isUI(e.target)) return;              /* 按钮永远放行 */
    if (v.muted) { v.muted = false; toast('声音已开启'); return; }
    if (Date.now() < suppressClickUntil) {
      e.stopPropagation();
      e.preventDefault();
    }
  }, true);

  /* 键盘: ← → = ±15s */
  document.addEventListener('keydown', (e) => {
    const on = document.getElementById('player').classList.contains('on');
    if (!on) return;
    const tag = (e.target && e.target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const k = e.key.toLowerCase();
    /* A/D 或 ← → : 快退/快进 */
    if (k === 'd' || k === 'arrowright') { e.preventDefault(); doSeek(1, SEC); }
    else if (k === 'a' || k === 'arrowleft') { e.preventDefault(); doSeek(-1, SEC); }
    /* W/S : 上一部/下一部 */
    else if (k === 's' || k === 'arrowdown') { e.preventDefault(); gotoRelative(1); }
    else if (k === 'w' || k === 'arrowup') { e.preventDefault(); gotoRelative(-1); }
    /* 空格: 暂停/播放 */
    else if (k === ' ' || k === 'spacebar') {
      e.preventDefault();
      if (v.muted) { v.muted = false; toast('声音已开启'); return; }
      if (v.paused) v.play().catch(function () {}); else v.pause();
    }
  });
}

/* 屏幕中央提示 */
let seekTipTimer = null;
function showSeekTip(delta, nt) {
  let el = document.getElementById('seekTip');
  if (!el) {
    el = document.createElement('div');
    el.id = 'seekTip';
    document.getElementById('player').appendChild(el);
  }
  const sign = delta > 0 ? '+' : '';
  el.innerHTML = '<div class="st-icon">' + (delta > 0 ? '»' : '«') + '</div>'
    + '<div class="st-txt">' + sign + delta + 's</div>'
    + '<div class="st-time">' + fmt(Math.round(nt)) + '</div>';
  el.classList.add('on');
  if (seekTipTimer) clearTimeout(seekTipTimer);
  seekTipTimer = setTimeout(() => { el.classList.remove('on'); }, 700);
}
function hideSeekTip() {
  if (seekTipTimer) { clearTimeout(seekTipTimer); seekTipTimer = null; }
  const el = document.getElementById('seekTip');
  if (el) el.classList.remove('on');
}


/* ================= 操作说明(平台自适应) ================= */

/* --- 各平台段落 --- */
function helpTouchRows() {
  const S = curSeekSec();
  return `
  <div class="hp-row"><span class="hp-k">左侧长按</span><span class="hp-v">快退（倍速）</span></div>
  <div class="hp-row"><span class="hp-k">右侧长按</span><span class="hp-v">快进（倍速）</span></div>
  <div class="hp-row"><span class="hp-k">左侧双击</span><span class="hp-v">快退 ${S} 秒</span></div>
  <div class="hp-row"><span class="hp-k">右侧双击</span><span class="hp-v">快进 ${S} 秒</span></div>
  <div class="hp-row"><span class="hp-k">上滑</span><span class="hp-v">下一部</span></div>
  <div class="hp-row"><span class="hp-k">下滑</span><span class="hp-v">上一部</span></div>
  <div class="hp-row"><span class="hp-k">中间单击</span><span class="hp-v">暂停 / 播放</span></div>`;
}

function helpKeyRows() {
  const S = curSeekSec();
  return `
  <div class="hp-row"><span class="hp-k"><kbd>A</kbd><kbd>←</kbd></span><span class="hp-v">快退 ${S} 秒</span></div>
  <div class="hp-row"><span class="hp-k"><kbd>D</kbd><kbd>→</kbd></span><span class="hp-v">快进 ${S} 秒</span></div>
  <div class="hp-row"><span class="hp-k"><kbd>W</kbd><kbd>↑</kbd></span><span class="hp-v">上一部</span></div>
  <div class="hp-row"><span class="hp-k"><kbd>S</kbd><kbd>↓</kbd></span><span class="hp-v">下一部</span></div>
  <div class="hp-row"><span class="hp-k"><kbd>空格</kbd></span><span class="hp-v">暂停 / 播放</span></div>
  <div class="hp-row"><span class="hp-k"><kbd>Esc</kbd></span><span class="hp-v">关闭播放器</span></div>`;
}


function helpMouseRows() {
  const S = curSeekSec();
  return `
  <div class="hp-row"><span class="hp-k">左半屏长按</span><span class="hp-v">快退（倍速）</span></div>
  <div class="hp-row"><span class="hp-k">右半屏长按</span><span class="hp-v">快进（倍速）</span></div>
  <div class="hp-row"><span class="hp-k">左半屏双击</span><span class="hp-v">快退 ${S} 秒</span></div>
  <div class="hp-row"><span class="hp-k">右半屏双击</span><span class="hp-v">快进 ${S} 秒</span></div>
  <div class="hp-row"><span class="hp-k">鼠标滚轮</span><span class="hp-v">上 / 下一部</span></div>
  <div class="hp-row"><span class="hp-k">单击视频</span><span class="hp-v">暂停 / 播放</span></div>`;
}

function helpBtnRows() {
  return `
  <div class="hp-row"><span class="hp-k">清晰度</span><span class="hp-v">480p / 720p 切换</span></div>
  <div class="hp-row"><span class="hp-k">连播</span><span class="hp-v">播完自动下一部</span></div>
  <div class="hp-row"><span class="hp-k">‹ › </span><span class="hp-v">上一部 / 下一部</span></div>
  <div class="hp-row"><span class="hp-k">分享</span><span class="hp-v">复制播放链接</span></div>
  <div class="hp-row"><span class="hp-k">⚙</span><span class="hp-v">长按倍速 / 快进秒数</span></div>`;
}

function helpListRows(touch) {
  return touch
    ? `<div class="hp-row"><span class="hp-k">长按卡片</span><span class="hp-v">复制该片链接</span></div>
       <div class="hp-row"><span class="hp-k">点分享按钮</span><span class="hp-v">系统分享面板</span></div>`
    : `<div class="hp-row"><span class="hp-k">右键卡片</span><span class="hp-v">复制该片链接</span></div>
       <div class="hp-row"><span class="hp-k">悬停卡片</span><span class="hp-v">显示复制按钮</span></div>
       <div class="hp-row"><span class="hp-k">滚轮</span><span class="hp-v">播放器内切上/下一部</span></div>`;
}

/* --- 平台检测 --- */
function detectPlatform() {
  const ua = navigator.userAgent || '';
  const maxTP = navigator.maxTouchPoints || 0;
  const touch = ('ontouchstart' in window) || maxTP > 0;
  const hoverable = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  if (/Android/i.test(ua)) return { name: 'Android', touch: true };
  if (/iPhone|iPod/i.test(ua)) return { name: 'iPhone', touch: true };
  if (/iPad/i.test(ua) || (navigator.platform === 'MacIntel' && maxTP > 1))
    return { name: 'iPad', touch: true };
  if (/Windows/i.test(ua)) return { name: 'Windows', touch: touch && !hoverable };
  if (/Macintosh|Mac OS X/i.test(ua)) return { name: 'macOS', touch: touch && !hoverable };
  if (/Linux/i.test(ua)) return { name: 'Linux', touch: touch && !hoverable };
  return { name: touch && !hoverable ? '触屏设备' : '电脑', touch: touch && !hoverable };
}

function openHelp() {
  const old = document.getElementById('helpPanel');
  if (old) { old.remove(); return; }

  const pf = detectPlatform();
  const touch = pf.touch;

  let body = '';
  if (touch) {
    /* 手机/平板: 触屏优先, 不再显示键盘与滚轮 */
    body += '<div class="hp-section"><div class="hp-hd">触屏操作</div>' + helpTouchRows() + '</div>';
    body += '<div class="hp-section"><div class="hp-hd">播放器按钮</div>' + helpBtnRows() + '</div>';
    body += '<div class="hp-section"><div class="hp-hd">列表操作</div>' + helpListRows(true) + '</div>';
  } else {
    /* 桌面: 键盘优先 */
    body += '<div class="hp-section"><div class="hp-hd">键盘操作</div>' + helpKeyRows() + '</div>';
    body += '<div class="hp-section"><div class="hp-hd">鼠标操作</div>' + helpMouseRows() + '</div>';
    body += '<div class="hp-section"><div class="hp-hd">播放器按钮</div>' + helpBtnRows() + '</div>';
    body += '<div class="hp-section"><div class="hp-hd">列表操作</div>' + helpListRows(false) + '</div>';
  }

  const box = document.createElement('div');
  box.id = 'helpPanel';
  box.className = touch ? 'touch-mode' : 'pc-mode';
  box.innerHTML =
    '<div class="help-mask"></div>'
    + '<div class="help-body">'
    + '<div class="help-hd"><span>操作说明<em class="hp-plat">' + pf.name + '</em></span>'
    + '<button id="helpClose" aria-label="关闭">✕</button></div>'
    + '<div class="help-list">' + body + '</div>'
    + '<div class="hp-tip">长按倍速与快进秒数可在 ⚙ 设置中调整</div>'
    + '</div>';
  document.body.appendChild(box);

  box.querySelector('#helpClose').onclick = () => box.remove();
  box.querySelector('.help-mask').onclick = () => box.remove();

  /* 下滑关闭 */
  let sy = 0, dragging = false;
  const hb = box.querySelector('.help-body');
  hb.addEventListener('touchstart', (e) => {
    if (hb.scrollTop > 0) return;
    sy = e.touches[0].clientY; dragging = true;
  }, { passive: true });
  hb.addEventListener('touchmove', (e) => {
    if (!dragging) return;
    const dy = e.touches[0].clientY - sy;
    if (dy > 0) hb.style.transform = 'translateY(' + dy + 'px)';
  }, { passive: true });
  hb.addEventListener('touchend', (e) => {
    if (!dragging) return;
    dragging = false;
    const dy = e.changedTouches[0].clientY - sy;
    hb.style.transform = '';
    if (dy > 110) box.remove();
  }, { passive: true });
}


/* ================= 播放加速 ================= */
const HLS_HOSTS = [
  'https://english.usa-playstation.com',
  'https://static.you-hu.com',
  'https://tp.fdhxwp.com',
  'https://api.yueseglobal.com'
];

/* DNS 预解析 + TCP/TLS 预连接 */
function warmupHosts() {
  if (document.getElementById('ys-warmup')) return;
  const frag = document.createDocumentFragment();
  HLS_HOSTS.forEach(h => {
    const d = document.createElement('link');
    d.rel = 'dns-prefetch';
    d.href = h;
    frag.appendChild(d);
    const p = document.createElement('link');
    p.rel = 'preconnect';
    p.href = h;
    p.crossOrigin = 'anonymous';
    frag.appendChild(p);
  });
  const wrap = document.createElement('div');
  wrap.id = 'ys-warmup';
  wrap.style.display = 'none';
  wrap.appendChild(frag);
  document.head.appendChild(wrap);
}


/* 预取播放地址(不播放, 只缓存) */
const addrCache = new Map();
async function prefetchAddr(vid) {
  if (!vid || addrCache.has(vid)) return;
  addrCache.set(vid, null);
  try {
    const r = await api('videos/switch_line', { video_id: vid, line_idx: 0 });
    const u = r.content && r.content.video_url;
    if (u) {
      addrCache.set(vid, u);
      prefetchPlaylist(u);
    }
  } catch (e) {}
}


/* ---------- 分片级预热 ---------- */
async function prefetchSegments(masterUrl) {
  try {
    const r = await fetch(masterUrl);
    if (!r.ok) return;
    const txt = await r.text();
    const lines = txt.split('\n').map(x => x.trim()).filter(Boolean);
    /* 找最高码率的子列表 */
    let sub = null;
    for (let i = lines.length - 1; i >= 0; i--) {
      if (lines[i].endsWith('.m3u8')) { sub = lines[i]; break; }
    }
    if (!sub) return;
    const base = masterUrl.slice(0, masterUrl.lastIndexOf('/') + 1);
    const subUrl = sub.startsWith('http') ? sub : base + sub;

    const r2 = await fetch(subUrl);
    if (!r2.ok) return;
    const t2 = await r2.text();
    const l2 = t2.split('\n').map(x => x.trim()).filter(Boolean);

    /* 提取 key 与前 3 个分片 */
    const base2 = subUrl.slice(0, subUrl.lastIndexOf('/') + 1);
    const targets = [];
    l2.forEach(line => {
      const m = line.match(/URI="([^"]+)"/);
      if (m) {
        const k = m[1];
        targets.push(k.startsWith('http') ? k : base2 + k);
      }
      if (!line.startsWith('#') && (line.endsWith('.ts') || line.endsWith('.jpg'))) {
        if (targets.length < 6) {
          targets.push(line.startsWith('http') ? line : base2 + line);
        }
      }
    });

    /* 并行真预热: fetch 抓 key + 前 3 个分片进 HTTP 缓存 */
    const warm = targets.slice(0, 4);
    warm.forEach(u => {
      fetch(u, { cache: 'force-cache', mode: 'cors', credentials: 'omit' })
        .then(r => r.arrayBuffer())
        .catch(() => {});
    });
  } catch (e) {
    /* 忽略 */
  }
}

/* 预取播放列表(拿到地址后立刻预热) */
function prefetchPlaylist(url) {
  if (!url) return;
  try {
    const l = document.createElement('link');
    l.rel = 'prefetch';
    l.href = url;
    l.as = 'fetch';
    l.crossOrigin = 'anonymous';
    document.head.appendChild(l);
  } catch (e) {}
  /* 进一步预取子列表与首分片 */
  prefetchSegments(url);
}


/* ================= 播放地址快照 =================
 * 快照存在 data/snap/*.json, 按 ID 分块。
 * 命中则直接播放, 不请求 API —— 源站挂了也能用。
 */
const SNAP_DIR = 'data/snap/';
const SNAP_CHUNK = 20000;
const snapCache = {};       // chunkIdx -> map
const snapPending = {};     // chunkIdx -> promise
let snapIndex = null;       // { count, total, min_id, max_id }

async function loadSnapIndex() {
  if (snapIndex !== null) return snapIndex;
  try {
    const r = await fetch(SNAP_DIR + 'index.json', { cache: 'force-cache' });
    if (!r.ok) { snapIndex = false; return false; }
    snapIndex = await r.json();
    return snapIndex;
  } catch (e) { snapIndex = false; return false; }
}

async function snapGet(vid) {
  const idx = await loadSnapIndex();
  if (!idx || !idx.ids || !idx.ids.length) return null;
  const v = Number(vid);
  const ids = idx.ids;
  if (v < ids[0] || v > ids[ids.length - 1]) return null;

  /* 二分定位: 找第一个 >= v 的位置 */
  let lo = 0, hi = ids.length - 1, pos = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ids[mid] === v) { pos = mid; break; }
    if (ids[mid] < v) lo = mid + 1; else hi = mid - 1;
  }
  if (pos < 0) return null;          /* 快照里没有这条 */

  const ci = Math.floor(pos / idx.chunk);
  let m = snapCache[ci];
  if (!m) {
    if (!snapPending[ci]) {
      snapPending[ci] = (async () => {
        try {
          const r = await fetch(SNAP_DIR + ci + '.json', { cache: 'force-cache' });
          if (!r.ok) return {};
          return await r.json();
        } catch (e) { return {}; }
      })();
    }
    m = await snapPending[ci];
    snapCache[ci] = m;
  }
  return (m && m[String(vid)]) || null;
}

/* 已有内存地址缓存时也算命中 */
async function resolveUrl(vid, lineIdx) {
  /* 1) 内存缓存 */
  const mem = addrCache.get(vid);
  if (mem) return { url: mem, from: 'memory' };

  /* 2) 快照 */
  const sn = await snapGet(vid);
  if (sn) {
    addrCache.set(vid, sn);
    return { url: sn, from: 'snapshot' };
  }

  /* 3) 实时 API */
  const resp = await api('videos/switch_line', { video_id: vid, line_idx: lineIdx });
  const u = resp.content && resp.content.video_url;
  if (u) addrCache.set(vid, u);
  return { url: u, from: 'api', message: resp.message };
}

/* ================= 播放器 ================= */
let hls = null, curLineIdx = 0, curVid = null, curTitle = '', levels = [], curLevel = -1;

async function play(id, title) {
  const isNewVideo = String(curVid) !== String(id);
  curVid = id; curLineIdx = 0; curLevel = -1;
  /* 新片必须从头播, 避免继承上一部的进度 */
  if (isNewVideo) { window.__seekToStart = true; }
  curTitle = title || ('#' + id);
  document.getElementById('ptitle').textContent = curTitle;
  document.getElementById('pinfo').textContent = '取播放地址中…';
  document.getElementById('player').classList.add('on');
  document.body.style.overflow = 'hidden';
  document.getElementById('lvSel').innerHTML = '<option value="-1">自动</option>';
  bindSwipe();
  initHoldSeek();
  hideNextCard();
  initAutoNext();
  await loadLine(0);
  if (history.replaceState) history.replaceState(null, '', '#play=' + id);
}

async function loadLine(idx) {
  if (idx >= AVAILABLE_LINES.length) idx = 0;
  curLineIdx = idx;
  const real = AVAILABLE_LINES[idx];
  document.getElementById('btnLine').textContent = '线路' + (idx + 1);
  document.getElementById('pinfo').textContent = '线路 ' + (idx + 1) + ' 取地址中…';

  const rs = await resolveUrl(curVid, real);
  let url = rs.url;
  let errMsg = rs.message || '';
  if (!url) {
    if (idx + 1 < AVAILABLE_LINES.length) return loadLine(idx + 1);
    document.getElementById('pinfo').textContent = '所有线路均不可用: ' + errMsg;
    return;
  }
  document.getElementById('pinfo').textContent = url;

  /* 记录历史 */
  saveHistory({ i: curVid, t: curTitle, d: 0, g: '' });

  const v = document.getElementById('v');
  let resumeAt = 0;
  if (!window.__seekToStart) {
    try { resumeAt = v.currentTime || 0; } catch (e) {}
  }
  window.__seekToStart = false;
  if (hls) { hls.destroy(); hls = null; }
  v.removeAttribute('src'); v.load();
  levels = []; curLevel = -1;

  if (window.Hls && Hls.isSupported()) {
    hls = new Hls({
      /* 首屏优先: 缓冲门槛低, 起播快 */
      maxBufferLength: 20,
      maxMaxBufferLength: 40,
      maxBufferSize: 30 * 1000 * 1000,
      startFragPrefetch: true,
      /* ABR 快速锁定, 减少抖动 */
      abrEwmaDefaultEstimate: 1200000,
      abrBandWidthFactor: 0.9,
      abrBandWidthUpFactor: 0.7,
      /* 超时与重试 */
      manifestLoadingTimeOut: 12000,
      manifestLoadingMaxRetry: 2,
      levelLoadingTimeOut: 12000,
      fragLoadingTimeOut: 25000,
      fragLoadingMaxRetry: 4,
      maxStarvationDelay: 3,
      maxLoadingDelay: 4,
      enableWorker: true,
      backBufferLength: 30,
      lowLatencyMode: false,
      testBandwidth: false
    });

    hls.loadSource(url);
    hls.attachMedia(v);
    /* 分片级: 一到就尝试起播 */
    hls.on(Hls.Events.FRAG_LOADED, () => {
      if (v.paused && v.readyState >= 2) v.play().catch(function () {});
    });
    hls.on(Hls.Events.MANIFEST_PARSED, (e, data) => {
      levels = data.levels || [];
      renderLevels();   /* 内部会把 curLevel 设为最高档 */
      if (curLevel >= 0) { try { hls.currentLevel = curLevel; } catch (err) {} }
      if (resumeAt > 1) { try { v.currentTime = resumeAt; } catch (err) {} }
      v.muted = false;
      v.play().catch(() => {
        /* 自动播放被浏览器拦截: 静音重试, 用户一点就恢复声音 */
        v.muted = true;
        v.play().catch(() => {});
        toast('已静音播放，点击屏幕开启声音');
      });
      /* 超时兜底: 12 秒内未开始播放则换下一条线路 */
      clearTimeout(window.__lineTimer);
      window.__lineTimer = setTimeout(() => {
        if (document.getElementById('player').classList.contains('on')
            && v.readyState < 3
            && idx + 1 < AVAILABLE_LINES.length) {
          document.getElementById('pinfo').textContent = '线路 ' + (idx + 1) + ' 加载超时，切换中…';
          loadLine(idx + 1);
        }
      }, 12000);
    });
    v.addEventListener('playing', function once() {
      clearTimeout(window.__lineTimer);
      v.removeEventListener('playing', once);
    }, { once: true });
    hls.on(Hls.Events.ERROR, (e, d) => {
      if (d && d.fatal) {
        document.getElementById('pinfo').textContent = '播放错误(' + d.type + ')，已自动切换线路';
        if (idx + 1 < AVAILABLE_LINES.length) setTimeout(() => loadLine(idx + 1), 500);
      }
    });
  } else {
    v.src = url;
    v.play().catch(() => {});
    document.getElementById('lvSel').innerHTML = '<option value="-1">自动</option>';
  }
}

function renderLevels() {
  const sel = document.getElementById('lvSel');
  if (!levels.length) { sel.innerHTML = '<option value="-1">自动</option>'; return; }
  /* 按清晰度从高到低排序 */
  const sorted = levels.map((l, i) => ({ i, h: l.height || 0, b: l.bitrate || 0 }))
    .sort((a, b) => b.h - a.h);
  sel.innerHTML = sorted.map(x => '<option value="' + x.i + '">'
    + (x.h ? x.h + 'p' : Math.round(x.b / 1000) + 'k') + '</option>').join('')
    + '<option value="-1">自动</option>';
  /* 按设置选择默认清晰度 */
  const q = curQuality();
  if (q === -1) {
    curLevel = -1;
    sel.value = '-1';
    if (hls) { try { hls.currentLevel = -1; } catch (e) {} }
  } else if (q >= 0 && levels[q]) {
    curLevel = q;
    sel.value = String(q);
    if (hls) { try { hls.currentLevel = q; } catch (e) {} }
  } else {
    /* -2 或无效值: 最高档 */
    const best = sorted[0];
    if (best) {
      curLevel = best.i;
      sel.value = String(best.i);
      if (hls) { try { hls.currentLevel = best.i; } catch (e) {} }
    } else {
      sel.value = '-1';
    }
  }
}

function closePlayer() {
  hideNextCard();
  const v = document.getElementById('v');
  v.pause(); v.removeAttribute('src'); v.load();
  if (hls) { hls.destroy(); hls = null; }
  document.getElementById('player').classList.remove('on');
  document.body.style.overflow = '';
  if (history.replaceState) history.replaceState(null, '', location.pathname);
}

/* ================= 标签 ================= */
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
  mode = 'tag';
  curCat = null;
  document.getElementById('catbar').innerHTML = '';
  page = 1;
  document.getElementById('list').innerHTML = '<div class="load">筛选「' + esc(name) + '」…</div>';
  document.getElementById('pager').innerHTML = '';
  const r = await api('videos/list_bytags', { tag_id: tagId, page: 1, size: 100 });
  let rows = (r.content || {}).data || [];
  if (!rows.length) {
    const r2 = await api('videos/search', { keyword: name, page: 1, size: 100 });
    rows = (r2.content || {}).data || [];
  }
  const m = rows.map(x => ({
    i: x.video_id, t: x.title, d: x.duration, h: x.is_hd,
    g: (x.video_img || '').replace(/^https?:\/\/[^/]+\/contents\//, '')
  }));
  if (m.length) {
    pool = m; poolBase = 'obj';
    renderCards(m.slice(0, PAGE_SIZE), 0, false);
    document.getElementById('pager').insertAdjacentHTML('beforeend',
      '<div class="pmeta">「' + esc(name) + '」' + m.length + ' 部</div>');
  } else {
    document.getElementById('list').innerHTML = '<div class="empty">该标签暂无数据</div>';
  }
}

/* ================= 随机 20 条(优化) ================= */
async function renderRandom() {
  mode = 'random';
  curCat = null; page = 1;
  document.getElementById('pager').innerHTML = '';
  document.getElementById('list').innerHTML = '<div class="load">抽选中…</div>';

  /* 一次性从随机 3 个分片里取样, 避免多次 IO */
  const picks = new Set();
  while (picks.size < 20) picks.add(Math.floor(Math.random() * IDX.total));
  const byChunk = new Map();
  picks.forEach(i => {
    const ci = Math.floor(i / IDX.chunk_size);
    if (!byChunk.has(ci)) byChunk.set(ci, []);
    byChunk.get(ci).push(i);
  });
  /* 并行拉取涉及的 2-3 个分片 */
  const keys = Array.from(byChunk.keys());
  const loaded = await Promise.all(keys.map(ci => chunk(ci)));
  const out = [];
  keys.forEach((ci, k) => {
    const rows = loaded[k];
    byChunk.get(ci).forEach(i => {
      const r = rows[i % rows.length];
      if (r && !out.some(o => o.i === r.i)) out.push(r);
    });
  });
  pool = out; poolBase = 'obj';
  renderCards(out, 0, false);
  document.getElementById('pager').innerHTML =
    '<div class="pmeta">随机 20 部</div>'
    + '<button class="catclear" id="reRand" style="margin-top:10px">换一批</button>';
  const b = document.getElementById('reRand');
  if (b) b.onclick = renderRandom;
}

/* ================= 启动 ================= */
async function handleHash() {
  const h = location.hash;
  let m;
  m = h.match(/play=(\d+)/); if (m) { await play(+m[1], '视频 #' + m[1]); return; }
  m = h.match(/cat=([a-z0-9]+)/);
  if (m) {
    const pm = h.match(/page=(\d+)/);
    await openCat(m[1]);
    if (pm && +pm[1] > 1) { suppressHash = true; await gotoPage(+pm[1]); suppressHash = false; }
    return;
  }
  m = h.match(/recent(?:=(\d+))?/);
  if (m) { await renderRecent(+(m[1] || 0)); return; }
  if (/history/.test(h)) { mode = 'history'; await renderHistory(); return; }
  m = h.match(/star=([^&]+)/);
  if (m) { await openStar(decodeURIComponent(m[1])); return; }
  if (/stars/.test(h)) { await renderStars(); return; }
  if (/random/.test(h)) { await renderRandom(); return; }
  m = h.match(/page=(\d+)/); if (m) { await gotoPage(+m[1]); return; }
  m = h.match(/q=([^&]+)/);
  if (m) {
    const kw = decodeURIComponent(m[1].replace(/\+/g, ' '));
    document.getElementById('kw').value = kw;
    await doSearch(kw);
  }
}

async function boot() {
  IDX = await (await fetch('data/index.json')).json();
  try { TAX = await (await fetch('data/taxonomy.json')).json(); } catch (e) { TAX = false; }
  initViewport();
  warmupHosts();
  const st = document.getElementById('stat');
  if (st) st.textContent = (IDX.total / 10000).toFixed(1) + ' 万部';
  initCounter();
  renderCatChips();

  document.querySelector('nav').addEventListener('click', async e => {
    const t = e.target.closest('.tab');
    if (!t) return;
    document.querySelectorAll('.tab').forEach(x => x.classList.remove('on'));
    t.classList.add('on');
    mode = t.dataset.v;
    document.getElementById('chips').innerHTML = '';
    document.getElementById('catbar').innerHTML = '';
    curCat = null; pool = null; poolBase = 'idx';
    document.getElementById('kw').value = '';
    renderCatChips();
    page = 1;

    if (mode === 'latest') await gotoPage(1);
    else if (mode === 'recent') await renderRecent(0);
    else if (mode === 'stars') await renderStars();
    else if (mode === 'random') await renderRandom();
    else if (mode === 'history') await renderHistory();
    else if (mode === 'tags') {
      if (!allTags.length) allTags = await (await fetch('data/tags.json')).json();
      document.getElementById('list').innerHTML = '';
      document.getElementById('pager').innerHTML = '';
      showChips(allTags.map(t => ({ id: t.id, n: t.n, c: t.c })), '全部标签 ' + allTags.length + ' 个');
    }
  });

  document.getElementById('btnSearch').onclick = () => {
    const kw = document.getElementById('kw').value.trim();
    if (kw) doSearch(kw); else { pool = null; poolBase = 'idx'; gotoPage(1); }
  };
  document.getElementById('kw').addEventListener('keydown', e => {
    if (e.key === 'Enter') { const kw = e.target.value.trim(); if (kw) doSearch(kw); }
  });
  document.getElementById('btnClose').onclick = closePlayer;
  document.getElementById('btnLine').onclick = () => loadLine((curLineIdx + 1) % AVAILABLE_LINES.length);
  document.getElementById('btnShare').onclick = () => shareVideo(curVid, curTitle);
  const bPrev = document.getElementById('btnPrev');
  const bNext = document.getElementById('btnNext');
  if (bPrev) bPrev.onclick = () => gotoRelative(-1);
  if (bNext) bNext.onclick = () => gotoRelative(1);
  document.getElementById('lvSel').onchange = function () {
    const v = +this.value;
    curLevel = v;
    if (hls) {
      if (v < 0) { hls.currentLevel = -1; }
      else {
        hls.currentLevel = v;
        /* 触发一次 seek 让新码率立即生效 */
        const vd = document.getElementById('v');
        const t = vd.currentTime;
        hls.once(Hls.Events.LEVEL_SWITCHED, () => { try { vd.currentTime = t; } catch (e) {} });
      }
    }
  };
  window.addEventListener('hashchange', handleHash);
  document.addEventListener('keydown', e => {
    const on = document.getElementById('player').classList.contains('on');
    if (!on) return;
    if (e.key === 'Escape') closePlayer();
    else if (e.key === 'PageDown') { e.preventDefault(); gotoRelative(1); }
    else if (e.key === 'PageUp') { e.preventDefault(); gotoRelative(-1); }
  });

  if (typeof initSyncButton === 'function') initSyncButton();
  const sb = document.getElementById('btnSet');
  if (sb) sb.onclick = function () { openSettings(); };
  const hb = document.getElementById('btnHelp');
  if (hb) hb.onclick = function () { openHelp(); };
  const hbp = document.getElementById('btnHelpP');
  if (hbp) hbp.onclick = function () { openHelp(); };
  if (typeof applySettings === 'function') applySettings();

  if (location.hash && /play=|page=|cat=|q=|history|random|recent|star/.test(location.hash)) await handleHash();
  else await gotoPage(1);
}


/* ================= 访问统计 (Abacus) ================= */
const CNT_BASE = 'https://abacus.jasoncameron.dev';
const CNT_NS = 'yuese-video-2026';

function cntURL(kind, key) {
  return CNT_BASE + '/' + kind + '/' + CNT_NS + '/' + key;
}

async function cntGet(key) {
  try {
    const r = await fetch(cntURL('get', key));
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j.value === 'number' ? j.value : null;
  } catch (e) { return null; }
}

async function cntHit(key) {
  try {
    const r = await fetch(cntURL('hit', key));
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j.value === 'number' ? j.value : null;
  } catch (e) { return null; }
}

/* 每个浏览器只计一次(按天), 避免刷新刷量 */
function hitOnce(key) {
  const store = 'ys_hit_' + key;
  const today = new Date().toISOString().slice(0, 10);
  if (localStorage.getItem(store) === today) return false;
  localStorage.setItem(store, today);
  return true;
}

function fmtNum(n) {
  if (n == null) return '—';
  if (n >= 1000000) return (n / 10000).toFixed(1) + ' 万';
  if (n >= 10000) return (n / 10000).toFixed(1) + ' 万';
  return String(n);
}

async function initCounter() {
  /* 总访问量: 每个浏览器每天 +1 */
  let pv = await cntGet('total');
  if (hitOnce('total')) {
    const v = await cntHit('total');
    if (v != null) pv = v;
  }
  /* 独立访客: 用首次访问标记, 只计一次(永久) */
  let uv = await cntGet('unique');
  if (!localStorage.getItem('ys_uv')) {
    localStorage.setItem('ys_uv', '1');
    const v = await cntHit('unique');
    if (v != null) uv = v;
  }
  /* 今日访问: 按日期 key */
  const today = new Date().toISOString().slice(0, 10);
  let dv = await cntGet(today);
  if (hitOnce(today)) {
    const v = await cntHit(today);
    if (v != null) dv = v;
  }

  /* 顶部: 显示今日访问 + 总访问 */
  const top = document.getElementById('stat');
  if (top) {
    top.innerHTML =
      '<span class="sb" title="今日访问">今日 <b>' + fmtNum(dv) + '</b></span>'
      + '<span class="sb" title="累计访问">总 <b>' + fmtNum(pv) + '</b></span>';
  }
  const fst = document.getElementById('ftStat');
  if (fst) {
    fst.textContent = (IDX ? IDX.total.toLocaleString() : '—') + ' 部 · 今日 '
      + fmtNum(dv) + ' 次访问';
  }

  /* 底部: 详细统计 */
  const el = document.getElementById('ctr');
  if (!el) return;
  el.innerHTML =
    '<span class="ct" title="累计访问次数(每设备每天计1次)">'
    + '<i>总访问</i><b>' + fmtNum(pv) + '</b></span>'
    + '<span class="ct" title="独立访客数(每设备计1次)">'
    + '<i>访客</i><b>' + fmtNum(uv) + '</b></span>'
    + '<span class="ct" title="今日访问">'
    + '<i>今日</i><b>' + fmtNum(dv) + '</b></span>';
  el.classList.add('on');
}

/* 启动: 先过门禁再开机 */
(async function () {
  GATE_OK = await gateCheck();
  if (GATE_OK) { boot(); }
})();

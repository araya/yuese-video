/*
 * 云端同步按钮
 * -------------
 * 点击 -> 调 GitHub API 触发 workflow -> 轮询状态 -> 完成自动刷新
 *
 * 需要一个 GitHub Fine-grained PAT（仅限本仓库, Actions: Read and write）
 * 出于安全考虑, token 不写死在前端, 而是要求输入一次后存 localStorage
 */
const GH_REPO = 'araya/yuese-video';
const GH_WF = 'sync.yml';
const GH_TOKEN_KEY = 'ys_gh_token';

function ghToken() {
  return localStorage.getItem(GH_TOKEN_KEY) || '';
}

function askToken() {
  const t = prompt(
    '首次使用需要 GitHub Token（只需一次）\n\n' +
    '生成方法：\n' +
    '1. GitHub → Settings → Developer settings\n' +
    '2. Personal access tokens → Fine-grained tokens\n' +
    '3. Generate new token\n' +
    '4. Repository access: 只选 araya/yuese-video\n' +
    '5. Permissions → Actions: Read and write\n' +
    '6. 生成后粘贴到这里\n\n' +
    '（token 只存在你本机浏览器，不会上传）'
  );
  if (t && t.trim()) {
    localStorage.setItem(GH_TOKEN_KEY, t.trim());
    return t.trim();
  }
  return '';
}

async function triggerSync(mode) {
  let tk = ghToken();
  if (!tk) tk = askToken();
  if (!tk) return;

  const btn = document.getElementById('syncBtn');
  const tip = document.getElementById('syncTip');
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = '触发中…';

  try {
    const r = await fetch(
      'https://api.github.com/repos/' + GH_REPO + '/actions/workflows/' + GH_WF + '/dispatches',
      {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + tk,
          'Accept': 'application/vnd.github+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ ref: 'main', inputs: { mode: mode || 'incremental' } })
      }
    );

    if (r.status === 204) {
      btn.textContent = '已触发';
      tip.textContent = '正在云端同步，约 2 分钟…';
      tip.style.display = 'block';
      pollRun(tk);
    } else {
      const err = await r.text();
      btn.textContent = old;
      tip.textContent = '触发失败(' + r.status + ')：' + err.slice(0, 120);
      tip.style.display = 'block';
      if (r.status === 401 || r.status === 403) {
        localStorage.removeItem(GH_TOKEN_KEY);
        tip.textContent += ' — token 可能无效，请重新输入';
      }
    }
  } catch (e) {
    btn.textContent = old;
    tip.textContent = '网络错误：' + e.message;
    tip.style.display = 'block';
  } finally {
    btn.disabled = false;
    if (btn.textContent === '已触发') setTimeout(() => { btn.textContent = '同步'; }, 3000);
  }
}

async function pollRun(tk) {
  const tip = document.getElementById('syncTip');
  const started = Date.now();
  const LIMIT = 15 * 60 * 1000;

  const tick = async () => {
    if (Date.now() - started > LIMIT) {
      tip.textContent = '超时，请到 GitHub Actions 查看';
      return;
    }
    try {
      const r = await fetch(
        'https://api.github.com/repos/' + GH_REPO + '/actions/workflows/' + GH_WF + '/runs?per_page=1',
        { headers: { 'Authorization': 'Bearer ' + tk, 'Accept': 'application/vnd.github+json' } }
      );
      const j = await r.json();
      const run = (j.workflow_runs || [])[0];
      if (!run) { setTimeout(tick, 4000); return; }

      const age = Date.now() - new Date(run.created_at).getTime();
      if (age > 3 * 60 * 1000) { setTimeout(tick, 4000); return; }

      if (run.status === 'completed') {
        if (run.conclusion === 'success') {
          tip.innerHTML = '✓ 同步完成，3 秒后刷新…';
          setTimeout(() => location.reload(), 3000);
        } else {
          tip.textContent = '同步失败：' + run.conclusion;
        }
        return;
      }
      tip.textContent = run.status === 'queued'
        ? '排队中…'
        : '云端同步中（' + Math.round(age / 1000) + 's）…';
      setTimeout(tick, 4000);
    } catch (e) {
      setTimeout(tick, 6000);
    }
  };
  setTimeout(tick, 5000);
}

function initSyncButton() {
  const btn = document.getElementById('syncBtn');
  if (!btn) return;
  btn.onclick = () => triggerSync('incremental');
  btn.oncontextmenu = (e) => {
    e.preventDefault();
    if (confirm('执行全量对账？(约 10 分钟，会检查删除和修改)')) {
      triggerSync('full');
    }
  };
}

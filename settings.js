/* 设置面板 · 由 app.js 注入 */
const SET_KEY = 'ys_settings';

const SET_DEF = {
  holdSpeed: 2,      // 长按倍速: 1.5 / 2 / 3
  seekSec: 15,       // 快进快退秒数: 10 / 15 / 30
  defaultQuality: -2,// -2=最高, -1=自动, 0/1...=指定档
  autoNext: true     // 连播
};

function getSet() {
  try {
    const s = JSON.parse(localStorage.getItem(SET_KEY) || '{}');
    return Object.assign({}, SET_DEF, s);
  } catch (e) { return Object.assign({}, SET_DEF); }
}

function saveSet(patch) {
  const s = Object.assign(getSet(), patch);
  localStorage.setItem(SET_KEY, JSON.stringify(s));
  return s;
}

/* ---------- 面板 UI ---------- */
function openSettings() {
  const s = getSet();
  const old = document.getElementById('setPanel');
  if (old) old.remove();

  const rows = [
    {
      key: 'holdSpeed', label: '长按倍速',
      hint: '按住屏幕左右两侧时，视频以该速度快速播放',
      opts: [[1.5, '1.5×'], [2, '2×'], [3, '3×']]
    },
    {
      key: 'seekSec', label: '快进秒数',
      hint: '单次双击 / 点按跳转的秒数',
      opts: [[10, '10s'], [15, '15s'], [30, '30s']]
    },
    {
      key: 'defaultQuality', label: '默认清晰度',
      hint: '打开视频时优先选择的档位',
      opts: [[-2, '最高'], [-1, '自动'], [1, '720p'], [0, '480p']]
    },
    {
      key: 'autoNext', label: '自动连播',
      hint: '播完自动播放下一部',
      opts: [[true, '开'], [false, '关']]
    }
  ];

  const box = document.createElement('div');
  box.id = 'setPanel';
  box.innerHTML =
    '<div class="set-mask"></div>'
    + '<div class="set-body">'
    + '<div class="set-hd"><span>播放设置</span><button id="setClose">✕</button></div>'
    + '<div class="set-list">'
    + rows.map(r => {
        const cur = s[r.key];
        return '<div class="set-row">'
          + '<div class="set-info"><div class="set-label">' + r.label + '</div>'
          + '<div class="set-hint">' + r.hint + '</div></div>'
          + '<div class="set-opts" data-k="' + r.key + '">'
          + r.opts.map(o =>
              '<button class="so' + (String(o[0]) === String(cur) ? ' on' : '')
              + '" data-v="' + o[0] + '">' + o[1] + '</button>').join('')
          + '</div></div>';
      }).join('')
    + '</div>'
    + '<div class="set-ft">设置保存在本机，换设备需重设</div>'
    + '</div>';
  document.body.appendChild(box);

  box.querySelector('#setClose').onclick = () => box.remove();
  box.querySelector('.set-mask').onclick = () => box.remove();

  box.querySelectorAll('.set-opts').forEach(group => {
    group.querySelectorAll('.so').forEach(btn => {
      btn.onclick = () => {
        const k = group.dataset.k;
        let v = btn.dataset.v;
        if (v === 'true') v = true;
        else if (v === 'false') v = false;
        else v = Number(v);
        const patch = {};
        patch[k] = v;
        saveSet(patch);
        group.querySelectorAll('.so').forEach(b => b.classList.remove('on'));
        btn.classList.add('on');
        applySettings();
        toast('已保存');
      };
    });
  });
}

/* ---------- 应用设置 ---------- */
function applySettings() {
  const s = getSet();
  /* 连播开关同步到播放器按钮 */
  if (typeof setAutoNext === 'function') {
    setAutoNext(s.autoNext);
  }
}

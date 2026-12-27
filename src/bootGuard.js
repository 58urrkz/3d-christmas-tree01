/**
 * 启动守卫
 * ------------------------------------------------------------
 * 手机浏览器千奇百怪（微信内置、旧版 Safari、关掉硬件加速等），
 * 一旦 three.js 初始化失败，后面的音乐 / 摄像头代码就全不执行，
 * 表现是"页面能打开但什么都没反应"。
 * 这里把真实错误直接画在页面上，方便截图定位。
 */

/** 每次发布改一下，用来确认手机打开的是不是最新版本 */
export const BUILD_TAG = '1227-upgrade';

let panel = null;
let shown = 0;

function ensurePanel() {
  if (panel) return panel;
  panel = document.createElement('div');
  panel.style.cssText = [
    'position:fixed', 'left:10px', 'right:10px', 'bottom:10px', 'z-index:9999',
    'max-height:60vh', 'overflow:auto', 'padding:12px 14px', 'border-radius:12px',
    'background:rgba(60,10,20,0.94)', 'border:1px solid rgba(248,113,113,0.5)',
    'color:#fecaca', 'font:12px/1.5 ui-monospace,Consolas,monospace',
    'white-space:pre-wrap', 'word-break:break-all', 'box-shadow:0 12px 40px rgba(0,0,0,0.6)',
  ].join(';');
  panel.innerHTML =
    '<div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:6px">' +
    '<b style="color:#fca5a5">页面出错了</b>' +
    '<span id="bg-close" style="cursor:pointer;color:#fca5a5">✕</span></div>' +
    '<div id="bg-body"></div>';
  document.body.appendChild(panel);
  panel.querySelector('#bg-close').addEventListener('click', () => panel.remove());
  return panel;
}

export function showFatal(title, detail) {
  try {
    const p = ensurePanel();
    const body = p.querySelector('#bg-body');
    shown += 1;
    body.textContent += `${shown > 1 ? '\n\n' : ''}【${title}】
${detail}
build=${BUILD_TAG}`;
  } catch {
    /* 连面板都建不出来就放弃 */
  }
}

/** 手机上最常缺的几项能力，一并打印出来方便判断 */
export function envInfo() {
  let webgl2 = false;
  let webgl1 = false;
  try {
    const c = document.createElement('canvas');
    webgl2 = !!c.getContext('webgl2');
    webgl1 = !!c.getContext('webgl');
  } catch {
    /* ignore */
  }
  const ua = navigator.userAgent || '';
  return [
    `WebGL2=${webgl2} WebGL1=${webgl1}`,
    `UA=${ua.slice(0, 120)}`,
    `secure=${window.isSecureContext} dpr=${window.devicePixelRatio}`,
  ].join('\n');
}

export function installBootGuard() {
  window.addEventListener('error', (e) => {
    const where = (e.filename || '').split('/').pop();
    showFatal('脚本错误', `${e.message}\n@ ${where}:${e.lineno || 0}\n${envInfo()}`);
  });

  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    showFatal('未处理的异常', `${(r && (r.stack || r.message || r)) || r}\n${envInfo()}`);
  });

  return showFatal;
}

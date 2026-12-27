import './mobile.css';
import { TreeScene } from '../treeScene.js';
import { HandGestureTracker } from '../handTracker.js';
import { THEMES, THEME_ORDER } from '../themes.js';
import { initPhotoManager } from '../photoManager.js';
import { initMusic } from '../audio.js';
import { makePoster } from '../poster.js';
import { installBootGuard, showFatal, envInfo, BUILD_TAG } from '../bootGuard.js';

installBootGuard();

/**
 * 手机版页面（独立入口，不改动桌面版代码）
 * - 竖屏自适应机位：自动拉远到能装下整棵树
 * - 照片展示按屏幕宽度自动缩放整组，不会溢出
 * - 手势：握拳/张手/捏合/剪刀手/点赞/单指/OK，照片模式下换成翻页与放大
 */

const $ = (id) => document.getElementById(id);

const els = {
  canvas: $('m-canvas'),
  head: $('m-head'),
  themeName: $('m-theme-name'),
  cam: $('m-cam'),
  camHint: $('m-cam-hint'),
  camStatus: $('m-cam-status'),
  video: $('m-video'),
  hand: $('m-hand'),
  photo: $('m-photo'),
  photoCount: $('m-photo-count'),
  prev: $('m-prev'),
  next: $('m-next'),
  zoom: $('m-zoom'),
  photoClose: $('m-photo-close'),
  intro: $('m-intro'),
  introInner: document.querySelector('.m-intro-inner'),
  skip: $('m-skip'),
  firework: $('m-firework'),
  replay: $('m-replay'),
  rotate: $('m-rotate'),
  clean: $('m-clean'),
  themes: $('m-themes'),
  toast: $('m-toast'),
};

let scene;
try {
  // 手机端关掉倒影层省一个 draw call，极光保留
  scene = new TreeScene(els.canvas, { reflection: false });
} catch (err) {
  // 手机浏览器常见：不支持 WebGL2 / 关了硬件加速 / 内存不足
  showFatal(
    '3D 场景启动失败',
    `${err && (err.message || err)}\n${envInfo()}\n提示：请用系统自带浏览器（Safari / Chrome）打开，不要用微信内置浏览器`
  );
  throw err;
}

/* ---------------- 视口自适应 ---------------- */
function fitCamera() {
  const cam = scene.camera;
  const tanHalf = Math.tan((cam.fov * Math.PI) / 360);
  const dH = 11.8 / (2 * tanHalf);
  const dW = 9.4 / (2 * tanHalf * Math.max(0.3, cam.aspect));
  scene.homeDistance = Math.max(dH, dW);
  scene.controls.minDistance = Math.max(7, scene.homeDistance * 0.55);
  scene.controls.maxDistance = Math.max(24, scene.homeDistance * 1.9);
}

/** 照片展示：整组按可用宽度缩放，手机上只留中间一张也不会溢出 */
function fitPhotoStage() {
  const cam = scene.camera;
  const tanHalf = Math.tan((cam.fov * Math.PI) / 360);
  const dist = Math.max(2, cam.position.z - 4.1);
  const halfW = tanHalf * dist * cam.aspect;
  const k = Math.min(1, Math.max(0.34, halfW / 5.4));
  scene.photoTree.group.scale.setScalar(k);
  scene.photoTree.group.position.y = 1.05 * (1 - k);
}

fitCamera();
fitPhotoStage();

window.addEventListener('resize', () => {
  setTimeout(() => {
    fitCamera();
    fitPhotoStage();
  }, 60);
});

/* ---------------- 提示 ---------------- */
let toastTimer = null;
function toast(msg, ms = 1600) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), ms);
}

/* ---------------- 开场 ---------------- */
const DURATION = 6.4;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const intro = {
  t: 0,
  active: false,
  shots: 0,
  title: false,
  hud: false,
  camFrom: { x: 0, y: 0, z: 0 },
  camTo: { x: 0, y: 0, z: 0 },

  start() {
    this.t = 0;
    this.active = true;
    this.shots = 0;
    this.title = false;
    this.hud = false;

    scene.resetToTree();
    scene.setBuildProgress(0);
    scene.setStarGlow(0);
    scene.setSnowFade(0);
    scene.setExposure(0.6);
    scene.setBloom(0.04);
    scene.setAutoRotate(true);
    scene.controls.enabled = false;
    scene.photoTree.setVisible(false);

    const d = scene.homeDistance || 14.6;
    this.camTo = { x: 0, y: 1.15, z: d };
    this.camFrom = { x: d * 0.22, y: 4.4, z: d * 1.62 };

    scene.camera.position.set(this.camFrom.x, this.camFrom.y, this.camFrom.z);
    scene.controls.target.set(0, 1.4, 0);
    scene.controls.update();

    document.body.classList.add('m-intro-play');
    els.introInner.classList.remove('show');
    els.skip.classList.remove('is-hidden');
  },

  skip() {
    this.t = DURATION;
    this.apply();
    this.finish();
  },

  finish() {
    this.active = false;
    document.body.classList.remove('m-intro-play');
    els.introInner.classList.remove('show');
    els.skip.classList.add('is-hidden');
    scene.controls.enabled = true;
  },

  update(dt) {
    if (!this.active) return;
    this.t = Math.min(DURATION, this.t + dt);
    this.apply();
    if (this.t >= DURATION) this.finish();
  },

  apply() {
    const t = this.t;
    scene.setBuildProgress(smoothstep(0.35, 3.05, t));

    let star = 0;
    if (t > 2.9) {
      star = easeOut(clamp01((t - 2.9) / 0.26)) * 1.55;
      if (t > 3.16) star = 1.55 - 0.55 * clamp01((t - 3.16) / 0.85);
    }
    scene.setStarGlow(star);

    const baseBloom = 0.04 + 0.38 * smoothstep(0.2, 1.6, t);
    const flash = t > 2.9 ? Math.exp(-(t - 2.9) * 2.6) * 0.9 : 0;
    scene.setBloom(baseBloom + flash);
    scene.setExposure(0.6 + 0.4 * smoothstep(0.1, 1.5, t) + flash * 0.2);
    scene.setSnowFade(smoothstep(2.9, 4.2, t));
    scene.photoTree.setVisible(t > 3.2);

    const p = easeInOut(clamp01((t - 0.05) / 3.6));
    const cam = scene.camera;
    cam.position.x = this.camFrom.x + (this.camTo.x - this.camFrom.x) * p;
    cam.position.y = this.camFrom.y + (this.camTo.y - this.camFrom.y) * p;
    cam.position.z = this.camFrom.z + (this.camTo.z - this.camFrom.z) * p;
    scene.controls.target.set(0, 1.4 - (1.4 - 0.4) * p, 0);

    if (t > 3.05 && this.shots < 1) {
      scene.triggerFirework(3);
      this.shots = 1;
    }
    if (t > 3.55 && this.shots < 2) {
      scene.triggerFirework(2);
      this.shots = 2;
    }

    if (!this.title && t >= 3.9) {
      this.title = true;
      els.introInner.classList.add('show');
    } else if (this.title && t >= 5.5) {
      this.title = false;
      els.introInner.classList.remove('show');
    }

    if (!this.hud && t >= 4.95) {
      this.hud = true;
      document.body.classList.remove('m-intro-play');
      fitPhotoStage();
      warmupEngine();
    }
    if (t >= 4.85) scene.controls.enabled = true;
  },
};

scene.onFrame = (dt) => intro.update(dt);

/* ---------------- 形态 / 主题 ---------------- */
const formationBtns = document.querySelectorAll('[data-f]');
const themeBtns = document.querySelectorAll('[data-t]');

let photoMode = false;

function updatePhotoUI() {
  photoMode = scene.currentFormation === 'photoWall';
  els.photo.hidden = !photoMode;
  document.body.classList.toggle('m-photo-mode', photoMode);
  if (photoMode) els.introInner.classList.remove('show');
  if (photoMode) {
    const { index, total } = scene.photoTree.info;
    els.photoCount.textContent = `${index} / ${total}`;
    fitPhotoStage();
  }
}

function applyFormation(id, label = '') {
  scene.setFormation(id);
  formationBtns.forEach((b) => b.classList.toggle('is-on', b.dataset.f === id));
  updatePhotoUI();
  if (label) toast(label);
}

function applyTheme(id, announce = false) {
  const theme = THEMES[id];
  if (!theme) return;
  scene.setTheme(id);
  tracker.setAccentColor(theme.badge);
  els.themeName.textContent = theme.name;
  themeBtns.forEach((b) => b.classList.toggle('is-on', b.dataset.t === id));
  if (announce) toast(`🎨 ${theme.name}`);
}

function cycleTheme() {
  const i = THEME_ORDER.indexOf(scene.currentTheme);
  applyTheme(THEME_ORDER[(i + 1) % THEME_ORDER.length], true);
}

function photoNext() {
  const { index, total } = scene.nextPhoto();
  els.photoCount.textContent = `${index} / ${total}`;
  toast(`🖼️ 第 ${index} / ${total} 张`);
}

function photoPrev() {
  const { index, total } = scene.prevPhoto();
  els.photoCount.textContent = `${index} / ${total}`;
  toast(`🖼️ 第 ${index} / ${total} 张`);
}

function photoZoom() {
  const z = scene.togglePhotoZoom();
  toast(z ? '🔍 放大查看' : '🔍 恢复');
}

formationBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    applyFormation(btn.dataset.f, `✨ ${btn.querySelector('b').textContent}`);
  });
});

themeBtns.forEach((btn) => {
  btn.addEventListener('click', () => applyTheme(btn.dataset.t, true));
});

els.prev.addEventListener('click', photoPrev);
els.next.addEventListener('click', photoNext);
els.zoom.addEventListener('click', photoZoom);
els.photoClose.addEventListener('click', () => applyFormation('tree', '🎄 回到圣诞树'));

els.firework.addEventListener('click', () => {
  scene.triggerFirework(3);
  toast('🎆 节日烟花');
});

els.replay.addEventListener('click', () => {
  if (photoMode) applyFormation('tree');
  intro.start();
});

els.rotate.addEventListener('click', () => {
  const next = !scene.autoRotate;
  scene.setAutoRotate(next);
  els.rotate.classList.toggle('is-on', next);
});

els.clean.addEventListener('click', () => {
  const on = document.body.classList.toggle('m-clean');
  toast(on ? '👁️ 纯净模式（再点一次退出）' : '👁️ 恢复界面');
  els.clean.classList.toggle('is-on', on);
});

els.skip.addEventListener('click', () => intro.skip());

/** 引擎加载计时：把"卡住了"变成"还在下载第几秒" */
let loadTimer = null;
let loadStart = 0;
let loadPct = 0;
function startLoadTicker() {
  loadStart = Date.now();
  loadPct = 0;
  clearInterval(loadTimer);
  els.camStatus.textContent = '加载引擎 0%';
  loadTimer = setInterval(() => {
    const sec = Math.round((Date.now() - loadStart) / 1000);
    els.camStatus.textContent = loadPct > 0
      ? `加载引擎 ${Math.round(loadPct * 100)}%`
      : `加载引擎 ${sec}s…`;
  }, 500);
}
function stopLoadTicker() {
  clearInterval(loadTimer);
  loadTimer = null;
}

/** 开镜头后 7 秒还没识别到任何手势，提示一次怎么摆 */
let watchdogTimer = null;
let hintShown = false;
function startHandWatchdog() {
  clearTimeout(watchdogTimer);
  hintShown = false;
  watchdogTimer = setTimeout(() => {
    if (!camOpen || hintShown) return;
    hintShown = true;
    els.camStatus.textContent = '没识别到手';
    toast('✋ 把手抬到小窗正中、五指张开，光线亮一点更准', 3600);
  }, 7000);
}

/* ---------------- 手势 ---------------- */
let lastGesture = 'none';
let lastThumb = 0;
let lastPoint = 0;
let camOpen = false;

const tracker = new HandGestureTracker({
  videoEl: els.video,
  canvasEl: els.hand,
  onProgress: (p) => {
    loadPct = p;
    if (p >= 1) els.camStatus.textContent = '正在初始化…';
  },
  onStatus: (state, msg) => {
    if (state === 'active') {
      stopLoadTicker();
      scene.setRenderScale(0.72);
      camOpen = true;
      els.cam.classList.add('is-open');
      els.camStatus.textContent = '手势已开启';
      toast('✋ 把手掌放进小窗里试试');
      startHandWatchdog();
    } else if (state === 'requesting') {
      els.camStatus.textContent = '请允许摄像头';
    } else if (state === 'loading') {
      startLoadTicker();
    } else {
      stopLoadTicker();
      scene.setRenderScale(1);
      camOpen = false;
      els.cam.classList.remove('is-open');
      els.camStatus.textContent = msg || '未开启镜头';
    }
  },
  onResult: (res) => {
    scene.updateHandState(res);
    if (!res.active) {
      lastGesture = 'none';
      return;
    }
    // 能走到这里说明已经识别到手（res.active = true）
    dbgFrames += 1;
    dbgGesture = res.gesture;
    hintShown = true;
    els.camStatus.textContent = res.gesture === 'none' ? '已识别到手' : '手势已识别';
    const now = performance.now();

    if (res.gesture !== lastGesture) {
      lastGesture = res.gesture;

      if (photoMode) {
        if (res.gesture === 'point') photoNext();
        else if (res.gesture === 'victory') photoPrev();
        else if (res.gesture === 'pinch') photoZoom();
        else if (res.gesture === 'open') applyFormation('tree', '🖐️ 回到圣诞树');
        else if (res.gesture === 'fist') applyFormation('tree', '✊ 回到圣诞树');
        else if (res.gesture === 'thumb_up') {
          scene.triggerFirework(3);
          toast('🎆 烟花绽放');
        }
        return;
      }

      if (res.gesture === 'fist') applyFormation('tree', '✊ 圣诞树');
      else if (res.gesture === 'open') applyFormation('nebula', '🖐️ 星云');
      else if (res.gesture === 'pinch') applyFormation('heart', '🤏 爱心');
      else if (res.gesture === 'victory') applyFormation('text', '✌️ 祝福');
      else if (res.gesture === 'ok') applyFormation('photoWall', '👌 照片');
      else if (res.gesture === 'thumb_up') {
        applyFormation('snowflake', '👍 雪花');
        if (now - lastThumb > 1200) {
          scene.triggerFirework(3);
          lastThumb = now;
        }
      } else if (res.gesture === 'point') {
        if (now - lastPoint > 1300) {
          cycleTheme();
          lastPoint = now;
        }
      }
    }
  },
});

els.cam.addEventListener('click', async () => {
  if (!secureOK) {
    toast('📷 手机浏览器只允许 https 或 localhost 调用摄像头，请用 https 链接打开');
    els.camStatus.textContent = '需要 https 地址';
    return;
  }
  if (camOpen) {
    tracker.stop();
    toast('📷 镜头已关闭');
    return;
  }
  try {
    await tracker.start();
  } catch (err) {
    stopLoadTicker();
    const code = err && err.message;
    const map = {
      PERMISSION_DENIED: '摄像头权限被拒绝，请在浏览器设置里允许后刷新页面',
      NO_CAMERA: '没有找到可用的摄像头',
      CAMERA_BUSY: '摄像头被其他应用占用了，关掉那个应用再试',
      NO_MEDIA_API: '当前浏览器不支持摄像头调用',
      ENGINE_TIMEOUT: '识别引擎加载超时（首次要下 30MB），换 Wi-Fi 或稍后重试',
      GPU_TIMEOUT: '显卡加速不可用，已自动改用 CPU',
    };
    els.camStatus.textContent = map[code] || '摄像头启动失败';
    toast(`⚠️ ${map[code] || '摄像头启动失败，可用下方按钮操作'}`, 3200);
  }
});

/* ---------------- 安全上下文检测 ---------------- */
// 浏览器只在 https / localhost 下开放摄像头，局域网 http 访问时提前说明原因
const secureOK = window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

if (!secureOK) {
  els.camHint.innerHTML = '🔒<span>需 https 才能开镜头</span>';
  els.camStatus.textContent = '当前地址不支持摄像头';
  els.cam.classList.add('is-blocked');
}

/* ---------------- 调试面板（?debug=1） ---------------- */
let dbgFrames = 0;
let dbgGesture = '-';
const debugBox = new URLSearchParams(location.search).has('debug')
  ? Object.assign(document.createElement('div'), { className: 'm-debug' })
  : null;
if (debugBox) {
  document.body.appendChild(debugBox);
  const hide = () => {
    debugBox.style.opacity = '0';
    setTimeout(() => debugBox.remove(), 400);
  };
  debugBox.addEventListener('click', hide);
  setTimeout(hide, 20000);
  setInterval(() => {
    const a = `${music.ready ? '就绪' : '加载中'}${music.playing ? '▶' : '⏸'}${Math.floor(music.time)}s`;
    debugBox.textContent = `v${BUILD_TAG} · 引擎${Math.round(loadPct * 100)}% · 摄像头${camOpen ? '开' : '关'} · 帧${dbgFrames} · 音:${a}`;
  }, 400);
}

/* ---------------- 背景音乐 ---------------- */
const musicBtn = $('m-music');
const music = initMusic({
  onChange: ({ playing, wantOn, hasTrack }) => {
    if (!hasTrack) {
      musicBtn.textContent = '🚫';
      return;
    }
    musicBtn.textContent = playing ? '🔊' : wantOn ? '🔈' : '🔇';
    musicBtn.classList.toggle('is-on', playing);
  },
});

// 音频律动：树随音乐呼吸（无音乐时采样返回 null，画面保持原样）
scene.setAudioSampler(() => music.sample());

musicBtn.addEventListener('click', () => {
  const on = music.toggle();
  if (!on) {
    toast('🔇 背景音乐已关闭');
    return;
  }
  // iPhone 侧边静音开关会让网页音频完全没声，这里提示一下
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  setTimeout(() => {
    if (music.playing) {
      toast(isIOS ? '🎵 音乐已开启（iPhone 请确认侧边静音开关已关）' : '🎵 背景音乐已开启');
    } else if (!music.ready) {
      toast('🎵 还在下载音乐，稍等几秒会自动播放');
    } else {
      toast('🎵 已开启，点一下画面任意处开始播放');
    }
  }, 400);
});

// 一键圣诞贺卡
const posterBtn = $('m-poster');
posterBtn.addEventListener('click', async () => {
  posterBtn.disabled = true;
  toast('🎴 正在生成贺卡…');
  try {
    const how = await makePoster({ scene });
    toast(how === 'shared' ? '🎴 贺卡已分享' : '🎴 贺卡已保存');
  } catch (err) {
    console.error('poster failed:', err);
    toast('⚠️ 贺卡生成失败，请重试');
  } finally {
    posterBtn.disabled = false;
  }
});

/* ---------------- 引擎预加载 ---------------- */
// 摄像头授权和引擎下载是两件事：先把 10MB 引擎在后台下完，
// 用户点开小窗时几乎立刻可用（不然就要干等一两分钟）。
function warmupEngine() {
  if (!secureOK) return;
  els.camStatus.textContent = '预加载引擎…';
  tracker.preload().then((ok) => {
    if (camOpen) return;
    els.camStatus.textContent = ok ? '点击开启手势' : '引擎准备失败';
  });
}

/* ---------------- 照片管理 ---------------- */
initPhotoManager({
  onUpdated: (sources) => scene.photoTree.setSources(sources),
  onShow: () => applyFormation('photoWall', '🖼️ 照片已更新'),
});

/* ---------------- 启动 ---------------- */
applyTheme('classic', false);
updatePhotoUI();
intro.start();

window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' && photoMode) photoNext();
  else if (e.key === 'ArrowLeft' && photoMode) photoPrev();
  else if (e.key === 'Escape' && photoMode) applyFormation('tree');
});

/* ---------------- 陀螺仪视差 ----------------
 * 手机轻轻转动，树有轻微的侧倾视差（摇一摇有惊喜）。
 * iOS 13+ 需要用户在任意点击里授权一次；其他平台直接监听。 */
let gyroTilt = 0;
(function initGyro() {
  const onOrient = (e) => {
    if (e.gamma == null) return;
    const g = Math.max(-45, Math.min(45, e.gamma));
    gyroTilt = -g / 45; // -1 ~ 1
  };
  if (
    typeof DeviceOrientationEvent !== 'undefined' &&
    typeof DeviceOrientationEvent.requestPermission === 'function'
  ) {
    const ask = () => {
      window.removeEventListener('pointerdown', ask);
      DeviceOrientationEvent.requestPermission()
        .then((s) => {
          if (s === 'granted') window.addEventListener('deviceorientation', onOrient);
        })
        .catch(() => {});
    };
    window.addEventListener('pointerdown', ask);
  } else if ('DeviceOrientationEvent' in window) {
    window.addEventListener('deviceorientation', onOrient);
  }
})();

// 每帧把陀螺仪倾斜叠到树的滚转上（rootGroup.rotation.z 没有其他代码占用）
scene.onFrame = ((prev) => (dt) => {
  prev?.(dt);
  const target = gyroTilt * 0.07;
  scene.rootGroup.rotation.z += (target - scene.rootGroup.rotation.z) * Math.min(1, dt * 4);
})(scene.onFrame);

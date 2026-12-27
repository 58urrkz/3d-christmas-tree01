import './style.css';
import { TreeScene } from './treeScene.js';
import { HandGestureTracker, GESTURE_META } from './handTracker.js';
import { THEMES, THEME_ORDER } from './themes.js';
import { IntroSequence } from './intro.js';
import { initPhotoManager } from './photoManager.js';
import { initMusic } from './audio.js';
import { makePoster } from './poster.js';
import { installBootGuard } from './bootGuard.js';

installBootGuard();

const container = document.getElementById('canvas-container');
const scene = new TreeScene(container);

// UI Elements
const themeGlowEl = document.getElementById('theme-glow');
const toastEl = document.getElementById('toast');
const cameraDotEl = document.getElementById('camera-dot');
const gestureStatusTextEl = document.getElementById('gesture-status-text');
const themeDotEl = document.getElementById('theme-dot');
const themeStatusTextEl = document.getElementById('theme-status-text');

const toggleCameraBtn = document.getElementById('toggle-camera-btn');
const cameraPlaceholder = document.getElementById('camera-placeholder');
const videoEl = document.getElementById('webcam-video');
const handCanvasEl = document.getElementById('hand-canvas');

const legendCard = document.getElementById('legend-card');
const toggleLegendBtn = document.getElementById('toggle-legend-btn');
const gestureListItems = document.querySelectorAll('#gesture-list li');

const formationButtons = document.querySelectorAll('[data-formation]');
const themeButtons = document.querySelectorAll('[data-theme]');
const photoHintEl = document.getElementById('photo-hint');
const photoCounterEl = document.getElementById('photo-counter');
const photoPrevBtn = document.getElementById('photo-prev');
const photoNextBtn = document.getElementById('photo-next');

const fireworkBtn = document.getElementById('firework-btn');
const autorotateBtn = document.getElementById('autorotate-btn');
const hideHudBtn = document.getElementById('hide-hud-btn');
const showHudBtn = document.getElementById('show-hud-btn');

const welcomeModal = document.getElementById('welcome-modal');
const welcomeStartCamBtn = document.getElementById('welcome-start-cam');
const welcomeSkipBtn = document.getElementById('welcome-skip');

const introOverlay = document.getElementById('intro-overlay');
const introTitleEl = document.getElementById('intro-title');
const introSkipBtn = document.getElementById('intro-skip');
const replayBtn = document.getElementById('replay-btn');
const introFlashEl = document.getElementById('intro-flash');

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add('hidden');
  }, 1900);
}

/* ---------- 开场展示序列 ---------- */
let introSkipped = false;

const intro = new IntroSequence({
  treeScene: scene,
  onStage: (stage) => {
    if (stage === 'start') {
      document.body.classList.add('intro-playing');
      introTitleEl.classList.remove('show');
      introSkipBtn.classList.remove('hidden');
      welcomeModal.classList.add('hidden');
    } else if (stage === 'title') {
      introTitleEl.classList.add('show');
    } else if (stage === 'title-out') {
      introTitleEl.classList.remove('show');
    } else if (stage === 'hud') {
      document.body.classList.remove('intro-playing');
    } else if (stage === 'done') {
      document.body.classList.remove('intro-playing');
      introTitleEl.classList.remove('show');
      introSkipBtn.classList.add('hidden');
      if (!introSkipped) {
        // 相机闪光彩蛋（仅自然播完时触发，跳过/重播收尾不闪）
        introFlashEl.classList.remove('play');
        void introFlashEl.offsetWidth;
        introFlashEl.classList.add('play');
        showToast('🖱️ 拖拽旋转 · 右上「开启镜头」可隔空手势操控');
      }
      introSkipped = false;
    }
  },
});

scene.onFrame = (dt) => intro.update(dt);

introSkipBtn.addEventListener('click', () => {
  introSkipped = true;
  intro.finish();
});

replayBtn.addEventListener('click', () => {
  welcomeModal.classList.add('hidden');
  introSkipped = true;
  intro.start();
});

function updatePhotoUI() {
  const inPhoto = scene.currentFormation === 'photoWall';
  document.body.classList.toggle('photo-mode', inPhoto);
  if (inPhoto) {
    const { index, total } = scene.photoTree.info;
    photoCounterEl.textContent = `${index} / ${total}`;
  }
}

function applyFormation(formationId, sourceLabel = '') {
  scene.setFormation(formationId);
  formationButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.formation === formationId);
  });
  updatePhotoUI();
  if (sourceLabel) showToast(sourceLabel);
}

function photoNext() {
  const { index, total } = scene.nextPhoto();
  photoCounterEl.textContent = `${index} / ${total}`;
  showToast(`🖼️ 第 ${index} / ${total} 张`);
}

function photoPrev() {
  const { index, total } = scene.prevPhoto();
  photoCounterEl.textContent = `${index} / ${total}`;
  showToast(`🖼️ 第 ${index} / ${total} 张`);
}

function photoZoom() {
  const zoomed = scene.togglePhotoZoom();
  showToast(zoomed ? '🔍 放大查看' : '🔍 恢复原尺寸');
}

function applyTheme(themeId, announce = false) {
  const theme = THEMES[themeId];
  if (!theme) return;
  scene.setTheme(themeId);
  tracker.setAccentColor(theme.badge);

  themeDotEl.style.background = theme.badge;
  themeDotEl.style.boxShadow = `0 0 8px ${theme.badge}`;
  themeStatusTextEl.textContent = theme.name;
  themeGlowEl.style.background = `radial-gradient(circle at 50% 54%, ${theme.bgGlow}, transparent 58%)`;

  themeButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.theme === themeId);
  });
  if (announce) showToast(`🎨 切换主题：${theme.name}`);
}

function cycleTheme() {
  const idx = THEME_ORDER.indexOf(scene.currentTheme);
  const next = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
  applyTheme(next, true);
}

let lastTriggeredGesture = 'none';
let lastPointTriggerTime = 0;
let lastThumbFireworkTime = 0;
let cameraActive = false;

/* 张掌蓄力：保持 450ms 才炸开星云，顺带过滤误触 */
const chargeRing = document.getElementById('charge-ring');
let openChargeStart = 0;
const OPEN_CHARGE_MS = 450;

function hideCharge() {
  chargeRing.classList.add('hidden');
  openChargeStart = 0;
}

function showCharge(x, y, p) {
  chargeRing.classList.remove('hidden');
  chargeRing.style.left = `${x * window.innerWidth}px`;
  chargeRing.style.top = `${y * window.innerHeight}px`;
  chargeRing.style.setProperty('--p', `${Math.round(p * 360)}deg`);
}

const tracker = new HandGestureTracker({
  videoEl,
  canvasEl: handCanvasEl,
  onStatus: (state, msg) => {
    cameraDotEl.className = 'pill-dot';
    if (state === 'active') {
      cameraDotEl.classList.add('active');
      cameraPlaceholder.classList.add('hidden');
      toggleCameraBtn.textContent = '关闭镜头';
      toggleCameraBtn.classList.add('active');
      cameraActive = true;
    } else if (state === 'loading' || state === 'requesting') {
      cameraDotEl.classList.add('loading');
    } else {
      cameraPlaceholder.classList.remove('hidden');
      toggleCameraBtn.textContent = '开启镜头';
      toggleCameraBtn.classList.remove('active');
      cameraActive = false;
    }
    gestureStatusTextEl.textContent = msg;
  },
  onResult: (res) => {
    scene.updateHandState(res);

    // Highlight active gesture in legend
    gestureListItems.forEach((li) => {
      li.classList.toggle('active', res.active && li.dataset.gesture === res.gesture);
    });

    if (!res.active) {
      if (cameraActive) {
        gestureStatusTextEl.textContent = '未检测到手掌 · 请将手放在镜头前';
      }
      lastTriggeredGesture = 'none';
      hideCharge();
      return;
    }

    const meta = GESTURE_META[res.gesture] || GESTURE_META.none;
    gestureStatusTextEl.textContent = `${meta.icon} ${meta.label}`;

    const now = performance.now();

    // 张开手掌（非照片模式）：蓄力 450ms → 星云炸开 + 一发烟花
    if (res.gesture === 'open' && scene.currentFormation !== 'photoWall') {
      if (lastTriggeredGesture !== 'open') {
        if (!openChargeStart) openChargeStart = now;
        const p = Math.min(1, (now - openChargeStart) / OPEN_CHARGE_MS);
        showCharge(res.x, res.y, p);
        if (p >= 1) {
          lastTriggeredGesture = 'open';
          hideCharge();
          applyFormation('nebula', '🖐️ 蓄力完成 · 星云粒子散开');
          scene.triggerFirework(1);
        }
      }
      return;
    }
    hideCharge();

    if (res.gesture !== lastTriggeredGesture) {
      lastTriggeredGesture = res.gesture;

      // 照片展示模式：手势用来翻页 / 放大 / 退出
      if (scene.currentFormation === 'photoWall') {
        if (res.gesture === 'point') {
          photoNext();
        } else if (res.gesture === 'victory') {
          photoPrev();
        } else if (res.gesture === 'pinch') {
          photoZoom();
        } else if (res.gesture === 'open') {
          applyFormation('tree', '🖐️ 回到圣诞树');
        } else if (res.gesture === 'thumb_up') {
          scene.triggerFirework(3);
          showToast('🎆 烟花绽放');
        } else if (res.gesture === 'fist') {
          applyFormation('tree', '✊ 回到圣诞树');
        }
        return;
      }

      if (res.gesture === 'fist') {
        applyFormation('tree', '✊ 握拳 · 聚拢 3D 圣诞树');
      } else if (res.gesture === 'open') {
        applyFormation('nebula', '🖐️ 张开手掌 · 星云粒子散开');
      } else if (res.gesture === 'pinch') {
        applyFormation('heart', '🤏 捏合 · 梦幻 3D 粒子爱心');
      } else if (res.gesture === 'ok') {
        applyFormation('photoWall', '👌 OK 手势 · 照片从树里飞出来了');
      } else if (res.gesture === 'victory') {
        applyFormation('text', '✌️ 剪刀手 · 圣诞快乐');
      } else if (res.gesture === 'thumb_up') {
        applyFormation('snowflake', '👍 点赞 · 水晶雪花 & 烟花绽放');
        if (now - lastThumbFireworkTime > 1200) {
          scene.triggerFirework(3, { launch: true });
          lastThumbFireworkTime = now;
        }
      } else if (res.gesture === 'point') {
        if (now - lastPointTriggerTime > 1300) {
          cycleTheme();
          lastPointTriggerTime = now;
        }
      }
    }
  },
});

async function startCameraWithFallback() {
  try {
    await tracker.start();
    showToast('📷 摄像头已开启！试试握拳或张开手掌吧');
  } catch (err) {
    console.error('Camera start failed:', err);
    cameraDotEl.className = 'pill-dot';
    gestureStatusTextEl.textContent = '无法访问摄像头 · 已切换鼠标操控';
    showToast('⚠️ 未检测到摄像头或权限被拒绝，可用鼠标和底部按钮交互');
  }
}

toggleCameraBtn.addEventListener('click', () => {
  if (cameraActive) {
    tracker.stop();
    showToast('📷 摄像头已关闭');
  } else {
    startCameraWithFallback();
  }
});

toggleLegendBtn.addEventListener('click', () => {
  const collapsed = legendCard.classList.toggle('collapsed');
  toggleLegendBtn.textContent = collapsed ? '展开' : '收起';
});

formationButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    applyFormation(btn.dataset.formation, `✨ 切换形态：${btn.textContent.trim()}`);
  });
});

themeButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    applyTheme(btn.dataset.theme, true);
  });
});

fireworkBtn.addEventListener('click', () => {
  scene.triggerFirework(3, { launch: true });
  showToast('🎆 节日烟花绽放！');
});

photoPrevBtn.addEventListener('click', photoPrev);
photoNextBtn.addEventListener('click', photoNext);

autorotateBtn.addEventListener('click', () => {
  const next = !scene.autoRotate;
  scene.setAutoRotate(next);
  autorotateBtn.classList.toggle('active', next);
});

function setHudHidden(hidden) {
  document.body.classList.toggle('hud-hidden', hidden);
  showHudBtn.classList.toggle('hidden', !hidden);
}

hideHudBtn.addEventListener('click', () => setHudHidden(true));
showHudBtn.addEventListener('click', () => setHudHidden(false));

welcomeStartCamBtn.addEventListener('click', () => {
  welcomeModal.classList.add('hidden');
  startCameraWithFallback();
});

welcomeSkipBtn.addEventListener('click', () => {
  welcomeModal.classList.add('hidden');
  showToast('🖱️ 拖拽旋转视角，点击下方按钮切换粒子特效');
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (intro.active) return; // 开场动画期间不响应快捷键
  if (e.key === '1') applyFormation('tree', '🎄 经典圣诞树');
  else if (e.key === '2') applyFormation('nebula', '🌌 星云散开');
  else if (e.key === '3') applyFormation('heart', '💖 梦幻爱心');
  else if (e.key === '4') applyFormation('text', '💌 圣诞快乐');
  else if (e.key === '5') applyFormation('snowflake', '❄️ 水晶雪花');
  else if (e.key.toLowerCase() === 'p') {
    const next = scene.currentFormation === 'photoWall' ? 'tree' : 'photoWall';
    applyFormation(next, next === 'photoWall' ? '🖼️ 照片展示' : '🎄 回到圣诞树');
  }
  else if (e.key === 'ArrowRight' && scene.currentFormation === 'photoWall') {
    photoNext();
  } else if (e.key === 'ArrowLeft' && scene.currentFormation === 'photoWall') {
    photoPrev();
  } else if (e.key.toLowerCase() === 'z' && scene.currentFormation === 'photoWall') {
    photoZoom();
  } else if (e.key.toLowerCase() === 't') cycleTheme();
  else if (e.key === ' ') {
    e.preventDefault();
    scene.triggerFirework(3, { launch: true });
  } else if (e.key.toLowerCase() === 'h') {
    setHudHidden(!document.body.classList.contains('hud-hidden'));
  }
});

// Initialize default theme styling
applyTheme('classic', false);

// 背景音乐
const musicBtn = document.getElementById('music-btn');
const music = initMusic({
  onChange: ({ playing, wantOn, hasTrack }) => {
    if (!hasTrack) {
      musicBtn.textContent = '🚫 无音乐';
      musicBtn.title = '没有找到音乐文件';
      return;
    }
    musicBtn.textContent = playing ? '🔊 音乐' : wantOn ? '🔈 音乐' : '🔇 音乐';
    musicBtn.classList.toggle('active', playing);
  },
});

musicBtn.addEventListener('click', () => {
  const on = music.toggle();
  showToast(on ? '🎵 背景音乐已开启' : '🔇 背景音乐已关闭');
});

// 音频律动：树随音乐呼吸（无音乐时采样返回 null，画面保持原样）
scene.setAudioSampler(() => music.sample());

// 一键圣诞贺卡
const posterBtn = document.getElementById('poster-btn');
posterBtn.addEventListener('click', async () => {
  posterBtn.disabled = true;
  showToast('🎴 正在生成贺卡…');
  try {
    const how = await makePoster({ scene });
    showToast(how === 'shared' ? '🎴 贺卡已分享' : '🎴 贺卡已保存到下载');
  } catch (err) {
    console.error('poster failed:', err);
    showToast('⚠️ 贺卡生成失败，请重试');
  } finally {
    posterBtn.disabled = false;
  }
});

// 照片管理：在线上传 / 本地保存 / 清空重选
initPhotoManager({
  onUpdated: (sources) => scene.photoTree.setSources(sources),
  onShow: () => applyFormation('photoWall', '🖼️ 照片已更新'),
});

// 进场即播放开场动画（?skipintro=1 直接跳到最终状态，便于测试/老用户）
updatePhotoUI();
if (new URLSearchParams(location.search).has('skipintro')) {
  introSkipped = true;
  welcomeModal.classList.add('hidden');
  intro.finish();
} else {
  intro.start();
}

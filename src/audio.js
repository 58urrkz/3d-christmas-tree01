/**
 * 背景音乐
 * ------------------------------------------------------------
 * 浏览器不允许无交互自动播放带声音的音频，所以策略是：
 *   1. 页面加载后先把整首歌下载完（避免边下边放出"一卡一卡"）
 *   2. 用户第一次点击 / 触摸 / 按键时开始播放
 *   3. 开关状态记在 localStorage，下次沿用
 *   4. 切到后台标签页自动暂停，回来再继续
 */

const BASE = import.meta.env.BASE_URL;
const SOURCES = [`${BASE}music/xmas-star.mp3`, `${BASE}music/xmas-star.wav`];
const PREF_KEY = 'xmas-music';
const TARGET_VOLUME = 0.32;

export function initMusic({ onChange } = {}) {
  const audio = new Audio();
  audio.loop = true;
  audio.preload = 'auto';
  audio.volume = 0;

  let hasTrack = false;
  let ready = false;
  let playing = false;
  let unlocked = false;
  let wantOn = localStorage.getItem(PREF_KEY) !== 'off';
  let fadeTimer = null;
  let blobUrl = null;
  let srcIndex = 0;

  const emit = () => onChange?.({ playing, hasTrack, wantOn, ready });

  /**
   * 把音频整段抓成 Blob 再播。
   * 直接用 <audio src> 边下边播时，网络一抖就会卡；
   * 先下完（2~3MB）再播放，之后完全是本地数据，不会卡。
   */
  async function prepare(index = 0) {
    srcIndex = index;
    try {
      const res = await fetch(SOURCES[index]);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      blobUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/mpeg' }));
      audio.src = blobUrl;
      audio.load();
      await waitCanPlay();
      hasTrack = true;
      ready = true;
      emit();
      if (wantOn && unlocked) play();
    } catch {
      // 下载失败就退回直连（可能是 wav 或网络问题）
      if (index < SOURCES.length - 1) {
        prepare(index + 1);
        return;
      }
      audio.src = SOURCES[index];
      audio.load();
      hasTrack = false;
      emit();
    }
  }

  function waitCanPlay() {
    return new Promise((resolve, reject) => {
      const ok = () => {
        cleanup();
        resolve();
      };
      const fail = () => {
        cleanup();
        reject(new Error('decode failed'));
      };
      const cleanup = () => {
        audio.removeEventListener('canplaythrough', ok);
        audio.removeEventListener('error', fail);
        clearTimeout(timer);
      };
      const timer = setTimeout(() => {
        cleanup();
        resolve(); // 超时也算可用，避免卡在"准备中"
      }, 15000);
      audio.addEventListener('canplaythrough', ok, { once: true });
      audio.addEventListener('error', fail, { once: true });
    });
  }

  function fadeTo(target, duration = 900) {
    clearInterval(fadeTimer);
    const from = audio.volume;
    const start = performance.now();
    fadeTimer = setInterval(() => {
      const p = Math.min(1, (performance.now() - start) / duration);
      audio.volume = Math.max(0, Math.min(1, from + (target - from) * p));
      if (p >= 1) clearInterval(fadeTimer);
    }, 40);
  }

  async function play() {
    if (playing) return true;
    if (!ready) {
      wantOn = true;
      return false;
    }
    try {
      audio.volume = 0;
      await audio.play();
      playing = true;
      fadeTo(TARGET_VOLUME);
      emit();
      return true;
    } catch {
      playing = false;
      emit();
      return false;
    }
  }

  function pause() {
    if (!playing) return;
    playing = false;
    fadeTo(0, 500);
    setTimeout(() => {
      if (!playing) audio.pause();
    }, 520);
    emit();
  }

  /** 用户第一次交互时解锁播放 */
  function unlock() {
    if (unlocked) return;
    unlocked = true;
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
    window.removeEventListener('touchstart', unlock);
    if (wantOn) play();
  }

  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  window.addEventListener('touchstart', unlock, { passive: true });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (playing) {
        audio.pause();
        playing = false;
        emit();
      }
    } else if (wantOn && unlocked && ready && !playing) {
      audio.play().then(() => {
        playing = true;
        fadeTo(TARGET_VOLUME);
        emit();
      }).catch(() => {});
    }
  });

  function toggle() {
    wantOn = !wantOn;
    localStorage.setItem(PREF_KEY, wantOn ? 'on' : 'off');
    unlocked = true;
    if (wantOn) play();
    else pause();
    return wantOn;
  }

  function setEnabled(on) {
    if (on === wantOn) return;
    toggle();
  }

  prepare(0);

  return {
    toggle,
    setEnabled,
    play,
    pause,
    get playing() {
      return playing;
    },
    get hasTrack() {
      return hasTrack;
    },
    get ready() {
      return ready;
    },
    get wantOn() {
      return wantOn;
    },
  };
}

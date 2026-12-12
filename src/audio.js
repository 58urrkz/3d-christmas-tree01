/**
 * 背景音乐
 * ------------------------------------------------------------
 * 浏览器不允许无交互自动播放带声音的音频，所以策略是：
 *   1. 页面加载后先"待命"，不主动播；
 *   2. 用户第一次点击 / 触摸 / 按键时立刻开始播放（这一次算交互授权）；
 *   3. 右上角/底部有开关，状态记在 localStorage，下次沿用；
 *   4. 切到后台标签页自动暂停，回来再继续，省电。
 */

// 优先用你自己放的 mp3（同名即可），没有就用内置的公有领域铃声（wav）
const BASE = import.meta.env.BASE_URL;
const SOURCES = [`${BASE}music/xmas-star.mp3`, `${BASE}music/xmas-star.wav`];
const PREF_KEY = 'xmas-music';
const TARGET_VOLUME = 0.32;

export function initMusic({ onChange } = {}) {
  const audio = new Audio();
  let srcIndex = 0;
  audio.src = SOURCES[0];
  audio.loop = true;
  audio.preload = 'auto';
  audio.volume = 0;

  let hasTrack = false;
  let playing = false;
  let unlocked = false;
  let wantOn = localStorage.getItem(PREF_KEY) !== 'off';
  let fadeTimer = null;

  const emit = () => onChange?.({ playing, hasTrack, wantOn });

  audio.addEventListener('canplaythrough', () => {
    hasTrack = true;
    emit();
  }, { once: true });

  audio.addEventListener('error', () => {
    // 第一个源放不出来（比如没放 mp3）就换下一个
    if (srcIndex < SOURCES.length - 1) {
      srcIndex += 1;
      audio.src = SOURCES[srcIndex];
      audio.load();
      return;
    }
    hasTrack = false;
    playing = false;
    emit();
  });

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
    try {
      audio.volume = 0;
      await audio.play();
      playing = true;
      fadeTo(TARGET_VOLUME);
      emit();
      return true;
    } catch {
      // 仍被自动播放策略拦下，等下一次交互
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

  window.addEventListener('pointerdown', unlock, { once: false });
  window.addEventListener('keydown', unlock);
  window.addEventListener('touchstart', unlock, { passive: true });

  // 页面隐藏时暂停，回来继续
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (playing) {
        audio.pause();
        playing = false;
        emit();
      }
    } else if (wantOn && unlocked && !playing) {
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
    get wantOn() {
      return wantOn;
    },
  };
}

/**
 * 背景音乐
 * ------------------------------------------------------------
 * 关键点：
 *   1. 先把整首歌下载成 Blob 再播（避免边下边播的卡顿）
 *   2. 移动端 Safari 的授权很严格：下载完成后自动 play() 会被拒绝，
 *      所以每次触摸都尝试续播（用户点一下就有声）
 *   3. 开关状态记在 localStorage，下次沿用
 *   4. 切后台自动暂停，回来继续
 */

const BASE = import.meta.env.BASE_URL;
const SOURCES = [`${BASE}music/xmas-star.mp3`, `${BASE}music/xmas-star.wav`];
const PREF_KEY = 'xmas-music';
const TARGET_VOLUME = 0.32;

// iOS 16.4+ 支持 audioSession，"playback" 表示按媒体播放处理（静音拨片不会静音）
try {
  if ('audioSession' in navigator) navigator.audioSession.type = 'playback';
} catch {
  /* 老浏览器忽略 */
}

export function initMusic({ onChange } = {}) {
  // iOS 的 <audio> 会被侧边静音拨片静音，<video playsinline> 不会。
  // 播的是纯音频 mp3，用 video 元素只是借它的播放通道。
  const audio = document.createElement('video');
  audio.playsInline = true;
  audio.setAttribute('playsinline', '');
  audio.setAttribute('webkit-playsinline', '');
  audio.preload = 'auto';
  audio.loop = true;
  audio.muted = false;
  audio.controls = false;
  // 注意：不能把媒体元素挪到屏幕外（iOS 会停止解码），放在视口角落、2px、几乎透明
  audio.style.cssText =
    'position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
  audio.setAttribute('disablepictureinpicture', '');
  audio.setAttribute('controlslist', 'nodownload');
  document.body.appendChild(audio);

  let hasTrack = false;
  let ready = false;
  let playing = false;
  let wantOn = localStorage.getItem(PREF_KEY) !== 'off';
  let fadeTimer = null;
  let blobUrl = null;

  const emit = () => onChange?.({ playing, hasTrack, wantOn, ready });

  function setVolume(v) {
    // iOS Safari 会忽略 <audio> 的 volume，这里静默失败即可
    try {
      audio.volume = Math.max(0, Math.min(1, v));
    } catch {
      /* ignore */
    }
  }

  function fadeTo(target, duration = 700) {
    clearInterval(fadeTimer);
    const from = audio.volume;
    const start = performance.now();
    fadeTimer = setInterval(() => {
      const p = Math.min(1, (performance.now() - start) / duration);
      setVolume(from + (target - from) * p);
      if (p >= 1) clearInterval(fadeTimer);
    }, 40);
  }

  function waitCanPlay(timeout = 15000) {
    return new Promise((resolve) => {
      const done = () => {
        cleanup();
        resolve();
      };
      const cleanup = () => {
        audio.removeEventListener('canplaythrough', done);
        audio.removeEventListener('loadeddata', done);
        audio.removeEventListener('error', done);
        clearTimeout(timer);
      };
      const timer = setTimeout(done, timeout);
      audio.addEventListener('canplaythrough', done, { once: true });
      audio.addEventListener('loadeddata', done, { once: true });
      audio.addEventListener('error', done, { once: true });
    });
  }

  async function fetchAsBlob(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    if (!buf.byteLength) throw new Error('empty');
    return URL.createObjectURL(new Blob([buf], { type: 'audio/mpeg' }));
  }

  async function prepare() {
    for (const url of SOURCES) {
      try {
        blobUrl = await fetchAsBlob(url);
        audio.src = blobUrl;
        await waitCanPlay();
        hasTrack = true;
        ready = true;
        emit();
        maybeResume();
        return;
      } catch {
        /* 换下一个音源 */
      }
    }

    // 都下不下来就退回流式播放
    audio.src = SOURCES[0];
    ready = true;
    hasTrack = false;
    emit();
    maybeResume();
  }

  async function play() {
    if (playing || !ready) return false;
    audio.muted = false;
    try {
      if ('audioSession' in navigator) navigator.audioSession.type = 'playback';
    } catch {
      /* ignore */
    }
    setVolume(TARGET_VOLUME);
    try {
      await audio.play();
      playing = true;
      emit();
      return true;
    } catch {
      // 资源还没就绪时 play() 会被 abort，等一帧再试一次
      try {
        await new Promise((r) => setTimeout(r, 120));
        await audio.play();
        playing = true;
        emit();
        return true;
      } catch {
        playing = false;
        emit();
        return false;
      }
    }
  }

  function pause() {
    if (!playing) return;
    playing = false;
    fadeTo(0, 400);
    setTimeout(() => {
      if (!playing) {
        audio.pause();
        setVolume(TARGET_VOLUME);
      }
    }, 420);
    emit();
  }

  /**
   * 每次交互都尝试续播：手机上下载完再 play() 时手势已过期会被拒，
   * 用户再碰一下屏幕就能接上，所以这个监听一直留着。
   */
  function maybeResume() {
    if (!wantOn || !ready || playing || document.hidden) return;
    play();
  }

  window.addEventListener('pointerdown', maybeResume);
  window.addEventListener('touchstart', maybeResume, { passive: true });
  window.addEventListener('keydown', maybeResume);

  audio.addEventListener('playing', () => {
    playing = true;
    emit();
  });
  audio.addEventListener('pause', () => {
    if (!audio.ended) {
      playing = false;
      emit();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (playing) {
        audio.pause();
        playing = false;
        emit();
      }
    } else if (wantOn && ready && !playing) {
      audio.play().then(() => {
        playing = true;
        setVolume(TARGET_VOLUME);
        emit();
      }).catch(() => {});
    }
  });

  function toggle() {
    wantOn = !wantOn;
    localStorage.setItem(PREF_KEY, wantOn ? 'on' : 'off');
    if (wantOn) play();
    else pause();
    return wantOn;
  }

  prepare();

  return {
    toggle,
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
    get loading() {
      return wantOn && !ready;
    },
    get time() {
      return audio.currentTime || 0;
    },
    get duration() {
      return audio.duration || 0;
    },
  };
}

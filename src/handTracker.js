import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export const GESTURE_META = {
  none: { icon: '✨', label: '等待手势', desc: '请将手掌放入镜头中央' },
  fist: { icon: '✊', label: '握拳 · 圣诞树', desc: '聚拢为经典 3D 粒子圣诞树' },
  open: { icon: '🖐️', label: '张开手掌 · 星云', desc: '粒子炸开化作漫天星河，移动手掌旋转视角' },
  pinch: { icon: '🤏', label: '捏合 · 爱心', desc: '聚拢成 3D 跳动粒子爱心' },
  victory: { icon: '✌️', label: '剪刀手 · 祝福', desc: '变换为「圣诞快乐」立体祝福字样' },
  ok: { icon: '👌', label: 'OK · 照片', desc: '把照片粒子从树里召唤出来，平铺展示' },
  point: { icon: '☝️', label: '单指 · 换肤', desc: '切换圣诞树主题配色' },
  thumb_up: { icon: '👍', label: '点赞 · 雪花烟花', desc: '变换水晶雪花并绽放节日烟花' },
};

function dist2D(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function classifyGesture(lm) {
  const wrist = lm[0];
  const palmScale = Math.max(dist2D(wrist, lm[9]), 0.04);

  const isExtended = (tipIdx, pipIdx, mcpIdx) => {
    const tipW = dist2D(lm[tipIdx], wrist);
    const pipW = dist2D(lm[pipIdx], wrist);
    const tipM = dist2D(lm[tipIdx], lm[mcpIdx]);
    return tipW > pipW * 1.12 && tipM > palmScale * 0.55;
  };

  const indexExt = isExtended(8, 6, 5);
  const middleExt = isExtended(12, 10, 9);
  const ringExt = isExtended(16, 14, 13);
  const pinkyExt = isExtended(20, 18, 17);

  const thumbExt =
    dist2D(lm[4], lm[17]) > palmScale * 1.0 &&
    dist2D(lm[4], lm[2]) > palmScale * 0.48;
  const thumbUp =
    thumbExt &&
    lm[4].y < lm[3].y - 0.03 &&
    lm[4].y < lm[2].y - 0.06 &&
    lm[4].y < lm[5].y;

  const pinchDist = dist2D(lm[4], lm[8]) / palmScale;
  const indexAway = dist2D(lm[8], wrist) > palmScale * 0.92;

  // 0. OK 手势：拇指食指成环 + 其余三指张开 → 召唤照片
  if (pinchDist < 0.45 && middleExt && ringExt && pinkyExt) {
    return 'ok';
  }
  // 1. Pinch (thumb + index touching away from palm)
  if (pinchDist < 0.36 && indexAway && !ringExt) {
    return 'pinch';
  }
  // 2. Open Palm (4+ fingers extended)
  if (indexExt && middleExt && ringExt && (pinkyExt || thumbExt)) {
    return 'open';
  }
  // 3. Victory (index + middle)
  if (indexExt && middleExt && !ringExt && !pinkyExt) {
    return 'victory';
  }
  // 4. Single Index Point (only index)
  if (indexExt && !middleExt && !ringExt && !pinkyExt) {
    return 'point';
  }
  // 5. Thumb Up (only thumb pointing up)
  if (thumbUp && !indexExt && !middleExt && !ringExt && !pinkyExt) {
    return 'thumb_up';
  }
  // 6. Fist (all fingers curled)
  if (!indexExt && !middleExt && !ringExt && !pinkyExt) {
    return 'fist';
  }

  return 'none';
}

export class HandGestureTracker {
  constructor({ videoEl, canvasEl, onResult, onStatus }) {
    this.videoEl = videoEl;
    this.canvasEl = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.onResult = onResult;
    this.onStatus = onStatus;

    this.landmarker = null;
    this.stream = null;
    this.running = false;
    this.lastVideoTime = -1;

    this.history = [];
    this.stableGesture = 'none';
    this.smoothX = 0.5;
    this.smoothY = 0.5;
    this.smoothSpread = 1.0;
    this.accentColor = '#22c55e';
  }

  setAccentColor(color) {
    this.accentColor = color;
  }

  /** 支持 SIMD 的浏览器用 internal 版 wasm，否则用 module 版 */
  async _supportsSimd() {
    try {
      return WebAssembly.validate(
        new Uint8Array([
          0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0,
          65, 0, 253, 15, 26, 11,
        ])
      );
    } catch {
      return false;
    }
  }

  /** 单个文件带进度下载；signal 可中断；12 秒没数据判定卡死 */
  async _download(url, onProgress, signal) {
    const res = await fetch(url, { signal, cache: 'force-cache' });
    if (!res.ok) throw new Error('ASSET_MISSING');
    const total = Number(res.headers.get('content-length')) || 0;

    if (!res.body) {
      const buf = await res.arrayBuffer();
      onProgress(buf.byteLength, total || buf.byteLength);
      return;
    }

    const reader = res.body.getReader();
    let got = 0;
    let lastTick = performance.now();
    let rejectStall;
    const stall = new Promise((_, reject) => {
      rejectStall = () => reject(new Error('NETWORK_STALL'));
    });
    const timer = setInterval(() => {
      if (performance.now() - lastTick > 12000) {
        try {
          reader.cancel();
        } catch {
          /* ignore */
        }
        rejectStall();
      }
    }, 1000);

    try {
      for (;;) {
        const { done, value } = await Promise.race([reader.read(), stall]);
        if (done) break;
        got += value.byteLength;
        lastTick = performance.now();
        onProgress(got, total || got + 1);
      }
    } finally {
      clearInterval(timer);
    }
  }

  /**
   * wasm 同时从 CDN 和本站下载，用先到的那个（CDN 有 gzip，通常快很多），
   * 慢的那条直接中断，不浪费流量。
   */
  async _raceWasm(cdnUrl, localUrl, onProgress) {
    const withSignal = (url) => {
      const ctrl = new AbortController();
      return { ctrl, p: this._download(url, onProgress, ctrl.signal) };
    };
    const a = withSignal(cdnUrl);
    const b = withSignal(localUrl);

    try {
      const winner = await Promise.any([
        a.p.then(() => 'cdn'),
        b.p.then(() => 'local'),
      ]);
      (winner === 'cdn' ? b : a).ctrl.abort();
      return winner;
    } catch {
      throw new Error('NETWORK_STALL');
    }
  }

  /** 给异步操作加超时，避免某些浏览器挂死不出结果 */
  _timeout(promise, ms, code) {
    let timer = null;
    const guard = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(code)), ms);
    });
    return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
  }

  async init() {
    if (this.landmarker) return;
    this.onStatus?.('loading', '正在加载手势识别引擎...');

    const base = import.meta.env.BASE_URL || './';
    const wasmRoot = `${base}wasm`;
    const modelPath = `${base}models/hand_landmarker.task`;

    // 1) wasm：CDN 与本站并行下载，谁先到用谁（CDN 有 gzip，能省一大半流量）
    const simd = await this._supportsSimd();
    const wasmFile = simd ? 'vision_wasm_internal.wasm' : 'vision_wasm_module_internal.wasm';
    const cdnRoot = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';

    let wasmBase = wasmRoot;
    let cdnOK = false;
    try {
      const winner = await this._raceWasm(
        `${cdnRoot}/${wasmFile}`,
        `${wasmRoot}/${wasmFile}`,
        (got, total) => this.onProgress?.(Math.min(0.65, (got / total) * 0.65))
      );
      cdnOK = winner === 'cdn';
      wasmBase = cdnOK ? cdnRoot : wasmRoot;
    } catch {
      // 两条都失败，仍让 MediaPipe 自己再试一次本站
    }

    // 2) 模型只能从本站下载（7.5MB）
    try {
      await this._download(modelPath, (got, total) => {
        this.onProgress?.(0.65 + Math.min(0.34, (got / total) * 0.34));
      });
    } catch {
      /* 交给 FilesetResolver 之后的流程处理 */
    }
    this.onProgress?.(1);
    this.onStatus?.('loading', cdnOK ? '引擎已缓存，正在初始化...' : '正在初始化引擎...');

    const vision = await this._timeout(
      FilesetResolver.forVisionTasks(wasmBase),
      90000,
      'ENGINE_TIMEOUT'
    );

    const build = (delegate) =>
      HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: modelPath, delegate },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.55,
      });

    // iOS 上 GPU delegate 经常"挂住不返回"（不报错也不完成），直接走 CPU 更稳
    const ua = navigator.userAgent || '';
    const isIOS =
      /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    if (!isIOS) {
      try {
        this.landmarker = await this._timeout(build('GPU'), 15000, 'GPU_TIMEOUT');
        return;
      } catch {
        // GPU 超时或失败 → 退回 CPU
      }
    }

    this.landmarker = await this._timeout(build('CPU'), 60000, 'ENGINE_TIMEOUT');
  }

  /**
   * 先要摄像头、再加载识别引擎。
   * 顺序不能反：iOS Safari 要求 getUserMedia 必须发生在用户点击的同步调用链里，
   * 一旦先 await 下载 wasm（几秒），手势上下文就失效，会直接抛 NotAllowedError。
   */
  async requestCamera() {
    if (this.stream) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('NO_MEDIA_API');
    }

    this.onStatus?.('requesting', '正在请求摄像头权限...');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
        audio: false,
      });
    } catch (err) {
      const name = err && err.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') throw new Error('PERMISSION_DENIED');
      if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new Error('NO_CAMERA');
      if (name === 'NotReadableError') throw new Error('CAMERA_BUSY');
      throw err;
    }

    this.videoEl.srcObject = this.stream;
    this.videoEl.muted = true;
    try {
      await this.videoEl.play();
    } catch {
      // 部分浏览器（尤其 iOS）此时还没解码出首帧，等 loadedmetadata 再播一次
      await new Promise((resolve) => {
        const done = () => resolve();
        this.videoEl.addEventListener('loadedmetadata', () => {
          this.videoEl.play().catch(() => {}).finally(done);
        }, { once: true });
        setTimeout(done, 3000);
      });
    }
  }

  /** 预加载识别引擎（可以在用户点开镜头之前先跑起来，减少等待） */
  async preload() {
    try {
      await this.init();
      return true;
    } catch {
      return false;
    }
  }

  async start() {
    await this.requestCamera();
    await this.init();

    this.canvasEl.width = this.videoEl.videoWidth || 320;
    this.canvasEl.height = this.videoEl.videoHeight || 240;

    this.running = true;
    this.onStatus?.('active', '摄像头已开启 · 手势识别中');
    this._loop();
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this._raf);
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this.videoEl.srcObject = null;
    this.ctx.clearRect(0, 0, this.canvasEl.width, this.canvasEl.height);
    this.history = [];
    this.stableGesture = 'none';
    this.onResult?.({ active: false, gesture: 'none', x: 0.5, y: 0.5, spread: 1.0 });
    this.onStatus?.('stopped', '摄像头已关闭');
  }

  _loop() {
    if (!this.running) return;
    this._raf = requestAnimationFrame(() => this._loop());

    if (this.videoEl.readyState < 2) return;
    const now = performance.now();

    // 检测限流：手势识别每帧都跑会把主线程吃满（表现为音乐一卡一卡），
    // 16~18fps 对识别足够，手感和声音都稳。
    if (now - (this.lastDetectAt || 0) < 55) return;

    if (this.videoEl.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = this.videoEl.currentTime;
    this.lastDetectAt = now;

    const results = this.landmarker.detectForVideo(this.videoEl, now);
    this._drawPreview(results);

    if (results.landmarks && results.landmarks.length > 0) {
      const lm = results.landmarks[0];
      const rawGesture = classifyGesture(lm);

      this.history.push(rawGesture);
      if (this.history.length > 6) this.history.shift();

      // Majority vote for rock-solid gesture stability
      const counts = {};
      for (const g of this.history) {
        counts[g] = (counts[g] || 0) + 1;
      }
      let best = this.stableGesture;
      let bestCount = 0;
      for (const [g, c] of Object.entries(counts)) {
        if (c > bestCount) {
          best = g;
          bestCount = c;
        }
      }
      if (bestCount >= 4) {
        this.stableGesture = best;
      }

      // Mirror X coordinate so it matches the mirrored preview
      const palmX = 1 - lm[9].x;
      const palmY = lm[9].y;
      this.smoothX += (palmX - this.smoothX) * 0.25;
      this.smoothY += (palmY - this.smoothY) * 0.25;

      // Dynamic hand openness factor for subtle scale breathing
      const palmScale = Math.max(dist2D(lm[0], lm[9]), 0.04);
      const avgTipDist =
        (dist2D(lm[8], lm[0]) +
          dist2D(lm[12], lm[0]) +
          dist2D(lm[16], lm[0]) +
          dist2D(lm[20], lm[0])) /
        (4 * palmScale);

      const targetSpread =
        this.stableGesture === 'open'
          ? Math.min(1.22, Math.max(0.92, 0.72 + avgTipDist * 0.2))
          : 1.0;
      this.smoothSpread += (targetSpread - this.smoothSpread) * 0.18;

      this.onResult?.({
        active: true,
        gesture: this.stableGesture,
        rawGesture,
        x: this.smoothX,
        y: this.smoothY,
        spread: this.smoothSpread,
      });
    } else {
      this.history = [];
      this.onResult?.({
        active: false,
        gesture: 'none',
        x: this.smoothX,
        y: this.smoothY,
        spread: 1.0,
      });
    }
  }

  _drawPreview(results) {
    const { width, height } = this.canvasEl;
    const ctx = this.ctx;
    ctx.save();
    ctx.clearRect(0, 0, width, height);

    // Draw mirrored webcam feed
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(this.videoEl, 0, 0, width, height);

    if (results.landmarks && results.landmarks.length > 0) {
      const lm = results.landmarks[0];

      // Connections
      ctx.strokeStyle = this.accentColor;
      ctx.lineWidth = 2.2;
      ctx.shadowColor = this.accentColor;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        ctx.moveTo(lm[a].x * width, lm[a].y * height);
        ctx.lineTo(lm[b].x * width, lm[b].y * height);
      }
      ctx.stroke();

      // Keypoints
      ctx.shadowBlur = 6;
      for (let i = 0; i < lm.length; i++) {
        const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
        ctx.fillStyle = isTip ? '#fef08a' : '#ffffff';
        ctx.beginPath();
        ctx.arc(lm[i].x * width, lm[i].y * height, isTip ? 4 : 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

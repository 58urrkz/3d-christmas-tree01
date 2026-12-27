import * as THREE from 'three';
import { toTexture } from './photoFlow.js';

/**
 * 藏在圣诞树粒子里的照片
 * ------------------------------------------------------------
 * 两种状态：
 *   tree  —— 做成宝丽来小相片，随机嵌在树身的粒子堆里（近处亮、深处暗）
 *   focus —— 照片从树里飞出来，当前这张放大居中，两侧各排两张，
 *            用手势一张一张切换 / 放大
 * 其他形态（星云、爱心、文字、雪花）照片整体淡出，不会傻挂在空中。
 */

const CARD_TEX_W = 384;
const CARD_TEX_H = 480;

// 与 shapes.js 一致的锥体参数
const TREE_BOTTOM = -3.9;
const TREE_HEIGHT = 8.4;
const MAX_BASE_RADIUS = 3.35;
const TIERS = 9;

const CONFIG = {
  maxCards: 120, // 照片很多时也能逐张浏览
  treeCards: 28, // 树上最多挂几张（showInTree 打开时才生效）
  // 是否让照片直接挂在树上：false = 平时完全看不见，用手势召唤出来
  showInTree: false,
  heightMin: -3.4,
  heightMax: 3.95,
  sizeMin: 0.44,
  sizeMax: 0.72,

  // 照片展示区
  stageY: 1.05,
  focusZ: 4.1,
  focusH: 4.0,
  zoomH: 5.9,
  side1: { h: 2.45, dx: 3.15, dz: 0.75, rot: 0.4 },
  side2: { h: 1.62, dx: 5.35, dz: 1.6, rot: 0.62 },
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawCover(ctx, img, x, y, w, h) {
  const ir = img.width / img.height;
  const tr = w / h;
  let sw = img.width;
  let sh = img.height;
  let sx = 0;
  let sy = 0;
  if (ir > tr) {
    sw = img.height * tr;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / tr;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function cardTexSize(total) {
  if (total > 60) return [256, 320];
  if (total > 24) return [320, 400];
  return [CARD_TEX_W, CARD_TEX_H];
}

function buildPolaroid(source, caption, size) {
  const [W, H] = size;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const pad = Math.round(W * 0.047);
  const photoW = W - pad * 2;
  const photoH = Math.round(H * 0.71);

  ctx.fillStyle = '#cdc4ae';
  ctx.fillRect(0, 0, W, H);

  if (source && source.canvas) {
    drawCover(ctx, source.canvas, pad, pad, photoW, photoH);
  } else {
    ctx.fillStyle = '#233';
    ctx.fillRect(pad, pad, photoW, photoH);
  }

  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(pad + 1, pad + 1, photoW - 2, photoH - 2);

  ctx.fillStyle = '#5a5044';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${Math.round(W * 0.068)}px "Segoe UI", "Microsoft YaHei", sans-serif`;
  const text = (caption || '').length > 12 ? `${caption.slice(0, 11)}…` : caption || '';
  if (text) ctx.fillText(text, W / 2, pad + photoH + (H - pad - photoH) / 2);

  return toTexture(canvas);
}

/** 共享的径向辉光纹理：给 focus 照片加一层柔和背光 */
let _glowTex = null;
function getGlowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(255, 236, 190, 0.85)');
  g.addColorStop(0.45, 'rgba(255, 220, 160, 0.32)');
  g.addColorStop(1, 'rgba(255, 210, 150, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  _glowTex = toTexture(c);
  return _glowTex;
}

export class PhotoTree {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'photo-tree';
    this.cards = [];
    this.reveal = 0; // 0 = 藏在树里，1 = 展示状态
    this.mode = 'tree'; // tree | focus | hidden
    this.focusIndex = 0;
    this.zoom = false;
    this.visible = true;

    this.geometry = new THREE.PlaneGeometry(1, 1);
    this._euler = new THREE.Euler();
    this._qEmb = new THREE.Quaternion();
    this._qTarget = new THREE.Quaternion();
    this._qSpin = new THREE.Quaternion();
    this._m = new THREE.Matrix4();
    this._v = new THREE.Vector3();
    this._camPos = new THREE.Vector3();
  }

  setSources(sources) {
    this._disposeCards();
    const rand = mulberry32(20261226);
    const list = sources && sources.length ? sources : [];
    if (!list.length) return;

    // 照片少时每张多挂一份让树更饱满；照片多时一张一份
    const copies = list.length <= 12 ? 2 : 1;
    const total = Math.min(CONFIG.maxCards, list.length * copies);
    this.focusIndex = Math.min(this.focusIndex, total - 1);

    // 树上只挂前 treeCards 张，其余只在展示时出现（避免树上糊成一片）
    const treeVisibleCount = Math.min(total, CONFIG.treeCards);
    const order = Array.from({ length: total }, (_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }
    const onTree = new Set(order.slice(0, treeVisibleCount));

    const texSizeArr = cardTexSize(total);

    for (let i = 0; i < total; i++) {
      const src = list[i % list.length];

      const t = (i + 0.5) / total;
      const y = CONFIG.heightMin + rand() * (CONFIG.heightMax - CONFIG.heightMin);
      const progress = Math.min(1, Math.max(0, (y - TREE_BOTTOM) / TREE_HEIGHT));

      const tf = progress * TIERS;
      const tierPhase = tf - Math.floor(tf);
      const flare = 0.6 + 0.48 * Math.pow(1 - tierPhase, 1.25);
      const coneR = (1 - progress * 0.95) * MAX_BASE_RADIUS * flare;

      const theta = t * Math.PI * 2 + rand() * 0.55;
      const radial = rand() < 0.55 ? 0.92 + rand() * 0.2 : 0.52 + rand() * 0.32;
      const r = coneR * radial;
      const size = CONFIG.sizeMin + rand() * (CONFIG.sizeMax - CONFIG.sizeMin);
      const depth = radial >= 0.9 ? 0.92 : 0.64;

      // 文件名像哈希值时（手机导出的图常见），改用序号当说明
      const rawCaption = src.caption || '';
      const isHashy = rawCaption.length > 16 || /^[0-9a-f_-]+$/i.test(rawCaption);
      const caption = isHashy ? `第 ${i + 1} 张` : rawCaption;
      const tex = buildPolaroid(src, caption, texSizeArr);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0,
        toneMapped: true,
        color: new THREE.Color(1, 1, 1).multiplyScalar(depth),
        side: THREE.DoubleSide,
        depthWrite: true,
      });
      const mesh = new THREE.Mesh(this.geometry, mat);
      mesh.visible = false;

      // 背光晕：作为子节点跟随卡片的位置/朝向/缩放，只在展示时亮起
      const glowMat = new THREE.MeshBasicMaterial({
        map: getGlowTexture(),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const glow = new THREE.Mesh(this.geometry, glowMat);
      glow.scale.setScalar(1.9);
      glow.position.z = -0.03;
      glow.visible = false;
      mesh.add(glow);

      const card = {
        mesh,
        mat,
        tex,
        depth,
        glow,
        glowMat,
        base: new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r),
        baseEuler: new THREE.Euler(
          (rand() - 0.5) * 0.5,
          theta + Math.PI / 2 + (rand() - 0.5) * 0.9,
          (rand() - 0.5) * 0.8
        ),
        size,
        phase: rand() * Math.PI * 2,
        curOpacity: 0,
        onTree: onTree.has(i),
      };

      mesh.scale.setScalar(size);
      mesh.position.copy(card.base);
      mesh.rotation.copy(card.baseEuler);
      this.group.add(mesh);
      this.cards.push(card);
    }
  }

  /** tree：藏在树里；focus：照片展示；hidden：其他形态时整体收起 */
  setMode(mode) {
    this.mode = mode;
    if (mode === 'tree') this.zoom = false;
  }

  setFocus(index) {
    const n = this.cards.length;
    if (!n) return;
    this.focusIndex = ((index % n) + n) % n;
  }

  next() {
    this.setFocus(this.focusIndex + 1);
  }

  prev() {
    this.setFocus(this.focusIndex - 1);
  }

  toggleZoom() {
    this.zoom = !this.zoom;
  }

  /** 当前聚焦的是第几张 / 共几张，用于界面提示 */
  get info() {
    return { index: this.focusIndex + 1, total: this.cards.length };
  }

  /** 开场用：整体开关（不受 update 覆盖） */
  setVisible(visible) {
    this.visible = visible;
    this.group.visible = visible;
  }

  _roleOffset(i) {
    const n = this.cards.length;
    let d = i - this.focusIndex;
    if (d > n / 2) d -= n;
    if (d < -n / 2) d += n;
    return d;
  }

  update(elapsed, dt, treeYaw, camera) {
    if (!this.cards.length) return;

    const wantReveal = this.mode === 'focus' ? 1 : 0;
    this.reveal += (wantReveal - this.reveal) * Math.min(1, dt * 2.4);
    if (Math.abs(wantReveal - this.reveal) < 0.002) this.reveal = wantReveal;

    const cosY = Math.cos(treeYaw);
    const sinY = Math.sin(treeYaw);
    const followYaw = treeYaw * (1 - this.reveal);

    const focusH = this.zoom ? CONFIG.zoomH : CONFIG.focusH;
    this._camPos.copy(camera.position);
    const p = THREE.MathUtils.smoothstep(this.reveal, 0, 1);

    for (let i = 0; i < this.cards.length; i++) {
      const card = this.cards[i];
      const d = this._roleOffset(i);

      // ---- 展示状态的排布 ----
      let stageH = 0;
      let sx = 0;
      let sz = CONFIG.focusZ;
      let rotY = 0;
      let stageAlpha = 0;

      if (d === 0) {
        stageH = focusH;
        stageAlpha = 1;
      } else if (Math.abs(d) === 1) {
        stageH = CONFIG.side1.h;
        sx = Math.sign(d) * CONFIG.side1.dx;
        sz = CONFIG.focusZ - CONFIG.side1.dz;
        rotY = -Math.sign(d) * CONFIG.side1.rot;
        stageAlpha = 0.9;
      } else if (Math.abs(d) === 2) {
        stageH = CONFIG.side2.h;
        sx = Math.sign(d) * CONFIG.side2.dx;
        sz = CONFIG.focusZ - CONFIG.side2.dz;
        rotY = -Math.sign(d) * CONFIG.side2.rot;
        stageAlpha = 0.7;
      }

      const onStage = stageH > 0.01;

      // ---- 藏树里的位置（跟随树旋转 + 轻微漂浮）----
      const bx = card.base.x * cosY + card.base.z * sinY;
      const bz = -card.base.x * sinY + card.base.z * cosY;
      const by = card.base.y + Math.sin(elapsed * 0.9 + card.phase) * 0.06;

      // ---- 两种状态之间插值 ----
      let targetH = card.size;
      let targetX = bx;
      let targetY = by;
      let targetZ = bz;

      if (onStage) {
        targetH = card.size + (stageH - card.size) * p;
        targetX = bx + (sx - bx) * p;
        targetY = by + (CONFIG.stageY - by) * p;
        targetZ = bz + (sz - bz) * p;
      }

      const k = Math.min(1, dt * (onStage ? 6.5 : 4.5));
      card.mesh.position.x += (targetX - card.mesh.position.x) * k;
      card.mesh.position.y += (targetY - card.mesh.position.y) * k;
      card.mesh.position.z += (targetZ - card.mesh.position.z) * k;
      const s = card.mesh.scale.x + (targetH - card.mesh.scale.x) * k;
      card.mesh.scale.setScalar(s);

      // ---- 朝向 ----
      this._euler.set(card.baseEuler.x, card.baseEuler.y + followYaw, card.baseEuler.z);
      this._qEmb.setFromEuler(this._euler);

      if (p > 0.01 && onStage) {
        this._v.copy(card.mesh.position);
        // Matrix4.lookAt 是相机约定（-Z 朝向目标），参数要反过来，卡片正面才朝镜头
        this._m.lookAt(this._camPos, this._v, camera.up);
        this._qTarget.setFromRotationMatrix(this._m);
        if (rotY !== 0) {
          this._euler.set(0, rotY * p, 0);
          this._qSpin.setFromEuler(this._euler);
          this._qTarget.multiply(this._qSpin);
        }
        this._qEmb.slerp(this._qTarget, p);
      }
      card.mesh.quaternion.slerp(this._qEmb, Math.min(1, dt * 7));

      // ---- 透明度 ----
      const buriedAlpha =
        (card.depth > 0.8 ? 0.95 : 0.82) * (1 - p) * (card.onTree ? 1 : 0) * (CONFIG.showInTree ? 1 : 0);
      const stageAlphaNow = onStage ? stageAlpha * p : 0;
      let target = this.mode === 'hidden' ? 0 : buriedAlpha + stageAlphaNow;
      card.curOpacity += (target - card.curOpacity) * Math.min(1, dt * 6);
      card.mat.opacity = card.curOpacity;
      card.mesh.visible = card.curOpacity > 0.02;

      // 背光晕只在 focus 展示时亮起，树形态/隐藏态不发光
      const glowOn = this.mode === 'focus' && card.mesh.visible;
      card.glow.visible = glowOn;
      if (glowOn) card.glowMat.opacity = card.curOpacity * 0.5 * p;
    }

    this.group.visible = this.visible && this.cards.some((c) => c.mesh.visible);
  }

  _disposeCards() {
    for (const card of this.cards) {
      this.group.remove(card.mesh);
      card.mat.dispose();
      card.tex.dispose();
      card.glowMat?.dispose();
    }
    this.cards = [];
  }

  dispose() {
    this._disposeCards();
    this.geometry.dispose();
    this.group.parent?.remove(this.group);
  }
}

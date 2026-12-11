/**
 * 照片素材加载
 * ------------------------------------------------------------
 * 从 src/assets/photos/ 读取照片；没有照片时生成渐变占位图。
 * 返回的都是 4:5 画布，已按比例裁切好，可直接当纹理用。
 */
import * as THREE from 'three';
import { loadStoredSources, countPhotos } from './photoStore.js';

const PHOTO_MODULES = import.meta.glob('./assets/photos/*.{jpg,jpeg,png,webp,gif,JPG,JPEG,PNG,WEBP}', {
  eager: true,
  query: '?url',
  import: 'default',
});

// 最多读取多少张照片（100 张左右没问题，再往上要考虑显存）
export const MAX_PHOTOS = 120;

// 照片多的时候自动降分辨率，避免显存和内存爆掉
function texSize(count) {
  if (count > 60) return [256, 320];
  if (count > 24) return [384, 480];
  return [512, 640];
}
const DEFAULT_TEX = texSize(MAX_PHOTOS);

const PLACEHOLDER_PALETTES = [
  ['#0f3d2e', '#22c55e', '#bbf7d0'],
  ['#0b2a4a', '#38bdf8', '#bae6fd'],
  ['#4a0f2c', '#f472b6', '#fce7f3'],
  ['#2a0b3d', '#e879f9', '#f5d0fe'],
  ['#4a1c0a', '#f97316', '#fed7aa'],
  ['#1c2b0f', '#a3e635', '#ecfccb'],
  ['#3d1408', '#ef4444', '#fecaca'],
  ['#0a3a3a', '#2dd4bf', '#ccfbf1'],
  ['#2c2c10', '#facc15', '#fef9c3'],
  ['#241247', '#8b5cf6', '#ddd6fe'],
];

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

/** 等比裁切铺满 */
function drawCover(ctx, img, w, h) {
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
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
}

/** 占位图：渐变 + 雪花 + 编号 */
function createPlaceholder(index, size) {
  const TEX_W = size[0];
  const TEX_H = size[1];
  const [c0, c1, c2] = PLACEHOLDER_PALETTES[index % PLACEHOLDER_PALETTES.length];
  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext('2d');

  const g = ctx.createLinearGradient(0, 0, TEX_W, TEX_H);
  g.addColorStop(0, c0);
  g.addColorStop(0.58, c1);
  g.addColorStop(1, c0);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, TEX_W, TEX_H);

  const rg = ctx.createRadialGradient(TEX_W * 0.5, TEX_H * 0.42, 0, TEX_W * 0.5, TEX_H * 0.42, TEX_W * 0.65);
  rg.addColorStop(0, 'rgba(255,255,255,0.14)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, TEX_W, TEX_H);

  ctx.save();
  ctx.translate(TEX_W / 2, TEX_H * 0.44);
  ctx.strokeStyle = c2;
  ctx.globalAlpha = 0.92;
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  const R = TEX_W * 0.26;
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -R);
    ctx.moveTo(0, -R * 0.62);
    ctx.lineTo(R * 0.24, -R * 0.78);
    ctx.moveTo(0, -R * 0.62);
    ctx.lineTo(-R * 0.24, -R * 0.78);
    ctx.stroke();
  }
  ctx.restore();

  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 120px "Segoe UI", Arial, sans-serif';
  ctx.fillText(String(index + 1).padStart(2, '0'), TEX_W / 2, TEX_H * 0.82);

  return { canvas, caption: `照片 ${String(index + 1).padStart(2, '0')}` };
}

export function createPlaceholderSources(count = 12) {
  const size = texSize(count);
  return Array.from({ length: count }, (_, i) => createPlaceholder(i, size));
}

/** 优先用户上传到本地的照片 → 项目内置照片 → 占位图 */
export async function getPhotoSources() {
  const urls = Object.values(PHOTO_MODULES).slice(0, MAX_PHOTOS);

  // 1) 用户自己在页面上传、存在浏览器本地的照片优先
  const storedCount = await countPhotos();
  if (storedCount > 0) {
    const [w, h] = texSize(storedCount);
    const stored = await loadStoredSources({ width: w, height: h });
    if (stored.length) return stored;
  }

  // 2) 项目里自带的照片
  if (!urls.length) return createPlaceholderSources();

  const [TEX_W, TEX_H] = texSize(urls.length);

  const results = await Promise.all(
    urls.map(async (url, i) => {
      try {
        const img = await loadImage(url);
        const canvas = document.createElement('canvas');
        canvas.width = TEX_W;
        canvas.height = TEX_H;
        const ctx = canvas.getContext('2d');
        drawCover(ctx, img, TEX_W, TEX_H);
        const raw = decodeURIComponent(url.split('/').pop() || '').replace(/\.[^.]+$/, '');
        return { canvas, caption: raw || `照片 ${i + 1}` };
      } catch {
        return null;
      }
    })
  );

  const ok = results.filter(Boolean);
  return ok.length ? ok : createPlaceholderSources();
}

/** 画布 → three 纹理 */
export function toTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

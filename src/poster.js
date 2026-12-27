/**
 * 一键圣诞贺卡
 * ------------------------------------------------------------
 * 把当前画面（含主题 / 形态 / 照片）截成一张 1080×1350 竖版贺卡：
 *   上半部分是实时画面截图，底部渐变条上是祝福文字 + 日期。
 * 支持 navigator.share 的设备直接调起分享，否则下载 PNG。
 *
 * 截图不依赖 preserveDrawingBuffer（有性能税），
 * 而是在读取前手动补渲染一帧 composer。
 */

import { TEXT_LINES } from './shapes.js';

const POSTER_W = 1080;
const POSTER_H = 1350;
const NOTE = '愿这一树星光，落在你在意的人身上';

function drawCover(ctx, img, w, h) {
  const ir = img.width / img.height;
  const tr = w / h;
  let sw = img.width;
  let sh = img.height;
  let sx = 0;
  let sy = 0;
  if (ir > tr) {
    sh = img.height;
    sw = img.height * tr;
    sx = (img.width - sw) / 2;
  } else {
    sw = img.width;
    sh = img.width / tr;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
}

function formatDate(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
}

/**
 * @param {{ scene: import('./treeScene.js').TreeScene }} opts
 * @returns {Promise<'shared'|'downloaded'>}
 */
export async function makePoster({ scene }) {
  // 1. 手动补渲染一帧再截图（不依赖 preserveDrawingBuffer）
  scene.composer.render();
  const shotBlob = await new Promise((resolve) =>
    scene.renderer.domElement.toBlob(resolve, 'image/png')
  );
  if (!shotBlob) throw new Error('screenshot failed');
  const img = await createImageBitmap(shotBlob);

  // 2. 合成贺卡
  const canvas = document.createElement('canvas');
  canvas.width = POSTER_W;
  canvas.height = POSTER_H;
  const ctx = canvas.getContext('2d');

  drawCover(ctx, img, POSTER_W, POSTER_H);
  img.close?.();

  // 底部深色渐变条（文字可读性）
  const gradH = Math.round(POSTER_H * 0.34);
  const grad = ctx.createLinearGradient(0, POSTER_H - gradH, 0, POSTER_H);
  grad.addColorStop(0, 'rgba(3, 7, 18, 0)');
  grad.addColorStop(0.55, 'rgba(3, 7, 18, 0.72)');
  grad.addColorStop(1, 'rgba(3, 7, 18, 0.94)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, POSTER_H - gradH, POSTER_W, gradH);

  // 顶部细金线 + 小字
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(253, 224, 71, 0.9)';
  ctx.font = '500 30px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(formatDate(new Date()), POSTER_W / 2, 64);

  // 祝福文字：取配置区的中英文行
  const cnLine = TEXT_LINES[0]?.text || '圣诞快乐';
  const enLine = TEXT_LINES[1]?.text || 'MERRY CHRISTMAS';

  ctx.fillStyle = '#fffbeb';
  ctx.font = '900 108px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
  ctx.shadowColor = 'rgba(253, 224, 71, 0.45)';
  ctx.shadowBlur = 26;
  ctx.fillText(cnLine, POSTER_W / 2, POSTER_H - 218);
  ctx.shadowBlur = 0;

  ctx.fillStyle = 'rgba(254, 240, 138, 0.92)';
  ctx.font = '700 40px "Segoe UI", Arial, sans-serif';
  ctx.fillText(enLine, POSTER_W / 2, POSTER_H - 138);

  ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
  ctx.font = '400 30px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(NOTE, POSTER_W / 2, POSTER_H - 82);

  // 3. 导出：能分享就分享，否则下载
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('poster encode failed');

  const fileName = `christmas-card-${Date.now()}.png`;
  try {
    const file = new File([blob], fileName, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: '圣诞贺卡' });
      return 'shared';
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return 'shared'; // 用户取消分享，不算失败
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}

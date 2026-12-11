import './photoManager.css';
import { addPhoto, listPhotos, deletePhoto, clearPhotos, countPhotos } from './photoStore.js';
import { getPhotoSources, MAX_PHOTOS } from './photoFlow.js';

/**
 * 照片管理：在线上传 / 本地保存 / 重新上传
 * ------------------------------------------------------------
 * 照片压到 1024px、JPEG 0.85 后存入 IndexedDB，
 * 只在这台设备的这个浏览器里，不会上传到任何服务器。
 */

const MAX_SIDE = 1024;
const QUALITY = 0.85;

/** 压缩图片，返回 jpeg blob */
async function compress(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
  bmp.close?.();

  const blob = await new Promise((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/jpeg', QUALITY)
  );
  return blob || file;
}

export function initPhotoManager({ onUpdated, onShow }) {
  const fab = document.createElement('button');
  fab.className = 'pm-fab';
  fab.type = 'button';
  fab.innerHTML = '<span>📷</span>我的照片';

  const sheet = document.createElement('div');
  sheet.className = 'pm-sheet';
  sheet.hidden = true;
  sheet.innerHTML = `
    <div class="pm-card" role="dialog" aria-label="我的照片">
      <header class="pm-head">
        <strong>我的照片</strong>
        <span class="pm-count">0 张</span>
        <button class="pm-x" type="button" aria-label="关闭">✕</button>
      </header>
      <p class="pm-tip">照片只保存在本机浏览器里，不会上传到服务器。换设备或清缓存会丢失。</p>
      <div class="pm-actions">
        <label class="pm-pick">
          ＋ 上传照片
          <input type="file" accept="image/*" multiple hidden />
        </label>
        <button class="pm-clear" type="button">清空重选</button>
      </div>
      <div class="pm-grid"></div>
      <p class="pm-status" hidden></p>
    </div>
  `;
  document.body.append(fab, sheet);

  const input = sheet.querySelector('input[type=file]');
  const grid = sheet.querySelector('.pm-grid');
  const countEl = sheet.querySelector('.pm-count');
  const statusEl = sheet.querySelector('.pm-status');
  const pickLabel = sheet.querySelector('.pm-pick');

  let busy = false;
  const urls = [];

  function setStatus(msg, isError = false) {
    if (!msg) {
      statusEl.hidden = true;
      return;
    }
    statusEl.hidden = false;
    statusEl.textContent = msg;
    statusEl.classList.toggle('is-error', isError);
  }

  function revokeUrls() {
    urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
  }

  async function refresh() {
    const items = await listPhotos();
    const n = items.length;
    countEl.textContent = `${n} 张`;
    pickLabel.classList.toggle('is-full', n >= MAX_PHOTOS);

    revokeUrls();
    grid.innerHTML = '';
    for (const item of items) {
      const url = URL.createObjectURL(item.blob);
      urls.push(url);
      const cell = document.createElement('div');
      cell.className = 'pm-cell';
      const img = document.createElement('img');
      img.src = url;
      img.alt = item.name || '照片';
      img.loading = 'lazy';
      const del = document.createElement('button');
      del.className = 'pm-del';
      del.type = 'button';
      del.textContent = '✕';
      del.title = '删除这张';
      del.addEventListener('click', async () => {
        await deletePhoto(item.id);
        await syncScene();
      });
      cell.append(img, del);
      grid.append(cell);
    }

    if (!n) {
      const empty = document.createElement('p');
      empty.className = 'pm-empty';
      empty.textContent = '还没有上传照片，当前显示的是项目自带的示例照片。';
      grid.append(empty);
    }
    return n;
  }

  /** 通知场景刷新照片 */
  async function syncScene(show = false) {
    const sources = await getPhotoSources();
    onUpdated?.(sources);
    if (show) onShow?.();
    await refresh();
  }

  async function handleFiles(files) {
    if (busy) return;
    const list = Array.from(files || []).filter((f) => f.type.startsWith('image/'));
    if (!list.length) {
      setStatus('没有识别到图片文件', true);
      return;
    }

    busy = true;
    setStatus(`正在处理 ${list.length} 张照片…`);
    const current = await countPhotos();
    const room = Math.max(0, MAX_PHOTOS - current);
    const take = list.slice(0, room);
    let done = 0;
    let failed = 0;

    for (const file of take) {
      try {
        const blob = await compress(file);
        await addPhoto(blob, file.name);
        done += 1;
        setStatus(`已处理 ${done} / ${take.length}`);
      } catch {
        failed += 1;
      }
    }

    busy = false;
    input.value = '';

    if (done) {
      await syncScene(true);
      setStatus(
        failed
          ? `已上传 ${done} 张，${failed} 张格式不支持`
          : `已上传 ${done} 张，已保存到本机`
      );
    } else {
      setStatus('上传失败：浏览器无法解码这些图片（HEIC 建议先转 JPG）', true);
    }
    if (list.length > take.length) {
      setStatus(`最多支持 ${MAX_PHOTOS} 张，超出部分已忽略`, true);
    }
  }

  /* ---------------- 事件 ---------------- */
  fab.addEventListener('click', async () => {
    sheet.hidden = false;
    document.body.classList.add('pm-open');
    await refresh();
  });

  function close() {
    sheet.hidden = true;
    document.body.classList.remove('pm-open');
    setStatus('');
  }

  sheet.querySelector('.pm-x').addEventListener('click', close);
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet) close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !sheet.hidden) close();
  });

  input.addEventListener('change', (e) => handleFiles(e.target.files));

  sheet.querySelector('.pm-clear').addEventListener('click', async () => {
    const n = await countPhotos();
    if (!n) {
      setStatus('本地还没有照片');
      return;
    }
    if (!window.confirm(`清空本机保存的 ${n} 张照片？清空后会回到示例照片。`)) return;
    await clearPhotos();
    await syncScene(false);
    setStatus('已清空，可以重新上传');
  });

  // 启动时轻量同步一次（可能之前已经上传过）
  refresh();

  return { open: () => fab.click(), close };
}

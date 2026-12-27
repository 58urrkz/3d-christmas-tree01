/**
 * 本地照片存储（IndexedDB）
 * ------------------------------------------------------------
 * 照片只存在用户自己的浏览器里，不上传服务器。
 * 同一个域名下下次打开仍然在；换浏览器 / 清缓存会丢。
 */

const DB_NAME = 'xmas-photo-db';
const STORE = 'photos';
const DB_VERSION = 1;

function openDB() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('当前浏览器不支持 IndexedDB'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    const out = fn(store);
    t.oncomplete = () => resolve(out && 'result' in out ? out.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

/** 存一张照片（blob） */
export async function addPhoto(blob, name = '') {
  const db = await openDB();
  await tx(db, 'readwrite', (store) =>
    store.add({ blob, name, ts: Date.now() })
  );
  db.close();
}

/** 读取全部照片，按添加顺序 */
export async function listPhotos() {
  const db = await openDB();
  const items = await new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readonly');
    const req = t.objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return items;
}

export async function countPhotos() {
  try {
    return (await listPhotos()).length;
  } catch {
    return 0;
  }
}

export async function deletePhoto(id) {
  const db = await openDB();
  await tx(db, 'readwrite', (store) => store.delete(id));
  db.close();
}

export async function clearPhotos() {
  const db = await openDB();
  await tx(db, 'readwrite', (store) => store.clear());
  db.close();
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

/**
 * 读出本地照片并转成 photoTree 需要的素材格式 [{ canvas, caption }]
 * @param {{width:number,height:number}} size 目标画布尺寸
 */
export async function loadStoredSources(size) {
  let items = [];
  try {
    items = await listPhotos();
  } catch {
    return [];
  }
  if (!items.length) return [];

  const out = [];
  for (const item of items) {
    let bmp = null;
    try {
      bmp = await createImageBitmap(item.blob);
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext('2d');
      drawCover(ctx, bmp, size.width, size.height);
      const clean = (item.name || '').replace(/\.[^.]+$/, '');
      out.push({ canvas, caption: clean || `照片 ${out.length + 1}` });
    } catch {
      /* 单张坏图跳过 */
    } finally {
      bmp?.close?.();
    }
  }
  return out;
}

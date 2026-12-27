export const PARTICLE_COUNT = 22000;

// Seeded deterministic PRNG for reproducible gorgeous formations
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

/**
 * Generates positions, roles (0=foliage,1=ribbon,2=ornament,3=star,4=base),
 * and relative particle sizes for the 3D Christmas Tree.
 */
function createTreeFormation(count, baseEnd = count) {
  const rand = mulberry32(20261225);
  const positions = new Float32Array(count * 3);
  const roles = new Uint8Array(count);
  const sizes = new Float32Array(count);

  // 前 baseEnd 个粒子用来做树本身（针叶/灯带/彩球/星星/底座），尾部留给照片粒子
  const total = baseEnd;
  const foliageEnd = Math.floor(total * 0.58);
  const ribbonEnd = foliageEnd + Math.floor(total * 0.13);
  const ornamentEnd = ribbonEnd + Math.floor(total * 0.12);
  const starEnd = ornamentEnd + Math.floor(total * 0.06);

  const treeBottom = -3.9;
  const treeTop = 4.5;
  const treeHeight = treeTop - treeBottom;
  const maxBaseRadius = 3.35;

  // 1. 9 层裙摆式针叶：每层下沿最宽、向上收窄，边缘带针叶外挑
  const tiers = 9;
  for (let i = 0; i < foliageEnd; i++) {
    const u = rand(); // 0 = 底部, 1 = 顶部
    const y = treeBottom + Math.pow(u, 0.86) * treeHeight;
    const progress = (y - treeBottom) / treeHeight;

    const tf = progress * tiers;
    const tierPhase = tf - Math.floor(tf);
    // 层底部展开成裙摆，层顶部收进去形成层叠阴影
    const flare = 0.6 + 0.48 * Math.pow(1 - tierPhase, 1.25);
    const coneRadius = (1 - progress * 0.95) * maxBaseRadius * flare;

    // 粒子更多聚集在外缘，让轮廓清晰、内部稀疏有体积感
    const radialBias = Math.pow(rand(), 0.34);
    const theta = rand() * Math.PI * 2;
    const branchWave = 0.88 + 0.14 * Math.cos(theta * 12 + progress * 9);
    let r = coneRadius * radialBias * branchWave;

    // 少量针叶向外挑出，制造毛茸茸的树边
    if (rand() < 0.18) r *= 1.07 + rand() * 0.13;

    // 外缘粒子轻微下垂，像真实松枝
    const droop = (r / Math.max(coneRadius, 0.001)) * 0.18 * rand();

    positions[i * 3] = Math.cos(theta) * r;
    positions[i * 3 + 1] = y - droop + (rand() - 0.5) * 0.1;
    positions[i * 3 + 2] = Math.sin(theta) * r;
    roles[i] = 0;
    sizes[i] = 0.78 + rand() * 0.95;
  }

  // 2. 两条金色灯带螺旋向上，串起整棵树
  for (let i = foliageEnd; i < ribbonEnd; i++) {
    const idx = i - foliageEnd;
    const total = ribbonEnd - foliageEnd;
    const strand = idx % 2;
    const t = idx / total;
    const y = treeBottom + 0.16 + t * (treeHeight - 0.3);
    const progress = (y - treeBottom) / treeHeight;
    const baseR = (1 - progress * 0.94) * (maxBaseRadius + 0.14);
    const turns = 6.0;
    const theta = t * Math.PI * 2 * turns + strand * Math.PI;
    const spread = (rand() - 0.5) * 0.13;

    positions[i * 3] = Math.cos(theta) * (baseR + spread);
    positions[i * 3 + 1] = y + (rand() - 0.5) * 0.1;
    positions[i * 3 + 2] = Math.sin(theta) * (baseR + spread);
    roles[i] = 1;
    sizes[i] = 1.1 + rand() * 0.9;
  }

  // 3. 树上悬挂的彩球：大小三档，聚成小球体
  const ornamentCenters = 62;
  const centers = [];
  for (let c = 0; c < ornamentCenters; c++) {
    const progress = 0.06 + (c / ornamentCenters) * 0.86;
    const y = treeBottom + progress * treeHeight;
    const theta = c * 2.3999632; // 黄金角，分布均匀
    const r = (1 - progress * 0.94) * maxBaseRadius * 0.94;
    const ballR = 0.13 + ((c * 7) % 3) * 0.055;
    centers.push([Math.cos(theta) * r, y, Math.sin(theta) * r, ballR]);
  }
  for (let i = ribbonEnd; i < ornamentEnd; i++) {
    const center = centers[(i - ribbonEnd) % centers.length];
    const u = rand() * 2 - 1;
    const phi = rand() * Math.PI * 2;
    const rad = Math.cbrt(rand()) * center[3];
    const s = Math.sqrt(1 - u * u);
    positions[i * 3] = center[0] + rad * s * Math.cos(phi);
    positions[i * 3 + 1] = center[1] + rad * u;
    positions[i * 3 + 2] = center[2] + rad * s * Math.sin(phi);
    roles[i] = 2;
    sizes[i] = 1.3 + rand() * 1.0;
  }

  // 4. 顶部五角星 + 四道放射光芒
  const starY = treeTop + 0.55;
  for (let i = ornamentEnd; i < starEnd; i++) {
    if (rand() < 0.26) {
      // 斜向光芒，像星星在闪耀
      const ray = Math.floor(rand() * 4);
      const a = (ray / 4) * Math.PI * 2 + Math.PI / 4;
      const len = 0.8 + rand() * 0.55;
      const t = Math.pow(rand(), 0.55) * len;
      const spread = (rand() - 0.5) * 0.1;
      positions[i * 3] = Math.cos(a) * t - Math.sin(a) * spread;
      positions[i * 3 + 1] = starY + Math.sin(a) * t + Math.cos(a) * spread;
      positions[i * 3 + 2] = (rand() - 0.5) * 0.1;
      roles[i] = 3;
      sizes[i] = 1.15 + rand() * 0.9;
      continue;
    }

    const arm = Math.floor(rand() * 5);
    const armAngle = (arm / 5) * Math.PI * 2 + Math.PI / 2;
    const nextAngle = ((arm + 0.5) / 5) * Math.PI * 2 + Math.PI / 2;
    const prevAngle = ((arm - 0.5) / 5) * Math.PI * 2 + Math.PI / 2;

    const outerR = 0.8;
    const innerR = 0.3;
    const side = rand() > 0.5 ? nextAngle : prevAngle;
    const t = Math.pow(rand(), 0.7);
    const w = rand();

    const ox = Math.cos(armAngle) * outerR;
    const oy = Math.sin(armAngle) * outerR;
    const ix = Math.cos(side) * innerR;
    const iy = Math.sin(side) * innerR;

    const px = t * (ox * (1 - w) + ix * w);
    const py = t * (oy * (1 - w) + iy * w);
    const pz = (1 - t) * (rand() - 0.5) * 0.3;

    positions[i * 3] = px;
    positions[i * 3 + 1] = starY + py;
    positions[i * 3 + 2] = pz;
    roles[i] = 3;
    sizes[i] = 1.5 + rand() * 1.2;
  }

  // 5. 底部雪堆 + 光环 + 浮尘
  for (let i = starEnd; i < baseEnd; i++) {
    const kind = rand();
    const theta = rand() * Math.PI * 2;

    if (kind < 0.5) {
      // 积雪的地面：中间高、边缘散开
      const r = 1.0 + rand() * 3.3;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = treeBottom - 0.12 - (1 - r / 4.3) * 0.32 * rand() + (rand() - 0.5) * 0.09;
      positions[i * 3 + 2] = Math.sin(theta) * r;
      sizes[i] = 0.75 + rand() * 0.8;
    } else if (kind < 0.84) {
      // 两道涟漪光环
      const ring = rand() < 0.5 ? 3.55 : 4.55;
      const r = ring + (rand() - 0.5) * 0.38;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = treeBottom - 0.16 + (rand() - 0.5) * 0.16;
      positions[i * 3 + 2] = Math.sin(theta) * r;
      sizes[i] = 0.95 + rand() * 1.0;
    } else {
      // 树脚飘浮的光尘
      const r = 1.2 + rand() * 4.6;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = treeBottom + rand() * 1.8;
      positions[i * 3 + 2] = Math.sin(theta) * r;
      sizes[i] = 0.7 + rand() * 1.1;
    }
    roles[i] = 4;
  }

  return { positions, roles, sizes };
}

/**
 * Swirling 3D Galaxy / Nebula dispersion for Open Palm gesture.
 */
function createNebulaFormation(count) {
  const rand = mulberry32(987654);
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);

  const arms = 4;
  for (let i = 0; i < count; i++) {
    if (i < count * 0.78) {
      const arm = i % arms;
      const dist = Math.pow(rand(), 0.75) * 8.2;
      const swirl = dist * 0.65;
      const baseAngle = (arm / arms) * Math.PI * 2 + swirl;
      const scatter = (rand() - 0.5) * (0.45 + dist * 0.16);
      const angle = baseAngle + scatter;

      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const y = (rand() - 0.5) * (2.8 * Math.exp(-dist * 0.16) + 0.75);

      // Tilt galaxy plane slightly for dramatic 3D depth
      const tilt = 0.36;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y * Math.cos(tilt) - z * Math.sin(tilt);
      positions[i * 3 + 2] = y * Math.sin(tilt) + z * Math.cos(tilt);
      sizes[i] = 0.9 + rand() * 1.35;
    } else {
      // Ambient spherical stardust halo
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const r = 3.5 + rand() * 7.0;
      const s = Math.sqrt(1 - u * u);
      positions[i * 3] = r * s * Math.cos(phi);
      positions[i * 3 + 1] = r * u * 0.75;
      positions[i * 3 + 2] = r * s * Math.sin(phi);
      sizes[i] = 0.65 + rand() * 1.1;
    }
  }
  return { positions, sizes };
}

/**
 * 3D Volumetric Heart formation for Pinch gesture.
 */
function createHeartFormation(count) {
  const rand = mulberry32(5201314);
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);

  const mainCount = Math.floor(count * 0.86);
  for (let i = 0; i < count; i++) {
    if (i < mainCount) {
      const t = rand() * Math.PI * 2;
      // Parametric heart curve
      const hx = 16 * Math.pow(Math.sin(t), 3);
      const hy =
        13 * Math.cos(t) -
        5 * Math.cos(2 * t) -
        2 * Math.cos(3 * t) -
        Math.cos(4 * t);

      // Fill interior softly + crisp outer shell
      const fill = i < mainCount * 0.48 ? 0.88 + rand() * 0.14 : Math.pow(rand(), 0.45);
      const thickness = (1.05 - Math.abs(fill - 0.5) * 0.6) * (rand() - 0.5) * 2.2;

      positions[i * 3] = hx * fill * 0.24;
      positions[i * 3 + 1] = (hy * fill + 2.2) * 0.24;
      positions[i * 3 + 2] = thickness;
      sizes[i] = 1.0 + rand() * 1.15;
    } else {
      // Orbiting romantic halo ring
      const theta = rand() * Math.PI * 2;
      const r = 4.6 + (rand() - 0.5) * 1.1;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = Math.sin(theta * 2) * 0.55 - 0.4 + (rand() - 0.5) * 0.35;
      positions[i * 3 + 2] = Math.sin(theta) * r;
      sizes[i] = 0.8 + rand() * 1.1;
    }
  }
  return { positions, sizes };
}

/* ============================================================
 * ★ 想改「祝福」粒子文字，只改下面这块就行 ★
 * ------------------------------------------------------------
 * 每个 { ... } 是一行字。支持的字段：
 *   text    要显示的文字（中文/英文都可以）
 *   size    字号 px（越大这颗字越大）
 *   weight  粗细，900 最粗，400 常规
 *   y       这一行在画布上的垂直位置 px（越大越靠下）
 *   spacing 字间距 px（英文加一点更好看，可省略）
 *   family  字体
 * 改完保存，页面会自动刷新。整块文字会自动缩放到合适宽度并居中，
 * 所以增删行、改长短都不用自己调坐标。
 * ============================================================ */
export const TEXT_LINES = [
  {
    text: '圣诞快乐',
    size: 186,
    weight: 900,
    y: 160,
    spacing: 10,
    family: '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Segoe UI", sans-serif',
  },
  {
    text: 'MERRY CHRISTMAS',
    size: 66,
    weight: 700,
    y: 330,
    spacing: 10,
    family: '"Segoe UI", Arial, Helvetica, sans-serif',
  },
];

// 整块文字在 3D 世界里的目标宽度（单位与圣诞树尺度一致，树高约 8.4）
const TEXT_TARGET_WIDTH = 10.4;
const TEXT_CANVAS_W = 1024;
const TEXT_CANVAS_H = 480;
const TEXT_VERTICAL_OFFSET = 0.1;

/**
 * 3D 祝福文字雕塑：把配置区的文字画到离屏 canvas，再采样成粒子。
 */
function createTextFormation(count) {
  const rand = mulberry32(20261224);
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);

  const canvas = document.createElement('canvas');
  canvas.width = TEXT_CANVAS_W;
  canvas.height = TEXT_CANVAS_H;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let measuredWidth = 1;
  let topY = Infinity;
  let bottomY = -Infinity;

  TEXT_LINES.forEach((line) => {
    ctx.font = `${line.weight} ${line.size}px ${line.family}`;
    // letterSpacing 目前 Chrome/Edge/Safari 已支持，不支持的浏览器会自动忽略
    ctx.letterSpacing = line.spacing ? `${line.spacing}px` : '0px';
    ctx.fillText(line.text, TEXT_CANVAS_W / 2, line.y);

    const w = ctx.measureText(line.text).width + (line.spacing || 0) * line.text.length;
    if (w > measuredWidth) measuredWidth = w;
    topY = Math.min(topY, line.y - line.size * 0.62);
    bottomY = Math.max(bottomY, line.y + line.size * 0.62);
  });
  ctx.letterSpacing = '0px';

  // 自动适配：最长的一行占满 TEXT_TARGET_WIDTH，文字块垂直居中
  const scale = TEXT_TARGET_WIDTH / measuredWidth;
  const centerY = (topY + bottomY) / 2;

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const pts = [];
  const step = 3;
  for (let y = 0; y < canvas.height; y += step) {
    for (let x = 0; x < canvas.width; x += step) {
      const alpha = img[(y * canvas.width + x) * 4 + 3];
      if (alpha > 110) {
        pts.push([
          (x - canvas.width / 2) * scale,
          (centerY - y) * scale + TEXT_VERTICAL_OFFSET,
        ]);
      }
    }
  }

  const textQuota = Math.floor(count * 0.82);
  for (let i = 0; i < count; i++) {
    if (i < textQuota && pts.length > 0) {
      const p = pts[Math.floor(rand() * pts.length)];
      positions[i * 3] = p[0] + (rand() - 0.5) * 0.06;
      positions[i * 3 + 1] = p[1] + (rand() - 0.5) * 0.06;
      positions[i * 3 + 2] = (rand() - 0.5) * 0.52;
      sizes[i] = 1.05 + rand() * 0.95;
    } else {
      // Sparkling decorative oval halo framing the greeting
      const theta = rand() * Math.PI * 2;
      const rx = 7.3 + (rand() - 0.5) * 0.9;
      const ry = 3.5 + (rand() - 0.5) * 0.7;
      positions[i * 3] = Math.cos(theta) * rx;
      positions[i * 3 + 1] = Math.sin(theta) * ry + 0.15;
      positions[i * 3 + 2] = (rand() - 0.5) * 2.2;
      sizes[i] = 0.85 + rand() * 1.1;
    }
  }
  return { positions, sizes };
}

/**
 * 6-fold Crystalline 3D Snowflake for Thumb-Up / Snow Crystal mode.
 */
function createSnowflakeFormation(count) {
  const rand = mulberry32(122500);
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);

  const mainCount = Math.floor(count * 0.84);
  for (let i = 0; i < count; i++) {
    if (i < mainCount) {
      const arm = i % 6;
      const baseAngle = (arm / 6) * Math.PI * 2;
      const kind = rand();
      let lx = 0;
      let ly = 0;

      if (kind < 0.42) {
        // Main radial spine
        const d = rand() * 4.7;
        lx = d;
        ly = (rand() - 0.5) * 0.18;
      } else if (kind < 0.84) {
        // 3 pairs of chevron branches along each arm
        const tier = 1 + Math.floor(rand() * 3);
        const origin = tier * 1.15;
        const side = rand() > 0.5 ? 1 : -1;
        const bLen = rand() * (1.55 - tier * 0.25);
        const angle = side * (Math.PI / 3.2);
        lx = origin + Math.cos(angle) * bLen;
        ly = Math.sin(angle) * bLen + (rand() - 0.5) * 0.08;
      } else {
        // Inner hexagonal crystal ring
        const t = rand();
        const r = 1.05;
        const a1 = 0;
        const a2 = Math.PI / 3;
        lx = r * ((1 - t) * Math.cos(a1) + t * Math.cos(a2));
        ly = r * ((1 - t) * Math.sin(a1) + t * Math.sin(a2));
      }

      const cos = Math.cos(baseAngle);
      const sin = Math.sin(baseAngle);
      positions[i * 3] = lx * cos - ly * sin;
      positions[i * 3 + 1] = lx * sin + ly * cos + 0.1;
      positions[i * 3 + 2] = (rand() - 0.5) * 0.36;
      sizes[i] = 1.0 + rand() * 1.05;
    } else {
      // Drifting crystal aura
      const theta = rand() * Math.PI * 2;
      const r = 4.5 + rand() * 2.4;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = Math.sin(theta) * r;
      positions[i * 3 + 2] = (rand() - 0.5) * 2.5;
      sizes[i] = 0.75 + rand() * 1.1;
    }
  }
  return { positions, sizes };
}

/**
 * 「照片展示」形态：照片粒子从树里飞出来平铺成照片墙，
 * 其余粒子散成光环围在四周，让照片成为主角。
 */
function createPhotoWallFormation(count) {
  const rand = mulberry32(778899);
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);

  // 粒子退到后方散成一片柔和星尘，把舞台让给照片
  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2;
    const u = rand() * 2 - 1;
    const phi = rand() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const r = 12 + rand() * 9;

    positions[i * 3] = r * s * Math.cos(phi) + Math.cos(theta) * 1.6;
    positions[i * 3 + 1] = r * u * 0.6;
    positions[i * 3 + 2] = r * s * Math.sin(phi) - 7.0;
    sizes[i] = 0.55 + rand() * 0.85;
  }

  return { positions, sizes };
}

export function buildAllFormations() {
  const tree = createTreeFormation(PARTICLE_COUNT);
  const nebula = createNebulaFormation(PARTICLE_COUNT);
  const heart = createHeartFormation(PARTICLE_COUNT);
  const text = createTextFormation(PARTICLE_COUNT);
  const snowflake = createSnowflakeFormation(PARTICLE_COUNT);
  const photoWall = createPhotoWallFormation(PARTICLE_COUNT);

  return {
    roles: tree.roles,
    formations: {
      tree: {
        id: 'tree',
        label: '经典圣诞树',
        gesture: 'fist',
        positions: tree.positions,
        sizes: tree.sizes,
      },
      photoWall: {
        id: 'photoWall',
        label: '照片展示',
        gesture: 'ok',
        positions: photoWall.positions,
        sizes: photoWall.sizes,
      },
      nebula: {
        id: 'nebula',
        label: '星云散开',
        gesture: 'open',
        positions: nebula.positions,
        sizes: nebula.sizes,
      },
      heart: {
        id: 'heart',
        label: '梦幻爱心',
        gesture: 'pinch',
        positions: heart.positions,
        sizes: heart.sizes,
      },
      text: {
        id: 'text',
        label: '圣诞祝福',
        gesture: 'victory',
        positions: text.positions,
        sizes: text.sizes,
      },
      snowflake: {
        id: 'snowflake',
        label: '水晶雪花',
        gesture: 'thumb_up',
        positions: snowflake.positions,
        sizes: snowflake.sizes,
      },
    },
  };
}

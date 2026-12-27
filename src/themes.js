import * as THREE from 'three';

/**
 * 主题描述对象
 * ------------------------------------------------------------
 * 调色板字段（foliage/ribbon/...）：buildThemeColors 按角色取色，签名不变。
 * 场景参数字段（可选，缺省即用默认）：
 *   bloom  Bloom 基准强度（默认 0.42）
 *   air    空气粒子：'snow' 下雪（默认）| 'ember' 壁炉火星上升
 */
export const THEMES = {
  classic: {
    id: 'classic',
    name: '经典翠绿鎏金',
    badge: '#22c55e',
    bgGlow: 'rgba(34, 197, 94, 0.16)',
    bloom: 0.42,
    air: 'snow',
    foliage: ['#0f5132', '#15803d', '#22c55e', '#4ade80'],
    ribbon: ['#fde047', '#fbbf24', '#fffbeb'],
    ornament: ['#ef4444', '#fbbf24', '#f97316', '#ffffff'],
    star: ['#fef08a', '#facc15', '#ffffff'],
    base: ['#38bdf8', '#e0f2fe', '#fbbf24'],
    heart: ['#fb7185', '#f43f5e', '#fda4af', '#fef08a'],
    text: ['#fde047', '#facc15', '#fef9c3', '#ef4444'],
    snowflake: ['#bae6fd', '#e0f2fe', '#ffffff', '#7dd3fc'],
    nebula: ['#22c55e', '#fbbf24', '#ef4444', '#38bdf8', '#fef08a'],
  },
  aurora: {
    id: 'aurora',
    name: '极光冰雪蓝',
    badge: '#38bdf8',
    bgGlow: 'rgba(56, 189, 248, 0.18)',
    bloom: 0.46,
    air: 'snow',
    foliage: ['#0e7490', '#0284c7', '#38bdf8', '#34d399'],
    ribbon: ['#e0f2fe', '#a5f3fc', '#ffffff'],
    ornament: ['#818cf8', '#22d3ee', '#f0f9ff', '#34d399'],
    star: ['#e0f2fe', '#67e8f9', '#ffffff'],
    base: ['#a5f3fc', '#818cf8', '#ffffff'],
    heart: ['#67e8f9', '#818cf8', '#e0f2fe', '#f472b6'],
    text: ['#7dd3fc', '#a5f3fc', '#34d399', '#ffffff'],
    snowflake: ['#e0f2fe', '#bae6fd', '#67e8f9', '#ffffff'],
    nebula: ['#38bdf8', '#34d399', '#818cf8', '#e0f2fe', '#22d3ee'],
  },
  sakura: {
    id: 'sakura',
    name: '梦幻玫瑰金',
    badge: '#f472b6',
    bgGlow: 'rgba(244, 114, 182, 0.18)',
    bloom: 0.42,
    air: 'snow',
    foliage: ['#9d174d', '#db2777', '#f472b6', '#fbcfe8'],
    ribbon: ['#fde68a', '#fcd34d', '#fffbeb'],
    ornament: ['#fbbf24', '#c084fc', '#fff1f2', '#fb7185'],
    star: ['#fef08a', '#fbcfe8', '#ffffff'],
    base: ['#fbcfe8', '#fde68a', '#e9d5ff'],
    heart: ['#f472b6', '#fb7185', '#fbcfe8', '#fde68a'],
    text: ['#f9a8d4', '#fde68a', '#ffffff', '#c084fc'],
    snowflake: ['#fce7f3', '#fbcfe8', '#e9d5ff', '#ffffff'],
    nebula: ['#f472b6', '#fcd34d', '#c084fc', '#fff1f2', '#fb7185'],
  },
  cyber: {
    id: 'cyber',
    name: '赛博霓虹夜',
    badge: '#e879f9',
    bgGlow: 'rgba(232, 121, 249, 0.18)',
    bloom: 0.5,
    air: 'snow',
    foliage: ['#4c1d95', '#7e22ce', '#d946ef', '#06b6d4'],
    ribbon: ['#00f5d4', '#5eead4', '#facc15'],
    ornament: ['#facc15', '#f43f5e', '#22d3ee', '#e879f9'],
    star: ['#facc15', '#00f5d4', '#ffffff'],
    base: ['#00f5d4', '#e879f9', '#6366f1'],
    heart: ['#e879f9', '#00f5d4', '#facc15', '#f43f5e'],
    text: ['#00f5d4', '#e879f9', '#facc15', '#ffffff'],
    snowflake: ['#67e8f9', '#e879f9', '#a78bfa', '#ffffff'],
    nebula: ['#e879f9', '#00f5d4', '#facc15', '#8b5cf6', '#f43f5e'],
  },
  ember: {
    id: 'ember',
    name: '壁炉暖冬夜',
    badge: '#fb923c',
    bgGlow: 'rgba(251, 146, 60, 0.18)',
    bloom: 0.38,
    air: 'ember',
    foliage: ['#7c2d12', '#b45309', '#d97706', '#f59e0b'],
    ribbon: ['#fde68a', '#fbbf24', '#fff7ed'],
    ornament: ['#ef4444', '#fb923c', '#fde68a', '#ffffff'],
    star: ['#fef08a', '#fdba74', '#ffffff'],
    base: ['#fb923c', '#fde68a', '#fbbf24'],
    heart: ['#fb7185', '#f97316', '#fde68a', '#fb923c'],
    text: ['#fde68a', '#fbbf24', '#fff7ed', '#fb923c'],
    snowflake: ['#fdba74', '#fde68a', '#fff7ed', '#fb923c'],
    nebula: ['#f97316', '#fbbf24', '#ef4444', '#fde68a', '#fb923c'],
  },
};

export const THEME_ORDER = ['classic', 'aurora', 'sakura', 'cyber', 'ember'];

/**
 * Generates normalized RGB color array (length = count * 3) for a given formation & theme.
 */
export function buildThemeColors(themeId, formationId, roles) {
  const theme = THEMES[themeId] || THEMES.classic;
  const count = roles.length;
  const colors = new Float32Array(count * 3);
  const tmp = new THREE.Color();

  const pick = (hexList, idxSeed) => {
    const hex = hexList[idxSeed % hexList.length];
    tmp.set(hex);
  };

  for (let i = 0; i < count; i++) {
    const role = roles[i];
    const i3 = i * 3;

    if (formationId === 'tree') {
      if (role === 1) pick(theme.ribbon, i);
      else if (role === 2) pick(theme.ornament, i);
      else if (role === 3) pick(theme.star, i);
      else if (role === 4) pick(theme.base, i);
      else pick(theme.foliage, i);
    } else if (formationId === 'photoWall') {
      pick(theme.nebula, i);
    } else if (formationId === 'heart') {
      pick(theme.heart, i);
    } else if (formationId === 'text') {
      if (role === 3 || role === 2) pick(theme.star, i);
      else pick(theme.text, i);
    } else if (formationId === 'snowflake') {
      if (role === 3) pick(theme.star, i);
      else pick(theme.snowflake, i);
    } else {
      pick(theme.nebula, i);
    }

    // Slight organic brightness variation
    const jitter = 0.88 + ((i * 37) % 25) * 0.01;
    colors[i3] = Math.min(1, tmp.r * jitter);
    colors[i3 + 1] = Math.min(1, tmp.g * jitter);
    colors[i3 + 2] = Math.min(1, tmp.b * jitter);
  }
  return colors;
}

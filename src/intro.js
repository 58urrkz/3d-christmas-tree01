/**
 * 开场展示序列（模仿「纯代码圣诞树」的开局节奏）：
 *   0.0s  黑场里浮出微光，镜头从远方推近
 *   0.4s  粒子从树脚旋涡中升起，沿高度自下而上依次点亮整棵树
 *   2.9s  树顶星星点燃 → 泛光闪光爆发
 *   3.1s  烟花炸开、雪花开始飘落
 *   3.9s  祝福文字浮现
 *   4.9s  控制栏淡入、照片卡片绕树浮现，交还鼠标操控
 *   6.4s  结束
 *
 * 任意时刻点「跳过开场」可直接跳到最终状态；控制栏里的「▶ 开场」可重播。
 */

export const INTRO_DURATION = 6.4;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smoothstep = (edge0, edge1, x) => {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

// 镜头起止：起（远、高、偏侧）→ 止（正面英雄机位）
const CAM_FROM = { x: 3.4, y: 4.4, z: 23.5 };
const CAM_TO = { x: 0, y: 1.15, z: 14.6 };

export class IntroSequence {
  constructor({ treeScene, onStage }) {
    this.treeScene = treeScene;
    this.onStage = onStage || (() => {});
    this.time = 0;
    this.active = false;
    this.fireworksFired = 0;
    this.titleUp = false;
    this.hudUp = false;
  }

  get duration() {
    return INTRO_DURATION;
  }

  start() {
    this.time = 0;
    this.active = true;
    this.fireworksFired = 0;
    this.titleUp = false;
    this.hudUp = false;

    const ts = this.treeScene;

    ts.resetToTree();
    ts.setBuildProgress(0);
    ts.setStarGlow(0);
    ts.setSnowFade(0);
    ts.setExposure(0.6);
    ts.setBloom(0.04);
    ts.controls.enabled = false;
    ts.setAutoRotate(true);
    ts.photoTree.setVisible(false);

    ts.camera.position.set(CAM_FROM.x, CAM_FROM.y, CAM_FROM.z);
    ts.controls.target.set(0, 1.4, 0);
    ts.controls.update();

    this.onStage('start');
    this.apply();
  }

  /** 直接跳到结尾：跳过开场或重播收尾 */
  finish() {
    this.seek(this.duration);
    this.active = false;
    this.onStage('done');
  }

  update(dt) {
    if (!this.active) return;
    this.time = Math.min(this.duration, this.time + dt);
    this.apply();

    if (this.time >= this.duration) {
      this.active = false;
      this.onStage('done');
    }
  }

  seek(t) {
    this.time = Math.min(this.duration, Math.max(0, t));
    this.apply();
  }

  /** 纯按时间算出场景状态，便于 seek 到任意时刻做检查 */
  apply() {
    const t = this.time;
    const ts = this.treeScene;

    // 1) 建造：粒子自下而上亮起
    ts.setBuildProgress(smoothstep(0.35, 3.05, t));

    // 2) 星星点燃：先过冲再回落
    let star = 0;
    if (t > 2.9) {
      star = easeOutCubic(clamp01((t - 2.9) / 0.26)) * 1.55;
      if (t > 3.16) star = 1.55 - 0.55 * clamp01((t - 3.16) / 0.85);
    }
    ts.setStarGlow(star);

    // 3) 泛光与曝光：整体渐强 + 点亮瞬间的闪光
    const baseBloom = 0.04 + 0.38 * smoothstep(0.2, 1.6, t);
    const flash = t > 2.9 ? Math.exp(-(t - 2.9) * 2.6) * 0.9 : 0;
    ts.setBloom(baseBloom + flash);
    ts.setExposure(0.6 + 0.4 * smoothstep(0.1, 1.5, t) + flash * 0.2);

    // 4) 雪花：星星点亮之后才开始落
    ts.setSnowFade(smoothstep(2.9, 4.2, t));

    // 树长起来之后，藏在里面的照片才慢慢显出来
    ts.photoTree.setVisible(t > 3.2);

    // 5) 镜头推进 + 视线落点
    const camP = easeInOutCubic(clamp01((t - 0.05) / 3.6));
    const cam = ts.camera;
    cam.position.x = CAM_FROM.x + (CAM_TO.x - CAM_FROM.x) * camP;
    cam.position.y = CAM_FROM.y + (CAM_TO.y - CAM_FROM.y) * camP;
    cam.position.z = CAM_FROM.z + (CAM_TO.z - CAM_FROM.z) * camP;
    ts.controls.target.set(0, 1.4 - (1.4 - 0.4) * camP, 0);

    // 6) 烟花：星星点亮后连续两轮
    if (t > 3.05 && this.fireworksFired < 1) {
      ts.triggerFirework(3);
      this.fireworksFired = 1;
    }
    if (t > 3.55 && this.fireworksFired < 2) {
      ts.triggerFirework(2);
      this.fireworksFired = 2;
    }

    // 7) 祝福文字（HTML 层）
    if (!this.titleUp && t >= 3.9) {
      this.titleUp = true;
      this.onStage('title');
    } else if (this.titleUp && t >= 5.5) {
      this.titleUp = false;
      this.onStage('title-out');
    }

    // 9) 交还鼠标 / 触摸操控
    if (t >= 4.85) ts.controls.enabled = true;

    // 10) 控制栏淡入
    if (!this.hudUp && t >= 4.95) {
      this.hudUp = true;
      this.onStage('hud');
    }
  }
}

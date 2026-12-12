import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { PARTICLE_COUNT, buildAllFormations } from './shapes.js';
import { buildThemeColors, THEMES } from './themes.js';
import { getPhotoSources, createPlaceholderSources } from './photoFlow.js';
import { PhotoTree } from './photoTree.js';

const MAIN_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aBuild;
  attribute float aStar;
  attribute vec3 color;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uHeartbeat;
  uniform float uTwinkleSpeed;
  uniform float uBuild;
  uniform float uStarGlow;
  uniform float uSpread;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = color;

    // 开场建造：按高度依次点亮，还没轮到的粒子直接剔除
    // ×1.25 留出余量，保证 uBuild=1 时所有粒子都已就位（含树顶与星星）
    float appear = clamp((uBuild * 1.25 - aBuild) / 0.16, 0.0, 1.0);
    if (appear <= 0.0005) {
      gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      vAlpha = 0.0;
      return;
    }

    // 手势缩放放到 GPU，省掉每帧 66000 次 CPU 乘法
    vec3 pos = position * uSpread;

    // 从下方旋涡收拢飞入，像被魔法吸上树
    float e = 1.0 - appear;
    float sw = e * 2.6;
    float cs = cos(sw);
    float sn = sin(sw);
    pos.xz = mat2(cs, -sn, sn, cs) * pos.xz * (1.0 + e * 0.9);
    pos.y -= 7.5 * e * e;

    // Gentle organic shimmer & optional heartbeat pulse
    float shimmer = sin(uTime * 2.1 + aPhase * 6.2831) * 0.035;
    pos += normalize(pos + vec3(0.0001)) * shimmer;
    pos *= (1.0 + uHeartbeat);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float twinkle = 0.72 + 0.28 * sin(uTime * uTwinkleSpeed + aPhase * 12.566);
    vAlpha = twinkle * mix(0.4, 1.0, appear);

    // 顶部星星在点燃瞬间爆发变大
    float starBoost = mix(1.0, 0.22 + uStarGlow, aStar);
    gl_PointSize = aSize * starBoost * uPixelRatio
      * (28.0 / max(-mvPosition.z, 1.0)) * (0.9 + 0.18 * twinkle);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const MAIN_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    // Bright core + crisp jewel-like halo
    float radial = smoothstep(0.5, 0.0, dist);
    float core = pow(radial, 2.0);
    float hotCenter = smoothstep(0.16, 0.0, dist);
    vec3 finalColor = mix(vColor, vec3(1.0), hotCenter * 0.22);

    gl_FragColor = vec4(finalColor, core * vAlpha * 0.42);
  }
`;

const SNOW_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uFade;
  varying float vAlpha;

  void main() {
    vec3 pos = position;
    float fall = mod(pos.y - uTime * (0.75 + 0.35 * aPhase) + 11.0, 22.0) - 11.0;
    pos.y = fall;
    pos.x += sin(uTime * 0.7 + aPhase * 10.0) * 0.45;
    pos.z += cos(uTime * 0.6 + aPhase * 8.0) * 0.45;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    vAlpha = (0.38 + 0.32 * sin(uTime + aPhase * 6.28)) * uFade;
    gl_PointSize = aSize * uPixelRatio * (24.0 / max(-mvPosition.z, 1.0));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const SNOW_FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;
  void main() {
    float dist = length(gl_PointCoord - vec2(0.5));
    if (dist > 0.5) discard;
    float alpha = smoothstep(0.5, 0.08, dist) * vAlpha;
    gl_FragColor = vec4(0.88, 0.95, 1.0, alpha);
  }
`;

const FIREWORK_VERTEX_SHADER = /* glsl */ `
  attribute vec3 color;
  uniform float uPixelRatio;
  varying vec3 vColor;

  void main() {
    vColor = color;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = 36.0 * uPixelRatio / max(-mvPosition.z, 1.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FIREWORK_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;

  void main() {
    float dist = length(gl_PointCoord - vec2(0.5));
    if (dist > 0.5) discard;
    float glow = pow(smoothstep(0.5, 0.0, dist), 1.8);
    gl_FragColor = vec4(mix(vColor, vec3(1.0), glow * 0.35), glow * uOpacity);
  }
`;

export class TreeScene {
  constructor(container) {
    this.container = container;
    this.width = container.clientWidth || window.innerWidth;
    this.height = container.clientHeight || window.innerHeight;

    this.currentFormation = 'tree';
    this.currentTheme = 'classic';
    this.autoRotate = true;
    this.morphProgress = 1;
    // 变形/变色只在这段时间内跑 CPU 插值，之后进入静止状态省性能
    this.morphUntil = 0;

    // Hand-driven smooth targets
    this.handState = {
      active: false,
      x: 0.5,
      y: 0.5,
      spread: 1.0,
      gesture: 'none',
    };
    this.smoothHandX = 0;
    this.smoothHandY = 0;
    this.smoothSpread = 1.0;

    this.fireworks = [];

    this._initScene();
    this._initFormations();
    this._initPhotoTree();
    this._initBackgroundLayers();
    this._initFireworkSystem();
    this._bindResize();

    this.clock = new THREE.Clock();
    this._animate();

    // 照片：先用占位图挂满树，真实照片加载完再替换
    this.photoTree.setSources(createPlaceholderSources());
    getPhotoSources()
      .then((sources) => {
        if (sources && sources.length) this.photoTree.setSources(sources);
      })
      .catch(() => {});
  }

  _initScene() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x030712, 0.022);

    this.camera = new THREE.PerspectiveCamera(48, this.width / this.height, 0.1, 140);
    this.camera.position.set(0, 1.15, 14.6);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x030712, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.container.appendChild(this.renderer.domElement);

    // Postprocessing UnrealBloom for selective glowing highlights
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      0.42, // strength
      0.32, // radius
      0.58 // threshold
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 6.5;
    this.controls.maxDistance = 24;
    this.controls.maxPolarAngle = Math.PI * 0.72;
    this.controls.minPolarAngle = Math.PI * 0.18;
    this.controls.target.set(0, 0.4, 0);

    this.rootGroup = new THREE.Group();
    this.scene.add(this.rootGroup);
  }

  _initFormations() {
    const data = buildAllFormations();
    this.roles = data.roles;
    this.formations = data.formations;

    const initial = this.formations.tree;
    this.currentPositions = new Float32Array(initial.positions);
    this.targetPositions = new Float32Array(initial.positions);
    this.currentSizes = new Float32Array(initial.sizes);
    this.targetSizes = new Float32Array(initial.sizes);

    const initialColors = buildThemeColors(this.currentTheme, 'tree', this.roles);
    this.currentColors = new Float32Array(initialColors);
    this.targetColors = new Float32Array(initialColors);

    const phases = new Float32Array(PARTICLE_COUNT);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      phases[i] = Math.random();
    }
    this.phases = phases;

    // 开场建造顺序：按树的高度从下往上，越靠上越晚出现，星星最后点亮
    const buildOrder = new Float32Array(PARTICLE_COUNT);
    const starFlag = new Float32Array(PARTICLE_COUNT);
    const bMin = -4.4;
    const bMax = 5.4;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const h = Math.min(1, Math.max(0, (initial.positions[i * 3 + 1] - bMin) / (bMax - bMin)));
      buildOrder[i] = Math.min(1, 0.04 + h * 0.9 + Math.random() * 0.05);
      starFlag[i] = this.roles[i] === 3 ? 1 : 0;
    }

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.currentPositions, 3);
    this.colorAttr = new THREE.BufferAttribute(this.currentColors, 3);
    this.sizeAttr = new THREE.BufferAttribute(this.currentSizes, 1);
    this.phaseAttr = new THREE.BufferAttribute(phases, 1);
    this.buildAttr = new THREE.BufferAttribute(buildOrder, 1);
    this.starAttr = new THREE.BufferAttribute(starFlag, 1);

    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('color', this.colorAttr);
    this.geometry.setAttribute('aSize', this.sizeAttr);
    this.geometry.setAttribute('aPhase', this.phaseAttr);
    this.geometry.setAttribute('aBuild', this.buildAttr);
    this.geometry.setAttribute('aStar', this.starAttr);

    this.mainMaterial = new THREE.ShaderMaterial({
      vertexShader: MAIN_VERTEX_SHADER,
      fragmentShader: MAIN_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
        uHeartbeat: { value: 0 },
        uTwinkleSpeed: { value: 3.0 },
        uBuild: { value: 1 },
        uStarGlow: { value: 1 },
        uSpread: { value: 1 },
      },
    });

    this.mainPoints = new THREE.Points(this.geometry, this.mainMaterial);
    this.rootGroup.add(this.mainPoints);
  }

  _initPhotoTree() {
    this.photoTree = new PhotoTree();
    this.scene.add(this.photoTree.group);
  }

  _initBackgroundLayers() {
    // 1. Falling 3D snowflakes
    const snowCount = 1800;
    const snowPos = new Float32Array(snowCount * 3);
    const snowSize = new Float32Array(snowCount);
    const snowPhase = new Float32Array(snowCount);
    for (let i = 0; i < snowCount; i++) {
      snowPos[i * 3] = (Math.random() - 0.5) * 26;
      snowPos[i * 3 + 1] = (Math.random() - 0.5) * 22;
      snowPos[i * 3 + 2] = (Math.random() - 0.5) * 22;
      snowSize[i] = 0.6 + Math.random() * 1.4;
      snowPhase[i] = Math.random();
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    snowGeo.setAttribute('aSize', new THREE.BufferAttribute(snowSize, 1));
    snowGeo.setAttribute('aPhase', new THREE.BufferAttribute(snowPhase, 1));

    this.snowMaterial = new THREE.ShaderMaterial({
      vertexShader: SNOW_VERTEX_SHADER,
      fragmentShader: SNOW_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
        uFade: { value: 1 },
      },
    });
    this.snowPoints = new THREE.Points(snowGeo, this.snowMaterial);
    this.scene.add(this.snowPoints);

    // 2. Distant deep-sky starfield
    const starCount = 1200;
    const starPos = new Float32Array(starCount * 3);
    const starCol = new Float32Array(starCount * 3);
    const c = new THREE.Color();
    for (let i = 0; i < starCount; i++) {
      const r = 28 + Math.random() * 45;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      c.setHSL(0.55 + Math.random() * 0.15, 0.45, 0.72 + Math.random() * 0.25);
      starCol[i * 3] = c.r;
      starCol[i * 3 + 1] = c.g;
      starCol[i * 3 + 2] = c.b;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.15,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.starField = new THREE.Points(starGeo, starMat);
    this.scene.add(this.starField);
  }

  _initFireworkSystem() {
    this.fireworkGroup = new THREE.Group();
    this.scene.add(this.fireworkGroup);
  }

  /**
   * Launches glowing 3D particle fireworks around the tree.
   */
  triggerFirework(burstCount = 2) {
    const theme = THEMES[this.currentTheme] || THEMES.classic;
    const palette = theme.nebula;

    for (let b = 0; b < burstCount; b++) {
      const count = 240;
      const positions = new Float32Array(count * 3);
      const velocities = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);

      const cx = (Math.random() - 0.5) * 8.5;
      const cy = 2.0 + Math.random() * 3.8;
      const cz = (Math.random() - 0.5) * 4.5 - 1.0;

      const baseHex = palette[Math.floor(Math.random() * palette.length)];
      const col = new THREE.Color(baseHex);

      for (let i = 0; i < count; i++) {
        positions[i * 3] = cx;
        positions[i * 3 + 1] = cy;
        positions[i * 3 + 2] = cz;

        const u = Math.random() * 2 - 1;
        const phi = Math.random() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        const speed = 2.6 + Math.random() * 3.8;
        velocities[i * 3] = s * Math.cos(phi) * speed;
        velocities[i * 3 + 1] = u * speed;
        velocities[i * 3 + 2] = s * Math.sin(phi) * speed;

        colors[i * 3] = col.r;
        colors[i * 3 + 1] = col.g;
        colors[i * 3 + 2] = col.b;
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const mat = new THREE.ShaderMaterial({
        vertexShader: FIREWORK_VERTEX_SHADER,
        fragmentShader: FIREWORK_FRAGMENT_SHADER,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        uniforms: {
          uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
          uOpacity: { value: 1.0 },
        },
      });

      const points = new THREE.Points(geo, mat);
      this.fireworkGroup.add(points);
      this.fireworks.push({
        points,
        geo,
        mat,
        velocities,
        age: 0,
        life: 1.65,
      });
    }
  }

  setFormation(formationId) {
    const next = this.formations[formationId];
    if (!next) return;
    if (this.currentFormation === formationId) return;

    this.currentFormation = formationId;
    this.targetPositions.set(next.positions);
    this.targetSizes.set(next.sizes);

    const nextColors = buildThemeColors(this.currentTheme, formationId, this.roles);
    this.targetColors.set(nextColors);
    this.morphProgress = 0;
    this.morphUntil = this.clock.elapsedTime + 2.6;

    // 照片：树形态藏在粒子里、照片形态飞出来单独看、其他形态整体收起
    if (formationId === 'tree') this.photoTree.setMode('tree');
    else if (formationId === 'photoWall') this.photoTree.setMode('focus');
    else this.photoTree.setMode('hidden');
  }

  setTheme(themeId) {
    if (!THEMES[themeId]) return;
    this.currentTheme = themeId;
    const nextColors = buildThemeColors(themeId, this.currentFormation, this.roles);
    this.targetColors.set(nextColors);
    this.morphUntil = this.clock.elapsedTime + 2.0;
  }

  /** 重置回圣诞树并立即落位（开场 / 重播用） */
  resetToTree() {
    this.currentFormation = 'tree';
    const tree = this.formations.tree;
    this.targetPositions.set(tree.positions);
    this.targetSizes.set(tree.sizes);
    this.targetColors.set(buildThemeColors(this.currentTheme, 'tree', this.roles));
    this.currentPositions.set(this.targetPositions);
    this.currentSizes.set(this.targetSizes);
    this.currentColors.set(this.targetColors);
    this.posAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
    this.morphUntil = 0;
    this.rootGroup.rotation.set(0, 0, 0);
    this.photoTree.setMode('tree');
  }

  /** 照片展示：切换上一张 / 下一张 / 放大 */
  nextPhoto() {
    this.photoTree.next();
    return this.photoTree.info;
  }

  prevPhoto() {
    this.photoTree.prev();
    return this.photoTree.info;
  }

  togglePhotoZoom() {
    this.photoTree.toggleZoom();
    return this.photoTree.zoom;
  }

  /** 开场：建造进度 0→1（按高度依次点亮） */
  setBuildProgress(value) {
    this.mainMaterial.uniforms.uBuild.value = value;
  }

  /** 开场：顶部星星点燃强度（0 隐藏 → 1 正常 → >1 爆发） */
  setStarGlow(value) {
    this.mainMaterial.uniforms.uStarGlow.value = value;
  }

  setSnowFade(value) {
    this.snowMaterial.uniforms.uFade.value = value;
  }

  setBloom(strength) {
    this.bloomPass.strength = strength;
  }

  setExposure(value) {
    this.renderer.toneMappingExposure = value;
  }

  /** 渲染分辨率缩放（0.5~1），摄像头开启时降一档，给手势识别让出 CPU/GPU */
  setRenderScale(scale) {
    const pr = Math.min(window.devicePixelRatio, 2) * (scale || 1);
    if (Math.abs((this._renderScale || 1) - (scale || 1)) < 0.01) return;
    this._renderScale = scale || 1;
    this.renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(this.width, this.height);
    this.mainMaterial.uniforms.uPixelRatio.value = pr;
    this.snowMaterial.uniforms.uPixelRatio.value = pr;
  }

  setAutoRotate(enabled) {
    this.autoRotate = enabled;
  }

  updateHandState(state) {
    this.handState = { ...this.handState, ...state };
  }

  _bindResize() {
    this._onResize = () => {
      this.width = this.container.clientWidth || window.innerWidth;
      this.height = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = this.width / this.height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(this.width, this.height);
      this.composer.setSize(this.width, this.height);
      const pr = Math.min(window.devicePixelRatio, 2);
      this.mainMaterial.uniforms.uPixelRatio.value = pr;
      this.snowMaterial.uniforms.uPixelRatio.value = pr;
    };
    window.addEventListener('resize', this._onResize);
  }

  _animate() {
    this._raf = requestAnimationFrame(() => this._animate());
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    // 外部（开场序列）可以挂一帧回调
    if (this.onFrame) this.onFrame(dt, elapsed);

    this.mainMaterial.uniforms.uTime.value = elapsed;
    this.snowMaterial.uniforms.uTime.value = elapsed;

    // Heartbeat effect in Heart formation
    if (this.currentFormation === 'heart') {
      const beat = Math.pow(Math.max(0, Math.sin(elapsed * 3.2)), 6);
      this.mainMaterial.uniforms.uHeartbeat.value = beat * 0.085;
    } else {
      this.mainMaterial.uniforms.uHeartbeat.value *= 0.88;
    }

    // 手势缩放直接交给着色器，CPU 不再逐粒子乘算
    const targetSpread = this.handState.active ? this.handState.spread : 1.0;
    this.smoothSpread += (targetSpread - this.smoothSpread) * Math.min(1, dt * 5.0);
    this.mainMaterial.uniforms.uSpread.value = this.smoothSpread;

    // 只有在变形 / 变色窗口内才做逐粒子插值；静止后整段跳过
    if (elapsed < this.morphUntil) {
      const posLerp = Math.min(1, dt * 4.4);
      const colLerp = Math.min(1, dt * 3.8);
      const sizeLerp = Math.min(1, dt * 4.5);

      const curP = this.currentPositions;
      const tgtP = this.targetPositions;
      const curC = this.currentColors;
      const tgtC = this.targetColors;
      const curS = this.currentSizes;
      const tgtS = this.targetSizes;

      let needsPosUpdate = false;
      let needsColUpdate = false;
      let needsSizeUpdate = false;

      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const i3 = i * 3;
        const dx = tgtP[i3] - curP[i3];
        const dy = tgtP[i3 + 1] - curP[i3 + 1];
        const dz = tgtP[i3 + 2] - curP[i3 + 2];

        if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001 || Math.abs(dz) > 0.001) {
          const swirlFactor = Math.min(0.28, (Math.abs(dx) + Math.abs(dy) + Math.abs(dz)) * 0.045);
          curP[i3] += dx * posLerp - dz * swirlFactor * dt * 2.2;
          curP[i3 + 1] += dy * posLerp;
          curP[i3 + 2] += dz * posLerp + dx * swirlFactor * dt * 2.2;
          needsPosUpdate = true;
        }

        const dcr = tgtC[i3] - curC[i3];
        const dcg = tgtC[i3 + 1] - curC[i3 + 1];
        const dcb = tgtC[i3 + 2] - curC[i3 + 2];
        if (Math.abs(dcr) > 0.002 || Math.abs(dcg) > 0.002 || Math.abs(dcb) > 0.002) {
          curC[i3] += dcr * colLerp;
          curC[i3 + 1] += dcg * colLerp;
          curC[i3 + 2] += dcb * colLerp;
          needsColUpdate = true;
        }

        const ds = tgtS[i] - curS[i];
        if (Math.abs(ds) > 0.003) {
          curS[i] += ds * sizeLerp;
          needsSizeUpdate = true;
        }
      }

      if (needsPosUpdate) this.posAttr.needsUpdate = true;
      if (needsColUpdate) this.colorAttr.needsUpdate = true;
      if (needsSizeUpdate) this.sizeAttr.needsUpdate = true;
    }

    // Rotation & Hand-controlled parallax
    if (this.handState.active) {
      const targetHX = (0.5 - this.handState.x) * Math.PI * 1.45;
      const targetHY = (this.handState.y - 0.5) * 0.65;
      this.smoothHandX += (targetHX - this.smoothHandX) * Math.min(1, dt * 5.5);
      this.smoothHandY += (targetHY - this.smoothHandY) * Math.min(1, dt * 5.5);

      if (this.currentFormation === 'text') {
        this.rootGroup.rotation.y += (this.smoothHandX * 0.35 - this.rootGroup.rotation.y) * Math.min(1, dt * 4);
        this.rootGroup.rotation.x += (this.smoothHandY * 0.45 - this.rootGroup.rotation.x) * Math.min(1, dt * 4);
      } else {
        this.rootGroup.rotation.y += (this.smoothHandX + elapsed * 0.16 - this.rootGroup.rotation.y) * Math.min(1, dt * 4);
        this.rootGroup.rotation.x += (this.smoothHandY - this.rootGroup.rotation.x) * Math.min(1, dt * 4);
      }
    } else {
      if (this.currentFormation === 'text') {
        const targetY = Math.sin(elapsed * 0.65) * 0.22;
        this.rootGroup.rotation.y += (targetY - this.rootGroup.rotation.y) * Math.min(1, dt * 3);
        this.rootGroup.rotation.x += (0 - this.rootGroup.rotation.x) * Math.min(1, dt * 3);
      } else if (this.autoRotate) {
        const speed = this.currentFormation === 'nebula' ? 0.28 : 0.34;
        this.rootGroup.rotation.y += dt * speed;
        this.rootGroup.rotation.x += (0 - this.rootGroup.rotation.x) * Math.min(1, dt * 2.5);
      }
    }

    // Distant starfield gentle drift
    this.starField.rotation.y += dt * 0.018;

    // 照片：跟着树一起转，飞出来时正面朝向镜头
    this.photoTree.update(elapsed, dt, this.rootGroup.rotation.y, this.camera);

    // Update Fireworks
    for (let i = this.fireworks.length - 1; i >= 0; i--) {
      const fw = this.fireworks[i];
      fw.age += dt;
      if (fw.age >= fw.life) {
        this.fireworkGroup.remove(fw.points);
        fw.geo.dispose();
        fw.mat.dispose();
        this.fireworks.splice(i, 1);
        continue;
      }
      const posArr = fw.geo.attributes.position.array;
      const vel = fw.velocities;
      const count = posArr.length / 3;
      for (let j = 0; j < count; j++) {
        const j3 = j * 3;
        vel[j3] *= 0.97;
        vel[j3 + 1] = vel[j3 + 1] * 0.97 - 2.4 * dt;
        vel[j3 + 2] *= 0.97;

        posArr[j3] += vel[j3] * dt;
        posArr[j3 + 1] += vel[j3 + 1] * dt;
        posArr[j3 + 2] += vel[j3 + 2] * dt;
      }
      fw.geo.attributes.position.needsUpdate = true;
      fw.mat.uniforms.uOpacity.value = Math.max(0, 1 - fw.age / fw.life);
    }

    this.controls.update();
    this.composer.render();
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    window.removeEventListener('resize', this._onResize);
    this.controls.dispose();
    this.photoTree.dispose();
    this.renderer.dispose();
  }
}

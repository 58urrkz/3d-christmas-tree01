# 圣诞快乐 · 3D 粒子手势圣诞树

一个纯前端的 3D 圣诞树小作品：22000 颗粒子组成的圣诞树，支持手势隔空操控、
粒子变形、主题换肤、照片藏进树里再用手势召唤出来，并带一段 6.4 秒的电影感开场。

**在线体验（HTTPS，手机可直接开摄像头）**

- 桌面版：<https://58urrkz.github.io/3d-christmas-tree01/>
- 手机版：<https://58urrkz.github.io/3d-christmas-tree01/mobile.html>

包含两个入口：

| 入口 | 说明 |
| --- | --- |
| `index.html` | 桌面版（鼠标 / 键盘 / 摄像头手势） |
| `mobile.html` | 手机版（竖屏自适应布局、触摸操作） |

---

## 一、快速开始

```powershell
# 安装依赖（首次）
npm install

# 启动开发服务器
npm run dev
```

浏览器打开终端提示的地址（默认 <http://localhost:5173/>）。
手机版是同一台服务器上的另一个页面：<http://localhost:5173/mobile.html>

打包与预览：

```powershell
npm run build      # 产物在 dist/
npm run preview    # 预览打包结果
```

> 需要 Node 20.19+ / 22.12+（Vite 8 的要求）。当前环境 Node v22.23.4 已验证可用。

---

## 二、手势与操作

### 手势（需开启摄像头）

| 手势 | 效果 |
| --- | --- |
| ✊ 握拳 | 聚拢成圣诞树 |
| 🖐️ 张开手掌 | 粒子炸开成星云（移动手掌可旋转视角） |
| 🤏 双指捏合 | 3D 跳动粒子爱心 |
| ✌️ 剪刀手 | 「圣诞快乐」立体粒子字样 |
| 👍 点赞 | 水晶雪花 + 放烟花 |
| ☝️ 单指竖起 | 切换主题配色 |
| 👌 OK 手势 | 把藏在树里的照片召唤出来，逐张展示 |

**照片展示模式下**，手势含义会切换：

| 手势 | 效果 |
| --- | --- |
| ☝️ 单指竖起 | 下一张 |
| ✌️ 剪刀手 | 上一张 |
| 🤏 捏合 | 放大 / 还原 |
| 🖐️ 张开手掌 / ✊ 握拳 | 退出，回到圣诞树 |
| 👍 点赞 | 放烟花 |

摄像头只在本地做识别（MediaPipe HandLandmarker），画面不上传。

### 键盘（桌面版）

| 按键 | 功能 |
| --- | --- |
| `1` ~ `5` | 圣诞树 / 星云 / 爱心 / 祝福 / 雪花 |
| `P` | 打开 / 关闭照片展示 |
| `←` `→` | 照片模式下上一张 / 下一张 |
| `Z` | 照片模式下放大 / 还原 |
| `T` | 切换主题 |
| `空格` | 放烟花 |
| `H` | 纯净模式（隐藏界面） |

### 鼠标 / 触摸

- 拖拽旋转，滚轮 / 双指缩放
- 底部控制栏切换形态、主题、烟花、照片、开场重播

---

## 三、放自己的照片

把 `jpg / jpeg / png / webp` 直接丢进这个目录即可，**不需要改代码**：

```
src/assets/photos/
```

程序会自动读取并做成宝丽来小相片。规则：

- 最多读取 **120 张**（`src/photoFlow.js` 的 `MAX_PHOTOS`）
- 照片会被**等比裁切**成 4:5，不会变形
- 默认**不显示在树上**，只有比 `👌` 时才从树里飞出来（`src/photoTree.js` 的 `showInTree`）
- 照片数量多时纹理自动降分辨率，控制显存占用：

| 照片数量 | 单张纹理 |
| --- | --- |
| ≤ 24 张 | 512 × 640 |
| 25 ~ 60 张 | 384 × 480 |
| > 60 张 | 256 × 320 |

- 没有照片时会自动生成渐变占位图，所以空目录也能直接跑

---

## 四、开场动画（6.4 秒）

| 时间 | 画面 |
| --- | --- |
| 0.35s | 粒子从树脚旋涡升起，沿高度自下而上依次点亮 |
| 2.9s | 树顶星星点燃，泛光与曝光闪光爆发 |
| 3.05s | 两轮烟花炸开，雪花开始飘落 |
| 3.9s | 「圣诞快乐」金色标题浮现 |
| 4.95s | 控制栏淡入，交还鼠标操控 |
| 6.4s | 结束 |

右下角「跳过开场」可随时跳到最终状态；底部「▶ 开场」可重播。

---

## 五、目录结构

```
christmas-tree/
├── index.html              桌面版页面
├── mobile.html             手机版页面
├── vite.config.js          桌面版配置
├── vite.mobile.config.js   手机版单独打包配置
├── public/
│   ├── models/             手势识别模型（hand_landmarker.task）
│   └── wasm/               MediaPipe wasm
└── src/
    ├── main.js             桌面版入口：UI 绑定、手势派发、快捷键
    ├── treeScene.js        Three.js 场景：粒子系统、泛光、雪花、烟花、机位
    ├── shapes.js           粒子形态生成（树 / 星云 / 爱心 / 文字 / 雪花 / 照片态）
    ├── themes.js           四套配色
    ├── handTracker.js      MediaPipe 手势识别与分类
    ├── intro.js            开场动画时间线
    ├── photoFlow.js        照片加载 → 画布 → 纹理
    ├── photoTree.js        宝丽来相片（藏树里 / 单张展示）
    ├── style.css           桌面版样式
    └── mobile/
        ├── mobile.js       手机版入口
        └── mobile.css      手机版样式
```

---

## 六、常用可调参数

| 想改什么 | 文件 | 位置 |
| --- | --- | --- |
| 粒子总数 | `src/shapes.js` | `PARTICLE_COUNT = 22000` |
| 祝福文字内容 | `src/shapes.js` | `TEXT_LINES` 数组（改完自动排版居中） |
| 树的层数 / 锥体半径 | `src/shapes.js` | `createTreeFormation` 里的 `tiers`、`maxBaseRadius` |
| 主题配色 | `src/themes.js` | `THEMES` 对象 |
| 照片数量上限 | `src/photoFlow.js` | `MAX_PHOTOS` |
| 照片大小 / 是否挂树上 / 展示区尺寸 | `src/photoTree.js` | `CONFIG` 对象 |
| 泛光强度 / 阈值 | `src/treeScene.js` | `UnrealBloomPass` 参数（0.42 / 0.32 / 0.58） |
| 开场各阶段时间 | `src/intro.js` | `apply()` 里的时间阈值 |

---

## 七、技术要点

- **粒子渲染**：单次 `THREE.Points` 绘制 22000 个粒子，自定义着色器做大小衰减、
  闪烁、心跳脉冲；加色混合（AdditiveBlending）+ UnrealBloom 泛光。
- **形态变形**：所有形态预生成同长度的位置/大小数组，切换时按帧做插值并带切向旋转，
  形成螺旋过渡；静止后跳过整段 CPU 循环（每帧省数万次运算）。
- **开场建造**：每个粒子带一个「出现时刻」属性，着色器按 `uBuild` 判定是否显形，
  同时从下方旋涡飞入，全程零 CPU 开销。
- **手势缩放**：缩放系数放进 uniform，由 GPU 处理，不逐粒子乘算。
- **照片层**：照片是真实的 `Mesh + CanvasTexture`，不是粒子；相框亮度压在
  Bloom 阈值之下，避免泛光糊成白斑。

---

## 八、常见问题

**1. 启动报错 `vite:command-lock` / `Found another Vite dev process`**

同一个项目已经有一个 dev 服务在跑。直接访问终端里那个地址即可；
或者先关掉旧进程再启动：

```powershell
taskkill /PID <旧进程PID> /F
npm run dev
```

**2. 摄像头没有画面**

- 浏览器需要 `https` 或 `localhost` 才允许调用摄像头；局域网 IP 访问时建议用
  Chrome 的 `chrome://flags/#unsafely-treat-insecure-origin-as-secure` 把该地址加入白名单。
- 手机浏览器要在系统设置里给浏览器开摄像头权限。
- 拒绝授权也不影响使用，鼠标 / 触摸 / 底部按钮都能操作。

**3. 换了照片没生效**

文件名带哈希（如手机导出的 `06e854a9...jpg`）会自动显示成「第 N 张」，属正常。
若不显示，检查格式是否为 jpg / png / webp，并重新启动一次 dev 服务器。

**4. 手机上画面被裁切**

请用 `mobile.html`，不要用桌面版。手机版会按屏幕比例自动计算机位。
想真机调试，用下面命令让局域网可访问：

```powershell
npx vite --host --bypass-lock
```

手机打开 `http://<电脑局域网IP>:5173/mobile.html`。

**5. 想单独打包手机版**

```powershell
npx vite build -c vite.mobile.config.js   # 产物在 dist-mobile/
```

---

## 九、已知限制

- 粒子数与纹理尺寸是固定配置，低端手机可能掉帧；可在 `shapes.js` 调低 `PARTICLE_COUNT`。
- 手势识别需要较好的光照与正面手部姿态，快速挥手容易识别不到。
- 桌面版机位按横屏设计，竖屏窗口下树会被裁切（这是手机版存在的意义）。
- 照片是等比裁切，横构图照片上下会被裁掉一部分。

---

## 十、依赖

| 依赖 | 版本 | 用途 |
| --- | --- | --- |
| [three](https://threejs.org/) | ^0.183.2 | 3D 渲染、泛光后期 |
| [@mediapipe/tasks-vision](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) | ^0.10.34 | 手部关键点识别 |
| [vite](https://vite.dev/) | ^8.0.0 | 开发服务器与打包 |

祝圣诞快乐 🎄

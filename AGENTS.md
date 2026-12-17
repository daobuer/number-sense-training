# 项目上下文

## 项目概览

“数感训练场”是一款练习二十以内个位加法的纯静态网页游戏。玩家观察随机被加数与直升机所在标尺位置，点击第二列十格设置加数，发射炮弹验证结果。应用不依赖服务端、数据库或外部素材，所有状态仅保存在当前页面内存中。

## 技术栈

- **核心**：Vite 8、Vanilla TypeScript、SVG
- **样式**：原生 CSS，PostCSS + Autoprefixer
- **音频**：Web Audio API 实时合成
- **兼容目标**：构建目标 ES2019；CSS 兼容 iOS 12

## 目录结构

```
├── scripts/                 # 构建与启动脚本
│   ├── build.sh             # pnpm install + Vite 静态构建
│   ├── dev.sh               # Vite 开发服务器
│   ├── prepare.sh           # 环境预处理
│   └── start.sh             # Vite 静态生产预览
├── src/
│   ├── index.css            # 全部视觉样式、响应式与 CSS 动效
│   ├── index.ts             # 浏览器入口
│   ├── main.ts              # 页面与 SVG 场景模板
│   ├── game.ts              # 出题、交互、弹道、爆炸及胜利状态机
│   └── audio.ts             # 出膛、飞行、落地与胜利音效
├── DESIGN.md                # 视觉、交互及兼容性设计规范
├── index.html               # HTML 入口
├── package.json             # pnpm 依赖与检查命令
├── tsconfig.json            # strict + ES2019
└── vite.config.ts           # 静态构建与开发服务配置
```

## 包管理与常用命令

仅允许使用 **pnpm**，严禁使用 npm 或 yarn。

```bash
pnpm install
pnpm dev
pnpm build
pnpm ts-check
pnpm lint
pnpm lint:style
```

## 核心实现约定

### 出题与计格

- `src/game.ts` 中被加数范围为 0—9。
- 目标结果不低于被加数，且目标与被加数之差为 0—10，保证每局可解。
- 两列格子 DOM 顺序为 10 到 1，计数与填充方向为自下而上；1—5 格蓝色、6—10 格红色。
- 右列采用切换选择：点击其他数值格直接设置加数，再次点击当前已选数值格归零；“加数归零”按钮始终显式归零。
- 标尺共 20 格，每 5 格一组颜色；额外绘制 0 刻度用于和为 0 的落点。
- 直升机以目标格中心定位，脚架宽度不超过单格宽度。

### 发射与历史记录

- 发射期间及胜利后禁用加数、清零和发射按钮，避免重复动画。
- SVG 二次贝塞尔路径由炮口与结果落点计算；炮管先按弹道起点切线瞄准，旋转时长与角度差成正比，落地爆炸后再按时长规则复位。
- 炮管瞄准、飞行和复位期间保持发射锁，避免多个 `requestAnimationFrame` 动画同时修改炮管。炮弹使用 `requestAnimationFrame` 和 `getPointAtLength()` 飞行。
- 未命中时只将加数清零；不得清空 `trajectory-layer` 或 `impact-layer`。
- 每次发射保留一条 SVG 虚线弹道及一个落点星形标记，页面刷新开始新局时才重置。
- 命中后播放直升机爆炸，延时 1000ms 显示不可取消的模态框；“再来一局”通过页面刷新重开。

### 音频

- 音效必须由用户点击触发后再创建或恢复 `AudioContext`。
- 保留 `webkitAudioContext` 回退，兼容旧版 Safari。
- 关闭音效或飞行结束时必须停止飞行振荡器，避免持续发声。

## 编码与兼容性规范

- TypeScript 使用 `strict`，禁止隐式 `any`、`as any` 和未使用变量。
- 不使用可选链、空值合并、逻辑赋值等 ES2020+ 语法。
- 核心动画不依赖 Web Animations API。
- 不使用 Flex `gap`、`clamp()`、CSS `aspect-ratio`、容器查询等 iOS 12 不支持的特性。
- 保留 `rgba()` 与 `max-width` 媒体查询写法；Stylelint 中对应的新语法规则已关闭，避免自动修复破坏兼容性。
- SVG 场景常量集中在 `src/game.ts` 顶部；修改标尺尺寸时需同步检查炮口、直升机脚架及落点映射。
- 不新增服务端 API、持久化存储或外部网络依赖。

## 修改前检查

- 视觉、交互或响应式改动前先阅读 `DESIGN.md`，并将用户新增偏好增量写入该文件。
- 修改发射或重开逻辑后，重点检查：错误清零、历史轨迹保留、重复发射锁定、胜利弹窗不可取消。
- 交付前运行 TypeScript、ESLint、Stylelint 与生产构建检查；本项目无后端 API，不需要接口冒烟测试。

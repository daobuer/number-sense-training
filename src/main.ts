/* 引入全局视觉样式与游戏控制器；页面挂载后由 AdditionGame 接管全部交互。 */
import './index.css';
import { AdditionGame } from './game';

/** 被加数列使用不可点击的格子，只负责展示随机数对应的填充数量。 */
const BASE_CELL_KIND = 'base';

/** 加数列使用可点击的按钮格子，负责接收玩家选择的数值。 */
const ADDEND_CELL_KIND = 'addend';

/**
 * 生成一列自上而下的十格 HTML。
 * DOM 按 10 到 1 排列，因此视觉底部始终是数值 1；填充时仍按数值大小判断，
 * 从而实现“自下而上计数”。底部 1—5 格使用蓝色，顶部 6—10 格使用红色。
 *
 * @param kind 数列类型，决定渲染普通格子还是按钮格子，并附加行为类名。
 * @returns 可直接插入数列容器的十个格子字符串。
 */
function renderCells(kind: typeof BASE_CELL_KIND | typeof ADDEND_CELL_KIND): string {
  /** 保存逐格生成的 HTML 片段，最后一次性拼接，避免重复操作 DOM。 */
  const cells: string[] = [];

  /* 倒序遍历保证第一行是 10、最后一行是 1，与自下而上的计数方向一致。 */
  for (let value = 10; value >= 1; value -= 1) {
    /** 颜色类只描述格子所在分组，是否真正填色由后续的 is-filled 状态决定。 */
    const colorClass = value <= 5 ? 'cell-blue' : 'cell-red';
    /** 被加数列添加 base-cell，加数列添加 addend-cell，供游戏控制器分别查询。 */
    const behaviorClass = kind === BASE_CELL_KIND ? 'base-cell' : 'addend-cell';
    /** 普通格子使用 div，按钮格子使用 button，保证右列支持键盘操作。 */
    const tag = kind === BASE_CELL_KIND ? 'div' : 'button';
    /** 仅右列按钮需要 type=button，防止未来放入表单时意外提交。 */
    const buttonAttribute = kind === ADDEND_CELL_KIND ? 'type="button"' : '';
    /** 加数格额外提供屏幕阅读器标签；data-value 始终保留格子的真实数值。 */
    const ariaAttribute = kind === ADDEND_CELL_KIND ? `aria-label="设置加数为 ${value}"` : '';

    cells.push(
      `<${tag} ${buttonAttribute} class="number-cell ${behaviorClass} ${colorClass}" data-value="${value}" ${ariaAttribute}><span class="cell-value">${value}</span><span class="cell-corner"></span></${tag}>`,
    );
  }

  return cells.join('');
}

/**
 * 构造页面静态结构并创建游戏实例。
 * 本函数只执行一次；之后所有数字、状态和 SVG 动态元素均由 AdditionGame 更新。
 * 模板内不写入随机值，避免静态结构与初始化状态不一致。
 */
function mountApp(): void {
  /** 查找 Vite 页面入口；缺失时立即抛错，避免游戏在空页面上静默失败。 */
  const app = document.querySelector<HTMLDivElement>('#app');
  if (!app) {
    throw new Error('App root not found');
  }

  app.innerHTML = `
    <div class="app-shell">
      <!-- 顶部品牌与全局音效开关。 -->
      <header class="topbar">
        <div class="brand" aria-label="数感训练场">
          <span class="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 48 48" width="44" height="44"><path d="M24 3 30 17 45 18 34 29 37 44 24 37 11 44 14 29 3 18 18 17Z" fill="currentColor" stroke="#173B57" stroke-width="2.5" stroke-linejoin="round"/><path d="m18 24 4 4 9-10" fill="none" stroke="#173B57" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </span>
          <div><strong>数感训练场</strong><small>NUMBER SENSE RANGE</small></div>
        </div>
        <div class="topbar-actions">
          <span class="level-pill"><span class="level-dot"></span>20以内加法</span>
          <button type="button" class="sound-button" id="sound-toggle" aria-label="关闭音效" aria-pressed="true">
            <svg class="sound-on-icon" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/></svg>
            <svg class="sound-off-icon" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m16 10 5 5m0-5-5 5"/></svg>
            <span id="sound-label">音效开</span>
          </button>
        </div>
      </header>

      <!-- 主内容包含玩法说明、双列十格和 SVG 射击场景。 -->
      <main class="main-content" id="main-content">
        <section class="intro">
          <div class="intro-copy">
            <p class="eyebrow"><span>PLAY &amp; LEARN</span> 二十以内加法练习</p>
            <h1>算出距离，<em>一炮命中！</em></h1>
            <p>看看左边有多少格，再补上右边的格子，让两个数的和正好到达直升机。</p>
          </div>
          <aside class="mission-note" aria-label="本局任务">
            <span class="mission-note-icon" aria-hidden="true">★</span>
            <div><small>本局任务</small><strong>让炮弹落在直升机的位置</strong></div>
          </aside>
        </section>

        <div class="game-board">
          <!-- 左侧运算区：随机被加数、玩家加数、算式与发射按钮。 -->
          <aside class="operation-panel" aria-label="加法操作区">
            <div class="panel-heading">
              <span class="step-number">01</span>
              <div><h2>先摆一摆，再算一算</h2><p>点击右列格子，给直升机补距离</p></div>
            </div>
            <div class="column-labels" aria-hidden="true"><span>被加数</span><span class="plus-label">+</span><span>加数</span></div>
            <div class="number-towers">
              <div class="number-column" id="base-column" role="img">${renderCells(BASE_CELL_KIND)}</div>
              <div class="large-plus" aria-hidden="true">+</div>
              <div class="number-column" id="addend-column" role="group" aria-label="选择加数">${renderCells(ADDEND_CELL_KIND)}</div>
            </div>
            <div class="tower-footer">
              <div class="color-legend" aria-label="颜色说明"><span><i class="legend-blue"></i>1—5格</span><span><i class="legend-red"></i>6—10格</span></div>
              <button type="button" class="clear-button" id="clear-addend">加数归零</button>
            </div>
            <div class="equation-card" aria-label="当前算式">
              <span class="equation-number" id="base-value">0</span><span class="equation-symbol">+</span><span class="equation-number" id="addend-value">0</span><span class="equation-symbol">=</span><span class="equation-number equation-result" id="equation-result">?</span>
            </div>
            <button type="button" class="fire-button" id="fire-button">
              <span class="fire-button-icon" aria-hidden="true"><svg viewBox="0 0 26 26" width="23" height="23"><path d="m4 19 10-10 4 4-10 10H4v-4Z" fill="currentColor"/><path d="m15 7 4-4 4 4-4 4" fill="#F4B942"/><path d="M3 12h5M5 7l4 3M2 17l4 1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span>
              <span id="fire-label">发射！</span><span class="button-arrow" aria-hidden="true">→</span>
            </button>
            <p class="operation-hint"><span aria-hidden="true">↖</span> 点格加数，再点已选格归零；不点则表示加 0</p>
          </aside>

          <!-- 右侧射击区：状态、可复用 SVG 场景和操作提示。 -->
          <section class="range-panel" aria-label="大炮射击区">
            <div class="range-heading">
              <div class="panel-heading"><span class="step-number step-number-green">02</span><div><h2>瞄准直升机脚下的数字</h2><p>你的加法结果，就是炮弹的落点</p></div></div>
              <div class="shot-counter"><small>试射记录</small><strong id="shot-count">等待发射</strong></div>
            </div>
            <div class="game-status" id="game-status" role="status" aria-live="polite" data-tone="ready"><span class="status-icon" aria-hidden="true">✦</span><span id="status-text">先数一数，再选择要补上的格子。</span></div>

            <div class="scene-wrap">
              <svg class="game-scene" id="game-scene" viewBox="0 0 960 500" role="img" aria-labelledby="scene-title scene-description">
                <title id="scene-title">二十以内加法射击场</title>
                <desc id="scene-description">大炮位于标尺左侧，直升机停在随机数字格上。每次发射都会留下虚线弹道和星形落点。</desc>
                <defs>
                  <linearGradient id="sky-wash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E8F1E9"/><stop offset="1" stop-color="#F7F2E7"/></linearGradient>
                  <filter id="soft-shadow" x="-30%" y="-30%" width="160%" height="180%"><feDropShadow dx="0" dy="5" stdDeviation="3" flood-color="#173B57" flood-opacity=".18"/></filter>
                </defs>
                <!-- 静态背景不会随发射重绘。 -->
                <path d="M0 0H960V500H0Z" fill="url(#sky-wash)"/>
                <g fill="#FFFDF7" opacity=".8"><path d="M161 96c5-25 43-27 51-5 24-11 47 20 25 34h-86c-24-8-13-36 10-29Z"/><path d="M712 86c4-19 32-21 40-4 18-8 36 15 20 27h-68c-18-7-9-28 8-23Z"/></g>
                <g fill="none" stroke="#A9BDAE" stroke-width="2" stroke-linecap="round" opacity=".65"><path d="M735 155q9-9 18 0 9-9 18 0M783 124q7-7 14 0 7-7 14 0M267 154q7-7 14 0 7-7 14 0"/></g>
                <path d="M0 431q136-32 270 3t269-2 270-5 151 5V500H0Z" fill="#DCE7D5"/>
                <path d="M0 464q126-21 254-1t273 0 258-2 175 4V500H0Z" fill="#CEDCC7"/>

                <!-- 分层 SVG：历史轨迹在场景后方，标尺和角色居中，临时特效与炮弹在最上层。 -->
                <g id="trajectory-layer" aria-hidden="true"></g>
                <g id="ruler-layer"></g>
                <g id="impact-layer" aria-hidden="true"></g>

                <g id="helicopter"></g>

                <!-- 炮耳位于场景 (54,384)，炮管长 74；初始角与炮口坐标需和游戏脚本常量同步。 -->
                <g id="cannon" class="cannon" transform="translate(48 360)">
                  <g id="cannon-aim" transform="rotate(-64 6 24)">
                    <g class="cannon-recoil">
                      <path d="M18 11h50q12 0 12 13t-12 13H18Q6 37 6 24T18 11Z" fill="#3B82C4" stroke="#173B57" stroke-width="5" stroke-linejoin="round"/>
                      <path d="M72 10v28" fill="none" stroke="#173B57" stroke-width="8" stroke-linecap="round"/>
                      <path d="M25 17h37" fill="none" stroke="#9CC8E8" stroke-width="4" stroke-linecap="round"/>
                    </g>
                  </g>
                  <circle cx="6" cy="24" r="23" fill="#F4B942" stroke="#173B57" stroke-width="5"/>
                  <circle cx="6" cy="24" r="7" fill="#FFFDF7" stroke="#173B57" stroke-width="4"/>
                  <path d="M6 2v44M-15 24h42M-9 9l30 30M-9 39l30-30" stroke="#173B57" stroke-width="3" opacity=".65"/>
                  <path d="M-20 56h64" stroke="#173B57" stroke-width="5" stroke-linecap="round"/>
                </g>

                <!-- 以下动态层在多次试射间复用，不会在错误清零时被清空。 -->
                <g id="particle-layer" aria-hidden="true"></g>
                <g id="projectile" class="projectile" visibility="hidden" aria-hidden="true"><circle r="12" fill="#173B57"/><circle cx="-3" cy="-4" r="3" fill="#F4B942"/></g>
              </svg>
              <div class="scene-key" aria-hidden="true"><span><i class="key-line"></i>每次试射的轨迹</span><span><i class="key-star">★</i>落点记录</span></div>
            </div>
            <div class="range-footer">
              <div class="target-tip"><span class="target-tip-icon" aria-hidden="true">⌁</span><div><strong>观察直升机，不着急发射</strong><small>从左往右数一数，看看它停在哪一格</small></div></div>
              <span class="range-badge">0—20</span>
            </div>
          </section>
        </div>
        <footer class="page-footer"><span>✦ 每一次试射都会留下痕迹，再试一次就很棒！</span><span>蓝格看五以内 · 红格看六到十 · 色段帮助快速数感</span></footer>
      </main>
    </div>

    <!-- 胜利层没有关闭按钮，也不监听遮罩点击，只能点击“再来一局”重开。 -->
    <div class="win-modal" id="win-modal" role="alertdialog" aria-modal="true" aria-labelledby="win-title" aria-describedby="win-description" hidden>
      <div class="modal-backdrop"></div>
      <section class="win-card">
        <span class="confetti confetti-one"></span><span class="confetti confetti-two"></span><span class="confetti confetti-three"></span><span class="confetti confetti-four"></span>
        <div class="win-emblem" aria-hidden="true"><svg viewBox="0 0 120 100" width="120" height="100"><path d="m25 54-13 40 27-11 15 16 10-43M84 54l19 36-25-7-11 17-14-44" fill="#3B82C4" stroke="#173B57" stroke-width="4" stroke-linejoin="round"/><circle cx="60" cy="42" r="38" fill="#F4B942" stroke="#173B57" stroke-width="4"/><path d="m60 15 8 17 19 2-14 13 4 19-17-9-17 9 4-19-14-13 19-2Z" fill="#FFFDF7" stroke="#173B57" stroke-width="3" stroke-linejoin="round"/></svg></div>
        <p class="win-kicker">加法小能手</p><h2 id="win-title">命中目标，太棒了！</h2><p id="win-description">你找到了刚刚好的加数。</p>
        <div class="win-equation" id="win-equation">0 + 0 = 0</div><p class="win-shots" id="win-shots">共试射 1 次</p>
        <button type="button" class="restart-button" id="restart-button">再来一局 <span aria-hidden="true">↻</span></button><small class="win-note">点击后会重新生成一道加法题</small>
      </section>
    </div>
  `;

  /* 所有静态节点已经插入文档，此时创建控制器才能正确查询并绑定元素。 */
  new AdditionGame();
}

/* 启动页面渲染；本应用没有服务端数据或持久化初始化步骤。 */
mountApp();

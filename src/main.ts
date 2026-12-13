import { AdditionGame } from './game';

function createColumnCells(column: 'base' | 'addend'): string {
  const cells: string[] = [];

  for (let value = 10; value >= 1; value -= 1) {
    const colorClass = value <= 5 ? 'cell-blue' : 'cell-red';
    const content = `<span class="cell-value">${value}</span><span class="cell-corner"></span>`;

    if (column === 'addend') {
      cells.push(
        `<button class="number-cell addend-cell ${colorClass}" type="button" data-value="${value}" aria-label="将加数设为 ${value}" aria-pressed="false">${content}</button>`,
      );
    } else {
      cells.push(
        `<div class="number-cell base-cell ${colorClass}" data-value="${value}" aria-hidden="true">${content}</div>`,
      );
    }
  }

  return cells.join('');
}

export function initApp(): void {
  const app = document.getElementById('app');

  if (!app) {
    throw new Error('App element not found');
  }

  app.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <div class="brand" aria-label="数感训练场">
          <span class="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 44 44" width="44" height="44">
              <path d="M22 3 27 15 40 16 30 25 33 38 22 31 11 38 14 25 4 16 17 15Z" fill="currentColor"></path>
              <circle cx="22" cy="21" r="5" fill="#f7f2e7"></circle>
            </svg>
          </span>
          <span><strong>数感训练场</strong><small>NUMBER SENSE CLUB</small></span>
        </div>
        <div class="topbar-actions">
          <span class="level-pill"><span class="level-dot"></span>20 以内加法</span>
          <button class="sound-button" id="sound-toggle" type="button" aria-pressed="true" aria-label="关闭音效">
            <svg class="sound-on-icon" viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Zm12.5-1.5a6 6 0 0 1 0 9M19 5a10 10 0 0 1 0 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path></svg>
            <svg class="sound-off-icon" viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Zm12 1 5 5m0-5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"></path></svg>
            <span id="sound-label">音效开</span>
          </button>
        </div>
      </header>

      <main class="main-content" id="main-content">
        <section class="intro" aria-labelledby="page-title">
          <div class="intro-copy">
            <p class="eyebrow"><span>MISSION 01</span> 小小神炮手</p>
            <h1 id="page-title">算出距离，<em>一炮命中！</em></h1>
            <p>看看左边的数，再点选要补上的数。让加法结果正好落在直升机的位置吧。</p>
          </div>
          <div class="mission-note" aria-label="本局任务">
            <span class="mission-note-icon" aria-hidden="true">★</span>
            <span><small>本局任务</small><strong>对准直升机，算出正确加法</strong></span>
          </div>
        </section>

        <div class="game-board">
          <aside class="operation-panel" aria-labelledby="operation-title">
            <div class="panel-heading">
              <span class="step-number">01</span>
              <div><h2 id="operation-title">摆一摆，算一算</h2><p>点击右列格子装填加数</p></div>
            </div>

            <div class="column-labels" aria-hidden="true">
              <span>原来的数</span><span class="plus-label">+</span><span>加上的数</span>
            </div>
            <div class="number-towers">
              <div class="number-column" id="base-column" aria-label="被加数十格">${createColumnCells('base')}</div>
              <div class="large-plus" aria-hidden="true">+</div>
              <div class="number-column" id="addend-column" aria-label="加数十格">${createColumnCells('addend')}</div>
            </div>

            <div class="tower-footer">
              <div class="color-legend" aria-label="颜色规则"><span><i class="legend-blue"></i>1—5</span><span><i class="legend-red"></i>6—10</span></div>
              <button class="clear-button" id="clear-addend" type="button">加数归零</button>
            </div>

            <div class="equation-card" aria-label="当前加法算式">
              <span class="equation-number" id="base-value">0</span>
              <span class="equation-symbol">+</span>
              <span class="equation-number" id="addend-value">0</span>
              <span class="equation-symbol">=</span>
              <span class="equation-number equation-result" id="equation-result">?</span>
            </div>

            <button class="fire-button" id="fire-button" type="button">
              <span class="fire-button-icon" aria-hidden="true">
                <svg viewBox="0 0 26 26" width="24" height="24"><path d="m4 21 5-8 9-9 4-1-1 5-9 9-8 4Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"></path><path d="m8 12 6 6M5 5l2 2M3 10h3M10 3v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path></svg>
              </span>
              <span id="fire-label">发射！</span>
              <span class="button-arrow" aria-hidden="true">→</span>
            </button>
            <p class="operation-hint"><span aria-hidden="true">↑</span> 自下而上填格，空格不计数</p>
          </aside>

          <section class="range-panel" aria-labelledby="range-title">
            <div class="range-heading">
              <div class="panel-heading">
                <span class="step-number step-number-green">02</span>
                <div><h2 id="range-title">瞄准目标，发射！</h2><p>直升机脚下的格子，就是目标结果</p></div>
              </div>
              <div class="shot-counter"><small>试射记录</small><strong id="shot-count">等待发射</strong></div>
            </div>

            <div class="game-status" id="game-status" data-tone="ready" role="status" aria-live="polite">
              <span class="status-icon" aria-hidden="true">✦</span>
              <span id="status-text">先观察直升机，再选择要加上的数。</span>
            </div>

            <div class="scene-wrap">
              <svg id="game-scene" class="game-scene" viewBox="0 0 960 500" width="960" height="500" role="img" aria-label="大炮、直升机和二十格数字标尺">
                <defs>
                  <linearGradient id="sky-wash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eef5ee"></stop><stop offset="1" stop-color="#f7f2e7"></stop></linearGradient>
                  <filter id="soft-shadow" x="-30%" y="-30%" width="160%" height="180%"><feDropShadow dx="0" dy="5" stdDeviation="4" flood-color="#173b57" flood-opacity="0.16"></feDropShadow></filter>
                </defs>
                <rect x="0" y="0" width="960" height="500" rx="22" fill="url(#sky-wash)"></rect>
                <g class="sky-details" aria-hidden="true">
                  <path d="M73 105c10-25 45-23 51 1 24-13 46 5 41 24H49c-5-17 7-28 24-25Z" fill="#fffdf7" opacity=".8"></path>
                  <path d="M737 85c8-20 36-19 42 0 19-10 38 4 33 20h-94c-4-14 6-23 19-20Z" fill="#fffdf7" opacity=".85"></path>
                  <circle cx="876" cy="72" r="31" fill="#f4d98c" opacity=".65"></circle>
                  <path d="M0 340 104 254l66 52 92-91 110 125Z" fill="#dfe9d9" opacity=".75"></path>
                  <path d="m570 340 112-105 72 61 74-86 132 130Z" fill="#e4ead7" opacity=".8"></path>
                  <path d="M0 389c127-31 236-21 346 5 144-43 275-32 385-4 92-23 158-20 229-1v111H0Z" fill="#e8e6cb"></path>
                  <path d="M0 433c179-27 296 12 441 0 181-32 313 18 519-7v74H0Z" fill="#dce3c7"></path>
                </g>
                <g id="trajectory-layer" class="trajectory-layer" aria-hidden="true"></g>
                <g id="ruler-layer" class="ruler-layer" aria-hidden="true"></g>
                <g id="impact-layer" class="impact-layer" aria-hidden="true"></g>
                <g id="helicopter" class="helicopter" aria-hidden="true"></g>
                <g id="cannon" class="cannon" aria-hidden="true">
                  <g class="cannon-recoil">
                    <path d="M30 368 70 309q5-7 12-2l12 10q7 5 1 13L51 383Z" fill="#32749a" stroke="#173b57" stroke-width="5" stroke-linejoin="round"></path>
                    <path d="m70 309 25 18" fill="none" stroke="#173b57" stroke-width="8" stroke-linecap="round"></path>
                    <path d="M41 365 61 383" fill="none" stroke="#78a9bf" stroke-width="6" stroke-linecap="round"></path>
                  </g>
                  <path d="M41 383 23 409h65L61 382Z" fill="#e3a94f" stroke="#173b57" stroke-width="5" stroke-linejoin="round"></path>
                  <circle cx="47" cy="408" r="28" fill="#f4b942" stroke="#173b57" stroke-width="6"></circle>
                  <circle cx="47" cy="408" r="11" fill="#f7f2e7" stroke="#173b57" stroke-width="5"></circle>
                  <path d="M47 383v50M22 408h50M29 390l36 36M65 390l-36 36" stroke="#173b57" stroke-width="3" opacity=".55"></path>
                </g>
                <g id="projectile" class="projectile" visibility="hidden" aria-hidden="true">
                  <circle r="11" fill="#173b57" stroke="#fffdf7" stroke-width="3"></circle>
                  <circle cx="-3" cy="-3" r="3" fill="#fffdf7" opacity=".7"></circle>
                </g>
                <g id="particle-layer" class="particle-layer" aria-hidden="true"></g>
              </svg>
              <div class="scene-key" aria-hidden="true"><span><i class="key-line"></i>历史弹道</span><span><i class="key-star">★</i>落点记录</span></div>
            </div>

            <div class="range-footer">
              <div class="target-tip"><span class="target-tip-icon" aria-hidden="true">⌖</span><span><strong>瞄准小提示</strong><small>先找到目标数，再想一想还差多少</small></span></div>
              <span class="range-badge">0 — 20</span>
            </div>
          </section>
        </div>

        <footer class="page-footer"><span>✦ 每一次试射都会留下轨迹，错误也是发现答案的线索。</span><span>纯浏览器运行 · 无需联网</span></footer>
      </main>
    </div>

    <div class="win-modal" id="win-modal" role="alertdialog" aria-modal="true" aria-labelledby="win-title" aria-describedby="win-description" hidden>
      <div class="modal-backdrop"></div>
      <div class="win-card">
        <div class="confetti confetti-one" aria-hidden="true"></div><div class="confetti confetti-two" aria-hidden="true"></div><div class="confetti confetti-three" aria-hidden="true"></div><div class="confetti confetti-four" aria-hidden="true"></div>
        <div class="win-emblem" aria-hidden="true"><svg viewBox="0 0 90 90" width="90" height="90"><path d="m45 5 10 23 25 2-19 17 6 25-22-13-22 13 6-25L10 30l25-2Z" fill="#f4b942" stroke="#173b57" stroke-width="4" stroke-linejoin="round"></path><path d="m31 43 9 9 20-21" fill="none" stroke="#173b57" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"></path></svg></div>
        <p class="win-kicker">MISSION COMPLETE</p>
        <h2 id="win-title">命中目标，太棒了！</h2>
        <p id="win-description">你找到了正确的加法组合。</p>
        <div class="win-equation" id="win-equation">0 + 0 = 0</div>
        <p class="win-shots" id="win-shots">本局完成</p>
        <button class="restart-button" id="restart-button" type="button">再来一局 <span aria-hidden="true">↻</span></button>
        <small class="win-note">新的数字和靶位正在等你</small>
      </div>
    </div>
  `;

  new AdditionGame();
}

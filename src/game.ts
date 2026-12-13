import { SoundEngine } from './audio';

const SVG_NS = 'http://www.w3.org/2000/svg';
const RULER_X = 110;
const RULER_Y = 400;
const CELL_WIDTH = 40;
const HELICOPTER_Y = 342;
const MUZZLE: Point = { x: 86, y: 318 };
const TRAJECTORY_COLORS = ['#16877b', '#32749a', '#7868a6', '#d27a42', '#4d946b'];

interface Point {
  x: number;
  y: number;
}

interface GameState {
  base: number;
  addend: number;
  target: number;
  shots: number;
  firing: boolean;
  won: boolean;
}

interface Particle {
  element: SVGElement;
  velocityX: number;
  velocityY: number;
  rotation: number;
  spin: number;
}

function getElement<T extends Element>(selector: string): T {
  const element = document.querySelector(selector);

  if (!element) {
    throw new Error(`Required element not found: ${selector}`);
  }

  return element as T;
}

function createSvgElement<T extends SVGElement>(tagName: string): T {
  return document.createElementNS(SVG_NS, tagName) as T;
}

function getPointForValue(value: number): Point {
  if (value === 0) {
    return { x: RULER_X, y: RULER_Y };
  }

  return {
    x: RULER_X + (value - 0.5) * CELL_WIDTH,
    y: RULER_Y,
  };
}

function createStarPoints(outerRadius: number, innerRadius: number): string {
  const points: string[] = [];

  for (let index = 0; index < 16; index += 1) {
    const radius = index % 2 === 0 ? outerRadius : innerRadius;
    const angle = (Math.PI * index) / 8 - Math.PI / 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    points.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  }

  return points.join(' ');
}

export class AdditionGame {
  private readonly state: GameState;

  private readonly sound = new SoundEngine();

  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  private readonly baseCells = Array.from(document.querySelectorAll<HTMLElement>('.base-cell'));

  private readonly addendCells = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.addend-cell'),
  );

  private readonly baseValue = getElement<HTMLElement>('#base-value');

  private readonly addendValue = getElement<HTMLElement>('#addend-value');

  private readonly equationResult = getElement<HTMLElement>('#equation-result');

  private readonly baseColumn = getElement<HTMLElement>('#base-column');

  private readonly addendColumn = getElement<HTMLElement>('#addend-column');

  private readonly fireButton = getElement<HTMLButtonElement>('#fire-button');

  private readonly fireLabel = getElement<HTMLElement>('#fire-label');

  private readonly clearButton = getElement<HTMLButtonElement>('#clear-addend');

  private readonly shotCount = getElement<HTMLElement>('#shot-count');

  private readonly status = getElement<HTMLElement>('#game-status');

  private readonly statusText = getElement<HTMLElement>('#status-text');

  private readonly scene = getElement<SVGSVGElement>('#game-scene');

  private readonly rulerLayer = getElement<SVGGElement>('#ruler-layer');

  private readonly trajectoryLayer = getElement<SVGGElement>('#trajectory-layer');

  private readonly impactLayer = getElement<SVGGElement>('#impact-layer');

  private readonly particleLayer = getElement<SVGGElement>('#particle-layer');

  private readonly helicopter = getElement<SVGGElement>('#helicopter');

  private readonly cannon = getElement<SVGGElement>('#cannon');

  private readonly projectile = getElement<SVGGElement>('#projectile');

  private readonly soundToggle = getElement<HTMLButtonElement>('#sound-toggle');

  private readonly soundLabel = getElement<HTMLElement>('#sound-label');

  private readonly winModal = getElement<HTMLElement>('#win-modal');

  private readonly mainContent = getElement<HTMLElement>('#main-content');

  private soundEnabled = true;

  private helicopterX = 0;

  public constructor() {
    const base = Math.floor(Math.random() * 10);
    const minimumTarget = Math.max(base, 1);
    const maximumTarget = base + 10;
    const target =
      minimumTarget + Math.floor(Math.random() * (maximumTarget - minimumTarget + 1));

    this.state = {
      base,
      addend: 0,
      target,
      shots: 0,
      firing: false,
      won: false,
    };

    this.renderRuler();
    this.renderHelicopter();
    this.bindEvents();
    this.updateOperation();
    this.updateControls();
    this.scene.setAttribute(
      'aria-label',
      `被加数是 ${base}。直升机位于标尺第 ${target} 格，大炮等待发射。`,
    );
  }

  private bindEvents(): void {
    this.addendCells.forEach((cell) => {
      cell.addEventListener('click', () => {
        const value = Number(cell.dataset.value);
        this.selectAddend(value);
      });
    });

    this.clearButton.addEventListener('click', () => this.selectAddend(0));
    this.fireButton.addEventListener('click', () => this.fire());
    this.soundToggle.addEventListener('click', () => this.toggleSound());
    getElement<HTMLButtonElement>('#restart-button').addEventListener('click', () => {
      window.location.reload();
    });
  }

  private selectAddend(value: number): void {
    if (this.state.firing || this.state.won) {
      return;
    }

    this.state.addend = value;
    this.equationResult.textContent = '?';
    this.updateOperation();

    if (value === 0) {
      this.setStatus('加数已归零。点击右列格子，选择要补上的数。', 'ready');
    } else {
      this.setStatus(`已装填 ${this.state.base} + ${value}，准备好就发射！`, 'ready');
    }
  }

  private updateOperation(): void {
    this.baseValue.textContent = String(this.state.base);
    this.addendValue.textContent = String(this.state.addend);
    this.baseColumn.setAttribute(
      'aria-label',
      `被加数是 ${this.state.base}，自下而上填充 ${this.state.base} 格`,
    );
    this.addendColumn.setAttribute(
      'aria-label',
      `加数是 ${this.state.addend}，自下而上填充 ${this.state.addend} 格`,
    );

    this.baseCells.forEach((cell) => {
      const value = Number(cell.dataset.value);
      cell.classList.toggle('is-filled', value <= this.state.base);
    });

    this.addendCells.forEach((cell) => {
      const value = Number(cell.dataset.value);
      const isFilled = value <= this.state.addend;
      cell.classList.toggle('is-filled', isFilled);
      cell.classList.toggle('is-selected', value === this.state.addend);
      cell.setAttribute('aria-pressed', String(value === this.state.addend));
    });
  }

  private updateControls(): void {
    const disabled = this.state.firing || this.state.won;
    this.fireButton.disabled = disabled;
    this.clearButton.disabled = disabled;
    this.addendCells.forEach((cell) => {
      cell.disabled = disabled;
    });
    this.fireButton.classList.toggle('is-flying', this.state.firing);
    this.fireLabel.textContent = this.state.firing ? '飞行中…' : '发射！';
  }

  private setStatus(message: string, tone: 'ready' | 'flying' | 'error' | 'success'): void {
    this.statusText.textContent = message;
    this.status.dataset.tone = tone;
  }

  private toggleSound(): void {
    this.soundEnabled = !this.soundEnabled;
    this.sound.setEnabled(this.soundEnabled);
    this.soundToggle.setAttribute('aria-pressed', String(this.soundEnabled));
    this.soundToggle.setAttribute('aria-label', this.soundEnabled ? '关闭音效' : '开启音效');
    this.soundLabel.textContent = this.soundEnabled ? '音效开' : '音效关';
  }

  private renderRuler(): void {
    const zeroTick = createSvgElement<SVGPathElement>('path');
    zeroTick.setAttribute('d', `M${RULER_X} ${RULER_Y - 12}v84`);
    zeroTick.setAttribute('class', 'zero-tick');
    this.rulerLayer.appendChild(zeroTick);

    const zeroLabel = createSvgElement<SVGTextElement>('text');
    zeroLabel.setAttribute('x', String(RULER_X - 17));
    zeroLabel.setAttribute('y', String(RULER_Y + 32));
    zeroLabel.setAttribute('class', 'ruler-zero');
    zeroLabel.textContent = '0';
    this.rulerLayer.appendChild(zeroLabel);

    for (let index = 0; index < 20; index += 1) {
      const value = index + 1;
      const x = RULER_X + index * CELL_WIDTH;
      const group = Math.floor(index / 5) + 1;
      const cell = createSvgElement<SVGRectElement>('rect');
      cell.setAttribute('x', String(x + 1));
      cell.setAttribute('y', String(RULER_Y));
      cell.setAttribute('width', String(CELL_WIDTH - 2));
      cell.setAttribute('height', '48');
      cell.setAttribute('rx', '4');
      cell.setAttribute('class', `ruler-cell ruler-group-${group}`);
      this.rulerLayer.appendChild(cell);

      const label = createSvgElement<SVGTextElement>('text');
      label.setAttribute('x', String(x + CELL_WIDTH / 2));
      label.setAttribute('y', String(RULER_Y + 32));
      label.setAttribute('class', 'ruler-number');
      label.textContent = String(value);
      this.rulerLayer.appendChild(label);

      if ((index + 1) % 5 === 0) {
        const groupEnd = createSvgElement<SVGPathElement>('path');
        groupEnd.setAttribute('d', `M${x + CELL_WIDTH} ${RULER_Y - 5}v58`);
        groupEnd.setAttribute('class', 'ruler-divider');
        this.rulerLayer.appendChild(groupEnd);
      }
    }

    const rulerCaption = createSvgElement<SVGTextElement>('text');
    rulerCaption.setAttribute('x', String(RULER_X + CELL_WIDTH * 10));
    rulerCaption.setAttribute('y', String(RULER_Y + 77));
    rulerCaption.setAttribute('class', 'ruler-caption');
    rulerCaption.textContent = '每 5 格换一种颜色 · 从 0 开始向右数';
    this.rulerLayer.appendChild(rulerCaption);
  }

  private renderHelicopter(): void {
    const targetPoint = getPointForValue(this.state.target);
    this.helicopterX = targetPoint.x;
    this.helicopter.setAttribute(
      'transform',
      `translate(${targetPoint.x} ${HELICOPTER_Y})`,
    );
    this.helicopter.innerHTML = `
      <ellipse cx="0" cy="58" rx="24" ry="6" fill="#173b57" opacity=".12"></ellipse>
      <g class="heli-airframe" filter="url(#soft-shadow)">
        <path d="M18 21h37l13-12v27L55 27H18Z" fill="#f4b942" stroke="#173b57" stroke-width="4" stroke-linejoin="round"></path>
        <path d="M64 12V2m-7 2h14" fill="none" stroke="#173b57" stroke-width="4" stroke-linecap="round"></path>
        <path d="M-29 22q0-24 29-24h9q25 0 25 25T9 45h-8q-30 0-30-23Z" fill="#ed6a5e" stroke="#173b57" stroke-width="4"></path>
        <path d="M-18 4q12-5 21 0v19h-21Z" fill="#bfe1e5" stroke="#173b57" stroke-width="3" stroke-linejoin="round"></path>
        <path d="M9 3h8q12 3 12 20H9Z" fill="#d9eef0" stroke="#173b57" stroke-width="3"></path>
        <circle cx="-10" cy="33" r="4" fill="#f7f2e7"></circle>
        <path d="M-12 44-16 56M18 43l4 13M-19 58h38" fill="none" stroke="#173b57" stroke-width="4" stroke-linecap="round"></path>
        <path d="M0-2v-12" fill="none" stroke="#173b57" stroke-width="4" stroke-linecap="round"></path>
        <g class="heli-rotor"><path d="M-43-15H43" fill="none" stroke="#173b57" stroke-width="5" stroke-linecap="round"></path><circle cy="-15" r="4" fill="#f4b942" stroke="#173b57" stroke-width="2"></circle></g>
      </g>
      <g class="target-flag"><path d="M0 66v17" stroke="#173b57" stroke-width="3"></path><path d="m-6 77 6 7 6-7" fill="none" stroke="#173b57" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"></path></g>
    `;
  }

  private fire(): void {
    if (this.state.firing || this.state.won) {
      return;
    }

    const sum = this.state.base + this.state.addend;
    const hit = sum === this.state.target;
    this.state.firing = true;
    this.state.shots += 1;
    this.shotCount.textContent = `第 ${String(this.state.shots).padStart(2, '0')} 次试射`;
    this.equationResult.textContent = '?';
    this.updateControls();
    this.setStatus(`${this.state.base} + ${this.state.addend} = ${sum}，炮弹飞行中…`, 'flying');
    this.sound.playLaunch();
    this.sound.startFlight();
    this.cannon.classList.remove('is-recoiling');
    window.setTimeout(() => this.cannon.classList.add('is-recoiling'), 0);
    window.setTimeout(() => this.cannon.classList.remove('is-recoiling'), 280);

    const trajectory = this.addTrajectory(sum);
    this.animateProjectile(trajectory.path, () => {
      this.handleLanding(sum, hit, trajectory.end);
    });
  }

  private addTrajectory(value: number): { path: SVGPathElement; end: Point } {
    const previousPaths = this.trajectoryLayer.querySelectorAll('.trajectory-path');
    previousPaths.forEach((path) => path.classList.add('is-history'));

    const end = getPointForValue(value);
    const distance = Math.abs(end.x - MUZZLE.x);
    const arcHeight = Math.min(265, 125 + distance * 0.19);
    const controlX = (MUZZLE.x + end.x) / 2;
    const controlY = Math.max(48, Math.min(MUZZLE.y, end.y) - arcHeight);
    const path = createSvgElement<SVGPathElement>('path');
    path.setAttribute(
      'd',
      `M${MUZZLE.x} ${MUZZLE.y} Q${controlX} ${controlY} ${end.x} ${end.y}`,
    );
    path.setAttribute('class', 'trajectory-path');
    path.setAttribute(
      'stroke',
      TRAJECTORY_COLORS[(this.state.shots - 1) % TRAJECTORY_COLORS.length],
    );
    this.trajectoryLayer.appendChild(path);
    return { path, end };
  }

  private animateProjectile(path: SVGPathElement, onComplete: () => void): void {
    const length = path.getTotalLength();
    const duration = this.reducedMotion ? 350 : Math.min(1750, 950 + length * 0.65);
    const startTime = performance.now();
    this.projectile.setAttribute('visibility', 'visible');

    const step = (time: number): void => {
      const progress = Math.min((time - startTime) / duration, 1);
      const distance = length * progress;
      const point = path.getPointAtLength(distance);
      const lookAhead = path.getPointAtLength(Math.min(length, distance + 2));
      const angle =
        (Math.atan2(lookAhead.y - point.y, lookAhead.x - point.x) * 180) / Math.PI;
      this.projectile.setAttribute(
        'transform',
        `translate(${point.x} ${point.y}) rotate(${angle + progress * 260})`,
      );

      if (progress < 1) {
        window.requestAnimationFrame(step);
      } else {
        this.projectile.setAttribute('visibility', 'hidden');
        onComplete();
      }
    };

    window.requestAnimationFrame(step);
  }

  private handleLanding(sum: number, hit: boolean, end: Point): void {
    this.state.firing = false;
    this.sound.playLand(hit);
    this.createImpactMarker(sum, hit, end);
    this.animateParticles(end, false);
    this.animateShockwave(end, hit);

    if (hit) {
      this.state.won = true;
      this.equationResult.textContent = String(sum);
      this.setStatus(`命中目标！${this.state.base} + ${this.state.addend} = ${sum}`, 'success');
      this.animateHelicopterHit();
      this.updateControls();
      window.setTimeout(() => this.showWinModal(), 1000);
      return;
    }

    const attemptedAddend = this.state.addend;
    this.state.addend = 0;
    this.updateOperation();
    this.updateControls();
    this.setStatus(
      `${this.state.base} + ${attemptedAddend} = ${sum}，落点不对。加数已清零，再试一次！`,
      'error',
    );
  }

  private createImpactMarker(value: number, hit: boolean, end: Point): void {
    const marker = createSvgElement<SVGGElement>('g');
    marker.setAttribute('class', `impact-marker${hit ? ' is-hit' : ''}`);
    marker.setAttribute('transform', `translate(${end.x} ${end.y - 17})`);
    marker.setAttribute('data-value', String(value));

    const star = createSvgElement<SVGPolygonElement>('polygon');
    star.setAttribute('points', createStarPoints(hit ? 28 : 23, hit ? 15 : 12));
    star.setAttribute('class', 'impact-star');
    marker.appendChild(star);

    const center = createSvgElement<SVGCircleElement>('circle');
    center.setAttribute('r', hit ? '13' : '11');
    center.setAttribute('class', 'impact-center');
    marker.appendChild(center);

    const label = createSvgElement<SVGTextElement>('text');
    label.setAttribute('class', 'impact-number');
    label.setAttribute('y', '5');
    label.textContent = String(value);
    marker.appendChild(label);
    this.impactLayer.appendChild(marker);
  }

  private animateShockwave(origin: Point, hit: boolean): void {
    const ring = createSvgElement<SVGCircleElement>('circle');
    ring.setAttribute('class', 'shockwave');
    ring.setAttribute('cx', String(origin.x));
    ring.setAttribute('cy', String(origin.y));
    ring.setAttribute('r', '4');
    ring.setAttribute('stroke', hit ? '#f4b942' : '#ed6a5e');
    this.particleLayer.appendChild(ring);
    const startTime = performance.now();
    const duration = this.reducedMotion ? 180 : 480;

    const step = (time: number): void => {
      const progress = Math.min((time - startTime) / duration, 1);
      ring.setAttribute('r', String(4 + progress * (hit ? 65 : 42)));
      ring.setAttribute('opacity', String(1 - progress));

      if (progress < 1) {
        window.requestAnimationFrame(step);
      } else {
        ring.remove();
      }
    };

    window.requestAnimationFrame(step);
  }

  private animateParticles(origin: Point, celebration: boolean): void {
    const colors = celebration
      ? ['#f4b942', '#ed6a5e', '#3b82c4', '#65a879', '#fffdf7']
      : ['#e3a94f', '#c98451', '#f4d98c'];
    const particles: Particle[] = [];
    const particleCount = this.reducedMotion ? 6 : celebration ? 24 : 12;

    for (let index = 0; index < particleCount; index += 1) {
      const element = createSvgElement<SVGPathElement>('path');
      const size = 2.5 + Math.random() * 3.5;
      element.setAttribute(
        'd',
        `M${-size} 0 0 ${-size * 1.6} ${size} 0 0 ${size * 1.6}Z`,
      );
      element.setAttribute('fill', colors[index % colors.length]);
      this.particleLayer.appendChild(element);
      particles.push({
        element,
        velocityX: (Math.random() - 0.5) * (celebration ? 0.48 : 0.32),
        velocityY: -(0.12 + Math.random() * (celebration ? 0.34 : 0.2)),
        rotation: Math.random() * 180,
        spin: (Math.random() - 0.5) * 0.8,
      });
    }

    const startTime = performance.now();
    const duration = this.reducedMotion ? 280 : celebration ? 950 : 600;

    const step = (time: number): void => {
      const elapsed = Math.min(time - startTime, duration);
      const progress = elapsed / duration;
      particles.forEach((particle) => {
        const x = origin.x + particle.velocityX * elapsed;
        const y =
          origin.y + particle.velocityY * elapsed + 0.00065 * elapsed * elapsed;
        const rotation = particle.rotation + particle.spin * elapsed;
        particle.element.setAttribute(
          'transform',
          `translate(${x} ${y}) rotate(${rotation})`,
        );
        particle.element.setAttribute('opacity', String(Math.max(0, 1 - progress)));
      });

      if (progress < 1) {
        window.requestAnimationFrame(step);
      } else {
        particles.forEach((particle) => particle.element.remove());
      }
    };

    window.requestAnimationFrame(step);
  }

  private animateHelicopterHit(): void {
    const origin = { x: this.helicopterX, y: HELICOPTER_Y + 20 };
    this.animateParticles(origin, true);
    this.animateShockwave(origin, true);
    const startTime = performance.now();
    const duration = this.reducedMotion ? 220 : 720;

    const step = (time: number): void => {
      const progress = Math.min((time - startTime) / duration, 1);
      const drop = progress * progress * 44;
      this.helicopter.setAttribute(
        'transform',
        `translate(${this.helicopterX} ${HELICOPTER_Y + drop}) rotate(${progress * 22})`,
      );
      this.helicopter.setAttribute('opacity', String(1 - progress));

      if (progress < 1) {
        window.requestAnimationFrame(step);
      } else {
        this.helicopter.setAttribute('visibility', 'hidden');
      }
    };

    window.requestAnimationFrame(step);
  }

  private showWinModal(): void {
    getElement<HTMLElement>('#win-equation').textContent =
      `${this.state.base} + ${this.state.addend} = ${this.state.target}`;
    getElement<HTMLElement>('#win-shots').textContent =
      `共试射 ${this.state.shots} 次 · 每一次都算数！`;
    this.winModal.hidden = false;
    this.mainContent.setAttribute('aria-hidden', 'true');
    document.body.classList.add('modal-open');
    getElement<HTMLButtonElement>('#restart-button').focus();
  }
}

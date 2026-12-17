/* 音效引擎封装出膛、飞行、落地与胜利声音，游戏逻辑不直接操作音频节点。 */
import { SoundEngine } from './audio';

/** SVG 命名空间，动态创建 SVG 节点时必须使用它，不能使用普通 HTML 创建方式。 */
const SVG_NS = 'http://www.w3.org/2000/svg';
/** 标尺左边缘在 960×500 场景坐标系中的横坐标。 */
const RULER_X = 110;
/** 标尺顶边的纵坐标，同时作为炮弹落地标记的基准线。 */
const RULER_Y = 400;
/** 每格标尺的宽度；20 格总宽度为 800，所有落点均以此换算。 */
const CELL_WIDTH = 40;
/** 直升机根组纵坐标；机身与脚架模板均相对于此位置绘制。 */
const HELICOPTER_Y = 342;
/** 炮耳在大炮 <g> 局部坐标系中的位置，与 main.ts 中 rotate 的旋转中心一致。 */
const CANNON_LOCAL_PIVOT: Point = { x: 6, y: 24 };
/** 炮耳在场景坐标系中的位置；等于大炮根组位移 (48,360) 加局部炮耳 (6,24)。 */
const CANNON_PIVOT: Point = { x: 54, y: 384 };
/** 炮耳到炮口的轴线长度，对应 SVG 炮管局部坐标中 x=6 到 x=80 的 74 个单位。 */
const CANNON_BARREL_LENGTH = 74;
/** 大炮待发和爆炸后恢复的初始角度，负数表示在 SVG 坐标系中向右上方抬起。 */
const CANNON_INITIAL_ANGLE = -64;
/** 历次弹道循环使用的颜色表，让保留的多条学习记录更容易区分。 */
const TRAJECTORY_COLORS = ['#16877b', '#32749a', '#7868a6', '#d27a42', '#4d946b'];

/** 二维场景坐标点，用于炮口、直升机、炮弹落点及粒子发射原点。 */
interface Point {
  /** 水平坐标，单位与 SVG viewBox 一致。 */
  x: number;
  /** 垂直坐标，单位与 SVG viewBox 一致。 */
  y: number;
}

/** 一次发射所需的完整贝塞尔几何数据，瞄准与绘制轨迹共用同一份计算结果。 */
interface TrajectoryGeometry {
  /** 随炮管瞄准角变化的实际炮口坐标，也是路径起点。 */
  muzzle: Point;
  /** 由加法结果决定的落点坐标。 */
  end: Point;
  /** 二次贝塞尔曲线控制点。 */
  control: Point;
  /** 路径起点切线角，同时也是炮管需要转到的绝对角度。 */
  tangentAngle: number;
}

/** 当前页面内唯一的一局游戏状态，不写入 localStorage 或服务端。 */
interface GameState {
  /** 左列随机被加数，范围 0—9。 */
  base: number;
  /** 玩家通过右列选择的加数，范围 0—10，错误发射后归零。 */
  addend: number;
  /** 直升机脚下对应的目标和，保证能由 base 与 0—10 的加数组成。 */
  target: number;
  /** 本局已经发射的次数，用于计数文案和弹道颜色轮换。 */
  shots: number;
  /** 是否正在执行炮弹飞行动画，期间禁止再次操作。 */
  firing: boolean;
  /** 是否已经命中，命中后锁定操作并显示不可取消的胜利弹窗。 */
  won: boolean;
}

/** 单个纸花粒子的 DOM 引用和运动参数。 */
interface Particle {
  /** 实际参与 transform 与 opacity 更新的 SVG 路径。 */
  element: SVGElement;
  /** 每毫秒水平速度，正负值控制向左或向右散开。 */
  velocityX: number;
  /** 每毫秒初始垂直速度，负值表示先向上飞出。 */
  velocityY: number;
  /** 初始旋转角度，避免所有纸花方向一致。 */
  rotation: number;
  /** 每毫秒旋转增量，形成飞行中的翻转效果。 */
  spin: number;
}

/**
 * 查询必需的 DOM 元素并恢复具体元素类型。
 * 页面结构不完整时立即抛出带选择器的错误，避免后续出现难以定位的空引用。
 *
 * @param selector CSS 选择器。
 * @returns 匹配选择器且类型为 T 的元素。
 */
function getElement<T extends Element>(selector: string): T {
  /** document 查询结果是可空元素，必须先检查再进行类型断言。 */
  const element = document.querySelector(selector);

  if (!element) {
    throw new Error(`Required element not found: ${selector}`);
  }

  return element as T;
}

/**
 * 在 SVG 命名空间中创建元素。
 * @param tagName SVG 标签名，例如 g、path、circle。
 * @returns 对应类型的 SVG 元素，调用者可继续设置属性和挂载节点。
 */
function createSvgElement<T extends SVGElement>(tagName: string): T {
  return document.createElementNS(SVG_NS, tagName) as T;
}

/**
 * 将 0—20 的加法结果映射为标尺落点。
 * 1—20 落在对应格子的中心；0 没有独立格子，因此落在标尺左端的零刻度。
 * 使用格中心而非格边界，也让 38px 宽的直升机脚架始终处于目标格内部。
 */
function getPointForValue(value: number): Point {
  if (value === 0) {
    return { x: RULER_X, y: RULER_Y };
  }

  return {
    x: RULER_X + (value - 0.5) * CELL_WIDTH,
    y: RULER_Y,
  };
}

/**
 * 根据炮管绝对角度计算实际炮口坐标。
 * 旋转中心是固定炮耳，炮口会随瞄准角移动，因此不能继续使用单一固定起点。
 *
 * @param angle 与 SVG 横轴的夹角，单位为度。
 * @returns 旋转后的炮口场景坐标。
 */
function getMuzzlePoint(angle: number): Point {
  /** 三角函数使用弧度，先将角度换算为弧度。 */
  const radians = (angle * Math.PI) / 180;
  return {
    x: CANNON_PIVOT.x + Math.cos(radians) * CANNON_BARREL_LENGTH,
    y: CANNON_PIVOT.y + Math.sin(radians) * CANNON_BARREL_LENGTH,
  };
}

/**
 * 以给定炮口为起点生成二次贝塞尔弹道，并计算起点切线角。
 * 控制点位于炮口与终点中点上方；起点切线方向即控制点减炮口的方向。
 *
 * @param value 本次加法结果，用于确定落点。
 * @param muzzle 当前瞄准角对应的炮口坐标。
 * @returns 路径起点、控制点、终点及炮管目标角度。
 */
function createTrajectoryGeometry(value: number, muzzle: Point): TrajectoryGeometry {
  /** 落点与水平距离共同决定弧线高度，远距离射击使用更高的抛物线。 */
  const end = getPointForValue(value);
  const distance = Math.abs(end.x - muzzle.x);
  const arcHeight = Math.min(265, 125 + distance * 0.19);
  /** 控制点的纵坐标同时受炮口和落点影响，并限制弧顶不超出场景。 */
  const controlX = (muzzle.x + end.x) / 2;
  const controlY = Math.max(48, Math.min(muzzle.y, end.y) - arcHeight);
  /** 二次曲线在 t=0 处的切线为 P1-P0，atan2 得到炮管应转到的角度。 */
  const tangentAngle =
    (Math.atan2(controlY - muzzle.y, controlX - muzzle.x) * 180) / Math.PI;

  return { muzzle, end, control: { x: controlX, y: controlY }, tangentAngle };
}

/**
 * 迭代求解炮口位置与切线角的相互影响。
 * 炮口随角度移动，而切线又取决于炮口位置；通常数次后角度差即可小于 0.05 度。
 *
 * @param value 本次加法结果。
 * @returns 近似收敛的弹道几何数据，供瞄准和实际 SVG 路径共用。
 */
function createAimingGeometry(value: number): TrajectoryGeometry {
  /** 从初始角开始迭代，最多六次，避免极端尺寸下出现无限循环。 */
  let angle = CANNON_INITIAL_ANGLE;
  let geometry = createTrajectoryGeometry(value, getMuzzlePoint(angle));
  let attempts = 0;

  while (attempts < 6) {
    attempts += 1;
    geometry = createTrajectoryGeometry(value, getMuzzlePoint(angle));

    if (Math.abs(geometry.tangentAngle - angle) < 0.05) {
      break;
    }

    angle = geometry.tangentAngle;
  }

  return geometry;
}

/**
 * 按炮管需要转过的角度计算旋转时长。
 * 每度约 9ms，最大 720ms；减少动态效果偏好下进一步缩短，但仍与角度差正相关。
 *
 * @param angleDelta 起始角与目标角之差，调用方传入绝对值。
 * @param reducedMotion 是否启用减少动画偏好。
 * @returns 本次补间应持续的毫秒数，角度不变时为 0。
 */
function getCannonRotationDuration(angleDelta: number, reducedMotion: boolean): number {
  /** 基础时长随角度线性增长，并限制大角度转动不会等待过久。 */
  const duration = Math.min(720, angleDelta * 9);
  return reducedMotion ? Math.min(180, duration * 0.4) : duration;
}

/**
 * 炮管旋转使用的缓动函数：起步缓慢、中段加速、接近目标时减速。
 * @param progress 0—1 的归一化时间进度。
 * @returns 0—1 的缓动进度。
 */
function easeInOutCubic(progress: number): number {
  return progress < 0.5
    ? 4 * progress * progress * progress
    : 1 - Math.pow(-2 * progress + 2, 3) / 2;
}

/**
 * 计算八尖星形的 SVG polygon 顶点。
 * 共 16 个交替使用外半径与内半径的点，从正上方开始顺时针排列。
 *
 * @param outerRadius 尖角半径。
 * @param innerRadius 凹角半径。
 * @returns 可直接写入 points 属性的坐标字符串。
 */
function createStarPoints(outerRadius: number, innerRadius: number): string {
  /** 暂存格式化后的顶点，保留两位小数以避免无意义的长路径字符串。 */
  const points: string[] = [];

  for (let index = 0; index < 16; index += 1) {
    /** 偶数点位于外圈，奇数点位于内圈，交替后形成星形轮廓。 */
    const radius = index % 2 === 0 ? outerRadius : innerRadius;
    /** 每个顶点间隔 π/8，再减去 π/2 使第一个尖角朝上。 */
    const angle = (Math.PI * index) / 8 - Math.PI / 2;
    /** 将极坐标转换为 SVG 使用的直角坐标。 */
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    points.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  }

  return points.join(' ');
}

/**
 * 二十以内加法游戏的主控制器。
 * 负责随机出题、双列填充、按钮锁定、SVG 动画、历史记录和胜负状态切换。
 */
export class AdditionGame {
  /** 当前局的完整状态，在构造时赋值，字段内容随交互更新。 */
  private readonly state: GameState;

  /** 本局共用的合成音效引擎。 */
  private readonly sound = new SoundEngine();

  /** 用户系统是否要求减少动画；开启时缩短脚本动画并减少粒子数量。 */
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** 左列十个展示格，用于按被加数切换填充状态。 */
  private readonly baseCells = Array.from(document.querySelectorAll<HTMLElement>('.base-cell'));

  /** 右列十个按钮格，用于绑定选择事件、填充和禁用状态。 */
  private readonly addendCells = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.addend-cell'),
  );

  /** 算式卡片中显示被加数的元素。 */
  private readonly baseValue = getElement<HTMLElement>('#base-value');

  /** 算式卡片中显示当前加数的元素。 */
  private readonly addendValue = getElement<HTMLElement>('#addend-value');

  /** 算式卡片中显示问号或正确结果的元素。 */
  private readonly equationResult = getElement<HTMLElement>('#equation-result');

  /** 左列容器，用于更新屏幕阅读器可读的被加数说明。 */
  private readonly baseColumn = getElement<HTMLElement>('#base-column');

  /** 右列容器，用于更新屏幕阅读器可读的加数说明。 */
  private readonly addendColumn = getElement<HTMLElement>('#addend-column');

  /** 发射按钮，飞行或胜利期间必须禁用。 */
  private readonly fireButton = getElement<HTMLButtonElement>('#fire-button');

  /** 发射按钮文字，用于在“发射”和“飞行中”之间切换。 */
  private readonly fireLabel = getElement<HTMLElement>('#fire-label');

  /** 加数归零按钮，供玩家不逐格点击也能回到 0。 */
  private readonly clearButton = getElement<HTMLButtonElement>('#clear-addend');

  /** 右上角试射次数文本。 */
  private readonly shotCount = getElement<HTMLElement>('#shot-count');

  /** 状态条容器，通过 data-tone 控制不同语义配色。 */
  private readonly status = getElement<HTMLElement>('#game-status');

  /** 状态条正文，向玩家和屏幕阅读器播报当前结果。 */
  private readonly statusText = getElement<HTMLElement>('#status-text');

  /** 整个 SVG 场景，用于初始化无障碍描述。 */
  private readonly scene = getElement<SVGSVGElement>('#game-scene');

  /** 标尺动态绘制层，只在开局生成一次。 */
  private readonly rulerLayer = getElement<SVGGElement>('#ruler-layer');

  /** 弹道层，每次发射追加路径，错误时绝不清空。 */
  private readonly trajectoryLayer = getElement<SVGGElement>('#trajectory-layer');

  /** 永久落点标记层，每次落地追加星形与结果数。 */
  private readonly impactLayer = getElement<SVGGElement>('#impact-layer');

  /** 临时纸花和冲击波层，动画完成的节点会自行移除。 */
  private readonly particleLayer = getElement<SVGGElement>('#particle-layer');

  /** 直升机根组，用于随机定位和命中后的坠落淡出。 */
  private readonly helicopter = getElement<SVGGElement>('#helicopter');

  /** 大炮根组，用于发射瞬间添加后坐动画类。 */
  private readonly cannon = getElement<SVGGElement>('#cannon');

  /** 炮管瞄准组，通过 rotate(angle pivotX pivotY) 围绕炮耳旋转。 */
  private readonly cannonAim = getElement<SVGGElement>('#cannon-aim');

  /** 炮管当前绝对角度；每次补间都从该值起步，避免连续操作时跳变。 */
  private cannonAngle = CANNON_INITIAL_ANGLE;

  /** 当前炮管补间的 requestAnimationFrame 编号，新动画开始时用于取消旧循环。 */
  private cannonAnimationFrame: number | null = null;

  /** 是否正在发射前瞄准；用于发射按钮显示“瞄准中”并维持操作锁。 */
  private isAiming = false;

  /** 是否正在落地后复位；复位完成前不允许下一次发射，防止动画互相覆盖。 */
  private isResetting = false;

  /** 复用的炮弹节点，每帧沿当前弹道更新 transform。 */
  private readonly projectile = getElement<SVGGElement>('#projectile');

  /** 音效开关按钮，维护 aria-pressed 与 aria-label。 */
  private readonly soundToggle = getElement<HTMLButtonElement>('#sound-toggle');

  /** 音效开关旁的文字标签。 */
  private readonly soundLabel = getElement<HTMLElement>('#sound-label');

  /** 胜利模态层，通过 hidden 属性控制显示。 */
  private readonly winModal = getElement<HTMLElement>('#win-modal');

  /** 主内容容器，弹窗显示后标记为对辅助技术隐藏。 */
  private readonly mainContent = getElement<HTMLElement>('#main-content');

  /** 页面音效总开关，默认开启但 AudioContext 仍等待用户操作创建。 */
  private soundEnabled = true;

  /** 直升机中心横坐标，渲染时计算，命中动画继续复用。 */
  private helicopterX = 0;

  /**
   * 初始化一局新游戏。
   * 被加数取 0—9；目标至少为被加数且至多为被加数加 10，因此右列一定可以解出。
   * 当被加数为 0 时目标从 1 开始，避免直升机落在没有格子的零刻度上。
   */
  public constructor() {
    /** Math.random() 乘 10 后向下取整，得到等概率的 0—9。 */
    const base = Math.floor(Math.random() * 10);
    /** 最小目标不小于被加数；base=0 时例外从 1 开始，保证直升机有对应格。 */
    const minimumTarget = Math.max(base, 1);
    /** 最大目标限制为 base+10，确保加数不会超过右列十格能表达的范围。 */
    const maximumTarget = base + 10;
    /** 在闭区间 [minimumTarget, maximumTarget] 内均匀生成目标和。 */
    const target =
      minimumTarget + Math.floor(Math.random() * (maximumTarget - minimumTarget + 1));

    /* 新局默认不加、未发射、未获胜，所有数据仅保存在当前页面内存中。 */
    this.state = {
      base,
      addend: 0,
      target,
      shots: 0,
      firing: false,
      won: false,
    };

    /* 初始化顺序：先绘制固定标尺与随机目标，再绑定事件并同步操作区状态。 */
    this.renderRuler();
    this.renderHelicopter();
    this.bindEvents();
    this.updateOperation();
    this.updateControls();
    /* 将本局随机结果写入场景标签，让屏幕阅读器也能获取目标位置。 */
    this.scene.setAttribute(
      'aria-label',
      `被加数是 ${base}。直升机位于标尺第 ${target} 格，大炮等待发射。`,
    );
  }

  /**
   * 绑定页面内全部交互事件。
   * 每个加数格只绑定一次；重开通过整页刷新重新初始化，不需要额外解绑。
   */
  private bindEvents(): void {
    /* 点击或键盘激活右列按钮时，从 data-value 读取该格代表的加数。 */
    this.addendCells.forEach((cell) => {
      cell.addEventListener('click', () => {
        /** 当前按钮对应的 1—10 数值，模板生成时写入 data-value。 */
        const value = Number(cell.dataset.value);
        this.selectAddend(value);
      });
    });

    /* 归零与选择加数共用同一入口，确保状态、格子和提示始终同步。 */
    this.clearButton.addEventListener('click', () => this.selectAddend(0));
    /* 发射按钮触发完整的发射、飞行、落地和判定流程。 */
    this.fireButton.addEventListener('click', () => this.fire());
    /* 音效开关只切换内存状态，不创建持久化偏好。 */
    this.soundToggle.addEventListener('click', () => this.toggleSound());
    /* 胜利弹窗唯一操作是刷新页面，重新生成被加数、目标和历史记录。 */
    getElement<HTMLButtonElement>('#restart-button').addEventListener('click', () => {
      window.location.reload();
    });
  }

  /**
   * 以切换方式设置玩家加数并刷新格子与提示。
   * 点击其他数值时直接改为该值；再次点击当前值时归零。传入 0 的归零按钮始终归零。
   * 飞行、瞄准、复位和胜利状态直接忽略输入，避免动画期间状态被改变。
   *
   * @param value 点击的格子数值或归零按钮传入的 0。
   */
  private selectAddend(value: number): void {
    if (this.state.firing || this.state.won) {
      return;
    }

    /** 只有点击“当前已选的非零值”才取消选择，其他情况均切换到新数值。 */
    const nextValue = value > 0 && this.state.addend === value ? 0 : value;
    this.state.addend = nextValue;
    this.equationResult.textContent = '?';
    this.updateOperation();

    if (nextValue === 0) {
      this.setStatus('加数已归零。点击右列格子选择数值，再点已选格可取消。', 'ready');
    } else {
      this.setStatus(`已装填 ${this.state.base} + ${nextValue}，准备好就发射！`, 'ready');
    }
  }

  /**
   * 将内存中的被加数和加数同步到整个运算区。
   * 格子数值小于等于当前数时填充，因此数值 3 会填充底部 1、2、3 格；
   * is-selected 只标记玩家点击的那一格，与连续填充状态相互独立。
   */
  private updateOperation(): void {
    /* 更新大号算式与两列的无障碍说明。 */    this.baseValue.textContent = String(this.state.base);
    this.addendValue.textContent = String(this.state.addend);
    this.baseColumn.setAttribute(
      'aria-label',
      `被加数是 ${this.state.base}，自下而上填充 ${this.state.base} 格`,
    );
    this.addendColumn.setAttribute(
      'aria-label',
      `加数是 ${this.state.addend}，自下而上填充 ${this.state.addend} 格`,
    );

    /* 左列只展示随机被加数，不接受点击；value 小于等于 base 的格子被填充。 */
    this.baseCells.forEach((cell) => {
      /** 当前展示格的固定数值。 */
      const value = Number(cell.dataset.value);
      cell.classList.toggle('is-filled', value <= this.state.base);
    });

    /* 右列同时更新连续填充、当前选中格外框和按钮 aria-pressed 状态。 */
    this.addendCells.forEach((cell) => {
      /** 当前按钮格的固定数值，以及它是否位于应填充的底部区间。 */
      const value = Number(cell.dataset.value);
      const isFilled = value <= this.state.addend;
      cell.classList.toggle('is-filled', isFilled);
      cell.classList.toggle('is-selected', value === this.state.addend);
      cell.setAttribute('aria-pressed', String(value === this.state.addend));
      /** 已选格的点击结果是取消选择，读屏标签需与实际切换行为一致。 */
      cell.setAttribute(
        'aria-label',
        value === this.state.addend && value > 0
          ? `取消加数 ${value}，恢复为 0`
          : `将加数设为 ${value}`,
      );
    });
  }

  /**
   * 根据游戏阶段统一锁定或恢复操作。
   * 飞行中与胜利后禁用全部加数、归零和发射按钮，防止重复弹道或覆盖胜利状态。
   */
  private updateControls(): void {
    /** 两种锁定阶段共用同一布尔值，保证所有按钮行为一致。 */
    const disabled = this.state.firing || this.state.won;
    this.fireButton.disabled = disabled;
    this.clearButton.disabled = disabled;
    this.addendCells.forEach((cell) => {
      cell.disabled = disabled;
    });
    this.fireButton.classList.toggle('is-flying', this.state.firing);
    /** 按当前阶段显示按钮文案；胜利后即使复位结束也保持“已命中”。 */
    if (this.state.won) {
      this.fireLabel.textContent = '已命中';
    } else if (this.isAiming) {
      this.fireLabel.textContent = '瞄准中…';
    } else if (this.isResetting) {
      this.fireLabel.textContent = '复位中…';
    } else {
      this.fireLabel.textContent = this.state.firing ? '飞行中…' : '发射！';
    }
  }

  /**
   * 更新实时状态条。
   * @param message 向玩家展示的完整中文提示。
   * @param tone 状态语义，CSS 据此选择待机、飞行、错误或成功配色。
   */
  private setStatus(message: string, tone: 'ready' | 'flying' | 'error' | 'success'): void {
    this.statusText.textContent = message;
    this.status.dataset.tone = tone;
  }

  /**
   * 切换音效开关，并同步引擎、按钮图标和文字。
   * 关闭音效时 SoundEngine 会主动停止飞行持续音，避免静音后仍有声音残留。
   */
  private toggleSound(): void {
    this.soundEnabled = !this.soundEnabled;
    this.sound.setEnabled(this.soundEnabled);
    this.soundToggle.setAttribute('aria-pressed', String(this.soundEnabled));
    this.soundToggle.setAttribute('aria-label', this.soundEnabled ? '关闭音效' : '开启音效');
    this.soundLabel.textContent = this.soundEnabled ? '音效开' : '音效关';
  }

  /**
   * 动态绘制零刻度、20 个彩色格、数字和每五格分隔线。
   * 使用程序生成而非静态复制，可保证格宽、数值和颜色分组由同一组常量推导。
   */
  private renderRuler(): void {
    /** 标尺左端的长竖线，标记和为 0 时的落点。 */
    const zeroTick = createSvgElement<SVGPathElement>('path');
    zeroTick.setAttribute('d', `M${RULER_X} ${RULER_Y - 12}v84`);
    zeroTick.setAttribute('class', 'zero-tick');
    this.rulerLayer.appendChild(zeroTick);

    /** 零刻度旁的文本，与 1—20 的格内数字区分。 */
    const zeroLabel = createSvgElement<SVGTextElement>('text');
    zeroLabel.setAttribute('x', String(RULER_X - 17));
    zeroLabel.setAttribute('y', String(RULER_Y + 32));
    zeroLabel.setAttribute('class', 'ruler-zero');
    zeroLabel.textContent = '0';
    this.rulerLayer.appendChild(zeroLabel);

    /* index 从 0 开始，value 从 1 开始；每五个索引归入同一个颜色组。 */
    for (let index = 0; index < 20; index += 1) {
      /** 当前格显示值、左边缘坐标和 1—4 的颜色组编号。 */
      const value = index + 1;
      const x = RULER_X + index * CELL_WIDTH;
      const group = Math.floor(index / 5) + 1;
      /** 当前格矩形，左右各留 1px 让相邻格的深色边界保持清晰。 */
      const cell = createSvgElement<SVGRectElement>('rect');
      cell.setAttribute('x', String(x + 1));
      cell.setAttribute('y', String(RULER_Y));
      cell.setAttribute('width', String(CELL_WIDTH - 2));
      cell.setAttribute('height', '48');
      cell.setAttribute('rx', '4');
      cell.setAttribute('class', `ruler-cell ruler-group-${group}`);
      this.rulerLayer.appendChild(cell);

      /** 当前格中心数字，横向位置与直升机落点使用同一格中心规则。 */
      /** 结果数字显示本次和，data-value 与文本内容保持一致。 */
    const label = createSvgElement<SVGTextElement>('text');
      label.setAttribute('x', String(x + CELL_WIDTH / 2));
      label.setAttribute('y', String(RULER_Y + 32));
      label.setAttribute('class', 'ruler-number');
      label.textContent = String(value);
      this.rulerLayer.appendChild(label);

      /* 每第五格后追加较粗分隔线，让玩家可以按五格快速估算距离。 */
      if ((index + 1) % 5 === 0) {
        /** 当前五格组末端的分隔路径。 */
        const groupEnd = createSvgElement<SVGPathElement>('path');
        groupEnd.setAttribute('d', `M${x + CELL_WIDTH} ${RULER_Y - 5}v58`);
        groupEnd.setAttribute('class', 'ruler-divider');
        this.rulerLayer.appendChild(groupEnd);
      }
    }

    /** 标尺下方的计数规则说明，位于整把标尺的水平中心。 */
    const rulerCaption = createSvgElement<SVGTextElement>('text');
    rulerCaption.setAttribute('x', String(RULER_X + CELL_WIDTH * 10));
    rulerCaption.setAttribute('y', String(RULER_Y + 77));
    rulerCaption.setAttribute('class', 'ruler-caption');
    rulerCaption.textContent = '每 5 格换一种颜色 · 从 0 开始向右数';
    this.rulerLayer.appendChild(rulerCaption);
  }

  /**
   * 将直升机定位到目标格中心并绘制圆润线稿。
   * 脚架横线范围为 x=-19 到 x=19，总宽 38px，小于 40px 单格宽度；
   * 因此即使目标为第 1 或第 20 格，脚架也不会超出对应格子。
   * 按最新设计要求，机身下方不再绘制额外的目标箭头。
   */
  private renderHelicopter(): void {
    /** 目标格中心同时作为机身定位点和命中判定落点。 */
    const targetPoint = getPointForValue(this.state.target);
    this.helicopterX = targetPoint.x;
    this.helicopter.setAttribute(
      'transform',
      `translate(${targetPoint.x} ${HELICOPTER_Y})`,
    );
    /* 模板仅包含固定 SVG 图形，不插入用户数据；机身、尾翼、旋翼与脚架在同一局部坐标系中。 */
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
    `;
  }

  /**
   * 将炮管角度立即写入 SVG transform，并同步当前角度字段。
   * @param angle 本次要显示的绝对角度。
   */
  private applyCannonAngle(angle: number): void {
    this.cannonAngle = angle;
    this.cannonAim.setAttribute(
      'transform',
      `rotate(${angle} ${CANNON_LOCAL_PIVOT.x} ${CANNON_LOCAL_PIVOT.y})`,
    );
  }

  /**
   * 按角度差计算时长，并用 requestAnimationFrame 平滑旋转炮管。
   * 新动画会取消尚未结束的旧动画；每帧使用 easeInOutCubic 计算当前角度。
   *
   * @param targetAngle 目标绝对角度。
   * @param onComplete 到达目标角度后的回调，用于出膛或解除复位锁定。
   */
  private rotateCannon(targetAngle: number, onComplete: () => void): void {
    if (this.cannonAnimationFrame !== null) {
      window.cancelAnimationFrame(this.cannonAnimationFrame);
      this.cannonAnimationFrame = null;
    }

    /** 记录补间起点、有符号角度差和由绝对角度差决定的持续时间。 */
    const startAngle = this.cannonAngle;
    const angleDelta = targetAngle - startAngle;
    const duration = getCannonRotationDuration(Math.abs(angleDelta), this.reducedMotion);

    /* 角度没有变化时无需预约动画，直接进入下一阶段。 */
    if (duration === 0) {
      this.applyCannonAngle(targetAngle);
      onComplete();
      return;
    }

    /** 动画开始时间使用高精度时钟，避免帧率变化影响总时长。 */
    const startTime = performance.now();
    const step = (time: number): void => {
      const progress = Math.min((time - startTime) / duration, 1);
      const easedProgress = easeInOutCubic(progress);
      this.applyCannonAngle(startAngle + angleDelta * easedProgress);

      if (progress < 1) {
        this.cannonAnimationFrame = window.requestAnimationFrame(step);
      } else {
        /* 最后一帧强制使用精确目标角，消除浮点误差。 */
        this.applyCannonAngle(targetAngle);
        this.cannonAnimationFrame = null;
        onComplete();
      }
    };

    this.cannonAnimationFrame = window.requestAnimationFrame(step);
  }

  /**
   * 执行一次试射。
   * 先锁定操作并记录算式，再按弹道切线旋转炮管；瞄准完成后播放出膛/飞行音、
   * 追加永久弹道并启动飞行动画。命中判断在发射时固定，避免途中修改加数影响结果。
   */
  private fire(): void {
    /* 状态锁是防止双击、连按或键盘重复触发重复动画的第一道保护。 */
    if (this.state.firing || this.state.won) {
      return;
    }

    /** 本次试射的实际和与命中结果，闭包会一直保存到落地回调。 */
    const sum = this.state.base + this.state.addend;
    const hit = sum === this.state.target;
    /** 在瞄准前求出炮口、控制点和切线角，瞄准结束后直接使用同一份几何数据。 */
    const geometry = createAimingGeometry(sum);
    /* 同步次数和按钮锁，瞄准期间禁止修改加数或重复发射。 */
    this.state.firing = true;
    this.isAiming = true;
    this.state.shots += 1;
    this.shotCount.textContent = `第 ${String(this.state.shots).padStart(2, '0')} 次试射`;
    this.equationResult.textContent = '?';
    this.updateControls();
    this.setStatus('炮管正在对准弹道起点，请稍候…', 'flying');

    /* 炮管到达切线角后才出膛，避免炮弹先于瞄准动作飞出。 */
    this.rotateCannon(geometry.tangentAngle, () => {
      this.isAiming = false;
      this.sound.playLaunch();
      this.sound.startFlight();
      /* 先移除再异步添加后坐类，即使连续试射也能重新触发同一个 CSS 动画。 */
      this.cannon.classList.remove('is-recoiling');
      window.setTimeout(() => this.cannon.classList.add('is-recoiling'), 0);
      window.setTimeout(() => this.cannon.classList.remove('is-recoiling'), 280);
      this.updateControls();
      this.setStatus(
        `${this.state.base} + ${this.state.addend} = ${sum}，炮弹飞行中…`,
        'flying',
      );

      /** 创建并永久保留本次弹道，随后让复用炮弹沿这条路径飞行。 */
      const trajectory = this.addTrajectory(geometry);
      this.animateProjectile(trajectory.path, () => {
        this.handleLanding(sum, hit, trajectory.end);
      });
    });
  }

  /**
   * 根据已求得的几何数据创建二次贝塞尔弹道。
   * 旧路径仅添加 is-history 降低强调，不会删除；控制点与炮管瞄准计算使用同一坐标。
   *
   * @param geometry 本次发射的炮口、控制点和落点。
   * @returns 新路径及其终点，供飞行动画与落地特效共同使用。
   */
  private addTrajectory(geometry: TrajectoryGeometry): { path: SVGPathElement; end: Point } {
    /** 将已有路径标记为历史，视觉上突出最新一次试射。 */
    const previousPaths = this.trajectoryLayer.querySelectorAll('.trajectory-path');
    previousPaths.forEach((path) => path.classList.add('is-history'));

    /** 路径起点、二次控制点和终点均来自瞄准阶段，避免视觉切线与实际曲线不一致。 */
    const muzzle = geometry.muzzle;
    const control = geometry.control;
    const end = geometry.end;
    /** 新建的 SVG 路径会追加到历史层，在本局之后所有试射中持续保留。 */
    const path = createSvgElement<SVGPathElement>('path');
    path.setAttribute(
      'd',
      `M${muzzle.x} ${muzzle.y} Q${control.x} ${control.y} ${end.x} ${end.y}`,
    );
    path.setAttribute('class', 'trajectory-path');
    path.setAttribute(
      'stroke',
      TRAJECTORY_COLORS[(this.state.shots - 1) % TRAJECTORY_COLORS.length],
    );
    this.trajectoryLayer.appendChild(path);
    return { path, end };
  }

  /**
   * 使用 requestAnimationFrame 驱动炮弹沿 SVG 路径飞行。
   * getPointAtLength 将时间进度转为路径位置；额外读取前方点计算切线角，并叠加旋转。
   * 减少动画偏好下缩短时长，但仍保留从炮口到落点的结果反馈。
   *
   * @param path 本次发射对应的 SVG 路径。
   * @param onComplete 到达终点后的落地回调，只执行一次。
   */
  private animateProjectile(path: SVGPathElement, onComplete: () => void): void {
    /** 路径真实长度决定移动距离和动画时长，避免远距离与近距离速度差异过大。 */
    const length = path.getTotalLength();
    const duration = this.reducedMotion ? 350 : Math.min(1750, 950 + length * 0.65);
    /** performance.now 提供单调递增高精度时间，不受系统时间调整影响。 */
    const startTime = performance.now();
    this.projectile.setAttribute('visibility', 'visible');

    /** 每一帧根据当前时间计算进度、路径位置、切线方向并更新炮弹。 */
    const step = (time: number): void => {
      /** 进度限制在 0—1；distance 为当前已飞过的路径长度。 */
      const progress = Math.min((time - startTime) / duration, 1);
      const distance = length * progress;
      /** point 是当前位置，lookAhead 是前方 2 个路径单位的位置，用于估计运动方向。 */
      const point = path.getPointAtLength(distance);
      const lookAhead = path.getPointAtLength(Math.min(length, distance + 2));
      /** atan2 将切线转为角度，额外旋转让炮弹飞行更活泼。 */
      const angle =
        (Math.atan2(lookAhead.y - point.y, lookAhead.x - point.x) * 180) / Math.PI;
      this.projectile.setAttribute(
        'transform',
        `translate(${point.x} ${point.y}) rotate(${angle + progress * 260})`,
      );

      /* 未到达终点就预约下一帧；到达后隐藏复用炮弹并进入唯一一次落地处理。 */
      if (progress < 1) {
        window.requestAnimationFrame(step);
      } else {
        this.projectile.setAttribute('visibility', 'hidden');
        onComplete();
      }
    };

    window.requestAnimationFrame(step);
  }

  /**
   * 处理炮弹落地后的共同特效、胜负分支和炮管复位。
   * 所有试射都会留下星形落点并播放纸花/冲击波；爆炸反馈出现后，炮管按本次角差计时复位。
   * 复位结束前继续保持发射锁，避免下一次瞄准覆盖复位动画。未命中时只把加数归零，
   * 绝不清空弹道层或落点层；命中时延时 1000ms 显示不可取消的弹窗。
   *
   * @param sum 发射时固定的加法结果。
   * @param hit 发射时计算的是否命中。
   * @param end 弹道终点，用于定位全部落地特效。
   */
  private handleLanding(sum: number, hit: boolean, end: Point): void {
    /* 落地音效内部会停止持续飞行音；永久标记先于临时粒子创建。 */
    this.sound.playLand(hit);
    this.createImpactMarker(sum, hit, end);
    this.animateParticles(end, false);
    this.animateShockwave(end, hit);

    if (hit) {
      /* 命中分支：展示正确结果、播放直升机爆炸，并严格延迟 1000ms 打开弹窗。 */
      this.state.won = true;
      this.equationResult.textContent = String(sum);
      this.setStatus(`命中目标！${this.state.base} + ${this.state.addend} = ${sum}`, 'success');
      this.animateHelicopterHit();
      window.setTimeout(() => this.showWinModal(), 1000);
    } else {
      /* 错误分支先保存本次加数用于提示，再清零状态；历史 SVG 节点保持原样。 */
      const attemptedAddend = this.state.addend;
      this.state.addend = 0;
      this.updateOperation();
      this.setStatus(
        `${this.state.base} + ${attemptedAddend} = ${sum}，落点不对。加数已清零，再试一次！`,
        'error',
      );
    }

    /* 落地爆炸已经出现，现在按当前角与初始角之差计算复位时长。 */
    this.isResetting = true;
    this.updateControls();
    this.rotateCannon(CANNON_INITIAL_ANGLE, () => {
      this.state.firing = false;
      this.isResetting = false;
      this.updateControls();
    });
  }

  /**
   * 创建永久落点标记。
   * 标记由八尖星、中心圆和结果数字组成；命中时使用更大星形与 is-hit 金色样式。
   * 节点只追加、不设置自动移除，因此错误重试后仍能回看每一次落点。
   */
  private createImpactMarker(value: number, hit: boolean, end: Point): void {
    /** 整个标记的容器，向上偏移 17px 避免完全遮住标尺数字。 */
    const marker = createSvgElement<SVGGElement>('g');
    marker.setAttribute('class', `impact-marker${hit ? ' is-hit' : ''}`);
    marker.setAttribute('transform', `translate(${end.x} ${end.y - 17})`);
    marker.setAttribute('data-value', String(value));

    /** 星形轮廓使用十六个交替半径顶点，尺寸由命中状态决定。 */
    const star = createSvgElement<SVGPolygonElement>('polygon');
    star.setAttribute('points', createStarPoints(hit ? 28 : 23, hit ? 15 : 12));
    star.setAttribute('class', 'impact-star');
    marker.appendChild(star);

    /** 中心圆为数字提供稳定的浅色阅读底。 */
    const center = createSvgElement<SVGCircleElement>('circle');
    center.setAttribute('r', hit ? '13' : '11');
    center.setAttribute('class', 'impact-center');
    marker.appendChild(center);

    /** 结果数字显示本次和，与标记的 data-value 保持一致。 */
    const label = createSvgElement<SVGTextElement>('text');
    label.setAttribute('class', 'impact-number');
    label.setAttribute('y', '5');
    label.textContent = String(value);
    marker.appendChild(label);
    this.impactLayer.appendChild(marker);
  }

  /**
   * 播放一次落地冲击波。
   * 临时圆环从半径 4 开始扩大并淡出，命中时扩散更远；结束后删除节点，避免临时层不断增长。
   */
  private animateShockwave(origin: Point, hit: boolean): void {
    /** 冲击波圆环，颜色和最大半径由是否命中决定。 */
    const ring = createSvgElement<SVGCircleElement>('circle');
    ring.setAttribute('class', 'shockwave');
    ring.setAttribute('cx', String(origin.x));
    ring.setAttribute('cy', String(origin.y));
    ring.setAttribute('r', '4');
    ring.setAttribute('stroke', hit ? '#f4b942' : '#ed6a5e');
    this.particleLayer.appendChild(ring);
    /** 记录动画起点与持续时间，减少动画模式下仅缩短时长、不省略反馈。 */
    const startTime = performance.now();
    const duration = this.reducedMotion ? 180 : 480;

    /** 每帧扩大半径并线性降低透明度，进度达到 1 后清理圆环。 */
    const step = (time: number): void => {
      /** 当前归一化进度，最大限制为 1。 */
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

  /**
   * 创建并驱动一组菱形纸花粒子。
   * 普通落地使用土金色碎屑，命中使用多彩纸花；每个粒子拥有独立速度、旋转和翻转参数。
   * 垂直位移加入二次重力项，使粒子先上升再下落，全部结束后统一移除临时节点。
   */
  private animateParticles(origin: Point, celebration: boolean): void {
    /** 根据普通落地或庆祝场景选择粒子配色。 */
    const colors = celebration
      ? ['#f4b942', '#ed6a5e', '#3b82c4', '#65a879', '#fffdf7']
      : ['#e3a94f', '#c98451', '#f4d98c'];
    /** 保存所有粒子的节点和运动参数；数量由动画偏好与场景类型共同决定。 */
    const particles: Particle[] = [];
    const particleCount = this.reducedMotion ? 6 : celebration ? 24 : 12;

    /* 初始化阶段一次性创建节点并追加到临时层，动画循环只更新属性。 */
    for (let index = 0; index < particleCount; index += 1) {
      /** 当前粒子的 SVG 菱形路径与随机尺寸。 */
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

    /** 庆祝动画持续时间更长，减少动画模式下统一缩短为 280ms。 */
    const startTime = performance.now();
    const duration = this.reducedMotion ? 280 : celebration ? 950 : 600;

    /** 每帧以已流逝时间计算所有粒子的抛物线位置、旋转和透明度。 */
    const step = (time: number): void => {
      /** elapsed 用于物理位移，progress 用于淡出与结束判断。 */
      const elapsed = Math.min(time - startTime, duration);
      const progress = elapsed / duration;
      particles.forEach((particle) => {
        /** 水平匀速位移、带重力加速度的垂直位移和持续旋转角度。 */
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

  /**
   * 播放直升机命中爆炸。
   * 以机身中心为原点生成彩色纸花和冲击波，同时让机身旋转、加速下落并淡出；
   * 动画完成后仅隐藏直升机，永久落点与历史弹道仍然保留。
   */
  private animateHelicopterHit(): void {
    /** 爆炸原点位于机身中心，而不是标尺落点，确保纸花从直升机位置散开。 */
    const origin = { x: this.helicopterX, y: HELICOPTER_Y + 20 };
    this.animateParticles(origin, true);
    this.animateShockwave(origin, true);
    /** 机身坠落动画的起始时间与总时长。 */
    const startTime = performance.now();
    const duration = this.reducedMotion ? 220 : 720;

    /** 每帧更新旋转、下落距离和透明度；progress² 让下落呈加速趋势。 */
    const step = (time: number): void => {
      /** 当前进度与向下偏移量。 */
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

  /**
   * 显示不可取消的胜利弹窗。
   * 弹窗没有关闭按钮、遮罩点击或 Escape 关闭逻辑；打开后聚焦唯一“再来一局”按钮。
   * 正确算式和试射次数在显示前从最终状态生成，保证与实际命中结果一致。
   */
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

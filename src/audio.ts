/**
 * 扩展浏览器 Window 类型，兼容旧版 Safari 仅提供 webkitAudioContext 的情况。
 * 现代浏览器直接使用标准 AudioContext，因此该属性声明为可选。
 */
interface WindowWithWebkitAudio extends Window {
  /** Safari 旧版本使用的音频上下文构造函数。 */
  webkitAudioContext?: typeof AudioContext;
}

/**
 * 保存一组持续飞行音效的节点。
 * 飞行音不是一次性声音，必须同时保留振荡器和增益节点才能在落地时准确停止。
 */
interface FlightSound {
  /** 产生连续飞行音调的振荡器。 */
  oscillator: OscillatorNode;
  /** 控制飞行音音量并执行淡出，避免停止时产生爆音。 */
  gain: GainNode;
}

/**
 * 使用 Web Audio API 实时合成全部游戏音效。
 * 不加载任何外部音频文件；AudioContext 只在玩家点击后创建或恢复，符合浏览器自动播放策略。
 */
export class SoundEngine {
  /** 当前页面唯一的音频上下文；尚未由用户操作解锁时保持 null。 */
  private context: AudioContext | null = null;

  /** 当前持续播放的飞行音；没有炮弹飞行时保持 null。 */
  private flightSound: FlightSound | null = null;

  /** 音效总开关；关闭后不创建新声音，并立即终止正在播放的飞行音。 */
  private enabled = true;

  /**
   * 设置音效开关状态。
   * @param enabled true 表示开启后续音效，false 表示静音并停止持续音。
   */
  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.stopFlight();
    }
  }

  /**
   * 播放大炮出膛音。
   * 通过快速下降的低频方波和短促衰减模拟机械发射声，音量包络避免突然截断。
   */
  public playLaunch(): void {
    /** 仅在真实点击触发时获取或恢复上下文；静音时直接跳过节点创建。 */
    const context = this.getContext();
    if (!context) {
      return;
    }

    /** 当前音频时间作为所有自动化参数的统一基准，减少调度误差。 */
    const now = context.currentTime;
    /** 振荡器提供出膛声主体，gain 提供从有声到静音的短包络。 */
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'square';
    oscillator.frequency.setValueAtTime(155, now);
    oscillator.frequency.exponentialRampToValueAtTime(55, now + 0.18);
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.21);
  }

  /**
   * 开始持续的炮弹飞行音。
   * 若上一次飞行音仍存在，会先停止旧节点，防止多次发射时声音叠加。
   */
  public startFlight(): void {
    /** 获取已解锁的音频上下文；如果用户关闭音效，此方法返回 null。 */
    const context = this.getContext();
    if (!context) {
      return;
    }

    /* 清理可能残留的持续音，确保任意时刻最多只有一组飞行节点。 */
    this.stopFlight();

    /** 当前时间、振荡器与音量节点共同组成可停止的连续音。 */
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(260, now);
    oscillator.frequency.linearRampToValueAtTime(410, now + 0.8);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.035, now + 0.08);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    /** 保存节点引用，供 stopFlight 在炮弹落地时执行淡出和停止。 */
    this.flightSound = { oscillator, gain };
  }

  /**
   * 播放炮弹落地音，并在需要时叠加胜利提示音。
   * 每次落地都会先停止持续飞行音；普通落地与命中使用不同基频和持续时间。
   *
   * @param hit 是否命中直升机，决定低频长度以及是否播放庆祝音。
   */
  public playLand(hit: boolean): void {
    this.stopFlight();

    /** 与出膛音相同，落地音也使用短包络的低频振荡器。 */
    const context = this.getContext();
    if (!context) {
      return;
    }

    /** 落地声起始时间及音频节点。 */
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.setValueAtTime(hit ? 150 : 105, now);
    oscillator.frequency.exponentialRampToValueAtTime(38, now + 0.3);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.35);

    /* 命中时额外播放上行三音，用音乐性反馈区别于普通落地。 */
    if (hit) {
      this.playVictory(now + 0.12);
    }
  }

  /**
   * 获取可用且已解锁的音频上下文。
   * 静音状态返回 null；首次发声时创建上下文， suspended 状态则尝试恢复。
   * 所有公开播放方法都从点击事件调用链进入，因此不会主动绕过浏览器自动播放限制。
   */
  private getContext(): AudioContext | null {
    if (!this.enabled) {
      return null;
    }

    if (!this.context) {
      /** 将 window 转为扩展类型，以便安全读取非标准 webkitAudioContext。 */
      const audioWindow = window as WindowWithWebkitAudio;
      /** 优先标准构造函数，不存在时回退到 Safari 的带前缀实现。 */
      const AudioContextConstructor = window.AudioContext || audioWindow.webkitAudioContext;
      if (!AudioContextConstructor) {
        return null;
      }
      this.context = new AudioContextConstructor();
    }

    /* 某些移动浏览器会把已有上下文挂起，用户再次点击时恢复即可。 */
    if (this.context.state === 'suspended') {
      void this.context.resume();
    }
    return this.context;
  }

  /**
   * 停止持续飞行音并释放引用。
   * 先短淡出再停止振荡器；即使重复调用或节点已经结束，也不会影响后续游戏逻辑。
   */
  private stopFlight(): void {
    if (!this.context || !this.flightSound) {
      return;
    }

    /** 从字段中取出当前节点，随后立刻清空字段，避免重入时重复操作同一节点。 */
    const flightSound = this.flightSound;
    const now = this.context.currentTime;
    this.flightSound = null;
    flightSound.gain.gain.cancelScheduledValues(now);
    flightSound.gain.gain.setTargetAtTime(0.001, now, 0.015);
    flightSound.oscillator.stop(now + 0.08);
  }

  /**
   * 播放命中后的三音庆祝旋律。
   * 使用 setValueAtTime 和 start/stop 精确调度三个短音，不需要定时器或外部音频资源。
   *
   * @param startTime 第一个音符在 AudioContext 时间轴上的起始时刻。
   */
  private playVictory(startTime: number): void {
    if (!this.context) {
      return;
    }

    /** 依次升高的三音频率，形成简短、明确的正反馈。 */
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((frequency, index) => {
      /** 每个音符独立的开始时间、振荡器和音量包络，互不影响。 */
      const noteStart = startTime + index * 0.13;
      const oscillator = this.context!.createOscillator();
      const gain = this.context!.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, noteStart);
      gain.gain.setValueAtTime(0.001, noteStart);
      gain.gain.linearRampToValueAtTime(0.09, noteStart + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, noteStart + 0.22);
      oscillator.connect(gain);
      gain.connect(this.context!.destination);
      oscillator.start(noteStart);
      oscillator.stop(noteStart + 0.23);
    });
  }
}

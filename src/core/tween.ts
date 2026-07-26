/**
 * 自研缓动与时间轴。
 *
 * 觉醒序列是一段逐拍写死的分镜，需要的是"在 t=2.2s 做这件事"这种
 * 绝对时间调度，而不是补间库那套对象属性插值。自己写一层反而更贴合，
 * 也顺带保证主循环里零对象分配（补间对象在创建时一次性分配，之后复用）。
 */

export type Easing = (t: number) => number;

export const ease = {
  linear: (t: number) => t,
  inQuad: (t: number) => t * t,
  outQuad: (t: number) => t * (2 - t),
  inOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  inCubic: (t: number) => t * t * t,
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outQuart: (t: number) => 1 - Math.pow(1 - t, 4),
  /** 手回来时用它恢复：起手极快、尾部极慢，比线性有"活过来"的感觉 */
  outExpo: (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inExpo: (t: number) => (t <= 0 ? 0 : Math.pow(2, 10 * t - 10)),
  inOutExpo: (t: number) =>
    t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2,
  outBack: (t: number) => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
  outElastic: (t: number) =>
    t <= 0 ? 0 : t >= 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1,
  /** 冲击类：瞬间到顶再滑落 */
  spike: (t: number) => Math.sin(Math.PI * Math.pow(t, 0.35)),
} satisfies Record<string, Easing>;

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** 帧率无关的指数趋近。tau 是时间常数（秒），值越小追得越紧。 */
export function damp(current: number, target: number, tau: number, dt: number): number {
  if (tau <= 0) return target;
  return target + (current - target) * Math.exp(-dt / tau);
}

/** 单个标量补间。预分配后复用，不在主循环里 new。 */
export class Tween {
  value = 0;
  private from = 0;
  private to = 0;
  private elapsed = 0;
  private duration = 0;
  private fn: Easing = ease.linear;
  private delay = 0;
  active = false;
  onDone: (() => void) | null = null;

  set(v: number): this {
    this.value = this.from = this.to = v;
    this.active = false;
    return this;
  }

  to_(target: number, duration: number, fn: Easing = ease.outCubic, delay = 0): this {
    this.from = this.value;
    this.to = target;
    this.duration = Math.max(1e-6, duration);
    this.fn = fn;
    this.delay = delay;
    this.elapsed = 0;
    this.active = true;
    return this;
  }

  update(dt: number): void {
    if (!this.active) return;
    this.elapsed += dt;
    if (this.elapsed < this.delay) return;
    const t = clamp01((this.elapsed - this.delay) / this.duration);
    this.value = this.from + (this.to - this.from) * this.fn(t);
    if (t >= 1) {
      this.active = false;
      const cb = this.onDone;
      this.onDone = null;
      cb?.();
    }
  }
}

interface Cue {
  at: number;
  fn: (tl: Timeline) => void;
  fired: boolean;
}

/**
 * 绝对时间轴。用于觉醒序列：注册"第 x 秒做什么"，
 * 每帧推进，落在区间内的拍子按顺序触发（即使掉帧也不会漏拍）。
 */
export class Timeline {
  time = 0;
  running = false;
  private cues: Cue[] = [];
  private onEnd: (() => void) | null = null;
  private duration = 0;

  at(t: number, fn: (tl: Timeline) => void): this {
    this.cues.push({ at: t, fn, fired: false });
    this.cues.sort((a, b) => a.at - b.at);
    this.duration = Math.max(this.duration, t);
    return this;
  }

  end(t: number, fn: () => void): this {
    this.duration = Math.max(this.duration, t);
    this.onEnd = fn;
    return this;
  }

  start(): this {
    this.time = 0;
    this.running = true;
    for (const c of this.cues) c.fired = false;
    return this;
  }

  stop(): this {
    this.running = false;
    return this;
  }

  update(dt: number): void {
    if (!this.running) return;
    this.time += dt;
    for (const c of this.cues) {
      if (!c.fired && this.time >= c.at) {
        c.fired = true;
        c.fn(this);
      }
    }
    if (this.time >= this.duration) {
      this.running = false;
      const cb = this.onEnd;
      this.onEnd = null;
      cb?.();
    }
  }

  /** 某一拍开始后经过的归一化进度，用于逐拍插值 */
  since(t0: number, dur: number): number {
    return clamp01((this.time - t0) / dur);
  }
}

/**
 * One Euro Filter（Casiez et al. 2012）。
 *
 * 为什么不用 EMA：EMA 的截止频率是固定的，想把静止抖动压干净就得
 * 把系数调重，而调重之后快速挥手会拖出肉眼可见的滞后——手在左边，
 * 骨架还在右边。One Euro 用速度估计动态抬高截止频率：慢的时候重滤波，
 * 快的时候几乎直通，正好对上"静止不抖、快挥不滞"这个双重要求。
 */

class LowPass {
  private y = 0;
  private s = 0;
  private has = false;

  filter(x: number, alpha: number): number {
    if (!this.has) {
      this.has = true;
      this.s = x;
    } else {
      this.s = alpha * x + (1 - alpha) * this.s;
    }
    this.y = x;
    return this.s;
  }

  get last(): number {
    return this.y;
  }

  get initialized(): boolean {
    return this.has;
  }

  reset(): void {
    this.has = false;
    this.s = 0;
    this.y = 0;
  }
}

function alphaFor(cutoff: number, dt: number): number {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

export class OneEuro {
  private x = new LowPass();
  private dx = new LowPass();

  constructor(
    private minCutoff: number,
    private beta: number,
    private dCutoff: number,
  ) {}

  filter(value: number, dt: number): number {
    if (dt <= 0) dt = 1 / 60;
    const prev = this.x.initialized ? this.x.last : value;
    const dValue = (value - prev) / dt;
    const edValue = this.dx.filter(dValue, alphaFor(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edValue);
    return this.x.filter(value, alphaFor(cutoff, dt));
  }

  reset(): void {
    this.x.reset();
    this.dx.reset();
  }
}

/** 一只手 21 个点 × 3 个分量，共 63 路独立滤波器 */
export class HandFilter {
  private filters: OneEuro[];

  constructor(minCutoff: number, beta: number, dCutoff: number, count = 21 * 3) {
    this.filters = Array.from({ length: count }, () => new OneEuro(minCutoff, beta, dCutoff));
  }

  /** 原地滤波，避免每帧分配数组 */
  apply(flat: Float32Array, dt: number): void {
    for (let i = 0; i < this.filters.length; i++) {
      flat[i] = this.filters[i].filter(flat[i], dt);
    }
  }

  reset(): void {
    for (const f of this.filters) f.reset();
  }
}

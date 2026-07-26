/** 零依赖数学小工具。全部纯函数，不分配对象。 */

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** 把角度差归约到 (-π, π]，避免绕圈时的跳变 */
export function wrapAngle(a: number): number {
  let x = a;
  while (x > Math.PI) x -= TAU;
  while (x <= -Math.PI) x += TAU;
  return x;
}

/** xorshift128，确定性随机：同一个种子每次刷新都生成同一批符文/碎屑 */
export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed = 0x2f6e2b1) {
    this.a = seed >>> 0;
    this.b = (seed * 0x9e3779b1) >>> 0;
    this.c = (seed ^ 0x85ebca6b) >>> 0;
    this.d = (seed + 0xc2b2ae35) >>> 0;
    for (let i = 0; i < 12; i++) this.next();
  }

  next(): number {
    let t = this.d;
    const s = this.a;
    this.d = this.c;
    this.c = this.b;
    this.b = s;
    t ^= t << 11;
    t ^= t >>> 8;
    this.a = (t ^ s ^ (s >>> 19)) >>> 0;
    return this.a / 4294967296;
  }

  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.next();
  }

  int(n: number): number {
    return Math.floor(this.next() * n) % n;
  }

  pick<T>(arr: readonly T[]): T {
    return arr[this.int(arr.length)];
  }

  /** 正负对称的抖动 */
  jitter(amount: number): number {
    return (this.next() * 2 - 1) * amount;
  }
}

/** 变异系数：标准差 / 均值。用来判断"画出来的到底圆不圆"。 */
export function coefficientOfVariation(values: readonly number[]): number {
  if (values.length < 2) return 1;
  let sum = 0;
  for (const v of values) sum += v;
  const mean = sum / values.length;
  if (Math.abs(mean) < 1e-6) return 1;
  let acc = 0;
  for (const v of values) acc += (v - mean) * (v - mean);
  return Math.sqrt(acc / values.length) / Math.abs(mean);
}

/**
 * 撕裂纸边生成。
 *
 * 全站不允许出现一条数学上完美的直线或标准圆角矩形，所以每一个
 * 面板/按钮/进度槽的轮廓都由这里生成一条不规则多边形 clip-path。
 * 用确定性随机是刻意的：刷新页面后同一个元素的破口位置不变，
 * 不然每次进来"纸"的形状都在变，反而显得是特效而非材质。
 */

import { Rng } from './math';

/**
 * 沿矩形四边生成带撕口的多边形。
 * @param seed    形状种子
 * @param perSide 每边采样点数，越多越细碎
 * @param rough   撕口深度（占边长百分比）
 */
export function tornRect(seed: number, perSide = 7, rough = 2.2): string {
  const rng = new Rng(seed);
  const pts: string[] = [];
  const push = (x: number, y: number) => pts.push(`${x.toFixed(2)}% ${y.toFixed(2)}%`);

  // 四个角各自内缩一点，且缩的量不同——这是"手撕"和"圆角"的分界
  const corners = [0, 1, 2, 3].map(() => rng.range(0.6, 3.4));

  const edge = (
    from: [number, number],
    to: [number, number],
    normal: [number, number],
    cA: number,
    cB: number,
  ) => {
    for (let i = 0; i <= perSide; i++) {
      const t = i / perSide;
      // 端点附近收敛到角点内缩量，中段自由撕裂
      const shrink = t < 0.5 ? cA * (1 - t * 2) : cB * ((t - 0.5) * 2);
      const d = rng.range(0, rough) + shrink * 0.35;
      const x = from[0] + (to[0] - from[0]) * t + normal[0] * d;
      const y = from[1] + (to[1] - from[1]) * t + normal[1] * d;
      push(x, y);
    }
  };

  edge([0, 0], [100, 0], [0, 1], corners[0], corners[1]);
  edge([100, 0], [100, 100], [-1, 0], corners[1], corners[2]);
  edge([100, 100], [0, 100], [0, -1], corners[2], corners[3]);
  edge([0, 100], [0, 0], [1, 0], corners[3], corners[0]);

  return `polygon(${pts.join(',')})`;
}

/** 不规则近圆多边形，给圆形按钮/印记用 */
export function tornDisc(seed: number, points = 22, rough = 6): string {
  const rng = new Rng(seed);
  const pts: string[] = [];
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const r = 50 - rng.range(0, rough);
    pts.push(`${(50 + Math.cos(a) * r).toFixed(2)}% ${(50 + Math.sin(a) * r).toFixed(2)}%`);
  }
  return `polygon(${pts.join(',')})`;
}

/** 把撕裂轮廓套到元素上；同时给出一个略大的外框用于边框描边层 */
export function applyTorn(el: HTMLElement, seed: number, perSide = 7, rough = 2.2): void {
  el.style.clipPath = tornRect(seed, perSide, rough);
}

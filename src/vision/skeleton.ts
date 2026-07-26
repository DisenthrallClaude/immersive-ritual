/**
 * 手部骨架绘制层（2D Canvas，压在 3D 画面之上）。
 *
 * 这一层同时承担"手势识别反馈"的职责：用户必须在手势被认出的那一瞬
 * 就看到反应，否则只会对着屏幕反复试探，整个交互就废了。所以每个
 * 手势的确认进度都画成指尖辉光强度与掌心进度环，而不是等判定成立
 * 之后才给一次性的提示。
 */

import { COLOR_CSS, VISION } from '../config';
import { clamp, TAU, Rng } from '../utils/math';
import { damp } from '../core/tween';
import { BONES, LM, TIPS, type Hand } from './handTracker';
import type { GestureEngine } from './gestures';
import { projection } from './projection';

interface HandVisual {
  /** 骨架整体不透明度，失联时 600ms 渐隐 */
  alpha: number;
  /** 每根指尖的高亮度 0..1 */
  tipGlow: Float32Array;
  /** 掌心符印强度 */
  palmSigil: number;
  /** 进度环 0..1 */
  ring: number;
  ringActive: boolean;
}

/** POINT 时指尖拖出的残影 */
class Trail {
  private xs = new Float32Array(48);
  private ys = new Float32Array(48);
  private count = 0;
  private head = 0;

  push(x: number, y: number): void {
    this.xs[this.head] = x;
    this.ys[this.head] = y;
    this.head = (this.head + 1) % this.xs.length;
    if (this.count < this.xs.length) this.count++;
  }

  clear(): void {
    this.count = 0;
    this.head = 0;
  }

  draw(ctx: CanvasRenderingContext2D, alpha: number): void {
    if (this.count < 3) return;
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 1; i < this.count; i++) {
      const i0 = (this.head - this.count + i - 1 + this.xs.length) % this.xs.length;
      const i1 = (this.head - this.count + i + this.xs.length) % this.xs.length;
      const t = i / this.count;
      ctx.globalAlpha = alpha * t * t * 0.75;
      ctx.lineWidth = 0.6 + t * 2.4;
      ctx.strokeStyle = COLOR_CSS.gold;
      ctx.beginPath();
      ctx.moveTo(this.xs[i0], this.ys[i0]);
      ctx.lineTo(this.xs[i1], this.ys[i1]);
      ctx.stroke();
    }
    ctx.restore();
  }
}

export class SkeletonLayer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private visuals: [HandVisual, HandVisual];
  private trails: [Trail, Trail] = [new Trail(), new Trail()];
  private dpr = 1;
  /** 结印时双掌之间成型的印记强度 */
  private sealForm = 0;

  constructor() {
    const cv = document.createElement('canvas');
    cv.className = 'layer-skeleton';
    this.canvas = cv;
    this.ctx = cv.getContext('2d', { alpha: true })!;
    this.visuals = [
      { alpha: 0, tipGlow: new Float32Array(5), palmSigil: 0, ring: 0, ringActive: false },
      { alpha: 0, tipGlow: new Float32Array(5), palmSigil: 0, ring: 0, ringActive: false },
    ];
  }

  resize(w: number, h: number, dpr: number): void {
    this.dpr = dpr;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
  }

  /**
   * @param hands    追踪结果
   * @param gestures 手势状态，决定反馈强度
   * @param dt       秒
   * @param master   全局显隐（开场/觉醒时整层压暗）
   */
  update(hands: readonly [Hand, Hand], gestures: GestureEngine, dt: number, master: number): void {
    const fade = VISION.skeletonFadeMs / 1000;
    for (let i = 0; i < 2; i++) {
      const v = this.visuals[i];
      const target = hands[i].active ? 1 : 0;
      // 渐隐用时间常数而非线性，手离开画面时骨架"沉下去"而不是被切断
      v.alpha = damp(v.alpha, target, hands[i].active ? 0.09 : fade / 3, dt);

      const g = gestures.perHand[i];
      // 指尖辉光：捏合只亮拇指与食指，其余手势整手亮
      const openish = Math.max(g.open.progress(6), g.fist.progress(6) * 0.6);
      for (let f = 0; f < 5; f++) {
        let t = openish;
        if (g.pinch.active || g.pinch.progress(5) > 0) {
          t = Math.max(t, f === 0 || f === 1 ? g.pinch.progress(5) : 0);
        }
        if (g.point.active || g.point.progress(8) > 0) {
          t = Math.max(t, f === 1 ? g.point.progress(8) : 0);
        }
        v.tipGlow[f] = damp(v.tipGlow[f], t, 0.05, dt);
      }

      const anyActive = g.open.active || g.fist.active || g.point.active || g.pinch.active;
      v.palmSigil = damp(v.palmSigil, anyActive ? 1 : 0, 0.12, dt);

      const ringT = Math.max(
        g.open.progress(6),
        g.fist.progress(6),
        g.point.progress(8),
        g.pinch.progress(5),
      );
      v.ringActive = ringT > 0.02;
      v.ring = damp(v.ring, ringT, 0.045, dt);

      if (g.point.active && hands[i].active) {
        this.trails[i].push(
          projection.x(hands[i].n[LM.INDEX_TIP * 3]),
          projection.y(hands[i].n[LM.INDEX_TIP * 3 + 1]),
        );
      } else {
        this.trails[i].clear();
      }
      v.alpha *= 1;
    }
    this.sealForm = damp(this.sealForm, gestures.sealProgress, 0.09, dt);
    this.draw(hands, gestures, master);
  }

  private draw(hands: readonly [Hand, Hand], gestures: GestureEngine, master: number): void {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (master <= 0.001) return;

    for (let i = 0; i < 2; i++) {
      const v = this.visuals[i];
      const a = v.alpha * master;
      if (a <= 0.004) continue;
      const h = hands[i];
      this.trails[i].draw(ctx, a);
      this.drawHand(h, v, a, i);
    }

    // 双手结印：掌心之间凝聚的印记
    if (this.sealForm > 0.01 && hands[0].active && hands[1].active) {
      this.drawSeal(gestures, this.sealForm * master);
    }
  }

  private drawHand(h: Hand, v: HandVisual, alpha: number, slot: number): void {
    const ctx = this.ctx;
    const n = h.n;
    const px = (i: number) => projection.x(n[i * 3]);
    const py = (i: number) => projection.y(n[i * 3 + 1]);

    ctx.save();
    ctx.globalAlpha = alpha;

    // 骨：先画一层低透明度的粗线当外发光，再画实线。
    // 用 shadowBlur 也能出光晕，但每条线一次模糊在低端机上很贵。
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    for (const [a, b] of BONES) {
      ctx.moveTo(px(a), py(a));
      ctx.lineTo(px(b), py(b));
    }
    ctx.stroke();

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const [a, b] of BONES) {
      ctx.moveTo(px(a), py(a));
      ctx.lineTo(px(b), py(b));
    }
    ctx.stroke();

    // 关节
    ctx.fillStyle = '#FFFFFF';
    for (let i = 1; i < 21; i++) {
      if ((TIPS as readonly number[]).includes(i)) continue;
      ctx.beginPath();
      ctx.arc(px(i), py(i), 2, 0, TAU);
      ctx.fill();
    }

    // 指尖：白圈 + 腐蚀金内芯，内芯亮度就是该手势的识别进度
    for (let f = 0; f < 5; f++) {
      const i = TIPS[f];
      const x = px(i);
      const y = py(i);
      const glow = v.tipGlow[f];
      if (glow > 0.02) {
        const r = 3 + glow * 9;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(201,169,97,${0.85 * glow})`);
        g.addColorStop(1, 'rgba(201,169,97,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, TAU);
      ctx.fill();
      if (glow > 0.02) {
        ctx.fillStyle = COLOR_CSS.gold;
        ctx.globalAlpha = alpha * glow;
        ctx.beginPath();
        ctx.arc(x, y, 1.6, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = alpha;
      }
    }

    // 腕点：所有判据的锚点，画得比别处重
    const wx = px(LM.WRIST);
    const wy = py(LM.WRIST);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(wx, wy, 4, 0, TAU);
    ctx.fill();

    // 掌心符印 + 进度环
    const palmX = projection.x(
      (n[LM.WRIST * 3] + n[LM.INDEX_MCP * 3] + n[LM.MIDDLE_MCP * 3] + n[LM.RING_MCP * 3] + n[LM.PINKY_MCP * 3]) / 5,
    );
    const palmY = projection.y(
      (n[LM.WRIST * 3 + 1] + n[LM.INDEX_MCP * 3 + 1] + n[LM.MIDDLE_MCP * 3 + 1] + n[LM.RING_MCP * 3 + 1] +
        n[LM.PINKY_MCP * 3 + 1]) / 5,
    );
    const palmR = Math.max(16, projection.len(h.L) * 0.55);

    if (v.palmSigil > 0.02) {
      this.drawPalmSigil(palmX, palmY, palmR * 0.62, v.palmSigil * alpha, slot);
    }
    if (v.ring > 0.015) {
      ctx.globalAlpha = alpha * clamp(v.ring * 1.4, 0, 1);
      ctx.strokeStyle = COLOR_CSS.gold;
      ctx.lineWidth = 1.8;
      // 断续的环，不是一条完美圆弧
      const segs = 5;
      for (let s = 0; s < segs; s++) {
        const span = (TAU / segs) * 0.78;
        const a0 = -Math.PI / 2 + (s / segs) * TAU;
        const filled = clamp(v.ring * segs - s, 0, 1);
        if (filled <= 0) continue;
        ctx.beginPath();
        ctx.arc(palmX, palmY, palmR, a0, a0 + span * filled);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawPalmSigil(x: number, y: number, r: number, alpha: number, slot: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha * 0.9;
    ctx.translate(x, y);
    ctx.strokeStyle = COLOR_CSS.gold;
    ctx.lineWidth = 1.2;
    ctx.lineCap = 'round';
    const rng = new Rng(9001 + slot * 31);
    const spokes = 6;
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * TAU + rng.jitter(0.2);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.28, Math.sin(a) * r * 0.28);
      ctx.lineTo(Math.cos(a) * r * rng.range(0.7, 1), Math.sin(a) * r * rng.range(0.7, 1));
      ctx.stroke();
    }
    for (let i = 0; i < 4; i++) {
      const a0 = rng.next() * TAU;
      ctx.beginPath();
      ctx.arc(0, 0, r * rng.range(0.45, 0.8), a0, a0 + rng.range(0.5, 1.4));
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSeal(gestures: GestureEngine, t: number): void {
    const ctx = this.ctx;
    const c = gestures.sealCenter;
    // sealCenter 在度量空间（x 已乘 aspect），画之前除回去
    const nx = c[0] / projection.videoAspect;
    const x = projection.x(nx);
    const y = projection.y(c[1]);
    const r = projection.len(0.06) * (0.6 + t * 0.8);

    ctx.save();
    ctx.translate(x, y);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.6);
    g.addColorStop(0, `rgba(201,169,97,${0.5 * t})`);
    g.addColorStop(0.5, `rgba(139,0,0,${0.22 * t})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.6, 0, TAU);
    ctx.fill();

    // 正在成型的印：笔画按进度逐条落下
    ctx.globalAlpha = t;
    ctx.strokeStyle = COLOR_CSS.gold;
    ctx.lineWidth = 1.6 + t * 1.4;
    ctx.lineCap = 'round';
    const rng = new Rng(5150);
    const strokes = 7;
    for (let i = 0; i < strokes; i++) {
      const appear = clamp(t * strokes - i, 0, 1);
      if (appear <= 0) continue;
      const a = (i / strokes) * TAU + rng.jitter(0.25);
      const r0 = r * rng.range(0.15, 0.4);
      const r1 = r * rng.range(0.75, 1.05) * appear;
      ctx.globalAlpha = t * appear;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.quadraticCurveTo(
        Math.cos(a + 0.4) * r1 * 0.7,
        Math.sin(a + 0.4) * r1 * 0.7,
        Math.cos(a) * r1,
        Math.sin(a) * r1,
      );
      ctx.stroke();
    }
    ctx.restore();
  }
}

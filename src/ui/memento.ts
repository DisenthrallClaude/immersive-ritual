/**
 * 觉醒纪念图。
 *
 * 觉醒完成的那一瞬静默截一帧，套上程序化生成的水墨撕裂边框、日期、
 * 以及一句随机签文。抓帧必须发生在 render() 之后的同一个任务里——
 * 渲染器没有开 preserveDrawingBuffer（开了会白白多一份显存拷贝），
 * 一旦让出事件循环，绘制缓冲就被清掉了。
 */

import { COLOR_CSS, COPY } from '../config';
import { Rng } from '../utils/math';
import { noise3 } from '../utils/noise';

export class Memento {
  private dataUrl: string | null = null;
  private omen = '';

  /** 随机取一句签文。觉醒瞬间定下来，之后不再变。 */
  pickOmen(): string {
    const rng = new Rng((Date.now() & 0xffff) ^ 0x5f3a);
    this.omen = rng.pick(COPY.omens);
    return this.omen;
  }

  get currentOmen(): string {
    return this.omen;
  }

  get ready(): boolean {
    return this.dataUrl !== null;
  }

  /** 抓帧并合成。必须紧跟在一次 render 之后调用。 */
  capture(source: HTMLCanvasElement, beastName: string): void {
    const maxW = 1400;
    const scale = Math.min(1, maxW / source.width);
    const w = Math.round(source.width * scale);
    const h = Math.round(source.height * scale);

    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(source, 0, 0, w, h);

    this.drawTornBorder(ctx, w, h);
    this.drawInscription(ctx, w, h, beastName);

    this.dataUrl = cv.toDataURL('image/png');
  }

  /** 水墨撕裂边框：内缘用噪声啃出不规则的白边与焦痕 */
  private drawTornBorder(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const pad = Math.round(Math.min(w, h) * 0.038);
    const rng = new Rng(2718);

    // 外框：把画面四周压暗，形成一圈被烧过的边
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(0,0,0,0.85)');
    g.addColorStop(0.16, 'rgba(0,0,0,0)');
    g.addColorStop(0.84, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.85)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // 撕口：四条独立的黑带，各自的内缘由噪声决定。
    // 分四条画而不是用 evenodd 挖洞，是因为四条带子可以各自控制
    // 撕裂的深浅——真实的撕纸从来不是四边一样深。
    ctx.fillStyle = 'rgba(0,0,0,0.94)';
    const step = 5;
    const band = (
      a: [number, number],
      b: [number, number],
      nrm: [number, number],
      depth: number,
      seed: number,
    ) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(3, Math.floor(len / step));
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      for (let i = n; i >= 0; i--) {
        const t = i / n;
        const d = (noise3.fbm(t * 7.5, seed, 3.3, 4) * 0.5 + 0.5) * depth;
        ctx.lineTo(a[0] + (b[0] - a[0]) * t + nrm[0] * d, a[1] + (b[1] - a[1]) * t + nrm[1] * d);
      }
      ctx.closePath();
      ctx.fill();
    };
    band([0, 0], [w, 0], [0, 1], pad * 1.25, 1.1);
    band([w, 0], [w, h], [-1, 0], pad * 0.95, 5.7);
    band([w, h], [0, h], [0, -1], pad * 1.4, 9.2);
    band([0, h], [0, 0], [1, 0], pad * 1.05, 13.4);

    // 边缘的腐蚀金细线，断续
    ctx.strokeStyle = COLOR_CSS.gold;
    ctx.lineWidth = 1;
    for (let i = 0; i < 42; i++) {
      const side = rng.int(4);
      const t0 = rng.next();
      const len = rng.range(0.02, 0.11);
      ctx.globalAlpha = rng.range(0.1, 0.5);
      ctx.beginPath();
      if (side === 0 || side === 2) {
        const y = side === 0 ? pad * rng.range(0.7, 1.3) : h - pad * rng.range(0.7, 1.3);
        ctx.moveTo(t0 * w, y);
        ctx.lineTo((t0 + len) * w, y + rng.jitter(2));
      } else {
        const x = side === 1 ? w - pad * rng.range(0.7, 1.3) : pad * rng.range(0.7, 1.3);
        ctx.moveTo(x, t0 * h);
        ctx.lineTo(x + rng.jitter(2), (t0 + len) * h);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** 落款：签文、神兽名、日期、篇名 */
  private drawInscription(ctx: CanvasRenderingContext2D, w: number, h: number, beastName: string): void {
    const base = Math.min(w, h);
    const now = new Date();
    const date = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日`;

    ctx.textBaseline = 'alphabetic';

    // 签文：居中偏下，楷体
    ctx.font = `${Math.round(base * 0.045)}px RitualKai, serif`;
    ctx.fillStyle = 'rgba(232,232,232,0.94)';
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = base * 0.05;
    ctx.fillText(this.omen, w / 2, h * 0.84);
    ctx.shadowBlur = 0;

    // 神兽名：签文之上，腐蚀金
    ctx.font = `${Math.round(base * 0.032)}px RitualKai, serif`;
    ctx.fillStyle = COLOR_CSS.gold;
    ctx.globalAlpha = 0.8;
    ctx.fillText(beastName, w / 2, h * 0.775);
    ctx.globalAlpha = 1;

    // 左下角：篇名
    ctx.textAlign = 'left';
    ctx.font = `${Math.round(base * 0.022)}px RitualKai, serif`;
    ctx.fillStyle = 'rgba(232,232,232,0.42)';
    ctx.fillText(COPY.title, w * 0.055, h * 0.945);
    ctx.font = `${Math.round(base * 0.013)}px RitualCinzel, serif`;
    ctx.fillStyle = 'rgba(201,169,97,0.5)';
    ctx.fillText(COPY.titleEn, w * 0.055, h * 0.968);

    // 右下角：日期
    ctx.textAlign = 'right';
    ctx.font = `${Math.round(base * 0.017)}px RitualSong, serif`;
    ctx.fillStyle = 'rgba(232,232,232,0.34)';
    ctx.fillText(date, w * 0.945, h * 0.955);

    // 一枚小印
    const seal = base * 0.045;
    const sx = w * 0.945 - seal;
    const sy = h * 0.86;
    ctx.strokeStyle = COLOR_CSS.blood;
    ctx.lineWidth = Math.max(1.5, base * 0.0035);
    const rng = new Rng(4096);
    ctx.globalAlpha = 0.85;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(sx + rng.range(0, seal * 0.2), sy + (i / 4) * seal + rng.jitter(2));
      ctx.lineTo(sx + seal * rng.range(0.7, 1), sy + (i / 4) * seal + rng.jitter(2));
      ctx.stroke();
    }
    ctx.strokeRect(sx - seal * 0.16, sy - seal * 0.22, seal * 1.34, seal * 1.4);
    ctx.globalAlpha = 1;
  }

  download(): void {
    if (!this.dataUrl) return;
    const a = document.createElement('a');
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    a.href = this.dataUrl;
    a.download = `REMAINS-${stamp}.png`;
    a.click();
  }
}

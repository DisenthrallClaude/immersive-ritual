/**
 * 全部贴图的程序化生成。项目里没有一张外部图片资源。
 *
 * 都用离屏 Canvas 2D 画，因为它的路径/合成能力比在 shader 里凑
 * SDF 便宜得多，而这些图只在启动时生成一次，不占运行时预算。
 */

import { Rng } from './math';
import { noise3 } from './noise';
import { COLOR_CSS } from '../config';

function make(w: number, h: number): { cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: false })!;
  return { cv, ctx };
}

// ─────────────────────────────────────────────────────────────
// 符文
//
// 刻意不用字体渲染真汉字：真字一旦被认出来，神秘感立刻塌掉，
// 而且笔画比例是给阅读优化的，放大后很"排版"。这里造的是
// 篆书的笔画语法——竖向拉长、等粗圆头、左右对称、闭合方框——
// 认不出但像。
// ─────────────────────────────────────────────────────────────

type Pt = [number, number];

/** 在 5×7 的虚拟格子里生成一枚符文的笔画集合 */
function runeStrokes(rng: Rng): Pt[][] {
  const GW = 4;
  const GH = 6;
  const strokes: Pt[][] = [];
  const mirror = rng.next() < 0.55;

  // 主干：一条贯穿的竖笔，或者一个闭合方框
  const kind = rng.next();
  if (kind < 0.38) {
    const x = mirror ? GW / 2 : rng.int(GW - 1) + 0.5;
    strokes.push([
      [x, 0],
      [x, GH],
    ]);
  } else if (kind < 0.72) {
    const x0 = 0.5 + rng.int(2) * 0.5;
    const x1 = GW - x0;
    const y0 = 0.6 + rng.int(2) * 0.4;
    const y1 = GH - (0.6 + rng.int(2) * 0.4);
    strokes.push([
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ]);
  } else {
    // "宀" 形顶盖 + 下垂
    strokes.push([
      [0.4, 1.1],
      [GW - 0.4, 1.1],
    ]);
    strokes.push([
      [GW / 2, 1.1],
      [GW / 2, GH - 0.4],
    ]);
  }

  // 横向笔画：篆书里横画多、间距均匀
  const bars = 2 + rng.int(4);
  for (let i = 0; i < bars; i++) {
    const y = 0.8 + ((GH - 1.6) * (i + rng.range(0.15, 0.85))) / bars;
    const half = rng.range(0.9, GW / 2);
    const cx = mirror ? GW / 2 : rng.range(half, GW - half);
    strokes.push([
      [cx - half, y],
      [cx + half, y],
    ]);
  }

  // 竖钩：末端向内收一小段，是篆书辨识度最高的细节
  const hooks = rng.int(3);
  for (let i = 0; i < hooks; i++) {
    const x = rng.range(0.5, GW - 0.5);
    const yTop = rng.range(1.2, GH - 2.2);
    const yBot = yTop + rng.range(1.2, 2.6);
    const dir = rng.next() < 0.5 ? -1 : 1;
    strokes.push([
      [x, yTop],
      [x, yBot],
      [x + dir * rng.range(0.35, 0.7), yBot - rng.range(0.15, 0.4)],
    ]);
    if (mirror) {
      strokes.push([
        [GW - x, yTop],
        [GW - x, yBot],
        [GW - x - dir * rng.range(0.35, 0.7), yBot - rng.range(0.15, 0.4)],
      ]);
    }
  }

  // 偶发的短点，打破过度规整
  const dots = rng.int(3);
  for (let i = 0; i < dots; i++) {
    const x = rng.range(0.4, GW - 0.4);
    const y = rng.range(0.4, GH - 0.4);
    strokes.push([
      [x, y],
      [x + rng.jitter(0.25), y + rng.range(0.25, 0.5)],
    ]);
  }

  return strokes.map((s) => s.map(([x, y]) => [x / GW, y / GH] as Pt));
}

function drawRune(ctx: CanvasRenderingContext2D, x0: number, y0: number, size: number, rng: Rng): void {
  const pad = size * 0.17;
  const inner = size - pad * 2;
  const strokes = runeStrokes(rng);
  ctx.save();
  ctx.translate(x0 + pad, y0 + pad);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#ffffff';
  for (const s of strokes) {
    // 每一笔的粗细略有差异，避免整枚符文像是钢笔画的
    ctx.lineWidth = inner * rng.range(0.045, 0.075);
    ctx.beginPath();
    for (let i = 0; i < s.length; i++) {
      const [nx, ny] = s[i];
      // 沿笔画注入极小的位移，模拟刀刻的手抖
      const jx = nx * inner + rng.jitter(inner * 0.012);
      const jy = ny * inner + rng.jitter(inner * 0.012);
      if (i === 0) ctx.moveTo(jx, jy);
      else {
        const [px, py] = s[i - 1];
        const mx = ((px + nx) / 2) * inner + rng.jitter(inner * 0.03);
        const my = ((py + ny) / 2) * inner + rng.jitter(inner * 0.03);
        ctx.quadraticCurveTo(mx, my, jx, jy);
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** 符文图集：grid×grid 枚，白色描边、透明底，作为 alpha 用 */
export function runeAtlas(grid: number, cell: number, seed = 77): HTMLCanvasElement {
  const { cv, ctx } = make(grid * cell, grid * cell);
  const rng = new Rng(seed);
  for (let i = 0; i < grid * grid; i++) {
    drawRune(ctx, (i % grid) * cell, Math.floor(i / grid) * cell, cell, rng);
  }
  return cv;
}

// ─────────────────────────────────────────────────────────────
// 纸 / 符咒
// ─────────────────────────────────────────────────────────────

/** 纸纤维底纹：低频斑驳 + 高频纤维丝 */
export function paperFiber(size = 256, seed = 3): HTMLCanvasElement {
  const { cv, ctx } = make(size, size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const rng = new Rng(seed);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = noise3.fbm(x * 0.022, y * 0.022, seed, 4);
      const fiber = noise3.noise(x * 0.9, y * 0.06, seed * 2) * 0.5;
      const v = 168 + n * 52 + fiber * 22 + rng.jitter(9);
      const i = (y * size + x) * 4;
      d[i] = v;
      d[i + 1] = v * 0.965;
      d[i + 2] = v * 0.9;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

/** 符咒卷轴：暗色纸 + 一列朱砂符文 + 边缘焦痕 */
export function talismanTexture(w = 128, h = 384, seed = 11): HTMLCanvasElement {
  const { cv, ctx } = make(w, h);
  const rng = new Rng(seed);

  ctx.drawImage(paperFiber(128, seed), 0, 0, w, h);
  // 压暗到骨灰白偏冷，纸不能亮过符文
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgba(46,44,41,0.86)';
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';

  // 朱砂符文竖列。
  // 关键：染红必须在一张只有符文的独立画布上完成再贴回来。
  // 早先是直接对整张图 source-atop 涂红，结果连纸一起染了，
  // 五张符咒在场里就成了五面红旗，抢掉了阵法的注意力。
  const cell = w * 0.78;
  const atlas = runeAtlas(2, 96, seed * 13);
  const count = Math.max(2, Math.floor(h / (cell * 1.15)));
  const ink = make(w, h);
  ink.ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < count; i++) {
    const sx = (rng.int(2) * 96) | 0;
    const sy = (rng.int(2) * 96) | 0;
    const dy = h * 0.06 + i * ((h * 0.88) / count);
    ink.ctx.globalAlpha = rng.range(0.5, 0.85);
    ink.ctx.drawImage(atlas, sx, sy, 96, 96, (w - cell) / 2, dy, cell, cell);
  }
  ink.ctx.globalAlpha = 1;
  ink.ctx.globalCompositeOperation = 'source-in';
  ink.ctx.fillStyle = '#8B0000';
  ink.ctx.fillRect(0, 0, w, h);
  ctx.drawImage(ink.cv, 0, 0);

  // 边缘焦痕：四边随机啃掉一些
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 160; i++) {
    const edge = rng.int(4);
    const t = rng.next();
    const x = edge === 0 ? t * w : edge === 1 ? w - rng.range(0, 5) : t * w;
    const y = edge === 2 ? t * h : edge === 3 ? h - rng.range(0, 5) : t * h;
    const px = edge === 0 ? rng.range(0, 5) : x;
    const py = edge === 1 ? y : edge === 2 ? rng.range(0, 5) : y;
    ctx.beginPath();
    ctx.arc(edge < 2 ? px : x, edge < 2 ? y : py, rng.range(1, 5.5), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  return cv;
}

// ─────────────────────────────────────────────────────────────
// 粒子精灵
// ─────────────────────────────────────────────────────────────

/** 灰烬/碎屑：中心亮、边缘散，非正圆，带一点纤维毛边 */
export function ashSprite(size = 64, seed = 5): HTMLCanvasElement {
  const { cv, ctx } = make(size, size);
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  // 撕出几缕毛边，让它不是一个完美的高斯点
  const rng = new Rng(seed);
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = size * 0.02;
  for (let i = 0; i < 5; i++) {
    const a = rng.next() * Math.PI * 2;
    const r = rng.range(size * 0.12, size * 0.4);
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
    ctx.stroke();
  }
  return cv;
}

// ─────────────────────────────────────────────────────────────
// CSS 用遮罩与纹理（返回 data URL）
// ─────────────────────────────────────────────────────────────

/**
 * 文字做旧遮罩。白=保留、透明=缺口。
 * 直接盖在标题上，让笔画边缘出现磨损与断口。
 */
export function crackMaskUrl(size = 512, seed = 21): string {
  const { cv, ctx } = make(size, size);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  const rng = new Rng(seed);
  ctx.globalCompositeOperation = 'destination-out';

  // 细裂纹：随机游走的折线
  for (let i = 0; i < 26; i++) {
    let x = rng.next() * size;
    let y = rng.next() * size;
    let a = rng.next() * Math.PI * 2;
    ctx.lineWidth = rng.range(0.6, 2.1);
    ctx.strokeStyle = `rgba(0,0,0,${rng.range(0.5, 1)})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const steps = 10 + rng.int(26);
    for (let s = 0; s < steps; s++) {
      a += rng.jitter(0.75);
      x += Math.cos(a) * rng.range(4, 15);
      y += Math.sin(a) * rng.range(4, 15);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // 斑驳缺口
  for (let i = 0; i < 460; i++) {
    ctx.beginPath();
    ctx.globalAlpha = rng.range(0.12, 0.85);
    ctx.arc(rng.next() * size, rng.next() * size, rng.range(0.4, 3.4), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  return cv.toDataURL('image/png');
}

/** 水墨晕染：径向渐变被噪声啃过，用作面板底与背景呼吸层 */
export function inkWashUrl(size = 512, seed = 9, tint = '232,232,232'): string {
  const { cv, ctx } = make(size, size);
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, size * 0.05, c, c, c);
  g.addColorStop(0, `rgba(${tint},0.5)`);
  g.addColorStop(0.45, `rgba(${tint},0.16)`);
  g.addColorStop(0.8, `rgba(${tint},0.03)`);
  g.addColorStop(1, `rgba(${tint},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // 用噪声啃掉一部分，制造墨在纸上洇开的不均匀
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = noise3.fbm(x * 0.012, y * 0.012, seed, 5) * 0.5 + 0.5;
      const i = (y * size + x) * 4;
      d[i + 3] *= 0.35 + n * 1.1;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}

/** 极细的胶片颗粒，铺在最上层给整页去数字感 */
export function grainUrl(size = 128, seed = 17): string {
  const { cv, ctx } = make(size, size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const rng = new Rng(seed);
  for (let i = 0; i < size * size; i++) {
    const v = rng.next() * 255;
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
    d[i * 4 + 3] = 26;
  }
  ctx.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}

/** 掌印符号：开场"抬起你的手"的提示图形，用路径画一只五指张开的手 */
export function palmSigilUrl(size = 320, seed = 41): string {
  const { cv, ctx } = make(size, size);
  const rng = new Rng(seed);
  const c = size / 2;
  ctx.translate(c, c);
  ctx.strokeStyle = COLOR_CSS.gold;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 外圈：断裂的仪式环
  ctx.lineWidth = size * 0.007;
  for (let i = 0; i < 9; i++) {
    const a0 = (i / 9) * Math.PI * 2 + rng.jitter(0.05);
    const a1 = a0 + (Math.PI * 2) / 9 - rng.range(0.12, 0.34);
    ctx.globalAlpha = rng.range(0.45, 0.95);
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.44, a0, a1);
    ctx.stroke();
  }

  // 掌：一个略歪的掌根梯形 + 五根指骨
  ctx.globalAlpha = 0.92;
  ctx.lineWidth = size * 0.014;
  const palmW = size * 0.2;
  const palmY = size * 0.16;
  ctx.beginPath();
  ctx.moveTo(-palmW * 0.86, palmY);
  ctx.quadraticCurveTo(0, palmY + size * 0.05, palmW * 0.86, palmY);
  ctx.lineTo(palmW * 0.72, -size * 0.03);
  ctx.quadraticCurveTo(0, -size * 0.07, -palmW * 0.78, -size * 0.02);
  ctx.closePath();
  ctx.stroke();

  const fingers: Array<[number, number, number]> = [
    [-1.02, -0.02, 0.13], // 拇指：短且外展
    [-0.5, -0.05, 0.29],
    [-0.02, -0.06, 0.33],
    [0.46, -0.05, 0.3],
    [0.9, -0.02, 0.22],
  ];
  fingers.forEach(([fx, fy, len], i) => {
    const bx = fx * palmW;
    const by = fy * size;
    const spread = (i - 2) * 0.16;
    const tipX = bx + Math.sin(spread) * size * len * 0.9;
    const tipY = by - Math.cos(spread) * size * len;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + Math.sin(spread) * size * len * 0.35, by - size * len * 0.55, tipX, tipY);
    ctx.stroke();
    // 指尖点
    ctx.beginPath();
    ctx.arc(tipX, tipY, size * 0.012, 0, Math.PI * 2);
    ctx.fillStyle = COLOR_CSS.gold;
    ctx.fill();
  });

  return cv.toDataURL('image/png');
}

/** 单枚小符印，用于折叠按钮与静音开关 */
export function markSigilUrl(size = 96, seed = 63, color = COLOR_CSS.gold): string {
  const { cv, ctx } = make(size, size);
  const rng = new Rng(seed);
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineWidth = size * 0.055;
  ctx.translate(size / 2, size / 2);
  const n = 3 + rng.int(3);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.jitter(0.3);
    const r0 = size * rng.range(0.08, 0.16);
    const r1 = size * rng.range(0.26, 0.36);
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.stroke();
  }
  ctx.lineWidth = size * 0.04;
  for (let i = 0; i < 5; i++) {
    const a0 = rng.next() * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.4, a0, a0 + rng.range(0.4, 1.2));
    ctx.stroke();
  }
  return cv.toDataURL('image/png');
}

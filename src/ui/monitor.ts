/**
 * 右上角监控窗：摄像头原始画面 + 叠加的关键点。
 *
 * 它的存在有两个理由，都不是装饰：一是让用户确认"系统确实看到我的手了"，
 * 出问题时能自己调整位置；二是把"这就是全部被处理的画面"摆在明面上——
 * 隐私承诺写在文字里是空的，把画面本身放出来才是可验证的。
 */

import { COPY } from '../config';
import { BONES, TIPS, type Hand } from '../vision/handTracker';

export class Monitor {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private w = 160;
  private h = 120;

  constructor(frame: HTMLElement) {
    this.canvas = document.createElement('canvas');
    const dpr = Math.min(window.devicePixelRatio, 2);
    this.canvas.width = this.w * dpr;
    this.canvas.height = this.h * dpr;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
    frame.appendChild(this.canvas);
  }

  /**
   * @param video  摄像头元素；未就绪时画一片静噪
   * @param hands  追踪结果（已镜像的归一化坐标）
   */
  draw(video: HTMLVideoElement | null, hands: readonly [Hand, Hand]): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.w, this.h);

    if (video && video.readyState >= 2 && video.videoWidth > 0) {
      // 画面在这里做水平翻转只是为了给人看着自然；
      // 判定用的坐标早在数据层就镜像过了，两者互不影响。
      ctx.save();
      ctx.translate(this.w, 0);
      ctx.scale(-1, 1);
      const va = video.videoWidth / video.videoHeight;
      const ma = this.w / this.h;
      let dw = this.w;
      let dh = this.h;
      if (va > ma) dw = this.h * va;
      else dh = this.w / va;
      ctx.globalAlpha = 0.62;
      ctx.drawImage(video, (this.w - dw) / 2, (this.h - dh) / 2, dw, dh);
      ctx.restore();
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = '#070707';
      ctx.fillRect(0, 0, this.w, this.h);
    }

    // 关键点叠加。画面已经翻转回"自拍视角"，所以这里直接用镜像后的 x。
    for (const hand of hands) {
      if (!hand.active) continue;
      const px = (i: number) => hand.n[i * 3] * this.w;
      const py = (i: number) => hand.n[i * 3 + 1] * this.h;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (const [a, b] of BONES) {
        ctx.moveTo(px(a), py(a));
        ctx.lineTo(px(b), py(b));
      }
      ctx.stroke();
      ctx.fillStyle = '#C9A961';
      for (const t of TIPS) {
        ctx.beginPath();
        ctx.arc(px(t), py(t), 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  static statusText(handCount: number): string {
    if (handCount >= 2) return COPY.track.two;
    if (handCount === 1) return COPY.track.one;
    return COPY.track.lost;
  }
}

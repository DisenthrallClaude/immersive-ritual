/**
 * 开场序列。
 *
 * 关键的一条：摄像头权限不在页面加载时申请。冷启动就弹系统弹窗，
 * 用户还没明白这是什么就要先做一个安全决定，绝大多数人会点拒绝。
 * 先把话说完、把掌印亮出来、把"影像不离开你的设备"写在那儿，
 * 再请求权限——同意率和体验完全是两回事。
 */

import { INTRO } from '../config';
import type { OverlayRefs } from './overlay';

export class Intro {
  private timers: number[] = [];
  private done = false;

  constructor(private ui: OverlayRefs) {}

  /** 逐字渗出 → 副标题 → 掌印。resolve 时表示"可以请求摄像头了"。 */
  run(): Promise<void> {
    return new Promise((resolve) => {
      let t = 260;
      this.ui.introLines.forEach((line, li) => {
        const chars = Array.from(line.children) as HTMLElement[];
        chars.forEach((ch) => {
          this.after(t, () => ch.classList.add('seep'));
          t += INTRO.charStaggerMs;
        });
        if (li < this.ui.introLines.length - 1) t += INTRO.lineGapMs;
      });

      // 副标题在最后一个字落定之后才开始浮现
      const subAt = t + 380;
      this.after(subAt, () => this.ui.introSub.classList.add('on'));
      this.after(subAt + 500, () => this.ui.introPrivacy.classList.add('on'));

      const palmAt = subAt + INTRO.subtitleMs * 0.55;
      this.after(palmAt, () => this.ui.introPalm.classList.add('on'));
      this.after(palmAt + INTRO.palmHoldMs, () => {
        this.done = true;
        resolve();
      });
    });
  }

  /** 开场结束后整层淡出，把画面交还给阵法 */
  dismiss(): void {
    this.ui.intro.classList.add('gone');
    this.after(1000, () => {
      this.ui.intro.style.display = 'none';
    });
  }

  /** 权限阶段仍停留在开场层：掌印继续呼吸，提示语换成等待文案 */
  setWaiting(text: string): void {
    this.ui.introPrivacy.textContent = text;
    this.ui.introPrivacy.classList.add('on');
  }

  get finished(): boolean {
    return this.done;
  }

  /** 用户已经看过一次就不必再看：跳到最后一帧 */
  skip(): void {
    this.clear();
    for (const line of this.ui.introLines) {
      for (const ch of Array.from(line.children)) ch.classList.add('seep');
    }
    this.ui.introSub.classList.add('on');
    this.ui.introPalm.classList.add('on');
    this.ui.introPrivacy.classList.add('on');
    this.done = true;
  }

  private after(ms: number, fn: () => void): void {
    this.timers.push(window.setTimeout(fn, ms));
  }

  private clear(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.length = 0;
  }

  dispose(): void {
    this.clear();
  }
}

/**
 * 手势判定。
 *
 * 两条铁律：
 * - 所有距离阈值都是掌骨长度 L 的倍数。手往后退一半，像素全变、L 也变，
 *   比值不变，判定才不会被距离击穿。
 * - 所有开关都是"双阈值 + 保持帧数"。单阈值在临界点会以帧为单位来回跳，
 *   表现出来就是符文疯狂闪烁，用户以为是 bug。
 */

import { GESTURE } from '../config';
import { coefficientOfVariation, wrapAngle, clamp } from '../utils/math';
import { LM, TIPS, angleDeg, dist3, distTo, type Hand } from './handTracker';

export type GestureId = 'OPEN' | 'FIST' | 'POINT' | 'PINCH' | 'CIRCLE' | 'SEAL';

/**
 * 迟滞开关。进入需要连续 holdFrames 帧成立；退出用更短的释放帧数，
 * 让"松手"感觉是即时的，同时又扛得住一两帧的检测丢失。
 */
class Latch {
  active = false;
  private on = 0;
  private off = 0;
  private static readonly RELEASE_FRAMES = 3;

  /** cond 必须由调用方按当前状态挑对应阈值算好 */
  update(cond: boolean, holdFrames: number): boolean {
    if (cond) {
      this.off = 0;
      if (!this.active) {
        this.on++;
        if (this.on >= holdFrames) {
          this.active = true;
          this.on = holdFrames;
        }
      }
    } else {
      this.on = Math.max(0, this.on - 1);
      if (this.active) {
        this.off++;
        if (this.off >= Latch.RELEASE_FRAMES) {
          this.active = false;
          this.off = 0;
        }
      }
    }
    return this.active;
  }

  /** 判定确认进度 0..1，给"正在识别"的进度环用 */
  progress(holdFrames: number): number {
    return this.active ? 1 : clamp(this.on / holdFrames, 0, 1);
  }

  reset(): void {
    this.active = false;
    this.on = 0;
    this.off = 0;
  }
}

export class HandGestures {
  open = new Latch();
  fist = new Latch();
  point = new Latch();
  pinch = new Latch();
  /** 捏合点（度量空间），锁符文时用 */
  readonly pinchPoint = new Float32Array(3);

  reset(): void {
    this.open.reset();
    this.fist.reset();
    this.point.reset();
    this.pinch.reset();
  }

  update(h: Hand): void {
    if (!h.active) {
      this.reset();
      return;
    }
    const m = h.m;
    const L = h.L;

    // ── OPEN：五指伸展 + 指间有张角 ──────────────────────────
    // 阈值是逐指的：腕→小指尖天生只有腕→中指尖的四分之三长。
    const oc = GESTURE.open;
    let allExtended = true;
    for (let f = 0; f < 5; f++) {
      const d = dist3(m, LM.WRIST, TIPS[f]) / L;
      const th = this.open.active ? oc.tipExit[f] : oc.tipEnter[f];
      if (d < th) {
        allExtended = false;
        break;
      }
    }
    const spread = this.fingerSpread(h);
    const spreadTh = this.open.active ? oc.spreadExit : oc.spreadEnter;
    this.open.update(allExtended && spread > spreadTh, oc.holdFrames);

    // ── FIST：四指尖贴掌心 + 拇指内扣 ───────────────────────
    const fc = GESTURE.fist;
    const fistTh = this.fist.active ? fc.tipExit : fc.tipEnter;
    let allCurled = true;
    for (let f = 1; f < 5; f++) {
      if (distTo(m, TIPS[f], h.palm) / L > fistTh) {
        allCurled = false;
        break;
      }
    }
    const thumbTh = this.fist.active ? fc.thumbExit : fc.thumbEnter;
    const thumbTucked = dist3(m, LM.THUMB_TIP, LM.RING_MCP) / L < thumbTh;
    this.fist.update(allCurled && thumbTucked, fc.holdFrames);

    // ── POINT：食指直、其余蜷 ───────────────────────────────
    const pc = GESTURE.point;
    const straightTh = this.point.active ? pc.straightExitDeg : pc.straightDeg;
    const indexStraight = angleDeg(m, LM.INDEX_TIP, LM.INDEX_PIP, LM.INDEX_MCP) > straightTh;
    const curlTh = this.point.active ? pc.curledExit : pc.curled;
    let othersCurled = true;
    for (const t of [LM.MIDDLE_TIP, LM.RING_TIP, LM.PINKY_TIP]) {
      if (distTo(m, t, h.palm) / L > curlTh) {
        othersCurled = false;
        break;
      }
    }
    this.point.update(indexStraight && othersCurled, pc.holdFrames);

    // ── PINCH：拇指食指相触，但中/无名/小指不能同时蜷起 ─────
    // 少了后半个条件，握拳会被误判成捏合，因为握拳时拇指本来就贴着食指。
    const nc = GESTURE.pinch;
    const pinchTh = this.pinch.active ? nc.exit : nc.enter;
    const pinchDist = dist3(m, LM.THUMB_TIP, LM.INDEX_TIP) / L;
    let othersOpen = true;
    for (const t of [LM.MIDDLE_TIP, LM.RING_TIP, LM.PINKY_TIP]) {
      if (distTo(m, t, h.palm) / L < nc.othersOpen) {
        othersOpen = false;
        break;
      }
    }
    this.pinch.update(pinchDist < pinchTh && othersOpen, nc.holdFrames);

    this.pinchPoint[0] = (m[LM.THUMB_TIP * 3] + m[LM.INDEX_TIP * 3]) * 0.5;
    this.pinchPoint[1] = (m[LM.THUMB_TIP * 3 + 1] + m[LM.INDEX_TIP * 3 + 1]) * 0.5;
    this.pinchPoint[2] = (m[LM.THUMB_TIP * 3 + 2] + m[LM.INDEX_TIP * 3 + 2]) * 0.5;
  }

  /** 相邻手指（指根→指尖）方向之间的平均夹角，弧度 */
  private fingerSpread(h: Hand): number {
    const m = h.m;
    const dirs: number[] = [];
    for (let f = 1; f < 5; f++) {
      const base = [LM.INDEX_MCP, LM.MIDDLE_MCP, LM.RING_MCP, LM.PINKY_MCP][f - 1];
      const tip = TIPS[f];
      dirs.push(Math.atan2(m[tip * 3 + 1] - m[base * 3 + 1], m[tip * 3] - m[base * 3]));
    }
    let sum = 0;
    for (let i = 1; i < dirs.length; i++) sum += Math.abs(wrapAngle(dirs[i] - dirs[i - 1]));
    return sum / (dirs.length - 1);
  }
}

/**
 * 画圆：把食指尖在度量空间的轨迹存成环形缓冲，
 * 判据是"绕自身质心累计转角"，而不是拟合圆——后者对起手/收手的
 * 那几帧噪声极其敏感，用户明明画完了却判不过。
 */
class CircleTracker {
  private xs: Float32Array;
  private ys: Float32Array;
  private count = 0;
  private head = 0;
  progress = 0;
  /** 完成的那一帧为 true，只亮一帧 */
  completed = false;
  private consumed = false;

  constructor(private capacity: number) {
    this.xs = new Float32Array(capacity);
    this.ys = new Float32Array(capacity);
  }

  clear(): void {
    this.count = 0;
    this.head = 0;
    this.progress = 0;
    this.completed = false;
    this.consumed = false;
  }

  push(x: number, y: number): void {
    this.xs[this.head] = x;
    this.ys[this.head] = y;
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) this.count++;
  }

  /** 需要 L 来把半径下限换算成绝对长度 */
  evaluate(L: number): void {
    this.completed = false;
    const c = GESTURE.circle;
    if (this.count < c.minSamples) {
      this.progress = 0;
      return;
    }

    // 质心
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < this.count; i++) {
      const idx = (this.head - this.count + i + this.capacity) % this.capacity;
      cx += this.xs[idx];
      cy += this.ys[idx];
    }
    cx /= this.count;
    cy /= this.count;

    const radii: number[] = [];
    let total = 0;
    let pos = 0;
    let neg = 0;
    let prevAngle = 0;
    for (let i = 0; i < this.count; i++) {
      const idx = (this.head - this.count + i + this.capacity) % this.capacity;
      const dx = this.xs[idx] - cx;
      const dy = this.ys[idx] - cy;
      radii.push(Math.hypot(dx, dy));
      const a = Math.atan2(dy, dx);
      if (i > 0) {
        const d = wrapAngle(a - prevAngle);
        total += d;
        if (d > 0.004) pos++;
        else if (d < -0.004) neg++;
      }
      prevAngle = a;
    }

    let meanR = 0;
    for (const r of radii) meanR += r / radii.length;
    if (meanR < c.minRadius * L) {
      this.progress = 0;
      return;
    }
    if (coefficientOfVariation(radii) > c.radiusCv) {
      // 形状不圆，进度按 0.5 折算：用户看得到"在画但不够圆"
      this.progress = Math.min(0.5, (Math.abs(total) * 180) / Math.PI / c.totalDeg);
      return;
    }
    const turns = pos + neg;
    if (turns > 0 && Math.max(pos, neg) / turns < c.directionRatio) {
      this.progress = Math.min(0.5, (Math.abs(total) * 180) / Math.PI / c.totalDeg);
      return;
    }

    const deg = (Math.abs(total) * 180) / Math.PI;
    this.progress = clamp(deg / c.totalDeg, 0, 1);
    if (deg >= c.totalDeg && !this.consumed) {
      this.completed = true;
      this.consumed = true;
    }
  }
}

export class GestureEngine {
  readonly perHand: [HandGestures, HandGestures] = [new HandGestures(), new HandGestures()];
  private circleTracker = new CircleTracker(GESTURE.circle.windowFrames);
  private sealLatch = new Latch();

  seal = false;
  sealProgress = 0;
  circleProgress = 0;
  circleCompleted = false;
  /** 双掌之间的中点，结印时印记在这里成型 */
  readonly sealCenter = new Float32Array(3);

  /** 每个追踪帧调用一次（30Hz），不要绑到渲染帧上 */
  update(hands: readonly [Hand, Hand]): void {
    for (let i = 0; i < 2; i++) this.perHand[i].update(hands[i]);

    // ── SEAL：双掌靠近且掌心相对 ────────────────────────────
    const sc = GESTURE.seal;
    const [a, b] = hands;
    let sealCond = false;
    if (a.active && b.active) {
      const L = (a.L + b.L) * 0.5;
      const d = Math.hypot(
        a.palm[0] - b.palm[0],
        a.palm[1] - b.palm[1],
        a.palm[2] - b.palm[2],
      ) / L;
      const dTh = this.sealLatch.active ? sc.exit : sc.enter;
      const dot = a.normal[0] * b.normal[0] + a.normal[1] * b.normal[1] + a.normal[2] * b.normal[2];
      const angle = (Math.acos(clamp(dot, -1, 1)) * 180) / Math.PI;
      const aTh = this.sealLatch.active ? sc.normalExitDeg : sc.normalDeg;
      sealCond = d < dTh && angle > aTh;
      for (let k = 0; k < 3; k++) this.sealCenter[k] = (a.palm[k] + b.palm[k]) * 0.5;
    }
    this.seal = this.sealLatch.update(sealCond, sc.holdFrames);
    this.sealProgress = this.sealLatch.progress(sc.holdFrames);

    // ── CIRCLE：只在有手指向时采样 ─────────────────────────
    const pointing = this.pointingHand(hands);
    if (pointing) {
      this.circleTracker.push(pointing.m[LM.INDEX_TIP * 3], pointing.m[LM.INDEX_TIP * 3 + 1]);
      this.circleTracker.evaluate(pointing.L);
    } else {
      this.circleTracker.clear();
    }
    this.circleProgress = this.circleTracker.progress;
    this.circleCompleted = this.circleTracker.completed;
  }

  /** 当前处于 POINT 的那只手，没有则 null */
  pointingHand(hands: readonly [Hand, Hand]): Hand | null {
    for (let i = 0; i < 2; i++) if (hands[i].active && this.perHand[i].point.active) return hands[i];
    return null;
  }

  /** 任意一只手上该手势是否成立 */
  any(id: 'OPEN' | 'FIST' | 'POINT' | 'PINCH'): boolean {
    const key = id.toLowerCase() as 'open' | 'fist' | 'point' | 'pinch';
    return this.perHand[0][key].active || this.perHand[1][key].active;
  }

  /** 手势的确认进度，取两只手里更高的那个 */
  progressOf(id: GestureId): number {
    switch (id) {
      case 'CIRCLE':
        return this.circleProgress;
      case 'SEAL':
        return this.sealProgress;
      default: {
        const key = id.toLowerCase() as 'open' | 'fist' | 'point' | 'pinch';
        const frames =
          id === 'OPEN' ? GESTURE.open.holdFrames
            : id === 'FIST' ? GESTURE.fist.holdFrames
              : id === 'POINT' ? GESTURE.point.holdFrames
                : GESTURE.pinch.holdFrames;
        return Math.max(this.perHand[0][key].progress(frames), this.perHand[1][key].progress(frames));
      }
    }
  }

  resetCircle(): void {
    this.circleTracker.clear();
  }
}

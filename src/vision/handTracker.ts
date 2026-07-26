/**
 * 手部追踪层：MediaPipe → 镜像 → 宽高比修正 → One Euro → 稳定手位。
 *
 * 三个容易翻车的地方在这里一次性解决掉：
 *
 * 1. 镜像必须发生在数据层（x → 1-x），不能靠 CSS scaleX(-1)。
 *    一旦用 CSS 翻转画布，2D 骨架和 3D 场景就活在两个手性相反的
 *    坐标系里，之后任何"手指向哪里"的计算都会静默地反着来。
 *
 * 2. MediaPipe 的归一化坐标是各轴独立归一的：x 除以画面宽、y 除以画面高。
 *    在 16:9 画面上直接拿它算距离，等于把 x 方向压扁了 1.78 倍，
 *    所有以长度为判据的手势都会带上系统性偏差。所以另存一套
 *    度量坐标 m = (x·aspect, y, z·aspect)。
 *
 * 3. 手位标识不用 MediaPipe 的 handedness——那个标签在双手交叠时会跳。
 *    改成按上一帧腕点做最近邻配位，滤波器状态才不会串到另一只手上。
 */

import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision';
import { VISION } from '../config';
import { HandFilter } from './oneEuro';

export const LM = {
  WRIST: 0,
  THUMB_CMC: 1, THUMB_MCP: 2, THUMB_IP: 3, THUMB_TIP: 4,
  INDEX_MCP: 5, INDEX_PIP: 6, INDEX_DIP: 7, INDEX_TIP: 8,
  MIDDLE_MCP: 9, MIDDLE_PIP: 10, MIDDLE_DIP: 11, MIDDLE_TIP: 12,
  RING_MCP: 13, RING_PIP: 14, RING_DIP: 15, RING_TIP: 16,
  PINKY_MCP: 17, PINKY_PIP: 18, PINKY_DIP: 19, PINKY_TIP: 20,
} as const;

export const TIPS = [LM.THUMB_TIP, LM.INDEX_TIP, LM.MIDDLE_TIP, LM.RING_TIP, LM.PINKY_TIP] as const;
export const MCPS = [LM.THUMB_CMC, LM.INDEX_MCP, LM.MIDDLE_MCP, LM.RING_MCP, LM.PINKY_MCP] as const;

/** 骨架连线。指尖到指尖不连，掌根横梁单独连，才有"骨"的感觉而不是网格 */
export const BONES: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [9, 10], [10, 11], [11, 12],
  [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17],
];

export class Hand {
  active = false;
  /** 镜像后的归一化坐标，21×3，布局 [x0,y0,z0, x1,...] */
  readonly n = new Float32Array(63);
  /** 度量坐标：x 已乘 aspect，可以直接拿来算距离和角度 */
  readonly m = new Float32Array(63);
  /** 掌骨长度 dist(0, 9)，所有阈值的基准 */
  L = 0.1;
  confidence = 0;
  /** 掌心（0/5/9/13/17 质心），度量空间 */
  readonly palm = new Float32Array(3);
  /** 掌心法线，单位向量 */
  readonly normal = new Float32Array(3);
  lastSeenMs = -1e9;
  private filter: HandFilter;

  constructor() {
    const o = VISION.oneEuro;
    this.filter = new HandFilter(o.minCutoff, o.beta, o.dCutoff);
  }

  reset(): void {
    this.active = false;
    this.confidence = 0;
    this.filter.reset();
  }

  /** 写入一帧原始 landmark（未镜像），完成镜像+滤波+派生量 */
  ingest(raw: ReadonlyArray<{ x: number; y: number; z: number }>, aspect: number, dt: number, nowMs: number): void {
    const n = this.n;
    for (let i = 0; i < 21; i++) {
      n[i * 3] = 1 - raw[i].x; // 镜像在这里、且只在这里发生
      n[i * 3 + 1] = raw[i].y;
      n[i * 3 + 2] = raw[i].z;
    }
    this.filter.apply(n, dt);

    const m = this.m;
    for (let i = 0; i < 21; i++) {
      m[i * 3] = n[i * 3] * aspect;
      m[i * 3 + 1] = n[i * 3 + 1];
      m[i * 3 + 2] = n[i * 3 + 2] * aspect;
    }

    this.L = Math.max(1e-4, dist3(m, LM.WRIST, LM.MIDDLE_MCP));

    // 掌心
    const anchors = [LM.WRIST, LM.INDEX_MCP, LM.MIDDLE_MCP, LM.RING_MCP, LM.PINKY_MCP];
    this.palm[0] = this.palm[1] = this.palm[2] = 0;
    for (const a of anchors) {
      this.palm[0] += m[a * 3] / anchors.length;
      this.palm[1] += m[a * 3 + 1] / anchors.length;
      this.palm[2] += m[a * 3 + 2] / anchors.length;
    }

    // 掌心法线：(食指根→小指根) × (腕→中指根)
    const ax = m[LM.PINKY_MCP * 3] - m[LM.INDEX_MCP * 3];
    const ay = m[LM.PINKY_MCP * 3 + 1] - m[LM.INDEX_MCP * 3 + 1];
    const az = m[LM.PINKY_MCP * 3 + 2] - m[LM.INDEX_MCP * 3 + 2];
    const bx = m[LM.MIDDLE_MCP * 3] - m[LM.WRIST * 3];
    const by = m[LM.MIDDLE_MCP * 3 + 1] - m[LM.WRIST * 3 + 1];
    const bz = m[LM.MIDDLE_MCP * 3 + 2] - m[LM.WRIST * 3 + 2];
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    this.normal[0] = nx;
    this.normal[1] = ny;
    this.normal[2] = nz;

    this.active = true;
    this.lastSeenMs = nowMs;
  }
}

/** 度量空间中两点距离 */
export function dist3(m: Float32Array, a: number, b: number): number {
  const dx = m[a * 3] - m[b * 3];
  const dy = m[a * 3 + 1] - m[b * 3 + 1];
  const dz = m[a * 3 + 2] - m[b * 3 + 2];
  return Math.hypot(dx, dy, dz);
}

/** 点到任意坐标的距离 */
export function distTo(m: Float32Array, a: number, p: Float32Array): number {
  return Math.hypot(m[a * 3] - p[0], m[a * 3 + 1] - p[1], m[a * 3 + 2] - p[2]);
}

/** 三点夹角（度），顶点在 b */
export function angleDeg(m: Float32Array, a: number, b: number, c: number): number {
  const ax = m[a * 3] - m[b * 3], ay = m[a * 3 + 1] - m[b * 3 + 1], az = m[a * 3 + 2] - m[b * 3 + 2];
  const cx = m[c * 3] - m[b * 3], cy = m[c * 3 + 1] - m[b * 3 + 1], cz = m[c * 3 + 2] - m[b * 3 + 2];
  const la = Math.hypot(ax, ay, az) || 1e-6;
  const lc = Math.hypot(cx, cy, cz) || 1e-6;
  const d = (ax * cx + ay * cy + az * cz) / (la * lc);
  return (Math.acos(Math.max(-1, Math.min(1, d))) * 180) / Math.PI;
}

export class HandTracker {
  readonly hands: [Hand, Hand] = [new Hand(), new Hand()];
  /** 追踪帧率，用于监控窗 */
  trackFps = 0;
  ready = false;
  private landmarker: HandLandmarker | null = null;
  private lastVideoTime = -1;
  private lastDetectMs = 0;
  private fpsAccum = 0;
  private fpsCount = 0;
  private prevWrist: Array<[number, number] | null> = [null, null];

  async init(): Promise<void> {
    // WASM 与模型都放在本站 public 下，不走任何 CDN
    const fileset = await FilesetResolver.forVisionTasks('./mediapipe/wasm');
    this.landmarker = await HandLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: './mediapipe/hand_landmarker.task',
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numHands: VISION.landmarker.numHands,
      minHandDetectionConfidence: VISION.landmarker.minHandDetectionConfidence,
      minHandPresenceConfidence: VISION.landmarker.minHandPresenceConfidence,
      minTrackingConfidence: VISION.landmarker.minTrackingConfidence,
    });
    this.ready = true;
  }

  /**
   * 按固定节拍取一帧检测。返回是否真的跑了推理——渲染循环用它决定
   * 要不要重新计算手势，其余帧一律走插值。
   */
  detect(video: HTMLVideoElement, aspect: number, nowMs: number): boolean {
    if (!this.landmarker || !this.ready) return false;
    const interval = 1000 / VISION.trackHz;
    if (nowMs - this.lastDetectMs < interval) return false;
    if (video.currentTime === this.lastVideoTime) return false;

    const dt = Math.min(0.2, (nowMs - this.lastDetectMs) / 1000) || 1 / VISION.trackHz;
    this.lastDetectMs = nowMs;
    this.lastVideoTime = video.currentTime;

    let result: HandLandmarkerResult;
    try {
      result = this.landmarker.detectForVideo(video, nowMs);
    } catch {
      return false;
    }

    this.assign(result, aspect, dt, nowMs);

    // 追踪帧率用滑动平均，瞬时值抖得没法读
    const inst = 1000 / Math.max(1, nowMs - (this.lastDetectMs - interval));
    this.fpsAccum += inst;
    this.fpsCount++;
    if (this.fpsCount >= 10) {
      this.trackFps = this.fpsAccum / this.fpsCount;
      this.fpsAccum = 0;
      this.fpsCount = 0;
    }
    return true;
  }

  /** 把检测到的手按"离上一帧哪只手更近"分配到固定槽位 */
  private assign(result: HandLandmarkerResult, aspect: number, dt: number, nowMs: number): void {
    const lms = result.landmarks ?? [];
    const scores = result.handedness ?? [];
    const taken = [false, false];
    const used = new Array(lms.length).fill(false);

    // 第一轮：能配上上一帧手位的优先占位
    for (let slot = 0; slot < 2; slot++) {
      const prev = this.prevWrist[slot];
      if (!prev) continue;
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < lms.length; i++) {
        if (used[i]) continue;
        const wx = 1 - lms[i][0].x;
        const wy = lms[i][0].y;
        const d = Math.hypot(wx - prev[0], wy - prev[1]);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      // 0.35 是归一化空间里的"一只手的跨度"量级，超过就认为不是同一只
      if (best >= 0 && bestD < 0.35) {
        used[best] = true;
        taken[slot] = true;
        this.fill(slot, lms[best], scores[best], aspect, dt, nowMs);
      }
    }

    // 第二轮：剩下的手塞进空槽
    for (let i = 0; i < lms.length; i++) {
      if (used[i]) continue;
      const slot: 0 | 1 | null = !taken[0] ? 0 : !taken[1] ? 1 : null;
      if (slot === null) break;
      taken[slot] = true;
      used[i] = true;
      this.hands[slot].reset(); // 换手了，滤波器必须清空，否则会从旧位置插值过来
      this.fill(slot, lms[i], scores[i], aspect, dt, nowMs);
    }

    for (let slot = 0; slot < 2; slot++) {
      if (taken[slot]) continue;
      const h = this.hands[slot];
      if (nowMs - h.lastSeenMs > VISION.lostGraceMs) {
        h.reset();
        this.prevWrist[slot] = null;
      }
    }
  }

  private fill(
    slot: number,
    lm: ReadonlyArray<{ x: number; y: number; z: number }>,
    score: ReadonlyArray<{ score: number }> | undefined,
    aspect: number,
    dt: number,
    nowMs: number,
  ): void {
    const h = this.hands[slot];
    h.ingest(lm, aspect, dt, nowMs);
    h.confidence = score?.[0]?.score ?? 0.75;
    this.prevWrist[slot] = [h.n[0], h.n[1]];
  }

  get activeCount(): number {
    return (this.hands[0].active ? 1 : 0) + (this.hands[1].active ? 1 : 0);
  }

  /** 距离最近一次看到任意一只手过去了多久 */
  msSinceSeen(nowMs: number): number {
    return nowMs - Math.max(this.hands[0].lastSeenMs, this.hands[1].lastSeenMs);
  }

  /** 到期未见就把手标记为不活跃，让下游统一走"失联"分支 */
  expire(nowMs: number): void {
    for (let i = 0; i < 2; i++) {
      const h = this.hands[i];
      if (h.active && nowMs - h.lastSeenMs > VISION.lostGraceMs) {
        h.active = false;
        this.prevWrist[i] = null;
      }
    }
  }

  get confidence(): number {
    let best = 0;
    for (const h of this.hands) if (h.active) best = Math.max(best, h.confidence);
    return best;
  }

  dispose(): void {
    this.landmarker?.close();
    this.landmarker = null;
    this.ready = false;
  }
}

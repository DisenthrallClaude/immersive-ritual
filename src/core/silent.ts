/**
 * 静默演示：没有摄像头时，法阵自行把仪式演完。
 *
 * 这不是"降级到静态页"，而是一条完整的旁路——同一个状态机、同一套
 * 觉醒序列、同样会走到神兽显现。区别只是手势输入来自这里的脚本而不是
 * 摄像头。做成旁路而不是特例分支，好处是这条路径永远和主路径一起被验证：
 * 主流程改坏了，静默演示会立刻跟着坏。
 *
 * 演示里刻意保留了迟疑和一次失手：一路顺畅的自动播放看起来像视频，
 * 有犹豫才像"有人在做这件事"。
 */

import { RITE } from '../config';
import type { RitualInput } from './ritual';
import { Rng } from '../utils/math';

export class SilentDriver {
  private t = 0;
  private rng = new Rng(1207);
  private prevPinch = false;
  private input: RitualInput = {
    handsActive: 1,
    open: false,
    fist: false,
    point: false,
    pinch: false,
    seal: false,
    pinchStarted: false,
    circleProgress: 0,
    circleCompleted: false,
    openProgress: 0,
    fistProgress: 0,
    sealProgress: 0,
    pointDirX: 0,
    palmNdcX: 0,
    palmNdcY: 0,
  };
  /** 每个阶段进入后的本地计时 */
  private stageT = 0;
  private lastStage = -2;

  /**
   * @param stageIndex 当前 RITE 阶段序号，-1 表示尚未开始
   */
  update(dt: number, stageIndex: number, circleProgressWanted: number, resonance = false): RitualInput {
    this.t += dt;
    if (stageIndex !== this.lastStage) {
      this.lastStage = stageIndex;
      this.stageT = 0;
    }
    this.stageT += dt;

    const i = this.input;
    i.open = false;
    i.fist = false;
    i.point = false;
    i.pinch = false;
    i.seal = false;
    i.circleCompleted = false;
    i.handsActive = 1;

    // 掌心在空中缓慢游走，让跟随的那盏光有东西可跟
    i.palmNdcX = Math.sin(this.t * 0.34) * 0.52 + Math.sin(this.t * 0.13) * 0.16;
    i.palmNdcY = Math.sin(this.t * 0.27 + 1.4) * 0.3 - 0.05;

    // 觉醒之后不再走仪式脚本，改成一段舒缓的自由交互：
    // 大部分时间摊开手让神兽跟着掌心转头，偶尔握拳，很偶尔合印咆哮一次。
    // 沿用仪式脚本会让 SEAL 一直成立，神兽就会每隔一秒吼一次。
    if (resonance) return this.ambient(i);

    // 起手前的迟疑：每个阶段头 0.7 秒什么都不做
    const hesitate = 0.7 + this.rng.range(0, 0.35);
    if (stageIndex < 0 || this.stageT < hesitate) {
      i.openProgress = 0;
      i.fistProgress = 0;
      i.sealProgress = 0;
      i.circleProgress = 0;
      i.pinchStarted = false;
      this.prevPinch = false;
      return i;
    }

    const stage = RITE.stages[Math.min(stageIndex, RITE.stages.length - 1)];
    // 第三阶段（绘轮）刻意演一次失手：中途松开再接上
    const stumble = stageIndex === 2 && this.stageT > 1.5 && this.stageT < 2.15;

    switch (stage.gesture) {
      case 'OPEN':
        i.open = !stumble;
        i.openProgress = i.open ? 1 : 0.4;
        break;
      case 'PINCH': {
        // 每 0.85 秒捏一次，共三次
        const beat = Math.floor((this.stageT - hesitate) / 0.85);
        const inBeat = ((this.stageT - hesitate) % 0.85) < 0.34;
        i.pinch = inBeat && beat < (stage.locks ?? 3);
        break;
      }
      case 'CIRCLE':
        i.point = !stumble;
        i.circleProgress = circleProgressWanted;
        break;
      case 'FIST':
        i.fist = !stumble;
        i.fistProgress = i.fist ? 1 : 0.35;
        break;
      case 'SEAL':
        i.seal = true;
        i.sealProgress = 1;
        i.handsActive = 2;
        break;
    }

    i.pinchStarted = i.pinch && !this.prevPinch;
    this.prevPinch = i.pinch;
    i.openProgress = i.open ? 1 : i.openProgress * 0.9;
    i.fistProgress = i.fist ? 1 : i.fistProgress * 0.9;
    i.sealProgress = i.seal ? 1 : 0;
    i.pointDirX = Math.sin(this.t * 0.6) * 0.7;
    return i;
  }

  /**
   * 共鸣态的环境交互。周期 26 秒：
   * 摊掌 18s → 握拳 3s → 停 3s → 合印 2s（触发一次咆哮）。
   */
  private ambient(i: RitualInput): RitualInput {
    const c = this.t % 26;
    if (c < 18) {
      i.open = true;
      i.openProgress = 1;
    } else if (c < 21) {
      i.fist = true;
      i.fistProgress = 1;
    } else if (c >= 24) {
      i.seal = true;
      i.sealProgress = 1;
      i.handsActive = 2;
    }
    i.pinchStarted = false;
    this.prevPinch = false;
    i.circleProgress = 0;
    return i;
  }

  /** 绘轮阶段的进度由外部推：让它以恒定速度画完一圈 */
  circleAdvance(dt: number, current: number, active: boolean): number {
    if (!active) return Math.max(0, current - dt * 0.3);
    return Math.min(1, current + dt * 0.5);
  }
}

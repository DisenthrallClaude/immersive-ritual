/**
 * 仪式主控：把手势输入翻译成状态转移、能量、以及各层的驱动量。
 *
 * 反噬机制是这个模块存在的理由。没有失败风险的仪式没有张力——
 * 只要一直举着手就会成功的流程，用户走完一次就再不会想第二次。
 * 所以每一阶段都有 2.5 秒的容错窗，超时就反噬：阵法逆转、符文由金转红、
 * 进度三倍速回退。但惩罚只退回本阶段起点而不清零，痛感要有，劝退不行。
 */

import { AWAKEN, RITE } from '../config';
import { bus } from './bus';
import { StateMachine, type StateId } from './fsm';
import { clamp01, ease, Timeline } from './tween';
import { clamp } from '../utils/math';

/** 主循环每帧喂进来的手势快照（真实追踪或静默演示都产出这个结构） */
export interface RitualInput {
  handsActive: number;
  open: boolean;
  fist: boolean;
  point: boolean;
  pinch: boolean;
  seal: boolean;
  /** 捏合的上升沿：只有从"未捏"变成"捏住"的那一帧为 true */
  pinchStarted: boolean;
  circleProgress: number;
  circleCompleted: boolean;
  openProgress: number;
  fistProgress: number;
  sealProgress: number;
  /** 食指指向的水平分量 -1..1，驱动 L2 转轴 */
  pointDirX: number;
  /** 掌心在 NDC 里的位置，没有手时为 null */
  palmNdcX: number | null;
  palmNdcY: number | null;
}

/** 每帧输出给场景层的驱动量 */
export interface RitualOutput {
  energy01: number;
  dormant: number;
  backlash: number;
  expand: number;
  collapse: number;
  pointBias: number;
  spinScale: number;
  formationOpacity: number;
  /** 残余形态 0..1 */
  remnant: number;
  /** 觉醒序列的后期参数 */
  whiteOut: number;
  flash: number;
  radialBlur: number;
  shock: number;
  shockRadius: number;
  riftOpen: number;
  /** 相机震颤强度 */
  shake: number;
  /** 骨架层整体显隐 */
  skeletonAlpha: number;
}

export interface RitualHooks {
  onStageEnter(index: number): void;
  onStageComplete(index: number): void;
  onBacklash(count: number): void;
  onExtinguish(): void;
  onRuneLock(count: number): boolean;
  onAwakenBeat(beat: string): void;
  onManifest(): void;
  onRoar(): void;
  /** 神兽需要提前开始加载：仪式过半就预热，避免觉醒时干等 */
  onPreloadBeast(): void;
}

const DEFAULT_OUTPUT: RitualOutput = {
  energy01: 0,
  dormant: 1,
  backlash: 0,
  expand: 0,
  collapse: 0,
  pointBias: 0,
  spinScale: 0.15,
  formationOpacity: 1,
  remnant: 0,
  whiteOut: 0,
  flash: 0,
  radialBlur: 0,
  shock: 0,
  shockRadius: 0,
  riftOpen: 0,
  shake: 0,
  skeletonAlpha: 0,
};

export class Ritual {
  readonly fsm = new StateMachine();
  readonly out: RitualOutput = { ...DEFAULT_OUTPUT };

  /** 0..100 */
  energy = 0;
  stageIndex = -1;
  backlashCount = 0;
  lockedRunes = 0;

  private input: RitualInput | null = null;
  private hooks: RitualHooks;
  /** 当前阶段中"正确手势保持"的累计时长 */
  private holdT = 0;
  /** 当前阶段中"未维持正确手势"的累计时长 */
  private failT = 0;
  /** 手连续可见时长，用于 DORMANT → CALIBRATING */
  private stableT = 0;
  private energyAtStageStart = 0;
  private awaken = new Timeline();
  private beastRequested = false;
  /** 觉醒序列里逐拍写入的后期量 */
  private beat = {
    whiteOut: 0,
    flash: 0,
    radialBlur: 0,
    shock: 0,
    shockRadius: 0,
    riftOpen: 0,
    shake: 0,
    dissolve: 0,
    eyeGlow: 0,
    eyeHue: 0,
  };
  /** 共鸣态里神兽的溶解值恒为 1，这里只是把它透出去 */
  get dissolve(): number {
    return this.beat.dissolve;
  }
  get eyeGlow(): number {
    return this.beat.eyeGlow;
  }
  get eyeHue(): number {
    return this.beat.eyeHue;
  }

  constructor(hooks: RitualHooks) {
    this.hooks = hooks;
    this.defineStates();
    this.buildAwakenTimeline();
    this.fsm.go('BOOT');
  }

  // ────────────────────────────────────────────────────────
  // 状态定义
  // ────────────────────────────────────────────────────────
  private defineStates(): void {
    const f = this.fsm;

    f.define({ id: 'BOOT', to: ['INTRO'] });
    f.define({ id: 'INTRO', to: ['PERMISSION', 'DORMANT'] });
    f.define({ id: 'PERMISSION', to: ['DORMANT'] });

    f.define({
      id: 'DORMANT',
      to: ['CALIBRATING'],
      enter: () => {
        this.stableT = 0;
      },
      update: (dt) => {
        const i = this.input;
        if (i && i.handsActive > 0) {
          this.stableT += dt;
          if (this.stableT * 1000 >= 1200) f.go('CALIBRATING');
        } else {
          this.stableT = 0;
        }
      },
    });

    f.define({
      id: 'CALIBRATING',
      to: ['RITE_1', 'DORMANT'],
      enter: () => {
        this.energy = 0;
        this.lockedRunes = 0;
      },
      update: () => {
        if (this.lostHands()) return f.go('DORMANT');
        // 校准只是给用户一个"法阵醒了"的缓冲，1.6 秒后开始第一阶段
        if (f.elapsed > 1.6) this.enterStage(0);
      },
    });

    RITE.stages.forEach((_stage, index) => {
      const next: StateId[] = ['BACKLASH', 'DORMANT'];
      if (index + 1 < RITE.stages.length) next.push(`RITE_${index + 2}` as StateId);
      else next.push('BREAK');
      f.define({
        id: `RITE_${index + 1}` as StateId,
        to: next,
        enter: () => {
          this.holdT = 0;
          this.failT = 0;
          this.lockedRunes = 0;
          this.stageIndex = index;
          this.energyAtStageStart = this.energy;
          this.hooks.onStageEnter(index);
          // 仪式过半就开始把神兽拉下来，觉醒那一刻不能有加载等待
          if (index >= 2 && !this.beastRequested) {
            this.beastRequested = true;
            this.hooks.onPreloadBeast();
          }
        },
        update: (dt) => this.updateStage(index, dt),
      });
    });

    f.define({
      id: 'BACKLASH',
      to: ['RITE_1', 'RITE_2', 'RITE_3', 'RITE_4', 'RITE_5', 'EXTINGUISH', 'DORMANT'],
      enter: () => {
        this.backlashCount++;
        this.hooks.onBacklash(this.backlashCount);
      },
      update: (dt) => {
        // 三倍速回退，但地板是本阶段起点，不清零
        const drain = (RITE.stages[Math.max(0, this.stageIndex)].energy / 2) * RITE.backlashDrainRate * dt;
        this.energy = Math.max(this.energyAtStageStart, this.energy - drain);
        if (f.elapsed * 1000 >= RITE.backlashMs) {
          if (this.backlashCount >= RITE.extinguishAfter) f.go('EXTINGUISH');
          else f.go(`RITE_${this.stageIndex + 1}` as StateId);
        }
      },
    });

    f.define({
      id: 'EXTINGUISH',
      to: ['DORMANT'],
      enter: () => {
        this.hooks.onExtinguish();
      },
      update: (dt) => {
        // 按 dt 积分而不是按 elapsed 直接扣：后者在不同帧率下衰减速度不同
        this.energy = Math.max(0, this.energy - 45 * dt);
        if (f.elapsed * 1000 >= RITE.extinguishHoldMs) {
          this.energy = 0;
          this.backlashCount = 0;
          this.stageIndex = -1;
          f.go('DORMANT');
        }
      },
    });

    f.define({
      id: 'BREAK',
      to: ['MANIFEST'],
      enter: () => {
        this.energy = 100;
        this.awaken.start();
      },
      update: (dt) => {
        this.awaken.update(dt);
      },
    });

    f.define({
      id: 'MANIFEST',
      to: ['RESONANCE'],
      update: (dt) => {
        this.awaken.update(dt);
      },
    });

    f.define({
      id: 'RESONANCE',
      to: ['RESONANCE'],
      update: () => {
        this.beat.dissolve = 1;
      },
    });
  }

  private lostHands(): boolean {
    return !this.input || this.input.handsActive === 0;
  }

  private enterStage(index: number): void {
    this.fsm.go(`RITE_${index + 1}` as StateId);
  }

  // ────────────────────────────────────────────────────────
  // 各阶段的达标判定
  // ────────────────────────────────────────────────────────
  private updateStage(index: number, dt: number): void {
    const i = this.input;
    const stage = RITE.stages[index];
    if (!i) return;

    // 手完全消失不算失败，只是回到休眠——用户可能只是走开了
    if (i.handsActive === 0 && this.failT > 1.2) {
      this.fsm.go('DORMANT');
      return;
    }

    let satisfied = false;
    let progress = 0;

    switch (stage.gesture) {
      case 'OPEN':
        satisfied = i.open;
        if (satisfied) this.holdT += dt;
        else this.holdT = Math.max(0, this.holdT - dt * 1.6);
        progress = clamp01(this.holdT / (stage.holdMs! / 1000));
        break;

      case 'PINCH': {
        satisfied = i.pinch;
        // 每一次新的捏合才算一枚，按住不放不会连锁
        if (i.pinchStarted && this.lockedRunes < (stage.locks ?? 3)) {
          if (this.hooks.onRuneLock(this.lockedRunes + 1)) {
            this.lockedRunes++;
            bus.emit('rune:lock', {
              runeIndex: this.lockedRunes,
              count: this.lockedRunes,
              total: stage.locks ?? 3,
            });
          }
        }
        progress = this.lockedRunes / (stage.locks ?? 3);
        // 锁到一枚就重置容错窗：用户在正确地推进，不该被计时器惩罚
        if (i.pinchStarted) this.failT = 0;
        break;
      }

      case 'CIRCLE':
        satisfied = i.point;
        progress = i.circleProgress;
        if (i.circleCompleted) progress = 1;
        break;

      case 'FIST':
        satisfied = i.fist;
        if (satisfied) this.holdT += dt;
        else this.holdT = Math.max(0, this.holdT - dt * 1.6);
        progress = clamp01(this.holdT / (stage.holdMs! / 1000));
        break;

      case 'SEAL':
        satisfied = i.seal;
        if (satisfied) this.holdT += dt;
        else this.holdT = Math.max(0, this.holdT - dt * 1.6);
        progress = clamp01(this.holdT / (stage.holdMs! / 1000));
        break;
    }

    bus.emit('gesture:progress', { id: stage.gesture as never, t: progress });

    // 能量：从上一阶段的值线性推到本阶段目标
    const from = index === 0 ? 0 : RITE.stages[index - 1].energy;
    this.energy = Math.max(this.energy, from + (stage.energy - from) * progress);

    if (progress >= 1) {
      this.energy = stage.energy;
      this.hooks.onStageComplete(index);
      if (index + 1 < RITE.stages.length) this.enterStage(index + 1);
      else this.fsm.go('BREAK');
      return;
    }

    // 容错窗
    if (satisfied) this.failT = 0;
    else this.failT += dt;
    if (this.failT * 1000 >= RITE.backlashAfterMs) this.fsm.go('BACKLASH');
  }

  // ────────────────────────────────────────────────────────
  // 觉醒序列：逐拍写死的分镜
  // ────────────────────────────────────────────────────────
  private buildAwakenTimeline(): void {
    const tl = this.awaken;
    const b = this.beat;

    tl.at(AWAKEN.flash, () => {
      // 三帧暗红闪烁：用 1 而不是渐变，就是要那一下硬切
      b.flash = 1;
      this.hooks.onAwakenBeat('flash');
    });

    tl.at(AWAKEN.silence, () => {
      // 绝对黑寂：闪光收掉、阵法整体压暗、音频完全静默
      b.flash = 0;
      this.hooks.onAwakenBeat('silence');
    });

    tl.at(AWAKEN.ignite, () => {
      this.hooks.onAwakenBeat('ignite');
    });

    tl.at(AWAKEN.burst, () => {
      this.hooks.onAwakenBeat('burst');
    });

    tl.at(AWAKEN.riftAppear, () => {
      this.hooks.onAwakenBeat('riftAppear');
    });

    tl.at(AWAKEN.riftOpen, () => {
      this.hooks.onAwakenBeat('riftOpen');
    });

    tl.at(AWAKEN.beastDissolveIn, () => {
      this.fsm.go('MANIFEST');
      this.hooks.onManifest();
      this.hooks.onAwakenBeat('beast');
    });

    tl.at(AWAKEN.roar, () => {
      this.hooks.onRoar();
      this.hooks.onAwakenBeat('roar');
    });

    tl.end(AWAKEN.settle, () => {
      this.fsm.go('RESONANCE');
      this.hooks.onAwakenBeat('settle');
    });
  }

  /** 觉醒序列的连续量：这些必须每帧按时间求值，不能靠拍点开关 */
  private evalAwakenCurves(): void {
    if (!this.fsm.is('BREAK', 'MANIFEST')) return;
    const t = this.awaken.time;
    const b = this.beat;

    // 闪烁：50ms 的硬切，之后归零
    b.flash = t < 0.05 ? 1 : t < 0.08 ? 0.45 : 0;

    // 点亮 → 过曝：0.4~0.9 之间冲到顶，炸裂瞬间回落
    if (t >= AWAKEN.ignite && t < AWAKEN.burst) {
      const k = (t - AWAKEN.ignite) / (AWAKEN.burst - AWAKEN.ignite);
      b.whiteOut = Math.pow(k, 2.4) * 0.92;
      b.shake = 0.35 + k * 0.65;
    } else if (t >= AWAKEN.burst && t < AWAKEN.burst + 0.35) {
      const k = (t - AWAKEN.burst) / 0.35;
      b.whiteOut = (1 - k) * 0.92;
      b.shake = (1 - k) * 0.8;
    } else {
      b.whiteOut = t < AWAKEN.ignite ? 0 : b.whiteOut * 0.82;
      if (t > AWAKEN.burst + 0.35) b.shake = Math.max(0, b.shake - 0.02);
    }

    // 径向模糊：炸裂那一拍拉满，1.6s 前后收干净
    if (t >= AWAKEN.burst && t < AWAKEN.riftAppear) {
      const k = (t - AWAKEN.burst) / (AWAKEN.riftAppear - AWAKEN.burst);
      b.radialBlur = (1 - ease.outQuad(k)) * 1.0;
    } else {
      b.radialBlur = 0;
    }

    // 裂缝：1.6s 出现（极窄），2.2s 起撑开
    if (t >= AWAKEN.riftAppear) {
      const appear = clamp01((t - AWAKEN.riftAppear) / 0.55);
      const open = clamp01((t - AWAKEN.riftOpen) / 1.05);
      b.riftOpen = appear * 0.14 + ease.inOutCubic(open) * 0.86;
      // 咆哮之后裂缝在神兽身后闭合
      if (t >= AWAKEN.roar) {
        const close = clamp01((t - AWAKEN.roar) / 0.7);
        b.riftOpen *= 1 - ease.inCubic(close);
      }
    } else {
      b.riftOpen = 0;
    }

    // 溶解：2.8s 起，用 outQuart 让它前段快、尾段慢，
    // 到咆哮那一拍身体已经八成成形，眼睛点亮才有落点
    if (t >= AWAKEN.beastDissolveIn) {
      const k = clamp01((t - AWAKEN.beastDissolveIn) / AWAKEN.dissolveDuration);
      b.dissolve = ease.outQuart(k);
    } else {
      b.dissolve = 0;
    }

    // 眼睛：4.4s 点亮，暗红 → 腐蚀金
    if (t >= AWAKEN.roar) {
      const k = clamp01((t - AWAKEN.roar) / 0.8);
      b.eyeGlow = ease.outExpo(k);
      b.eyeHue = ease.inOutCubic(clamp01((t - AWAKEN.roar - 0.2) / 0.9));
    } else {
      b.eyeGlow = 0;
      b.eyeHue = 0;
    }

    // 冲击波：咆哮起算，一圈向外推进的环
    if (t >= AWAKEN.roar) {
      const k = clamp01((t - AWAKEN.roar) / 1.3);
      b.shock = (1 - k) * (1 - k);
      b.shockRadius = k * 1.15;
    } else {
      b.shock = 0;
    }
  }

  // ────────────────────────────────────────────────────────
  // 每帧
  // ────────────────────────────────────────────────────────
  update(dt: number, input: RitualInput): RitualOutput {
    this.input = input;
    this.fsm.update(dt);
    this.evalAwakenCurves();

    const out = this.out;
    const s = this.fsm.current!;
    const dormantish = s === 'DORMANT' || s === 'INTRO' || s === 'PERMISSION' || s === 'BOOT';

    out.energy01 = clamp(this.energy / 100, 0, 1);
    // 休眠是渐变而不是开关：手一离开就整个阵法瞬间掉下去会很粗暴
    const dormantTarget = dormantish ? 1 : s === 'CALIBRATING' ? clamp(1 - this.fsm.elapsed / 1.1, 0, 1) : 0;
    out.dormant = dormantTarget;
    out.backlash = s === 'BACKLASH' ? clamp(1 - (this.fsm.elapsed * 1000) / RITE.backlashMs + 0.35, 0, 1) : 0;
    if (s === 'EXTINGUISH') out.backlash = clamp(1 - this.fsm.elapsed / 1.2, 0, 1) * 0.6;

    // 手势 → 阵法
    out.expand = input.open ? 1 : input.openProgress * 0.45;
    out.collapse = input.fist ? 1 : input.fistProgress * 0.4;
    out.pointBias = input.point ? clamp(input.pointDirX, -1, 1) : 0;

    // 自转：休眠降到 15%，反噬时整体逆转
    let spin = dormantish ? 0.15 : 1;
    if (s === 'BACKLASH') spin = -1.35;
    if (s === 'EXTINGUISH') spin = clamp(0.4 - this.fsm.elapsed * 0.2, 0, 0.4);
    if (s === 'BREAK' || s === 'MANIFEST') spin = 1 + this.awaken.time * 1.4;
    out.spinScale = spin;

    // 炸裂之后阵法本体消失，共鸣态再以残余形态回来
    if (s === 'BREAK' && this.awaken.time >= AWAKEN.burst) out.formationOpacity = 0;
    else if (s === 'MANIFEST') out.formationOpacity = 0;
    else if (s === 'RESONANCE') out.formationOpacity = 0.55;
    else out.formationOpacity = 1;
    out.remnant = s === 'RESONANCE' ? 1 : 0;

    const b = this.beat;
    out.whiteOut = b.whiteOut;
    out.flash = b.flash;
    out.radialBlur = b.radialBlur;
    out.shock = b.shock;
    out.shockRadius = b.shockRadius;
    out.riftOpen = b.riftOpen;
    out.shake = b.shake;

    // 骨架：觉醒序列里让位给画面，共鸣态再回来
    out.skeletonAlpha =
      s === 'BREAK' || s === 'MANIFEST' ? clamp(1 - this.awaken.time * 3, 0, 1) : s === 'BOOT' || s === 'INTRO' ? 0 : 1;

    return out;
  }

  /** 共鸣态里手动触发咆哮 */
  triggerRoar(): void {
    this.hooks.onRoar();
    this.beat.shock = 1;
    this.beat.shockRadius = 0;
  }

  /** 共鸣态的冲击波自行推进 */
  advanceShock(dt: number): void {
    if (!this.fsm.is('RESONANCE')) return;
    if (this.beat.shock > 0) {
      this.beat.shockRadius += dt * 0.9;
      this.beat.shock = Math.max(0, this.beat.shock - dt * 0.8);
      this.out.shock = this.beat.shock;
      this.out.shockRadius = this.beat.shockRadius;
    }
  }

  /** 共鸣态里眼神随交互明灭 */
  setResonanceEyes(glow: number, hue: number): void {
    this.beat.eyeGlow = glow;
    this.beat.eyeHue = hue;
  }

  get awakenTime(): number {
    return this.awaken.time;
  }

  get inAwakening(): boolean {
    return this.fsm.is('BREAK', 'MANIFEST');
  }

  /** 静默演示：跳过权限直接进入自动流程 */
  reset(): void {
    this.energy = 0;
    this.stageIndex = -1;
    this.backlashCount = 0;
    this.lockedRunes = 0;
    this.holdT = 0;
    this.failT = 0;
    Object.assign(this.beat, {
      whiteOut: 0, flash: 0, radialBlur: 0, shock: 0, shockRadius: 0,
      riftOpen: 0, shake: 0, dissolve: 0, eyeGlow: 0, eyeHue: 0,
    });
  }
}

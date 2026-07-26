/**
 * 显式有限状态机。
 *
 * 仪式的转移规则如果散落在各处 if 里，"为什么现在没进下一阶段"
 * 会变成不可调试的问题。这里强制每个状态把自己的进入/退出/推进
 * 和可去的下一站写在一起，转移只能通过 go() 发生。
 */

import { bus } from './bus';

export type StateId =
  | 'BOOT' // 启动，检测能力
  | 'INTRO' // 开场文字
  | 'PERMISSION' // 请求摄像头
  | 'DORMANT' // 休眠，没有手
  | 'CALIBRATING' // 校准，手已稳定
  | 'RITE_1'
  | 'RITE_2'
  | 'RITE_3'
  | 'RITE_4'
  | 'RITE_5'
  | 'BACKLASH' // 反噬
  | 'EXTINGUISH' // 三次反噬后熄灭
  | 'BREAK' // 阵法炸裂
  | 'MANIFEST' // 神兽显现
  | 'RESONANCE'; // 共鸣态

export interface StateDef {
  id: StateId;
  /** 允许去往的状态。写出来是为了让非法转移在开发期就炸掉而不是静默发生。 */
  to: StateId[];
  enter?(from: StateId | null): void;
  exit?(to: StateId): void;
  update?(dt: number): void;
}

export class StateMachine {
  private states = new Map<StateId, StateDef>();
  private _current: StateId | null = null;
  /** 当前状态已停留时长（秒），几乎每个状态都要用，省得各自维护 */
  elapsed = 0;

  define(def: StateDef): this {
    this.states.set(def.id, def);
    return this;
  }

  get current(): StateId | null {
    return this._current;
  }

  is(...ids: StateId[]): boolean {
    return this._current !== null && ids.includes(this._current);
  }

  go(to: StateId): void {
    if (to === this._current) return;
    const next = this.states.get(to);
    if (!next) throw new Error(`未定义的状态: ${to}`);
    const prev = this._current === null ? null : this.states.get(this._current)!;
    if (prev && !prev.to.includes(to)) {
      throw new Error(`非法转移: ${prev.id} → ${to}`);
    }
    prev?.exit?.(to);
    const from = this._current;
    this._current = to;
    this.elapsed = 0;
    next.enter?.(from);
    bus.emit('state:enter', { from, to });
  }

  update(dt: number): void {
    if (this._current === null) return;
    this.elapsed += dt;
    this.states.get(this._current)!.update?.(dt);
  }
}

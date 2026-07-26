/**
 * 极简类型化事件总线。
 *
 * 之所以不用回调互相持有引用：视觉层、音频层、UI 层对同一个事件
 * （比如"符文被锁定"）各有各的反应，让它们互不知情才能各自独立改。
 * 派发是同步的，因为所有监听者都必须在同一帧内响应——延迟一帧的
 * 音画不同步在这种作品里是听得出来的。
 */

import type { GestureId } from '../vision/gestures';
import type { StateId } from './fsm';

export interface EventMap {
  /** 状态机切换 */
  'state:enter': { from: StateId | null; to: StateId };
  /** 能量变化 0..100 */
  'energy': { value: number; delta: number };
  /** 某一枚底座符印被点亮/熄灭 */
  'sigil': { index: number; lit: boolean };
  /** 手势进入/退出 */
  'gesture:start': { id: GestureId; hand: number };
  'gesture:end': { id: GestureId; hand: number };
  /** 手势保持进度 0..1，用于进度环 */
  'gesture:progress': { id: GestureId; t: number };
  /** 捏合锁定了一枚符文 */
  'rune:lock': { runeIndex: number; count: number; total: number };
  /** 画圆进度 0..1 */
  'circle:progress': { t: number };
  /** 追踪状态 */
  'track': { hands: number; confidence: number; fps: number };
  /** 反噬 */
  'backlash': { count: number };
  /** 觉醒序列的每一拍，供音频与 UI 对拍 */
  'awaken:beat': { beat: string; t: number };
  /** 神兽显形完毕 */
  'manifest': { name: string };
  /** 咆哮 */
  'roar': Record<string, never>;
  /** 请求捕获纪念图 */
  'memento:ready': { dataUrl: string };
  /** 音频开关 */
  'audio:muted': { muted: boolean };
  /** 画质档位变化 */
  'quality': { tier: string };
  /** 静默演示模式启动 */
  'silent': Record<string, never>;
}

type Handler<K extends keyof EventMap> = (payload: EventMap[K]) => void;

class Bus {
  private map = new Map<string, Set<Handler<never>>>();

  on<K extends keyof EventMap>(key: K, fn: Handler<K>): () => void {
    let set = this.map.get(key as string);
    if (!set) {
      set = new Set();
      this.map.set(key as string, set);
    }
    set.add(fn as Handler<never>);
    return () => set!.delete(fn as Handler<never>);
  }

  emit<K extends keyof EventMap>(key: K, payload: EventMap[K]): void {
    const set = this.map.get(key as string);
    if (!set) return;
    // 复制一份再遍历：监听者在回调里退订是常见写法，直接遍历会跳号
    for (const fn of Array.from(set)) (fn as Handler<K>)(payload);
  }
}

export const bus = new Bus();

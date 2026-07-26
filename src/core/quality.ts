/**
 * 画质档位。
 *
 * 用首帧的真实渲染耗时选档，而不是靠 UA 猜设备——同一块 GPU 在
 * 不同驱动/电源模式下差一倍是常事，实测比嗅探准。
 */

import { QUALITY, type QualityTier } from '../config';
import { bus } from './bus';

let tier: QualityTier = 'high';
const listeners = new Set<(t: QualityTier) => void>();

export function getTier(): QualityTier {
  return tier;
}

export function setTier(t: QualityTier): void {
  if (t === tier) return;
  tier = t;
  for (const fn of listeners) fn(t);
  bus.emit('quality', { tier: t });
}

export function onTierChange(fn: (t: QualityTier) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** 用一段探针耗时决定初始档位。probeMs 是若干帧渲染的平均单帧耗时。 */
export function pickTierFromProbe(probeMs: number): QualityTier {
  if (probeMs >= QUALITY.probeThresholds.toLow) return 'low';
  if (probeMs >= QUALITY.probeThresholds.toMedium) return 'medium';
  return 'high';
}

/** 按档位取值的小工具，避免到处写 switch */
export function byTier<T>(table: Record<QualityTier, T>): T {
  return table[tier];
}

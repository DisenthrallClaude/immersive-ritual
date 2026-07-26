/**
 * 音频引擎：全部用 Web Audio 现场合成，工程里没有一个音频文件。
 *
 * 目标不是"配音效"，而是让人闭上眼睛也听得出这是什么场合：
 * 一条几乎低于听阈的底噪把空间撑开，动作声全部走"骨/石/金属"的
 * 材质想象，而不是常见的 UI 提示音。
 *
 * 浏览器的自动播放策略要求首次用户交互之后才能出声，所以 AudioContext
 * 一直到 unlock() 被调用才创建——在那之前整个模块是完全静默的。
 */

import { AUDIO } from '../config';
import { bus } from '../core/bus';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private wet: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private droneOsc: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  private droneNoise: AudioBufferSourceNode | null = null;
  private droneNoiseGain: GainNode | null = null;
  private subOsc: OscillatorNode | null = null;
  private subGain: GainNode | null = null;

  private backlashNodes: { osc: OscillatorNode[]; gain: GainNode } | null = null;

  private _muted = false;
  private _ready = false;

  get ready(): boolean {
    return this._ready;
  }

  get muted(): boolean {
    return this._muted;
  }

  /** 必须由一次真实的用户手势调用 */
  async unlock(): Promise<void> {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    if (ctx.state === 'suspended') await ctx.resume();

    // 总线：master → 限幅 → 输出。限幅是必要的，
    // 炸裂与咆哮叠在底噪上很容易削顶，削顶听起来就是廉价。
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 24;
    comp.ratio.value = 8;
    comp.attack.value = 0.004;
    comp.release.value = 0.28;
    comp.connect(ctx.destination);

    this.master = ctx.createGain();
    this.master.gain.value = this._muted ? 0 : AUDIO.masterGain;
    this.master.connect(comp);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(3.4, 2.6);
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.42;
    this.reverb.connect(this.wet);
    this.wet.connect(this.master);

    this.noiseBuffer = this.makeNoise(4);
    this.startDrone();
    this._ready = true;
  }

  /** 指数衰减的噪声脉冲响应：省掉一个 IR 文件，听感足够 */
  private makeImpulse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // 前 12ms 留空当预延迟，尾巴才不会糊住直达声
        const pre = i < ctx.sampleRate * 0.012 ? 0 : 1;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * pre;
      }
    }
    return buf;
  }

  /** 棕噪：白噪积分。比白噪暗得多，更接近"空间的底噪"而不是"嘶声"。 */
  private makeNoise(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.019 * white) / 1.019;
      d[i] = last * 3.2;
    }
    return buf;
  }

  private startDrone(): void {
    const ctx = this.ctx!;
    // 42Hz 正弦：低到几乎只剩体感，是整个空间的"重量"
    this.droneOsc = ctx.createOscillator();
    this.droneOsc.type = 'sine';
    this.droneOsc.frequency.value = AUDIO.drone.freq;
    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = AUDIO.drone.gain * 0.35;
    this.droneOsc.connect(this.droneGain).connect(this.master!);
    this.droneOsc.start();

    // 低通棕噪：给底噪一点空气流动感
    this.droneNoise = ctx.createBufferSource();
    this.droneNoise.buffer = this.noiseBuffer;
    this.droneNoise.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = AUDIO.drone.lowpass;
    lp.Q.value = 0.6;
    this.droneNoiseGain = ctx.createGain();
    this.droneNoiseGain.gain.value = 0.1;
    this.droneNoise.connect(lp).connect(this.droneNoiseGain).connect(this.master!);
    this.droneNoise.start();

    // 一条会随能量升上来的次低音，用来给"仪式在推进"一个听觉刻度
    this.subOsc = ctx.createOscillator();
    this.subOsc.type = 'triangle';
    this.subOsc.frequency.value = AUDIO.drone.freq * 1.5;
    this.subGain = ctx.createGain();
    this.subGain.gain.value = 0;
    this.subOsc.connect(this.subGain).connect(this.master!);
    this.subOsc.start();
  }

  /** 每帧调用：底噪跟着能量与休眠状态走 */
  setAmbience(energy: number, dormant: number): void {
    if (!this._ready || !this.ctx) return;
    const t = this.ctx.currentTime;
    const target = AUDIO.drone.gain * (0.3 + energy * 0.85) * (1 - dormant * 0.62);
    this.droneGain!.gain.setTargetAtTime(target, t, 0.4);
    this.droneNoiseGain!.gain.setTargetAtTime(0.11 * (1 - dormant * 0.75), t, 0.5);
    this.subGain!.gain.setTargetAtTime(energy * energy * 0.09, t, 0.6);
    // 休眠时底噪降到一条极低频嗡鸣
    this.droneOsc!.frequency.setTargetAtTime(AUDIO.drone.freq * (1 - dormant * 0.24), t, 0.8);
  }

  setMuted(m: boolean): void {
    this._muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : AUDIO.masterGain, this.ctx.currentTime, 0.08);
    }
    bus.emit('audio:muted', { muted: m });
  }

  private noiseSource(): AudioBufferSourceNode | null {
    if (!this.ctx || !this.noiseBuffer) return null;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuffer;
    s.loop = true;
    return s;
  }

  /** 骨骼摩擦：白噪过带通 + 快衰减。手势切换时触发。 */
  boneFriction(intensity = 1): void {
    if (!this._ready) return;
    const ctx = this.ctx!;
    const src = this.noiseSource();
    if (!src) return;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    const [lo, hi] = AUDIO.boneFriction.band;
    bp.frequency.value = lo + Math.random() * (hi - lo);
    bp.Q.value = 2.4;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    const peak = AUDIO.boneFriction.gain * intensity;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + AUDIO.boneFriction.decay);
    // 摩擦声的频率同时下滑一点，像是骨头错位而不是沙沙声
    bp.frequency.exponentialRampToValueAtTime(Math.max(180, bp.frequency.value * 0.45), t + AUDIO.boneFriction.decay);
    src.connect(bp).connect(g);
    g.connect(this.master!);
    g.connect(this.reverb!);
    src.start(t);
    src.stop(t + AUDIO.boneFriction.decay + 0.05);
  }

  /** 符文锁定：三个不谐和正弦 + 长混响尾，金属质感 */
  runeLock(step = 0): void {
    if (!this._ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(AUDIO.runeLock.gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + AUDIO.runeLock.decay);
    g.connect(this.master!);
    g.connect(this.reverb!);
    AUDIO.runeLock.partials.forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      // 每锁一枚整体升一点，三枚之后形成一个上行的动机
      osc.frequency.value = f * Math.pow(1.06, step);
      osc.detune.value = (i - 1) * AUDIO.runeLock.detune;
      const og = ctx.createGain();
      og.gain.value = 1 / (i + 1.4);
      osc.connect(og).connect(g);
      osc.start(t);
      osc.stop(t + AUDIO.runeLock.decay + 0.1);
    });
  }

  /** 反噬：高频锯齿 + 失谐 + 硬削波。刺耳，但必须控制在 1.2 秒内。 */
  startBacklash(): void {
    if (!this._ready || this.backlashNodes) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const shaper = ctx.createWaveShaper();
    // 硬削波曲线：把波形直接切平，得到刺耳的奇次谐波
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.max(-0.62, Math.min(0.62, x * 3.4));
    }
    shaper.curve = curve;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(AUDIO.backlash.gain, t + 0.03);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 420;
    shaper.connect(hp).connect(g).connect(this.master!);

    const oscs: OscillatorNode[] = [];
    for (let i = 0; i < 3; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = AUDIO.backlash.freq * (1 + i * 0.51);
      // 失谐量刻意取无理比例，听起来永远无法解决
      osc.detune.value = i * 37 - 18;
      osc.frequency.exponentialRampToValueAtTime(
        AUDIO.backlash.freq * (1 + i * 0.51) * 1.9,
        t + AUDIO.backlash.decay,
      );
      osc.connect(shaper);
      osc.start(t);
      oscs.push(osc);
    }
    this.backlashNodes = { osc: oscs, gain: g };
  }

  stopBacklash(): void {
    if (!this.backlashNodes || !this.ctx) return;
    const t = this.ctx.currentTime;
    const { osc, gain } = this.backlashNodes;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    for (const o of osc) o.stop(t + 0.3);
    this.backlashNodes = null;
  }

  /** 炸裂：噪声爆发 + 骤降扫频 + 长尾混响 */
  burst(): void {
    if (!this._ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const src = this.noiseSource();
    if (src) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(9000, t);
      lp.frequency.exponentialRampToValueAtTime(180, t + 1.6);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(AUDIO.burst.gain, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + AUDIO.burst.decay);
      src.connect(lp).connect(g);
      g.connect(this.master!);
      g.connect(this.reverb!);
      src.start(t);
      src.stop(t + AUDIO.burst.decay + 0.1);
    }

    const sweep = ctx.createOscillator();
    sweep.type = 'sawtooth';
    sweep.frequency.setValueAtTime(1400, t);
    sweep.frequency.exponentialRampToValueAtTime(26, t + 1.1);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0, t);
    sg.gain.linearRampToValueAtTime(0.22, t + 0.01);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    sweep.connect(sg);
    sg.connect(this.master!);
    sg.connect(this.reverb!);
    sweep.start(t);
    sweep.stop(t + 1.6);
  }

  /** 咆哮：低频锯齿下滑扫频 + 失真 + 共振峰 */
  roar(): void {
    if (!this._ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;

    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(2048);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      // 软饱和：比硬削波暖，适合"肉体"发出的声音
      curve[i] = Math.tanh(x * 3.6);
    }
    shaper.curve = curve;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(AUDIO.roar.gain, t + 0.05);
    g.gain.setValueAtTime(AUDIO.roar.gain, t + 0.55);
    g.gain.exponentialRampToValueAtTime(0.0001, t + AUDIO.roar.decay);

    // 三个共振峰滤波器串出"喉腔"，没有它就只是个扫频
    const f1 = ctx.createBiquadFilter();
    f1.type = 'peaking';
    f1.frequency.value = 220;
    f1.Q.value = 5;
    f1.gain.value = 12;
    const f2 = ctx.createBiquadFilter();
    f2.type = 'peaking';
    f2.frequency.value = 640;
    f2.Q.value = 7;
    f2.gain.value = 9;
    const f3 = ctx.createBiquadFilter();
    f3.type = 'lowpass';
    f3.frequency.setValueAtTime(2600, t);
    f3.frequency.exponentialRampToValueAtTime(320, t + 1.4);

    shaper.connect(f1).connect(f2).connect(f3).connect(g);
    g.connect(this.master!);
    g.connect(this.reverb!);

    for (let i = 0; i < 2; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const base = AUDIO.roar.from * (i === 0 ? 1 : 0.503);
      osc.frequency.setValueAtTime(base, t);
      osc.frequency.exponentialRampToValueAtTime(AUDIO.roar.to * (i === 0 ? 1 : 0.503), t + 1.25);
      osc.detune.value = i * 11;
      osc.connect(shaper);
      osc.start(t);
      osc.stop(t + AUDIO.roar.decay + 0.2);
    }

    // 叠一层噪声当"气"，纯振荡器的咆哮没有呼吸
    const src = this.noiseSource();
    if (src) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400, t);
      bp.frequency.exponentialRampToValueAtTime(240, t + 1.3);
      bp.Q.value = 1.1;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0, t);
      ng.gain.linearRampToValueAtTime(0.16, t + 0.08);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
      src.connect(bp).connect(ng).connect(this.master!);
      src.start(t);
      src.stop(t + 1.9);
    }
  }

  /** 熄灭：一声闷响加长尾，像门被关上 */
  extinguish(): void {
    if (!this._ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(96, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 1.4);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.34, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    osc.connect(g);
    g.connect(this.master!);
    g.connect(this.reverb!);
    osc.start(t);
    osc.stop(t + 2.3);
  }

  /** 阶段推进的一记提示：极短的金属点，用来给"上了一阶"打点 */
  stageUp(step: number): void {
    if (!this._ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 174.6 * Math.pow(2, step / 5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.2, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
    osc.connect(g);
    g.connect(this.master!);
    g.connect(this.reverb!);
    osc.start(t);
    osc.stop(t + 1.9);
  }

  /** 心跳：与能量核心同相，给整个场面一条脉搏 */
  heartbeat(intensity: number): void {
    if (!this._ready || intensity <= 0.01) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(58, t);
    osc.frequency.exponentialRampToValueAtTime(31, t + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.16 * intensity, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + 0.4);
  }
}

export const audio = new AudioEngine();

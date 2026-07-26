/**
 * 神兽。
 *
 * 现有资产是一具静态网格：没有骨骼，也没有动画剪辑。所以它的"活"
 * 必须完全由着色器和程序化变换制造——呼吸、游动、溶解、咆哮，
 * 一律没有关键帧。这条约束反而决定了整个呈现方案的质感：
 * 蒙皮动画会让它像一只"角色"，而顶点位移让它像一件正在苏醒的遗物。
 *
 * 眼睛也是程序化叠上去的：模型是单一网格单一材质，没有独立眼球。
 * 头部位置从几何体里自己找——取"既高又靠前"的那一撮顶点算质心，
 * 再沿朝向前推、向两侧分开（见 findHead）。朝向数据来自把每只模型
 * 逐个渲染出来看过之后定的结果（见 config 的 BEASTS）。
 */

import * as THREE from 'three';
import { BEAST, BEASTS, COLOR, type BeastDef } from '../config';
import { PATCH } from '../shaders';
import { damp, clamp01 } from '../core/tween';
import { Rng, clamp } from '../utils/math';
import { loadModel, localBounds, meshesOf, normalizeModel } from './assets';

export interface BeastUniforms {
  uTime: { value: number };
  uBreathAmp: { value: number };
  uBreathPeriod: { value: number };
  uBreathIrregular: { value: number };
  uSwim: { value: number };
  uRoar: { value: number };
  uBoundsMin: { value: THREE.Vector3 };
  uBoundsSize: { value: THREE.Vector3 };
  uGold: { value: THREE.Color };
  uBlood: { value: THREE.Color };
  uBone: { value: THREE.Color };
  uDissolve: { value: number };
  uCrack: { value: number };
  uRimPower: { value: number };
  uSeep: { value: number };
  uEyeGlow: { value: number };
  uEyeHue: { value: number };
  uEyeA: { value: THREE.Vector3 };
  uEyeB: { value: THREE.Vector3 };
  uEyeRadius: { value: number };
  uEnergy: { value: number };
}

export class Beast {
  readonly group = new THREE.Group();
  /** 被选中的神兽定义；加载失败时为兜底剪影 */
  def: BeastDef = BEASTS[0];
  loaded = false;
  /** 加载失败并退化为程序化剪影 */
  degraded = false;
  uniforms!: BeastUniforms;

  private pivot: THREE.Object3D | null = null;
  /** 承载眼睛的那具网格；头部坐标是它的 object space */
  private headMesh: THREE.Mesh | null = null;
  private eyeLight: THREE.PointLight;
  private eyeGlows: THREE.Mesh[] = [];
  private headLocal = new THREE.Vector3();
  private headWorld = new THREE.Vector3();
  private forwardLocal = new THREE.Vector3(0, 0, 1);
  private sideLocal = new THREE.Vector3(1, 0, 0);

  /** 目标朝向（共鸣态跟随掌心） */
  private targetYaw = 0;
  private targetPitch = 0;
  private yawNow = 0;
  private pitchNow = 0;
  /** 抓取拖动的目标位置 */
  readonly targetPos = new THREE.Vector3(0, BEAST.hoverY, 0);
  private roarT = -1;
  private restT = 0;
  private time = 0;
  private tmp = new THREE.Vector3();

  constructor() {
    this.group.visible = false;
    this.eyeLight = new THREE.PointLight(COLOR.blood, 0, 7, 1.6);
    this.eyeLight.castShadow = false;
    this.group.add(this.eyeLight);
  }

  /** 随机挑一只并加载。加载失败退化为程序化低模剪影。 */
  async load(onProgress?: (f: number) => void): Promise<void> {
    const rng = new Rng((performance.now() * 1000) | 0);
    this.def = BEASTS[rng.int(BEASTS.length)];
    try {
      const gltf = await loadModel(this.def.file, onProgress);
      const norm = normalizeModel(gltf, BEAST.targetHeight, this.def.yaw, this.def.scale);
      this.pivot = norm.root;
      this.group.add(this.pivot);
      this.setupMaterial(meshesOf(this.pivot));
    } catch {
      this.degraded = true;
      this.def = { file: 'silhouette', name: '无名', facing: 0, yaw: 0, scale: 1, eyeSpread: 0.28 };
      this.pivot = this.buildSilhouette();
      this.group.add(this.pivot);
      this.setupMaterial(meshesOf(this.pivot));
    }
    this.group.position.set(0, BEAST.hoverY, 0);
    this.targetPos.set(0, BEAST.hoverY, 0);
    this.loaded = true;
  }

  /**
   * 兜底剪影：模型取不到时也要有东西可以觉醒，
   * 而且必须走完全相同的材质与动画路径，否则降级路径等于没测过。
   */
  private buildSilhouette(): THREE.Object3D {
    const pivot = new THREE.Group();
    const g = new THREE.Group();
    const mk = (geo: THREE.BufferGeometry, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 }));
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      g.add(m);
      return m;
    };
    const body = new THREE.IcosahedronGeometry(0.62, 1);
    mk(body, 0, 1.15, 0, 1.0, 0.78, 1.7);
    mk(new THREE.IcosahedronGeometry(0.34, 1), 0, 1.72, 0.86, 1, 0.95, 1.15); // 头
    mk(new THREE.ConeGeometry(0.16, 1.5, 5), 0, 1.2, -1.35, 1, 1, 1).rotation.x = Math.PI / 2; // 尾
    for (let i = 0; i < 4; i++) {
      const lx = i % 2 === 0 ? -0.4 : 0.4;
      const lz = i < 2 ? 0.62 : -0.62;
      mk(new THREE.CylinderGeometry(0.1, 0.06, 1.15, 5), lx, 0.55, lz);
    }
    pivot.add(g);
    return pivot;
  }

  private setupMaterial(meshes: THREE.Mesh[]): void {
    const lb = localBounds(meshes);
    // 用 facing 而不是 yaw：前者描述"模型的脸朝哪边"，后者只是摆姿态。
    // 混用会让侧面立绘式的模型（夫诸、文鳐）把眼睛安到尾巴上。
    const faceRad = (this.def.facing * Math.PI) / 180;
    this.forwardLocal.set(-Math.sin(faceRad), 0, Math.cos(faceRad));
    this.sideLocal.set(Math.cos(faceRad), 0, Math.sin(faceRad));

    const head = this.findHead(meshes, lb);
    this.headLocal.copy(head.center);

    const spread = head.width * this.def.eyeSpread;
    const eyeA = head.center.clone()
      .addScaledVector(this.forwardLocal, head.depth * 0.34)
      .addScaledVector(this.sideLocal, spread);
    const eyeB = head.center.clone()
      .addScaledVector(this.forwardLocal, head.depth * 0.34)
      .addScaledVector(this.sideLocal, -spread);

    this.uniforms = {
      uTime: { value: 0 },
      uBreathAmp: { value: BEAST.breath.amplitude * lb.size.y },
      uBreathPeriod: { value: BEAST.breath.period },
      uBreathIrregular: { value: BEAST.breath.irregularity },
      uSwim: { value: BEAST.drift.amplitude * lb.size.y * 0.16 },
      uRoar: { value: 0 },
      uBoundsMin: { value: lb.min },
      uBoundsSize: { value: lb.size },
      uGold: { value: new THREE.Color(COLOR.gold) },
      uBlood: { value: new THREE.Color(COLOR.blood) },
      uBone: { value: new THREE.Color(COLOR.bone) },
      uDissolve: { value: 0 },
      uCrack: { value: 0.45 },
      uRimPower: { value: 2.4 },
      uSeep: { value: 0.42 },
      uEyeGlow: { value: 0 },
      uEyeHue: { value: 0 },
      uEyeA: { value: eyeA },
      uEyeB: { value: eyeB },
      // 上下限都相对整具身体，头宽只是参考。没有上限的话，
      // 一旦头部估计被角或翼撑大，眼睛会涨成两颗盖住整个头的光球。
      uEyeRadius: { value: clamp(head.width * 0.15, lb.size.y * 0.012, lb.size.y * 0.028) },
      uEnergy: { value: 0 },
    };

    for (const mesh of meshes) {
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      // 溶解会在片元里 discard，背面剔除必须关掉，否则能看穿身体
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const patched: THREE.Material[] = [];
      for (const mat of mats) {
        const std = (mat as THREE.MeshStandardMaterial).clone();
        std.side = THREE.DoubleSide;
        std.metalness = Math.min(std.metalness, 0.15);
        std.roughness = clamp(std.roughness * 0.9 + 0.15, 0.25, 1);
        std.envMapIntensity = 0.3;
        std.onBeforeCompile = (shader) => {
          Object.assign(shader.uniforms, this.uniforms);
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${PATCH.beast.vertexPars}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\n${PATCH.beast.vertexBody}`);
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${PATCH.beast.fragmentPars}`)
            .replace(
              '#include <clipping_planes_fragment>',
              `#include <clipping_planes_fragment>\n${PATCH.beast.fragmentDissolve}`,
            )
            .replace('#include <map_fragment>', `#include <map_fragment>\n${PATCH.beast.fragmentAlbedo}`)
            .replace(
              '#include <emissivemap_fragment>',
              `#include <emissivemap_fragment>\n${PATCH.beast.fragmentEmissive}`,
            );
        };
        std.customProgramCacheKey = () => 'ritual-beast';
        std.needsUpdate = true;
        patched.push(std);
      }
      mesh.material = Array.isArray(mesh.material) ? patched : patched[0];
    }

    // 眼睛的外发光：两枚极小的加性球，配合片元里的发光斑一起读作"眼"。
    //
    // 必须挂成网格自己的子节点：eyeA/eyeB 是从 position 属性直接算出来的，
    // 也就是着色器里 vLocalPos 所在的那个空间。挂到网格的父节点上，
    // 就会漏掉网格自身的变换，眼睛会飘到身体外面去。
    this.headMesh = meshes[0] ?? null;
    const glowGeo = new THREE.SphereGeometry(this.uniforms.uEyeRadius.value * 1.1, 10, 8);
    const glowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(COLOR.blood),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (const p of [eyeA, eyeB]) {
      const m = new THREE.Mesh(glowGeo, glowMat.clone());
      m.position.copy(p);
      m.frustumCulled = false;
      this.headMesh?.add(m);
      this.eyeGlows.push(m);
    }
  }

  /**
   * 找头：既高又靠前的那一撮顶点的质心。
   *
   * 只按高度取"最高的一撮"是不够的——九尾狐的九条尾巴比头还高，
   * 白泽的角、青鸾的翼尖同理，结果眼睛会长到尾巴上，而且因为那一撮
   * 顶点横跨整个尾扇，算出来的头宽是身体的两倍，眼睛半径跟着爆掉。
   * 加上"沿朝向靠前"这一维之后，四足、鸟形、鱼形都能落到真正的头上。
   */
  private findHead(meshes: THREE.Mesh[], lb: { min: THREE.Vector3; size: THREE.Vector3 }):
    { center: THREE.Vector3; width: number; depth: number } {
    // 采样一遍存下来：要做两轮（先量范围再打分），重扫九十万顶点不值当
    const xs: number[] = [];
    const ys: number[] = [];
    const zs: number[] = [];
    const v = new THREE.Vector3();
    for (const mesh of meshes) {
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      const stride = Math.max(1, Math.floor(pos.count / 8000));
      for (let i = 0; i < pos.count; i += stride) {
        v.fromBufferAttribute(pos, i);
        xs.push(v.x);
        ys.push(v.y);
        zs.push(v.z);
      }
    }
    const n = xs.length;
    if (n === 0) {
      const c = new THREE.Vector3(0, lb.min.y + lb.size.y * 0.9, 0);
      return { center: c, width: lb.size.x * 0.3, depth: lb.size.z * 0.3 };
    }

    // 第一轮：量出"沿朝向"这一维的范围，好把它归一化到和高度同一量纲
    let minF = Infinity;
    let maxF = -Infinity;
    for (let i = 0; i < n; i++) {
      const f = xs[i] * this.forwardLocal.x + ys[i] * this.forwardLocal.y + zs[i] * this.forwardLocal.z;
      if (f < minF) minF = f;
      if (f > maxF) maxF = f;
    }
    const fRange = Math.max(maxF - minF, 1e-4);
    const yRange = Math.max(lb.size.y, 1e-4);

    // 第二轮：高度与靠前程度各占一半
    const scores = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const f = xs[i] * this.forwardLocal.x + ys[i] * this.forwardLocal.y + zs[i] * this.forwardLocal.z;
      scores[i] = ((ys[i] - lb.min.y) / yRange) * 0.55 + ((f - minF) / fRange) * 0.45;
    }
    const sorted = Float64Array.from(scores).sort();
    const cut = sorted[Math.max(0, Math.floor(n * 0.94))];

    const center = new THREE.Vector3();
    let count = 0;
    let minSide = Infinity;
    let maxSide = -Infinity;
    let minFwd = Infinity;
    let maxFwd = -Infinity;
    for (let i = 0; i < n; i++) {
      if (scores[i] < cut) continue;
      center.x += xs[i];
      center.y += ys[i];
      center.z += zs[i];
      count++;
      const s = xs[i] * this.sideLocal.x + ys[i] * this.sideLocal.y + zs[i] * this.sideLocal.z;
      const f = xs[i] * this.forwardLocal.x + ys[i] * this.forwardLocal.y + zs[i] * this.forwardLocal.z;
      if (s < minSide) minSide = s;
      if (s > maxSide) maxSide = s;
      if (f < minFwd) minFwd = f;
      if (f > maxFwd) maxFwd = f;
    }
    if (count === 0) {
      const c = new THREE.Vector3(0, lb.min.y + lb.size.y * 0.9, 0);
      return { center: c, width: lb.size.x * 0.3, depth: lb.size.z * 0.3 };
    }
    center.divideScalar(count);
    return {
      center,
      width: Math.max(maxSide - minSide, lb.size.y * 0.05),
      depth: Math.max(maxFwd - minFwd, lb.size.y * 0.05),
    };
  }

  /** 溶解进度 0..1 */
  set dissolve(v: number) {
    if (!this.uniforms) return;
    this.uniforms.uDissolve.value = v;
    this.group.visible = v > 0.001;
  }

  get dissolve(): number {
    return this.uniforms?.uDissolve.value ?? 0;
  }

  /** 触发一次咆哮 */
  roar(): void {
    this.roarT = 0;
  }

  get roaring(): boolean {
    return this.roarT >= 0 && this.roarT < BEAST.roar.duration;
  }

  /** 共鸣态：朝掌心转头 */
  lookAt(dirX: number, dirY: number): void {
    this.targetYaw = clamp(dirX, -1, 1) * 0.62;
    this.targetPitch = clamp(-dirY, -1, 1) * 0.2;
    this.restT = 0;
  }

  /** 抓取拖动 */
  dragTo(x: number, y: number, z: number): void {
    this.targetPos.set(x, y, z);
    this.restT = 0;
  }

  releaseDrag(): void {
    this.targetPos.set(0, BEAST.hoverY, 0);
  }

  /** 抬爪：裂纹亮度骤增 */
  setClawRaise(t: number): void {
    if (!this.uniforms) return;
    this.uniforms.uCrack.value = 0.45 + t * 1.15;
    // 只有真的抬爪才算交互。主循环每帧都会调用这个方法（不抬时传 0），
    // 无条件重置的话空闲计时器永远是 0，神兽就再也进不了静息。
    if (t > 0.01) this.restT = 0;
  }

  update(dt: number, energy: number): void {
    if (!this.loaded || !this.uniforms) return;
    this.time += dt;
    const u = this.uniforms;
    u.uTime.value = this.time;
    u.uEnergy.value = energy;

    // 咆哮：膨胀 + 整体缩放脉冲，1.1 秒内走完
    if (this.roarT >= 0) {
      this.roarT += dt;
      const t = clamp01(this.roarT / BEAST.roar.duration);
      // 前 18% 猛冲，之后长尾回落
      const env = t < 0.18 ? t / 0.18 : Math.pow(1 - (t - 0.18) / 0.82, 2.2);
      u.uRoar.value = env * BEAST.roar.inflate * u.uBoundsSize.value.y;
      const s = 1 + env * BEAST.roar.scalePulse;
      this.group.scale.setScalar(s);
      if (this.roarT >= BEAST.roar.duration) {
        this.roarT = -1;
        u.uRoar.value = 0;
        this.group.scale.setScalar(1);
      }
    }

    // 游动：整体的极缓慢漂移。这是刚体位移，放在这里比放进顶点着色器
    // 便宜得多，而且不会把模型撕开。
    const t = this.time * BEAST.drift.speed;
    this.group.position.x = damp(this.group.position.x, this.targetPos.x + Math.sin(t * 1.7) * BEAST.drift.amplitude, 0.5, dt);
    this.group.position.y = damp(
      this.group.position.y,
      this.targetPos.y + Math.sin(t * 2.3 + 1.1) * BEAST.drift.amplitude * 0.7,
      0.5,
      dt,
    );
    this.group.position.z = damp(this.group.position.z, this.targetPos.z + Math.cos(t * 1.3) * BEAST.drift.amplitude * 0.6, 0.5, dt);

    // 朝向：阻尼跟随，绝不瞬时对齐——瞬时对齐读起来像鼠标跟随
    this.yawNow = damp(this.yawNow, this.targetYaw, 0.36, dt);
    this.pitchNow = damp(this.pitchNow, this.targetPitch, 0.42, dt);
    this.group.rotation.y = this.yawNow;
    this.group.rotation.x = this.pitchNow;

    // 静息：长时间无交互后闭眼
    this.restT += dt;

    // 眼光同步到发光球与点光源
    const glow = u.uEyeGlow.value;
    const hue = u.uEyeHue.value;
    for (const m of this.eyeGlows) {
      const mm = m.material as THREE.MeshBasicMaterial;
      mm.opacity = glow * 0.32;
      mm.color.setHex(COLOR.blood).lerp(new THREE.Color(COLOR.gold), hue);
    }
    // 头部坐标住在网格的 object space，所以换算必须从网格出发，
    // 从 pivot 出发会漏掉归一化时加在内层的那套缩放与平移。
    if (this.headMesh) {
      this.tmp.copy(this.headLocal);
      this.headMesh.localToWorld(this.tmp);
      this.headWorld.copy(this.tmp);
      this.group.worldToLocal(this.tmp);
      this.eyeLight.position.copy(this.tmp);
    }
    this.eyeLight.intensity = glow * 1.5;
    this.eyeLight.color.setHex(COLOR.blood).lerp(new THREE.Color(COLOR.gold), hue);
  }

  /** 距离上次交互过去了多久（秒） */
  get idleSeconds(): number {
    return this.restT;
  }

  /** 头部世界坐标，冲击波与音效定位用 */
  get headPosition(): THREE.Vector3 {
    return this.headWorld;
  }

  setEyes(glow: number, hue: number): void {
    if (!this.uniforms) return;
    this.uniforms.uEyeGlow.value = glow;
    this.uniforms.uEyeHue.value = hue;
  }
}

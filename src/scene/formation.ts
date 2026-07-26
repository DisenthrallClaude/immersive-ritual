/**
 * 阵法总成：把 L0~L5 装到一起，并把"手势状态"翻译成"各层怎么动"。
 *
 * 关键的时序约定：手势按 30fps 更新，渲染按 60fps 跑，这里所有对
 * 手势的响应都写成朝目标值的指数趋近（时间常数 60ms），
 * 于是渲染帧永远在补间、不会等追踪帧。绝不能把这段更新挂到
 * 追踪回调上——那样阵法就会以 30fps 一跳一跳地动。
 */

import * as THREE from 'three';
import { COLOR, FORMATION, RITE } from '../config';
import { damp } from '../core/tween';
import { clamp } from '../utils/math';
import { Ashes } from './ashes';
import { applyStoneMaterial } from './layers/altar';
import { EnergyCore } from './layers/core';
import { Floaters } from './layers/floaters';
import { makeRitualUniforms, OuterRing, RuneRing, SigilRing, TrigramLayer, type RitualUniforms } from './layers/rings';
import { Rift } from './rift';
import { Shards } from './shards';

/** 主循环每帧喂进来的驱动量 */
export interface FormationDrive {
  energy: number; // 0..1
  dormant: number; // 0..1
  backlash: number; // 0..1
  /** OPEN 展开量 0..1 */
  expand: number;
  /** FIST 收拢量 0..1 */
  collapse: number;
  /** POINT 对符文环转速的调制 -1..1 */
  pointBias: number;
  /** 整体自转速度倍率（休眠时降到 15%） */
  spinScale: number;
  /** 阵法整体不透明度（炸裂后归零） */
  opacity: number;
  /** 残余形态 0..1：共鸣态里阵法整体下沉，把上方让给神兽 */
  remnant: number;
}

export class Formation {
  readonly group = new THREE.Group();
  readonly shared: RitualUniforms = makeRitualUniforms();
  /** 祭坛与蜡烛共用的一组标量 uniform */
  readonly stone = {
    time: { value: 0 },
    energy: { value: 0 },
    backlash: { value: 0 },
  };

  readonly outer: OuterRing;
  readonly runes: RuneRing[];
  readonly trigram: TrigramLayer;
  readonly sigils: SigilRing;
  readonly core: EnergyCore;
  readonly ashes: Ashes;
  readonly shards: Shards;
  readonly rift: Rift;
  floaters: Floaters | null = null;

  private layerRoot = new THREE.Group();
  private altarRoot: THREE.Object3D | null = null;
  private ground: THREE.Mesh;
  private time = 0;

  // 平滑后的驱动量，避免手势的阶跃直接打到几何上
  private sExpand = 0;
  private sCollapse = 0;
  private sPoint = 0;
  private sSpin: number = FORMATION.dormant.spin;
  private sOpacity = 1;
  private sRemnant = 0;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();

  constructor() {
    this.group.add(this.layerRoot);

    // 承影地面：几乎全黑，唯一的作用是让跟随掌心的那盏光有地方落下影子
    this.ground = new THREE.Mesh(
      new THREE.CircleGeometry(11, 64),
      new THREE.MeshStandardMaterial({ color: 0x030304, roughness: 0.97, metalness: 0 }),
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.002;
    this.ground.receiveShadow = true;
    this.group.add(this.ground);

    this.outer = new OuterRing(this.shared);
    this.outer.mesh.position.y = FORMATION.height.outer;
    this.layerRoot.add(this.outer.mesh);

    this.runes = [0, 1, 2].map((i) => {
      const ring = new RuneRing(this.shared, i);
      ring.mesh.position.y = FORMATION.height.rune[i];
      this.layerRoot.add(ring.mesh);
      return ring;
    });

    this.trigram = new TrigramLayer(this.shared);
    this.trigram.mesh.position.y = FORMATION.height.trigram;
    this.layerRoot.add(this.trigram.mesh);

    this.sigils = new SigilRing(this.shared);
    this.sigils.mesh.position.y = FORMATION.height.sigils;
    this.group.add(this.sigils.mesh);

    this.core = new EnergyCore(this.shared);
    this.core.group.position.y = FORMATION.height.core;
    this.layerRoot.add(this.core.group);

    this.ashes = new Ashes();
    this.group.add(this.ashes.points);

    this.shards = new Shards();
    this.group.add(this.shards.points);

    this.rift = new Rift(this.shared);
    this.rift.mesh.position.set(0, 2.35, -0.6);
    this.group.add(this.rift.mesh);
  }

  attachAltar(root: THREE.Object3D): void {
    this.altarRoot = root;
    applyStoneMaterial(root, 0, this.stone);
    this.group.add(root);
  }

  attachFloaters(candleTemplate: THREE.Object3D | null): void {
    this.floaters = new Floaters(candleTemplate, this.stone);
    this.group.add(this.floaters.group);
  }

  update(dt: number, drive: FormationDrive, pixelRatio: number): void {
    this.time += dt;
    const tau = FORMATION.responseTau;
    this.sExpand = damp(this.sExpand, drive.expand, tau, dt);
    this.sCollapse = damp(this.sCollapse, drive.collapse, tau, dt);
    this.sPoint = damp(this.sPoint, drive.pointBias, tau * 1.6, dt);
    this.sSpin = damp(this.sSpin, drive.spinScale, 0.35, dt);
    this.sOpacity = damp(this.sOpacity, drive.opacity, 0.12, dt);
    this.sRemnant = damp(this.sRemnant, drive.remnant, 0.5, dt);

    const u = this.shared;
    u.uTime.value = this.time;
    u.uEnergy.value = drive.energy;
    u.uDormant.value = drive.dormant;
    u.uBacklash.value = drive.backlash;
    u.uOpacity.value = this.sOpacity;

    this.stone.time.value = this.time;
    this.stone.energy.value = drive.energy;
    this.stone.backlash.value = drive.backlash;

    // 展开/收拢：各层间距与半径一起变，才有"法阵被撑开"的体感
    const scale = 1 + this.sExpand * (FORMATION.expandScale - 1) - this.sCollapse * (1 - FORMATION.collapseScale);
    this.layerRoot.scale.setScalar(scale);
    // 收拢时整层往核心沉一点，展开时抬起来
    this.layerRoot.position.y = -this.sCollapse * 0.18 + this.sExpand * 0.12 - this.sRemnant * 0.62;

    this.outer.update(dt, 1 + this.sExpand * 0.22, this.sSpin);
    for (let i = 0; i < this.runes.length; i++) {
      this.runes[i].update(dt, i, this.sSpin, this.sPoint * (i === 1 ? 2.4 : 0.6));
    }
    this.trigram.update(dt, this.sSpin);
    this.sigils.update(dt);
    this.core.update(dt, drive.energy, this.sCollapse, this.sSpin);
    this.floaters?.update(dt, this.time, 1 + this.sExpand * 0.35 - this.sCollapse * 0.3, this.sSpin);
    this.ashes.update(dt, drive.energy, drive.dormant, pixelRatio);
    this.shards.update(dt, pixelRatio);
  }

  get pulse(): number {
    return this.core.pulse;
  }

  /**
   * 捏合锁定：找到离捏合点最近的一枚符文并点亮。
   * 返回被锁的世界坐标，供音频与灰烬定位；没锁到返回 null。
   */
  lockNearestRune(worldPoint: THREE.Vector3, out: THREE.Vector3): boolean {
    let bestRing = -1;
    let bestDist = Infinity;
    let bestIdx = 0;
    for (let i = 0; i < this.runes.length; i++) {
      const ring = this.runes[i];
      const idx = ring.nearestRune(worldPoint, this.tmp);
      ring.lock(idx, this.tmp2);
      const d = this.tmp2.distanceTo(worldPoint);
      if (d < bestDist) {
        bestDist = d;
        bestRing = i;
        bestIdx = idx;
      }
      // lock 会立刻点亮，先撤销，等选出最近的再点
      ring.lock(-1, this.tmp2);
    }
    if (bestRing < 0) return false;
    this.runes[bestRing].lock(bestIdx, out);
    this.trigram.emphasize(bestIdx % 8);
    return true;
  }

  /** 阵法炸裂：各层瞬间消失，碎片接管 */
  shatter(origin: THREE.Vector3): void {
    this.shards.burst(origin);
    this.ashes.blast(origin, 1);
    this.floaters?.scatter(0.6);
    this.sOpacity = 0;
    this.shared.uOpacity.value = 0;
  }

  /** 觉醒之后阵法以残余形态在神兽下方重新聚拢 */
  gatherRemnant(): void {
    this.layerRoot.visible = true;
    for (const r of this.runes) r.mesh.visible = true;
  }

  setLayersVisible(v: boolean): void {
    this.layerRoot.visible = v;
  }

  /** 熄灭：全部符印灭掉 */
  extinguish(): void {
    this.sigils.setLitCount(0);
  }

  /**
   * 按能量百分比点亮符印。
   * 熄灭是有代价的：每灭掉一枚就从它的位置溅一小撮灰烬出去，
   * 反噬因此不只是"条变短了"，而是看得见有东西被烧掉了。
   */
  syncSigils(energy01: number): void {
    const want = Math.round(energy01 * RITE.sigilCount);
    const had = this.sigils.litCount();
    if (want < had) {
      this.sigils.positionOf(Math.max(0, want), this.tmp);
      this.ashes.blast(this.tmp, 0.14);
    }
    this.sigils.setLitCount(want);
  }

  /** 冲击波把浮游物与灰烬一起吹开 */
  shockwave(origin: THREE.Vector3, strength = 0.8): void {
    this.ashes.blast(origin, strength);
    this.floaters?.scatter(strength * 0.25);
  }

  get altar(): THREE.Object3D | null {
    return this.altarRoot;
  }

  /** 反噬时把地面也染红一点，让"渗血"从屏幕边缘一直连到脚下 */
  setGroundBlood(t: number): void {
    const m = this.ground.material as THREE.MeshStandardMaterial;
    m.color.setHex(0x030304).lerp(new THREE.Color(COLOR.blood).multiplyScalar(0.22), clamp(t, 0, 1));
  }
}

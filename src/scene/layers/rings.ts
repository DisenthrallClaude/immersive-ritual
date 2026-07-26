/**
 * 阵法的平面层：L1 外环、L2 符文环 ×3、L3 卦象层、以及底座的十二符印。
 *
 * 全部是同一种东西——一张贴在 XZ 面上的方片，靠 SDF 在片元里画线。
 * 用几何体画线会在两端出问题：拉近了是锯齿，推远了会闪。SDF 的线宽
 * 定义在像素域，无级缩放都是稳定的一像素半，而且边缘发光可以精确控制。
 */

import * as THREE from 'three';
import { COLOR, FORMATION, RITE } from '../../config';
import { SH } from '../../shaders';
import { runeAtlasTexture } from '../assets';

/** 各层共有的状态 uniform，主循环统一喂 */
export interface RitualUniforms {
  uTime: { value: number };
  uEnergy: { value: number };
  uDormant: { value: number };
  uBacklash: { value: number };
  uOpacity: { value: number };
  uGold: { value: THREE.Color };
  uBlood: { value: THREE.Color };
  uBone: { value: THREE.Color };
}

export function makeRitualUniforms(): RitualUniforms {
  return {
    uTime: { value: 0 },
    uEnergy: { value: 0 },
    uDormant: { value: 1 },
    uBacklash: { value: 0 },
    uOpacity: { value: 1 },
    uGold: { value: new THREE.Color(COLOR.gold) },
    uBlood: { value: new THREE.Color(COLOR.blood) },
    uBone: { value: new THREE.Color(COLOR.bone) },
  };
}

function planeFor(radius: number): THREE.PlaneGeometry {
  // 分段数只为顶点着色器里的低频起伏服务，32 段足够，再多是浪费
  return new THREE.PlaneGeometry(radius * 2, radius * 2, 32, 32);
}

/** 所有平面层的公共装配：躺平、加性混合、不写深度 */
function makeLayer(
  radius: number,
  fragmentShader: string,
  extra: Record<string, THREE.IUniform>,
  shared: RitualUniforms,
  warp: number,
): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...(shared as unknown as Record<string, THREE.IUniform>),
      uWarp: { value: warp },
      uRadius: { value: radius },
      ...extra,
    },
    vertexShader: SH.planeVert,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    // 加性混合：阵法是"光"，不是贴在空间里的纸
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: true,
  });
  const mesh = new THREE.Mesh(planeFor(radius), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.frustumCulled = false;
  return mesh;
}

export class OuterRing {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor(shared: RitualUniforms) {
    this.mesh = makeLayer(
      FORMATION.radius.outer,
      SH.outerRing,
      { uExpand: { value: 1 }, uSeed: { value: 0.37 } },
      shared,
      0.035,
    );
    this.mat = this.mesh.material as THREE.ShaderMaterial;
  }

  update(dt: number, expand: number, spinScale: number): void {
    this.mesh.rotation.z -= FORMATION.spin.outer * spinScale * dt;
    this.mat.uniforms.uExpand.value = expand;
  }
}

export class RuneRing {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  /** 本环符文数量，锁定判定要用 */
  readonly count: number;
  /** 本环半径，用来把符文序号换算回世界坐标 */
  private readonly radius: number;

  constructor(shared: RitualUniforms, index: number) {
    const radius = FORMATION.radius.rune[index];
    this.radius = radius;
    this.count = 18 - index * 3;
    this.mesh = makeLayer(
      radius,
      SH.runeRing,
      {
        uAtlas: { value: runeAtlasTexture() },
        uGrid: { value: FORMATION.runeAtlas.grid },
        uCount: { value: this.count },
        uSeed: { value: 0.19 + index * 0.41 },
        uBandWidth: { value: 0.2 - index * 0.018 },
        uBandRadius: { value: 0.78 },
        uLockIndex: { value: -1 },
        uLockPulse: { value: 0 },
      },
      shared,
      0.05,
    );
    this.mat = this.mesh.material as THREE.ShaderMaterial;
  }

  update(dt: number, index: number, spinScale: number, pointBias: number): void {
    const base = FORMATION.spin.rune[index];
    this.mesh.rotation.z -= base * spinScale * (1 + pointBias) * dt;
    // 锁定脉冲自行衰减，这样"锁上"是一下闪光而不是常亮
    const u = this.mat.uniforms;
    if (u.uLockPulse.value > 0) {
      u.uLockPulse.value = Math.max(0, u.uLockPulse.value - dt * 0.85);
      if (u.uLockPulse.value <= 0) u.uLockIndex.value = -1;
    }
  }

  /** 锁定某一枚符文，返回它在世界空间里的位置（供粒子/音效定位） */
  lock(runeIndex: number, out: THREE.Vector3): void {
    const u = this.mat.uniforms;
    u.uLockIndex.value = runeIndex;
    u.uLockPulse.value = 1;
    const ang = ((runeIndex + 0.5) / this.count) * Math.PI * 2 - Math.PI;
    // 必须用本环自己的半径。写死成第一环的半径会让内两环报出偏外的位置，
    // 于是"离捏合点最近"永远选中最外环。
    const r = this.radius * (this.mat.uniforms.uBandRadius.value as number);
    out.set(Math.cos(ang) * r, 0, Math.sin(ang) * r);
    this.mesh.localToWorld(out);
  }

  /** 屏幕上离给定世界坐标最近的符文序号 */
  nearestRune(worldPoint: THREE.Vector3, tmp: THREE.Vector3): number {
    tmp.copy(worldPoint);
    this.mesh.worldToLocal(tmp);
    // 平面本地空间：x 右、y 上（因为整片被绕 X 转了 -90°）
    const ang = Math.atan2(tmp.y, tmp.x) + Math.PI;
    return Math.floor((ang / (Math.PI * 2)) * this.count) % this.count;
  }
}

export class TrigramLayer {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private nutation = 0;

  constructor(shared: RitualUniforms) {
    this.mesh = makeLayer(
      FORMATION.radius.trigram,
      SH.trigram,
      { uSeed: { value: 0.73 }, uActive: { value: -1 } },
      shared,
      0.06,
    );
    this.mat = this.mesh.material as THREE.ShaderMaterial;
  }

  update(dt: number, spinScale: number): void {
    this.mesh.rotation.z -= FORMATION.spin.trigram * spinScale * dt;
    // 章动：倾角本身在缓慢画圈，比单纯自转更像一枚悬着的罗盘
    this.nutation += dt * 0.23 * spinScale;
    const tilt = (FORMATION.trigramTilt * Math.PI) / 180;
    this.mesh.rotation.x = -Math.PI / 2 + Math.sin(this.nutation) * tilt;
    this.mesh.rotation.y = Math.cos(this.nutation * 0.77) * tilt * 0.55;
  }

  emphasize(index: number): void {
    this.mat.uniforms.uActive.value = index;
  }
}

/**
 * 底座周围的十二枚符印 —— 能量进度的实体化。
 * 做成矩形进度条会让整个画面瞬间"变成一个网页"。
 */
export class SigilRing {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private lit = new Float32Array(RITE.sigilCount);
  private ember = new Float32Array(RITE.sigilCount);

  constructor(shared: RitualUniforms) {
    this.mesh = makeLayer(
      FORMATION.radius.outer * 0.62,
      SH.sigilRing,
      {
        uAtlas: { value: runeAtlasTexture() },
        uGrid: { value: FORMATION.runeAtlas.grid },
        uCount: { value: RITE.sigilCount },
        uSeed: { value: 0.53 },
        uBandRadius: { value: 0.82 },
        uBandWidth: { value: 0.22 },
        uLit0: { value: new THREE.Vector4() },
        uLit1: { value: new THREE.Vector4() },
        uLit2: { value: new THREE.Vector4() },
        uEmber0: { value: new THREE.Vector4() },
        uEmber1: { value: new THREE.Vector4() },
        uEmber2: { value: new THREE.Vector4() },
      },
      shared,
      0.012,
    );
    this.mat = this.mesh.material as THREE.ShaderMaterial;
  }

  /** 点亮到第 n 枚（含），其余熄灭；熄灭的会溅出余烬 */
  setLitCount(n: number): void {
    for (let i = 0; i < RITE.sigilCount; i++) {
      const want = i < n ? 1 : 0;
      if (this.lit[i] > 0.5 && want === 0) this.ember[i] = 1;
      this.lit[i] = want;
    }
  }

  litCount(): number {
    let c = 0;
    for (let i = 0; i < RITE.sigilCount; i++) if (this.lit[i] > 0.5) c++;
    return c;
  }

  update(dt: number): void {
    const u = this.mat.uniforms;
    for (let g = 0; g < 3; g++) {
      const litVec = u[`uLit${g}`].value as THREE.Vector4;
      const embVec = u[`uEmber${g}`].value as THREE.Vector4;
      litVec.set(this.lit[g * 4], this.lit[g * 4 + 1], this.lit[g * 4 + 2], this.lit[g * 4 + 3]);
      embVec.set(this.ember[g * 4], this.ember[g * 4 + 1], this.ember[g * 4 + 2], this.ember[g * 4 + 3]);
    }
    for (let i = 0; i < RITE.sigilCount; i++) {
      if (this.ember[i] > 0) this.ember[i] = Math.max(0, this.ember[i] - dt * 1.6);
    }
    this.mesh.rotation.z += dt * 0.008;
  }

  /** 第 i 枚符印的世界坐标，给灰烬发射用 */
  positionOf(i: number, out: THREE.Vector3): void {
    const ang = ((i + 0.5) / RITE.sigilCount) * Math.PI * 2 - Math.PI;
    const r = FORMATION.radius.outer * 0.62 * 0.82;
    out.set(Math.cos(ang) * r, 0, Math.sin(ang) * r);
    this.mesh.localToWorld(out);
  }
}

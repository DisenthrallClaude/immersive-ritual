/**
 * L0 祭坛：全场唯一绝对静止、且唯一接收阴影的东西。
 *
 * 它的价值不在自己好看，而在于给"手的影子"提供一块可投射的石面。
 * 没有这块面，跟随掌心的那盏光就无处可落，整个空间会退回成平面特效。
 *
 * 材质走的是与神兽同一套思路：不换贴图，只把色相压进四色体系，
 * 再程序化长出苔藓、血迹与刻痕。
 */

import * as THREE from 'three';
import { COLOR } from '../../config';
import { PATCH } from '../../shaders';
import { localBounds, meshesOf } from '../assets';

export interface AltarUniforms {
  uTime: { value: number };
  uEnergy: { value: number };
  uBacklash: { value: number };
  uFlame: { value: number };
  uGold: { value: THREE.Color };
  uBlood: { value: THREE.Color };
  uBone: { value: THREE.Color };
  uBoundsMin: { value: THREE.Vector3 };
  uBoundsSize: { value: THREE.Vector3 };
}

/**
 * 把一具 GLB 的 MeshStandardMaterial 就地改造成"仪式石"。
 * 用 onBeforeCompile 注入而不是整体换成 ShaderMaterial，是为了
 * 保住 three 的 PBR 光照与阴影管线——阴影正是这一层存在的理由。
 */
export function applyStoneMaterial(
  root: THREE.Object3D,
  flame: number,
  shared: { time: { value: number }; energy: { value: number }; backlash: { value: number } },
): AltarUniforms {
  const meshes = meshesOf(root);
  const lb = localBounds(meshes);
  const u: AltarUniforms = {
    uTime: shared.time,
    uEnergy: shared.energy,
    uBacklash: shared.backlash,
    uFlame: { value: flame },
    uGold: { value: new THREE.Color(COLOR.gold) },
    uBlood: { value: new THREE.Color(COLOR.blood) },
    uBone: { value: new THREE.Color(COLOR.bone) },
    uBoundsMin: { value: lb.min },
    uBoundsSize: { value: lb.size },
  };

  for (const mesh of meshes) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      std.envMapIntensity = 0.25;
      // 原模型多半是偏金属的铜/漆材质，压掉之后才像石头
      std.metalness = 0.05;
      std.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, u);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>\n${PATCH.altar.vertexPars}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>\n${PATCH.altar.vertexBody}`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\n${PATCH.altar.fragmentPars}`)
          .replace('#include <map_fragment>', `#include <map_fragment>\n${PATCH.altar.fragmentAlbedo}`)
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>\n${PATCH.altar.fragmentRoughness}`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>\n${PATCH.altar.fragmentEmissive}`,
          );
      };
      // 改了 onBeforeCompile 必须换 key，否则 three 会复用旧程序
      std.customProgramCacheKey = () => `ritual-stone-${flame}`;
      std.needsUpdate = true;
    }
  }
  return u;
}

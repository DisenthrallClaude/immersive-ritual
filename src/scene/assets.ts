/**
 * 资源装载：GLB 模型与程序化贴图。
 *
 * 模型走 meshopt 压缩版（public/models/opt），原始未压缩版留在
 * public/models 下作为兜底。原始档单个 65~90MB、贴图是 4K PNG，
 * 直接上网页是不可接受的；压过之后单只神兽约 9MB、贴图 2K WebP，
 * 肉眼几乎无损。
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { BEAST, FORMATION } from '../config';
import { ashSprite, runeAtlas, talismanTexture } from '../utils/textures';

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

export interface LoadProgress {
  (fraction: number): void;
}

/** 载入一个模型；压缩版失败时退回未压缩版 */
export async function loadModel(name: string, onProgress?: LoadProgress): Promise<GLTF> {
  try {
    return await load(`${BEAST.dir}${name}.glb`, onProgress);
  } catch {
    return await load(`${BEAST.fallbackDir}${name}.glb`, onProgress);
  }
}

function load(url: string, onProgress?: LoadProgress): Promise<GLTF> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      resolve,
      (evt) => {
        if (onProgress && evt.total > 0) onProgress(evt.loaded / evt.total);
      },
      reject,
    );
  });
}

let runeTex: THREE.CanvasTexture | null = null;
let ashTex: THREE.CanvasTexture | null = null;
let talismanTex: THREE.CanvasTexture | null = null;

export function runeAtlasTexture(): THREE.CanvasTexture {
  if (!runeTex) {
    const cv = runeAtlas(FORMATION.runeAtlas.grid, FORMATION.runeAtlas.cell);
    runeTex = new THREE.CanvasTexture(cv);
    runeTex.colorSpace = THREE.SRGBColorSpace;
    runeTex.minFilter = THREE.LinearMipmapLinearFilter;
    runeTex.magFilter = THREE.LinearFilter;
    runeTex.anisotropy = 4;
    runeTex.generateMipmaps = true;
    runeTex.needsUpdate = true;
  }
  return runeTex;
}

export function ashTexture(): THREE.CanvasTexture {
  if (!ashTex) {
    ashTex = new THREE.CanvasTexture(ashSprite(64));
    ashTex.colorSpace = THREE.SRGBColorSpace;
  }
  return ashTex;
}

export function talismanMap(): THREE.CanvasTexture {
  if (!talismanTex) {
    talismanTex = new THREE.CanvasTexture(talismanTexture(128, 384));
    talismanTex.colorSpace = THREE.SRGBColorSpace;
    talismanTex.anisotropy = 4;
  }
  return talismanTex;
}

/**
 * 把模型归一化：居中、按目标高度缩放、底面落到 y=0、朝向修正。
 * 返回归一化后的包围盒信息，着色器用它做部位加权和溶解梯度。
 */
export interface Normalized {
  root: THREE.Object3D;
  boundsMin: THREE.Vector3;
  boundsSize: THREE.Vector3;
  /** 归一化之后的整体缩放，位移类的着色器参数要按它换算 */
  scale: number;
}

export function normalizeModel(gltf: GLTF, targetHeight: number, yawDeg: number, extraScale = 1): Normalized {
  const root = gltf.scene;
  root.updateWorldMatrix(true, true);

  // 先按修正角旋转，再量包围盒——顺序反了会让 XZ 居中偏掉
  const pivot = new THREE.Group();
  pivot.add(root);
  root.rotation.y = (yawDeg * Math.PI) / 180;
  pivot.updateWorldMatrix(true, true);

  const box = new THREE.Box3().setFromObject(pivot);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const scale = (targetHeight / Math.max(size.y, 1e-4)) * extraScale;
  root.scale.multiplyScalar(scale);
  // 居中 XZ、底面贴地
  root.position.x -= center.x * scale;
  root.position.z -= center.z * scale;
  root.position.y -= box.min.y * scale;
  pivot.updateWorldMatrix(true, true);

  const finalBox = new THREE.Box3().setFromObject(pivot);
  const finalSize = new THREE.Vector3();
  finalBox.getSize(finalSize);

  return { root: pivot, boundsMin: finalBox.min.clone(), boundsSize: finalSize, scale };
}

/** 取模型里所有的网格 */
export function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
}

/**
 * 局部空间的包围盒（不含节点变换），着色器里的 vLocalPos 用的是
 * 顶点原始坐标，所以部位加权必须拿这个盒子而不是世界盒子。
 */
export function localBounds(meshes: THREE.Mesh[]): { min: THREE.Vector3; size: THREE.Vector3 } {
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (const m of meshes) {
    m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox!;
    min.min(b.min);
    max.max(b.max);
  }
  if (!Number.isFinite(min.x)) {
    min.set(-1, -1, -1);
    max.set(1, 1, 1);
  }
  return { min: min.clone(), size: max.clone().sub(min) };
}

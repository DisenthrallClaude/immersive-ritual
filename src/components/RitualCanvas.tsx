"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export type RitualGesture = "sleep" | "open" | "fist" | "point" | "pinch" | "circle";

export interface RitualSignal {
  gesture: RitualGesture;
  handVisible: number;
  handX: number;
  handY: number;
  openness: number;
  rotation: number;
  energy: number;
  lockLayer: number;
  lockPulse: number;
  mechanismPulse: number;
  awakened: boolean;
  roarPulse: number;
}

interface RitualCanvasProps {
  signalRef: React.RefObject<RitualSignal>;
}

/* ============================================================
 * Color palette — original 3 colors + stone for refined models
 * ============================================================ */
const GOLD = 0xc9a961;
const BLOOD = 0x8b0000;
const BLOOD_BRIGHT = 0xbd1717;
const BONE = 0xe8e8e8;
const STONE_DARK = 0x2a2620;
const STONE_LIGHT = 0x44392a;

/* ============================================================
 * Geometry helpers — EXACTLY as original
 * ============================================================ */

function lineLoop(
  points: THREE.Vector3[],
  color: number,
  opacity: number,
  dashed = false,
) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const material = dashed
    ? new THREE.LineDashedMaterial({
        color,
        transparent: true,
        opacity,
        dashSize: 0.11,
        gapSize: 0.07,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    : new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
  const line = new THREE.LineLoop(geometry, material);
  if (dashed) line.computeLineDistances();
  return line;
}

function circlePoints(radius: number, count = 128, wobble = 0) {
  return Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2;
    const r = radius + Math.sin(angle * 12) * wobble;
    return new THREE.Vector3(Math.cos(angle) * r, Math.sin(angle) * r, 0);
  });
}

function starPoints(outer: number, inner: number, points = 12) {
  return Array.from({ length: points * 2 }, (_, index) => {
    const angle = (index / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const radius = index % 2 === 0 ? outer : inner;
    return new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
  });
}

/**
 * makeRuneTexture — original texture, but with TEXT REMOVED.
 * Replaces Chinese/astrological characters with pure geometric sigils
 * (diamond / circle / square / triangle / 6-point star) at the same positions.
 */
function makeRuneTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);
  ctx.clearRect(0, 0, 1024, 1024);
  ctx.translate(512, 512);

  const stroke = "rgba(201,169,97,.92)";
  const shadow = "rgba(201,169,97,.75)";

  // 16 sigils around the ring (originally Chinese/astrology chars)
  const sigilCount = 16;
  for (let i = 0; i < sigilCount; i += 1) {
    const angle = (i / sigilCount) * Math.PI * 2;
    ctx.save();
    ctx.rotate(angle);
    ctx.translate(0, -393);
    ctx.rotate(-angle);
    ctx.strokeStyle = stroke;
    ctx.fillStyle = stroke;
    ctx.shadowColor = shadow;
    ctx.shadowBlur = 12;
    ctx.lineWidth = 2;
    const kind = i % 5;
    const sz = 18;
    if (kind === 0) {
      // Diamond
      ctx.beginPath();
      ctx.moveTo(0, -sz);
      ctx.lineTo(sz, 0);
      ctx.lineTo(0, sz);
      ctx.lineTo(-sz, 0);
      ctx.closePath();
      ctx.stroke();
    } else if (kind === 1) {
      // Circle with center dot
      ctx.beginPath();
      ctx.arc(0, 0, sz, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 3, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 2) {
      // Square
      ctx.strokeRect(-sz, -sz, sz * 2, sz * 2);
    } else if (kind === 3) {
      // Triangle pointing up
      ctx.beginPath();
      ctx.moveTo(0, -sz);
      ctx.lineTo(sz * 0.87, sz * 0.5);
      ctx.lineTo(-sz * 0.87, sz * 0.5);
      ctx.closePath();
      ctx.stroke();
    } else {
      // 6-point star (two overlapping triangles)
      ctx.beginPath();
      ctx.moveTo(0, -sz);
      ctx.lineTo(sz * 0.87, sz * 0.5);
      ctx.lineTo(-sz * 0.87, sz * 0.5);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, sz);
      ctx.lineTo(sz * 0.87, -sz * 0.5);
      ctx.lineTo(-sz * 0.87, -sz * 0.5);
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * makeScrollTexture — original scroll texture, but TEXT REMOVED.
 * Replaces 敕/令 characters with geometric sigil marks.
 */
function makeScrollTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 160;
  canvas.height = 400;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);
  const gradient = ctx.createLinearGradient(0, 0, 160, 0);
  gradient.addColorStop(0, "#443921");
  gradient.addColorStop(0.15, "#b49a62");
  gradient.addColorStop(0.5, "#75603b");
  gradient.addColorStop(0.85, "#a18a56");
  gradient.addColorStop(1, "#342a19");
  ctx.fillStyle = gradient;
  ctx.fillRect(9, 0, 142, 400);
  ctx.strokeStyle = "rgba(90,0,0,.8)";
  ctx.lineWidth = 4;
  for (let y = 45; y < 360; y += 45) {
    ctx.beginPath();
    ctx.moveTo(47 + Math.sin(y) * 9, y);
    ctx.lineTo(110 + Math.cos(y * 2) * 13, y + 15);
    ctx.stroke();
  }
  // Replace 敕/令 characters with geometric sigil stamps
  ctx.fillStyle = "rgba(60,0,0,.88)";
  ctx.strokeStyle = "rgba(60,0,0,.88)";
  // Top sigil — concentric circles with cross
  ctx.save();
  ctx.translate(80, 115);
  ctx.beginPath();
  ctx.arc(0, 0, 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-22, 0);
  ctx.lineTo(22, 0);
  ctx.moveTo(0, -22);
  ctx.lineTo(0, 22);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Bottom sigil — 8-point star
  ctx.save();
  ctx.translate(80, 250);
  ctx.beginPath();
  ctx.arc(0, 0, 22, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * 18, Math.sin(a) * 18);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createFilament(seed: number) {
  const points: THREE.Vector3[] = [];
  for (let index = 0; index < 9; index += 1) {
    const phase = seed + index * 0.61;
    const radius = 0.7 + index * 0.31;
    points.push(
      new THREE.Vector3(
        Math.cos(phase) * radius,
        Math.sin(phase) * radius,
        Math.sin(phase * 2.7) * 0.18 + 0.2,
      ),
    );
  }
  const curve = new THREE.CatmullRomCurve3(points);
  const geometry = new THREE.TubeGeometry(curve, 80, 0.008, 5, false);
  const material = new THREE.MeshBasicMaterial({
    color: BLOOD,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  return new THREE.Mesh(geometry, material);
}

/* ============================================================
 * REFINED 3D model builders
 * Every model has base at y=0, extends only upward (+Y),
 * uses properly tapered sub-meshes — no clipping, no random stacking.
 * ============================================================ */

/* ============================================================
 * GLB model loading helpers
 * The altar, candles and divine beasts are now loaded from the
 * user-supplied .glb assets. Each loaded model is normalized so
 * its base sits at y=0, it is centered on the horizontal plane,
 * and its largest dimension matches `targetSize`.
 * ============================================================ */

/** Divine beast models — one is chosen at random per page load. */
const BEAST_MODELS = [
  "fuzhu", "jiuweihu", "qilin", "qingluan", "qiongqi",
  "taowu", "wenyao", "zhuque", "baize", "feilian",
];

function loadGLB(url: string): Promise<THREE.Group> {
  return new Promise((resolve, reject) => {
    new GLTFLoader().load(
      url,
      (gltf) => resolve(gltf.scene),
      undefined,
      (err) => reject(err),
    );
  });
}

/**
 * Wrap a loaded model in a group whose origin sits at the
 * horizontal center and vertical base of the model, then scale it
 * so its largest dimension equals `targetSize`. The returned group
 * can be cloned and positioned freely.
 */
function prepareModel(src: THREE.Group, targetSize: number): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.add(src);
  const box0 = new THREE.Box3().setFromObject(src);
  const size0 = new THREE.Vector3();
  box0.getSize(size0);
  const maxDim = Math.max(size0.x, size0.y, size0.z, 0.001);
  src.scale.setScalar(targetSize / maxDim);
  // Recompute the bounding box after scaling, then offset the inner
  // model so the wrapper origin is at the horizontal center / base.
  const box = new THREE.Box3().setFromObject(src);
  const center = new THREE.Vector3();
  box.getCenter(center);
  src.position.x -= center.x;
  src.position.z -= center.z;
  src.position.y -= box.min.y;
  return wrapper;
}

function enableShadows(obj: THREE.Object3D) {
  obj.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => {
        if ("envMapIntensity" in m) (m as THREE.MeshStandardMaterial).envMapIntensity = 1.0;
      });
    }
  });
}

/**
 * 方尖碑 (Obelisk) — placed at intercardinal positions
 * Square base (2 layers) + 8-sided tapered shaft + 4 face panels + rune band + pyramid cap + glowing tip
 * Total height ~2.6
 */
function buildObelisk(faceTexture: THREE.Texture) {
  const group = new THREE.Group();
  const stone = new THREE.MeshStandardMaterial({
    color: 0x8a7860, roughness: 0.88, metalness: 0.08, flatShading: true,
    emissive: 0x4a3820, emissiveIntensity: 0.45,
  });
  const darkStone = new THREE.MeshStandardMaterial({
    color: 0x6a5840, roughness: 0.92, metalness: 0.06, flatShading: true,
    emissive: 0x3a2810, emissiveIntensity: 0.5,
  });

  // Stepped square base (2 layers)
  const base1 = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.16, 0.72), darkStone);
  base1.position.y = 0.08; base1.castShadow = true; base1.receiveShadow = true;
  group.add(base1);
  const base2 = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.12, 0.58), stone);
  base2.position.y = 0.22; base2.castShadow = true; base2.receiveShadow = true;
  group.add(base2);

  // Octagonal tapered shaft (8 sides)
  const shaftHeight = 1.85;
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.22, shaftHeight, 8),
    stone,
  );
  shaft.position.y = 0.28 + shaftHeight / 2;
  shaft.castShadow = true;
  group.add(shaft);

  // 4 face panels on cardinal faces (text-free geometric sigil texture)
  const panelMat = new THREE.MeshBasicMaterial({
    map: faceTexture, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const panelHeight = 1.4;
  const panelY = 0.55 + panelHeight / 2;
  const shaftRadius = 0.175;
  const panelWidth = 0.22;
  for (let i = 0; i < 4; i += 1) {
    const angle = (i / 4) * Math.PI * 2;
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(panelWidth, panelHeight),
      panelMat.clone(),
    );
    panel.position.set(
      Math.cos(angle) * shaftRadius,
      panelY,
      Math.sin(angle) * shaftRadius,
    );
    panel.rotation.y = -angle + Math.PI / 2;
    group.add(panel);
  }

  // Glowing rune band (torus around shaft)
  const runeBand = new THREE.Mesh(
    new THREE.TorusGeometry(0.17, 0.012, 6, 16),
    new THREE.MeshBasicMaterial({
      color: GOLD, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending,
    }),
  );
  runeBand.position.y = 1.5;
  runeBand.rotation.x = Math.PI / 2;
  group.add(runeBand);
  group.userData.runeBand = runeBand;

  // Pyramid capstone (gold)
  const cap = new THREE.Mesh(
    new THREE.ConeGeometry(0.17, 0.32, 4),
    new THREE.MeshStandardMaterial({
      color: 0x705d33, roughness: 0.4, metalness: 0.8, flatShading: true,
      emissive: GOLD, emissiveIntensity: 0.15,
    }),
  );
  cap.position.y = 0.28 + shaftHeight + 0.16;
  cap.rotation.y = Math.PI / 4;
  cap.castShadow = true;
  group.add(cap);

  // Glowing tip
  const tip = new THREE.Mesh(
    new THREE.SphereGeometry(0.025, 8, 8),
    new THREE.MeshBasicMaterial({ color: GOLD, blending: THREE.AdditiveBlending, transparent: true }),
  );
  tip.position.y = 0.28 + shaftHeight + 0.34;
  group.add(tip);
  group.userData.tip = tip;

  return group;
}

/**
 * 悬挂符咒 (Hanging Talisman) — text-free, geometric sigil paper
 * Wooden rod + 2 strings + yellow paper + 3 red tassels
 * Top of rod at y=0, paper hangs downward
 */
function buildHangingTalisman(paperTexture: THREE.Texture) {
  const group = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x3a2418, roughness: 0.85 });
  const stringMat = new THREE.MeshBasicMaterial({ color: 0x705d33 });

  // Top wooden rod (horizontal)
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.6, 8), woodMat);
  rod.rotation.z = Math.PI / 2;
  rod.position.y = 0;
  group.add(rod);

  // End caps
  for (const side of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), woodMat);
    cap.position.set(side * 0.30, 0, 0);
    group.add(cap);
  }

  // 2 suspension strings
  for (const side of [-0.28, 0.28]) {
    const string = new THREE.Mesh(
      new THREE.CylinderGeometry(0.005, 0.005, 0.3, 4),
      stringMat,
    );
    string.position.set(side, 0.15, 0);
    group.add(string);
  }

  // Paper talisman (text-free texture)
  const paper = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.78),
    new THREE.MeshStandardMaterial({
      map: paperTexture, transparent: true, opacity: 0.95,
      roughness: 0.95, side: THREE.DoubleSide,
    }),
  );
  paper.position.set(0, -0.45, 0);
  group.add(paper);
  group.userData.paper = paper;

  // 3 red tassels
  const tasselMat = new THREE.MeshBasicMaterial({ color: BLOOD_BRIGHT });
  for (const x of [-0.12, 0, 0.12]) {
    const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 4), tasselMat);
    tassel.position.set(x, -0.93, 0);
    group.add(tassel);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6), tasselMat);
    tip.position.set(x, -1.02, 0);
    group.add(tip);
  }

  return group;
}

/**
 * 骨头堆 (Bone Cluster) — 5 radial bones + skull on top
 * Base at y=0, top at y~0.3
 */
function buildBoneCluster() {
  const group = new THREE.Group();
  const boneMat = new THREE.MeshStandardMaterial({ color: 0xb7b0a0, roughness: 0.86, flatShading: true });

  // 5 long bones radiating outward
  for (let i = 0; i < 5; i += 1) {
    const angle = (i / 5) * Math.PI * 2;
    const bone = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.05, 0.5, 6),
      boneMat,
    );
    bone.position.set(Math.cos(angle) * 0.12, 0.025, Math.sin(angle) * 0.12);
    bone.rotation.z = Math.PI / 2;
    bone.rotation.y = -angle;
    bone.castShadow = true;
    group.add(bone);
    // Bone ends
    const endA = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), boneMat);
    endA.position.set(Math.cos(angle) * 0.35, 0.025, Math.sin(angle) * 0.35);
    group.add(endA);
    const endB = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), boneMat);
    endB.position.set(Math.cos(angle) * -0.10, 0.025, Math.sin(angle) * -0.10);
    group.add(endB);
  }

  // Skull on top
  const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 0), boneMat);
  skull.scale.y = 1.15;
  skull.position.y = 0.18;
  skull.castShadow = true;
  group.add(skull);

  // Eye sockets
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.CircleGeometry(0.022, 8), eyeMat);
    eye.position.set(side * 0.045, 0.20, 0.115);
    group.add(eye);
  }

  return group;
}

/* ============================================================
 * Main component
 * ============================================================ */

export default function RitualCanvas({ signalRef }: RitualCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    /* ----- Scene & renderer (original settings) ----- */
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);
    scene.fog = new THREE.FogExp2(0x000000, 0.048);

    const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 80);
    camera.position.set(0, 6.5, 12.0);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.7));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mount.appendChild(renderer.domElement);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 1.15, 0.7, 0.16);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    /* ----- Ritual formation group (original tilt) ----- */
    const ritual = new THREE.Group();
    ritual.rotation.x = -1.02;
    ritual.position.y = -0.15;
    scene.add(ritual);

    /* ----- Ground altar stone plane (original) ----- */
    const altarTexture = new THREE.TextureLoader().load("/images/altar-stone.png");
    altarTexture.colorSpace = THREE.SRGBColorSpace;
    const altar = new THREE.Mesh(
      new THREE.PlaneGeometry(7.6, 7.6),
      new THREE.MeshStandardMaterial({
        map: altarTexture,
        color: 0x554a37,
        roughness: 0.92,
        metalness: 0.06,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      }),
    );
    altar.position.z = -0.26;
    altar.receiveShadow = true;
    ritual.add(altar);

    /* ============================================================
     * ORIGINAL CORE FORMATION — preserved exactly
     * 3 layers: outer / runeLayer / inner
     * ============================================================ */
    const layers: THREE.Group[] = [];

    // Outer layer — 12-point star + 8-point star + 2 circles
    const outer = new THREE.Group();
    outer.add(lineLoop(starPoints(3.6, 2.7), GOLD, 0.75));
    outer.add(lineLoop(starPoints(3.28, 1.75, 8), BLOOD, 0.62));
    outer.add(lineLoop(circlePoints(3.7, 160, 0.025), GOLD, 0.56, true));
    outer.add(lineLoop(circlePoints(3.1), GOLD, 0.45));
    outer.position.z = 0.01;
    ritual.add(outer);
    layers.push(outer);

    // Rune layer — 2 circles + rune disc (text-free sigils now)
    const runeLayer = new THREE.Group();
    runeLayer.add(lineLoop(circlePoints(2.65), GOLD, 0.74, true));
    runeLayer.add(lineLoop(circlePoints(2.36, 128, 0.035), BLOOD, 0.68));
    const runeDisc = new THREE.Mesh(
      new THREE.PlaneGeometry(5.75, 5.75),
      new THREE.MeshBasicMaterial({
        map: makeRuneTexture(),  // text-free version
        transparent: true,
        opacity: 0.86,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    runeLayer.add(runeDisc);
    runeLayer.position.z = 0.18;
    ritual.add(runeLayer);
    layers.push(runeLayer);

    // Inner layer — 6-point star + 9-point star + dashed bone circle
    const inner = new THREE.Group();
    inner.add(lineLoop(starPoints(1.9, 0.72, 6), GOLD, 0.85));
    inner.add(lineLoop(starPoints(1.55, 1.05, 9), BLOOD, 0.74));
    inner.add(lineLoop(circlePoints(1.98), BONE, 0.28, true));
    inner.position.z = 0.36;
    ritual.add(inner);
    layers.push(inner);

    /* ----- Core shader sphere (original) ----- */
    const coreMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uEnergy: { value: 0.15 },
        uColorA: { value: new THREE.Color(BLOOD) },
        uColorB: { value: new THREE.Color(GOLD) },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vPosition;
        uniform float uTime;
        void main() {
          vNormal = normal;
          float tremor = sin(position.y * 18.0 + uTime * 3.1) * 0.035;
          vec3 p = position + normal * tremor;
          vPosition = p;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        varying vec3 vPosition;
        uniform float uTime;
        uniform float uEnergy;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        void main() {
          float fresnel = pow(1.0 - abs(dot(normalize(vNormal), vec3(0.0,0.0,1.0))), 2.4);
          float veins = smoothstep(.55,.9, sin(vPosition.x*17.0 + sin(vPosition.y*11.0+uTime)*3.0));
          vec3 color = mix(uColorA, uColorB, fresnel * .7 + veins * .18 + uEnergy * .22);
          float alpha = .38 + fresnel * .55 + uEnergy * .2;
          gl_FragColor = vec4(color, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.58, 5), coreMaterial);
    core.position.z = 0.72;
    ritual.add(core);

    /* ----- 3 core torus rings (original) ----- */
    const torusMaterial = new THREE.MeshBasicMaterial({
      color: GOLD,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreRings = [0.92, 1.12, 1.31].map((radius, index) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.012, 8, 100), torusMaterial.clone());
      ring.position.z = 0.7 + index * 0.11;
      ring.rotation.set(index * 0.45, index * 0.32, 0);
      ritual.add(ring);
      return ring;
    });

    /* ----- 5 Scrolls at r=3.15 (original positions, text-free texture) ----- */
    const scrollTexture = makeScrollTexture();
    const scrolls: THREE.Mesh[] = [];
    for (let index = 0; index < 5; index += 1) {
      const scroll = new THREE.Mesh(
        new THREE.PlaneGeometry(0.45, 1.3, 6, 12),
        new THREE.MeshStandardMaterial({
          map: scrollTexture,
          transparent: true,
          opacity: 0.78,
          roughness: 1,
          side: THREE.DoubleSide,
        }),
      );
      const angle = (index / 5) * Math.PI * 2 + 0.35;
      scroll.position.set(Math.cos(angle) * 3.15, Math.sin(angle) * 3.15, 0.55 + (index % 2) * 0.4);
      scroll.rotation.z = angle + Math.PI / 2;
      scroll.rotation.x = 0.25;
      ritual.add(scroll);
      scrolls.push(scroll);
    }

    /* ----- Debris field (original) ----- */
    const debris = new THREE.Group();
    const coinMaterial = new THREE.MeshStandardMaterial({ color: 0x8d7542, metalness: 0.88, roughness: 0.45 });
    const boneMaterial = new THREE.MeshStandardMaterial({ color: 0xb7b0a0, roughness: 0.86 });
    for (let index = 0; index < 20; index += 1) {
      const coin = index % 2 === 0;
      const mesh = coin
        ? new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.035, 6, 18), coinMaterial)
        : new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), boneMaterial);
      const angle = index * 2.13;
      const radius = 1.75 + (index % 6) * 0.35;
      mesh.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0.3 + (index % 4) * 0.16);
      mesh.rotation.set(angle, angle * 0.7, angle * 1.3);
      mesh.castShadow = true;
      debris.add(mesh);
    }
    ritual.add(debris);

    /* ----- 7 Filaments (original) ----- */
    const filaments = Array.from({ length: 7 }, (_, index) => {
      const filament = createFilament(index * 0.91);
      filament.position.z = 0.4 + (index % 3) * 0.08;
      ritual.add(filament);
      return filament;
    });

    /* ----- 6 Candles at r=3.95 — loaded from candle.glb ----- */
    const candles = new THREE.Group();
    // candleFlames kept (empty) for animation-loop compatibility; the GLB
    // candle model supplies its own appearance, so no synthetic flames needed.
    const candleFlames: THREE.Mesh[] = [];
    const candleSlots: THREE.Vector3[] = [];
    for (let index = 0; index < 6; index += 1) {
      const angle = (index / 6) * Math.PI * 2;
      candleSlots.push(new THREE.Vector3(Math.cos(angle) * 3.95, Math.sin(angle) * 3.95, 0.13));
    }
    ritual.add(candles);
    loadGLB("/models/candle.glb")
      .then((src) => {
        const template = prepareModel(src, 0.8);
        enableShadows(template);
        for (let index = 0; index < 6; index += 1) {
          const candle = template.clone();
          candle.position.copy(candleSlots[index]);
          candle.rotation.x = Math.PI / 2;
          candles.add(candle);
        }
      })
      .catch((err) => console.error("Failed to load candle model", err));

    /* ----- 1100 Particles (original) ----- */
    const particleCount = 1100;
    const particlePositions = new Float32Array(particleCount * 3);
    const baseParticles = new Float32Array(particleCount * 3);
    const particleSpeeds = new Float32Array(particleCount);
    for (let index = 0; index < particleCount; index += 1) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 0.5 + Math.pow(Math.random(), 0.55) * 4.8;
      const i = index * 3;
      particlePositions[i] = Math.cos(angle) * radius;
      particlePositions[i + 1] = Math.sin(angle) * radius;
      particlePositions[i + 2] = (Math.random() - 0.3) * 1.7;
      baseParticles[i] = particlePositions[i];
      baseParticles[i + 1] = particlePositions[i + 1];
      baseParticles[i + 2] = particlePositions[i + 2];
      particleSpeeds[index] = 0.5 + Math.random() * 1.8;
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
    const particles = new THREE.Points(
      particleGeometry,
      new THREE.PointsMaterial({
        color: GOLD,
        size: 0.026,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    ritual.add(particles);

    /* ============================================================
     * REFINED SURROUNDING 3D MODELS — placed OUTSIDE the original
     * formation (r >= 4.5), neatly aligned, no clipping.
     * Layout:
     *   - 4 altars at N/S/E/W (cardinal)
     *   - 4 obelisks at NE/NW/SE/SW (intercardinal)
     *   - 4 bone clusters at 22.5°/67.5°/112.5°/157.5° (between)
     *   - 8 hanging talismans above (perimeter seal)
     * ============================================================ */

    const obeliskFaceTex = new THREE.TextureLoader().load("/images/obelisk-face.png");
    obeliskFaceTex.colorSpace = THREE.SRGBColorSpace;
    const talismanPaperTex = new THREE.TextureLoader().load("/images/talisman-paper.png");
    talismanPaperTex.colorSpace = THREE.SRGBColorSpace;

    // 4 cardinal altars (N/S/E/W) at r=4.4 — loaded from altar.glb
    const altars: THREE.Group[] = [];
    const altarLights: THREE.PointLight[] = [];
    const altarAngles = [Math.PI / 2, -Math.PI / 2, 0, Math.PI]; // N, S, E, W
    const altarSlots: THREE.Vector3[] = altarAngles.map((angle) => {
      const r = 4.4;
      return new THREE.Vector3(Math.cos(angle) * r, Math.sin(angle) * r, 0);
    });
    for (let i = 0; i < 4; i += 1) {
      const angle = altarAngles[i];
      const r = 4.4;
      // Per-altar accent light (kept from original for warm glow)
      const light = new THREE.PointLight(BLOOD_BRIGHT, 2.0, 5, 2);
      light.position.set(Math.cos(angle) * r, Math.sin(angle) * r, 1.3);
      scene.add(light);
      altarLights.push(light);
    }
    loadGLB("/models/altar.glb")
      .then((src) => {
        const template = prepareModel(src, 1.5);
        enableShadows(template);
        for (let i = 0; i < 4; i += 1) {
          const angle = altarAngles[i];
          const a = template.clone();
          a.position.copy(altarSlots[i]);
          a.rotation.x = Math.PI / 2; // stand upright from formation plane
          a.rotation.y = -angle;       // face the center
          a.scale.setScalar(0.95);
          ritual.add(a);
          altars.push(a);
        }
      })
      .catch((err) => console.error("Failed to load altar model", err));

    // 4 intercardinal obelisks (NE/NW/SE/SW) at r=4.4
    const obelisks: ReturnType<typeof buildObelisk>[] = [];
    const obeliskAngles = [
      Math.PI / 4, 3 * Math.PI / 4, -Math.PI / 4, -3 * Math.PI / 4,
    ];
    for (let i = 0; i < 4; i += 1) {
      const angle = obeliskAngles[i];
      const r = 4.4;
      const o = buildObelisk(obeliskFaceTex);
      o.position.set(Math.cos(angle) * r, Math.sin(angle) * r, 0);
      o.rotation.x = Math.PI / 2;
      o.rotation.y = -angle;
      o.scale.setScalar(1.05);
      ritual.add(o);
      obelisks.push(o);
    }

    // 4 bone clusters at 22.5°, 67.5°, 112.5°, 157.5° (between altars & obelisks) at r=3.85
    const boneClusters: ReturnType<typeof buildBoneCluster>[] = [];
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2 + Math.PI / 8;
      const r = 3.85;
      const cluster = buildBoneCluster();
      cluster.position.set(Math.cos(angle) * r, Math.sin(angle) * r, 0);
      cluster.rotation.x = Math.PI / 2;
      cluster.rotation.z = angle;
      cluster.scale.setScalar(1.1);
      ritual.add(cluster);
      boneClusters.push(cluster);
    }

    // 8 hanging talismans above perimeter at r=4.7, z=2.4
    const talismans: ReturnType<typeof buildHangingTalisman>[] = [];
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * Math.PI * 2 + Math.PI / 16;
      const r = 4.7;
      const t = buildHangingTalisman(talismanPaperTex);
      t.position.set(Math.cos(angle) * r, Math.sin(angle) * r, 2.4);
      t.rotation.x = Math.PI / 2;
      t.rotation.y = -angle + Math.PI;
      t.scale.setScalar(0.8);
      ritual.add(t);
      talismans.push(t);
    }

    /* ============================================================
     * DIVINE BEAST — one model chosen at random per page load.
     * Hidden until the ritual is awakened, then rises from the
     * center of the formation. Replaces the old ink-beast image.
     * ============================================================ */
    const beastWrapper = new THREE.Group();
    beastWrapper.position.set(0, 0, 0.3);
    beastWrapper.rotation.x = Math.PI / 2; // stand upright on the formation
    ritual.add(beastWrapper);
    const beastScaler = new THREE.Group();
    beastScaler.scale.setScalar(0.001); // starts invisible, grows on awaken
    beastWrapper.add(beastScaler);
    let beastModel: THREE.Group | null = null;
    let beastCurrentScale = 0.001;
    let beastTargetScale = 0.001;
    const beastChoice = BEAST_MODELS[Math.floor(Math.random() * BEAST_MODELS.length)];
    loadGLB(`/models/${beastChoice}.glb`)
      .then((src) => {
        const prepared = prepareModel(src, 3.0);
        enableShadows(prepared);
        beastScaler.add(prepared);
        beastModel = prepared;
      })
      .catch((err) => console.error(`Failed to load beast model (${beastChoice})`, err));

    /* ============================================================
     * FLOATING SPRITE SYSTEM — the supplied cutout texture drifts
     * through the scene at regular intervals, fading in and out.
     * ============================================================ */
    const floatingTex = new THREE.TextureLoader().load("/images/floating-sprite.png");
    floatingTex.colorSpace = THREE.SRGBColorSpace;
    interface FloatSprite {
      sprite: THREE.Sprite;
      velocity: THREE.Vector3;
      life: number;
      maxLife: number;
      rotSpeed: number;
      baseScale: number;
    }
    const floatSprites: FloatSprite[] = [];
    let nextSpawnAt = 1.2;        // first batch after 1.2s
    const FLOAT_INTERVAL = 2.2;   // spawn a batch every 2.2s
    const FLOAT_BATCH = 3;        // sprites per batch
    const spawnFloatBatch = () => {
      for (let i = 0; i < FLOAT_BATCH; i += 1) {
        const mat = new THREE.SpriteMaterial({
          map: floatingTex,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(mat);
        const angle = Math.random() * Math.PI * 2;
        const radius = 1.2 + Math.random() * 3.6;
        sprite.position.set(
          Math.cos(angle) * radius,
          0.4 + Math.random() * 2.6,
          1.0 + Math.random() * 3.5,
        );
        const baseScale = 0.6 + Math.random() * 0.9;
        sprite.scale.setScalar(baseScale);
        scene.add(sprite);
        floatSprites.push({
          sprite,
          velocity: new THREE.Vector3(
            (Math.random() - 0.5) * 0.35,
            0.25 + Math.random() * 0.5,
            (Math.random() - 0.5) * 0.3,
          ),
          life: 0,
          maxLife: 6 + Math.random() * 3.5,
          rotSpeed: (Math.random() - 0.5) * 1.4,
          baseScale,
        });
      }
    };

    /* ============================================================
     * Lighting (original + small accents)
     * ============================================================ */
    const redLight = new THREE.PointLight(BLOOD, 18, 12, 2);
    redLight.position.set(0, 0.3, 3.2);
    scene.add(redLight);
    const goldLight = new THREE.PointLight(GOLD, 24, 10, 2);
    goldLight.position.set(1.8, 3.5, 4.5);
    scene.add(goldLight);
    scene.add(new THREE.AmbientLight(0x44331f, 0.32));
    // Refined model accents
    const keyLight = new THREE.DirectionalLight(0xfff4e0, 0.45);
    keyLight.position.set(5, 8, 6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.left = -8;
    keyLight.shadow.camera.right = 8;
    keyLight.shadow.camera.top = 8;
    keyLight.shadow.camera.bottom = -8;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 30;
    keyLight.shadow.bias = -0.001;
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x6a4a2a, 0.35);
    rimLight.position.set(-5, 4, 5);
    scene.add(rimLight);

    /* ----- Resize handler (original) ----- */
    let width = 0;
    let height = 0;
    const resize = () => {
      const rect = mount.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      renderer.setSize(width, height, false);
      composer.setSize(width, height);
      camera.aspect = width / height;
      camera.fov = width < 760 ? 60 : 48;
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(mount);

    /* ============================================================
     * Animation loop (original + refined model animations)
     * ============================================================ */
    const clock = new THREE.Clock();
    let frame = 0;
    let currentScale = 0.88;
    let currentEnergy = 0.12;
    let explosion = 0;
    let previousAwakened = false;
    let lastElapsed = 0;

    const animate = () => {
      frame = requestAnimationFrame(animate);
      const elapsed = clock.getElapsedTime();
      const delta = Math.min(0.05, Math.max(0, elapsed - lastElapsed));
      lastElapsed = elapsed;
      const signal = signalRef.current;
      if (!signal) return;

      const active = THREE.MathUtils.clamp(signal.handVisible, 0, 1);
      const gestureScale = signal.gesture === "open" ? 1.13 : signal.gesture === "fist" ? 0.74 : 0.93 + signal.openness * 0.13;
      const targetScale = gestureScale * (0.91 + signal.energy * 0.0015);
      currentScale += (targetScale - currentScale) * 0.055;
      currentEnergy += (signal.energy / 100 - currentEnergy) * 0.045;
      ritual.scale.setScalar(currentScale);

      ritual.rotation.z += (0.0017 + signal.rotation * 0.018) * (0.4 + active * 0.8);
      ritual.rotation.x = -1.02 + (signal.handY - 0.5) * 0.1;
      ritual.rotation.y += ((signal.handX - 0.5) * 0.13 - ritual.rotation.y) * 0.025;
      ritual.position.y = -0.15 + Math.sin(elapsed * 0.72) * 0.055;

      // Original layer rotations
      outer.rotation.z -= 0.0018 + currentEnergy * 0.007;
      runeLayer.rotation.z += 0.003 + currentEnergy * 0.011 + signal.rotation * 0.015;
      inner.rotation.z -= 0.006 + currentEnergy * 0.018;
      layers.forEach((layer, index) => {
        const layerScale = signal.lockLayer === index && signal.lockPulse > 0.1 ? 1 + Math.sin(elapsed * 12) * 0.045 * signal.lockPulse : 1;
        layer.scale.setScalar(layerScale);
      });

      // Original core
      coreMaterial.uniforms.uTime.value = elapsed;
      coreMaterial.uniforms.uEnergy.value = currentEnergy;
      core.scale.setScalar(0.78 + currentEnergy * 0.72 + Math.sin(elapsed * 3.1) * 0.045);
      core.rotation.y = elapsed * 0.47;
      core.rotation.z = -elapsed * 0.29;
      coreRings.forEach((ring, index) => {
        ring.rotation.x += 0.004 * (index + 1);
        ring.rotation.y -= 0.003 * (3 - index);
        ring.scale.setScalar(0.9 + currentEnergy * 0.18);
      });

      // Original debris & scrolls & filaments
      debris.rotation.z = -elapsed * (0.025 + currentEnergy * 0.045);
      debris.children.forEach((piece, index) => {
        piece.rotation.x += 0.003 + index * 0.0001;
        piece.rotation.y -= 0.002;
        piece.position.z += Math.sin(elapsed * 1.4 + index) * 0.00055;
      });
      scrolls.forEach((scroll, index) => {
        scroll.position.z += Math.sin(elapsed * 0.9 + index) * 0.0015;
        scroll.rotation.y = Math.sin(elapsed * 0.45 + index) * 0.13;
      });
      filaments.forEach((filament, index) => {
        filament.rotation.z = Math.sin(elapsed * 0.17 + index) * 0.14;
        const material = filament.material as THREE.MeshBasicMaterial;
        material.opacity = 0.28 + currentEnergy * 0.62;
      });

      // Original candle flames flicker
      candleFlames.forEach((flame, index) => {
        const flicker = 0.85 + Math.sin(elapsed * 12 + index * 1.3) * 0.12 + Math.random() * 0.06;
        flame.scale.set(flicker, flicker, flicker * 2.2);
      });

      // Original particles
      const position = particleGeometry.attributes.position as THREE.BufferAttribute;
      for (let index = 0; index < particleCount; index += 1) {
        const i = index * 3;
        if (explosion > 0.01) {
          const bx = baseParticles[i];
          const by = baseParticles[i + 1];
          const length = Math.hypot(bx, by) || 1;
          position.array[i] += (bx / length) * particleSpeeds[index] * explosion * 0.035;
          position.array[i + 1] += (by / length) * particleSpeeds[index] * explosion * 0.035;
          position.array[i + 2] += (Math.sin(index * 4.13) + 0.4) * explosion * 0.022;
        } else {
          const angle = elapsed * 0.06 * particleSpeeds[index];
          const x = baseParticles[i];
          const y = baseParticles[i + 1];
          position.array[i] = x * Math.cos(angle) - y * Math.sin(angle);
          position.array[i + 1] = x * Math.sin(angle) + y * Math.cos(angle);
          position.array[i + 2] = baseParticles[i + 2] + Math.sin(elapsed * particleSpeeds[index] + index) * 0.12;
        }
      }
      position.needsUpdate = true;

      // Refined altar animations — ember pulse + candle flicker + light pulse
      altars.forEach((a, i) => {
        const flames = a.userData.candleFlames as THREE.Mesh[];
        if (flames) {
          flames.forEach((flame, j) => {
            const flicker = 0.85 + Math.sin(elapsed * 12 + i * 1.3 + j * 0.7) * 0.12 + Math.random() * 0.06;
            flame.scale.set(flicker, flicker * 1.8, flicker);
          });
        }
        const ember = a.userData.ember as THREE.Mesh;
        if (ember) {
          const mat = ember.material as THREE.MeshBasicMaterial;
          const pulse = 0.7 + Math.sin(elapsed * 2 + i) * 0.2 + currentEnergy * 0.3;
          mat.opacity = pulse;
          ember.scale.setScalar(0.85 + pulse * 0.4);
        }
        altarLights[i].intensity = 1.2 + Math.sin(elapsed * 2 + i) * 0.4 + currentEnergy * 2.0 + signal.roarPulse * 1.2;
      });

      // Refined obelisk animations — rune band + tip glow
      obelisks.forEach((o, i) => {
        const band = o.userData.runeBand as THREE.Mesh;
        if (band) {
          const mat = band.material as THREE.MeshBasicMaterial;
          mat.opacity = 0.5 + Math.sin(elapsed * 1.5 + i * 0.8) * 0.25 + currentEnergy * 0.3;
        }
        const tip = o.userData.tip as THREE.Mesh;
        if (tip) {
          const mat = tip.material as THREE.MeshBasicMaterial;
          mat.opacity = 0.7 + Math.sin(elapsed * 3 + i) * 0.3;
          tip.scale.setScalar(0.9 + Math.sin(elapsed * 3 + i) * 0.2);
        }
      });

      // Refined talisman sway
      talismans.forEach((t, i) => {
        const paper = t.userData.paper as THREE.Mesh;
        if (paper) {
          paper.rotation.z = Math.sin(elapsed * 0.6 + i) * 0.08;
          paper.rotation.y = Math.sin(elapsed * 0.4 + i * 0.7) * 0.12;
        }
      });

      // Refined bone clusters — gentle bob
      boneClusters.forEach((cluster, i) => {
        cluster.position.z = Math.sin(elapsed * 0.8 + i) * 0.015;
      });

      // Original awakening triggers
      if (signal.awakened && !previousAwakened) explosion = 1;
      previousAwakened = signal.awakened;
      explosion *= 0.982;
      if (signal.awakened) {
        outer.scale.multiplyScalar(1.003);
        inner.position.z = Math.min(2.3, inner.position.z + 0.008);
        core.position.z = 1.1 + Math.sin(elapsed * 2) * 0.18;
      }

      // Divine beast — grows in when awakened, then slowly spins
      beastTargetScale = signal.awakened ? 1 : 0.001;
      beastCurrentScale += (beastTargetScale - beastCurrentScale) * 0.045;
      beastScaler.scale.setScalar(beastCurrentScale);
      beastScaler.visible = beastCurrentScale > 0.01;
      if (beastModel) {
        beastModel.rotation.y += delta * 0.28; // spin around the vertical axis
        beastWrapper.position.z = 0.3 + Math.sin(elapsed * 0.6) * 0.05;
      }

      // Floating sprite system — spawn at intervals, drift & fade
      if (elapsed >= nextSpawnAt) {
        spawnFloatBatch();
        nextSpawnAt = elapsed + FLOAT_INTERVAL;
      }
      for (let i = floatSprites.length - 1; i >= 0; i -= 1) {
        const fs = floatSprites[i];
        fs.life += delta;
        fs.sprite.position.addScaledVector(fs.velocity, delta);
        fs.sprite.position.x += Math.sin(elapsed * 0.9 + i) * 0.004;
        fs.sprite.material.rotation += fs.rotSpeed * delta;
        const lifeT = fs.life / fs.maxLife;
        let alpha: number;
        if (lifeT < 0.18) alpha = lifeT / 0.18;
        else if (lifeT > 0.7) alpha = Math.max(0, (1 - lifeT) / 0.3);
        else alpha = 1;
        fs.sprite.material.opacity = alpha * 0.85;
        fs.sprite.scale.setScalar(fs.baseScale * (1 + Math.sin(fs.life * 2.2) * 0.06));
        if (fs.life >= fs.maxLife) {
          scene.remove(fs.sprite);
          fs.sprite.material.dispose();
          floatSprites.splice(i, 1);
        }
      }

      // Original lighting + bloom
      bloom.strength = 0.8 + currentEnergy * 1.45 + signal.lockPulse * 0.32 + signal.roarPulse * 0.5;
      redLight.intensity = 7 + currentEnergy * 34 + signal.roarPulse * 24;
      goldLight.intensity = 12 + currentEnergy * 28;
      camera.position.x += (((signal.handX - 0.5) * 0.55) - camera.position.x) * 0.014;
      camera.position.z = 12.0 - currentEnergy * 0.5 + Math.sin(elapsed * 0.42) * 0.05;
      camera.lookAt(0, 0, 0);

      composer.render();
    };
    animate();

    /* ----- Cleanup ----- */
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Points) {
          object.geometry?.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => {
            Object.values(material).forEach((value) => {
              if (value instanceof THREE.Texture) value.dispose();
            });
            material.dispose();
          });
        }
      });
      altarTexture.dispose();
      scrollTexture.dispose();
      obeliskFaceTex.dispose();
      talismanPaperTex.dispose();
      // Dispose any remaining floating sprites + their shared texture
      floatSprites.forEach((fs) => {
        scene.remove(fs.sprite);
        fs.sprite.material.dispose();
      });
      floatSprites.length = 0;
      floatingTex.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [signalRef]);

  return <div ref={mountRef} className="ritual-canvas" aria-hidden="true" />;
}

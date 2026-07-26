// 阵法平面层的通用顶点着色器。
//
// 视觉意图：这些层都是一张贴在 XZ 面上的方片，靠 SDF 在片元里画线。
// 顶点阶段只做两件事：把 uv 送下去，以及沿法线做一点极低频的起伏，
// 让"平面"在掠射角下不是一张纸片——阵法应该像悬在气流里的一层符，
// 完全刚性的平面会立刻暴露它只是个 quad。

#pragma use "noise.glsl"

uniform float uTime;
uniform float uWarp;     // 起伏幅度（世界单位）
uniform float uRadius;   // 该层半径，用于把 uv 换算成世界尺度

varying vec2 vUv;
varying vec3 vWorld;
varying float vWarp;

void main() {
  vUv = uv;
  vec3 pos = position;
  vec2 p = (uv - 0.5) * 2.0;
  float r = length(p);
  // 起伏只作用在环带上，中心保持平整，避免核心被顶出去
  float band = smoothstep(0.15, 0.55, r) * (1.0 - smoothstep(0.9, 1.05, r));
  float n = snoise(vec3(p * 1.6, uTime * 0.12));
  vWarp = n * band;
  pos.z += vWarp * uWarp * uRadius;

  vec4 world = modelMatrix * vec4(pos, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}

// 能量丝线（TubeGeometry 沿噪声曲线）的顶点阶段。
//
// 视觉意图：丝线不能是静止的管子。除了沿管长的流光之外，
// 整根管子还要在垂直于自身的方向上被噪声推动，这样它才像
// 被电场牵着走，而不是一根摆好的电线。

#pragma use "noise.glsl"

uniform float uTime;
uniform float uEnergy;
uniform float uSway;

varying vec2 vUv;
varying float vFres;

void main() {
  vUv = uv;
  vec3 p = position;
  // uv.x 沿管长，用它做相位偏移，整根管子的摆动才是行波不是同步抖
  float ph = uv.x * 6.2 + uTime * 0.8;
  vec3 wob = vec3(
    snoise(p * 1.7 + vec3(ph, 0.0, 0.0)),
    snoise(p * 1.7 + vec3(0.0, ph, 11.0)),
    snoise(p * 1.7 + vec3(7.0, 0.0, ph))
  );
  p += wob * uSway * (0.35 + uEnergy * 0.9);

  vec4 world = modelMatrix * vec4(p, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * normal);
  vec3 v = normalize(cameraPosition - world.xyz);
  vFres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 1.6);
  gl_Position = projectionMatrix * viewMatrix * world;
}

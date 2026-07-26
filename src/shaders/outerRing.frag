// L1 外环：十二芒星 + 断裂的同心环 + 刻度。
//
// 视觉意图：这是整个阵法的"骨架轮廓"，必须在最暗的状态下也读得出形状，
// 所以它的线最细、最白、最不发光——发光留给内层。断口和粗细抖动是刻意的：
// 一条数学上完美的圆或直线会立刻把画面拉回"网页图形"。

#pragma use "sdf.glsl"
#pragma use "noise.glsl"
#pragma use "palette.glsl"

uniform float uExpand;   // 手势驱动的展开系数，1 为静息
uniform float uSeed;

varying vec2 vUv;
varying vec3 vWorld;
varying float vWarp;

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r > 1.06) discard;

  float ang = atan(p.y, p.x) + PI;
  float acc = 0.0;   // 线的实心度
  float glow = 0.0;  // 线外的柔光

  // 十二芒星：主结构
  float star = sdStar(p * (1.0 / (0.84 * uExpand)), 0.82, 12.0, 2.55) * 0.84 * uExpand;
  acc += strokeAA(star, 0.0055);
  glow += glowAA(star, 0.028) * 0.5;

  // 外环与内环，各自带断口
  float ro = sdRing(p, 0.985, 0.0);
  float ri = sdRing(p, 0.655, 0.0);
  acc += strokeAA(ro, 0.0042) * arcMask(ang, 17.0, 0.16, uSeed);
  acc += strokeAA(ri, 0.0034) * arcMask(ang, 11.0, 0.2, uSeed + 3.1);
  glow += glowAA(ro, 0.016) * 0.28;

  // 十二根刻度：短，落在两环之间
  float aIdx = floor(ang / TAU * 12.0);
  float aCenter = (aIdx + 0.5) / 12.0 * TAU - PI;
  vec2 dir = vec2(cos(aCenter), sin(aCenter));
  float tick = sdSegment(p, dir * 0.68, dir * (0.78 + hash21(vec2(aIdx, uSeed)) * 0.09), 0.0);
  acc += strokeAA(tick, 0.0038);

  // 粗细的不均匀：同一条线在不同角度厚薄不同，像是刻出来的
  float wear = 0.55 + 0.45 * fbm3(vec3(p * 4.5, uSeed), 3);
  acc *= wear;
  acc = clamp(acc, 0.0, 1.0);

  // 外缘淡出，别让方片的边被看见
  float edge = 1.0 - smoothstep(0.96, 1.05, r);
  acc *= edge;
  glow *= edge;

  // 外环偏冷：热度留给核心，这样纵深才拉得开
  float heat = 0.22 + uEnergy * 0.18 + vWarp * 0.05;
  vec3 col = applyState(ritualTint(heat), acc * 1.75 + glow * 0.7);

  float alpha = clamp(acc + glow * 0.4, 0.0, 1.0) * uOpacity;
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(col, alpha);
}

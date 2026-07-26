// 祭坛底座周围的十二枚符印 —— 能量条的实体化。
//
// 视觉意图：进度条做成矩形会让整个画面瞬间"变成一个网页"。改成绕着
// 底座逐枚点亮的符印之后，进度信息完全长在场景里：用户不是在看 UI，
// 是在看法阵一格格活过来。反噬时逐枚熄灭并溅出灰烬（灰烬由粒子系统发射，
// 这里只负责熄灭的余烬红）。

#pragma use "sdf.glsl"
#pragma use "noise.glsl"
#pragma use "palette.glsl"

uniform sampler2D uAtlas;
uniform float uGrid;
uniform float uCount;
uniform float uSeed;
uniform float uBandRadius;
uniform float uBandWidth;
// 每枚符印的点亮程度，打包进 3 个 vec4（12 枚）
uniform vec4 uLit0;
uniform vec4 uLit1;
uniform vec4 uLit2;
// 刚刚熄灭的那一枚的余烬 0..1
uniform vec4 uEmber0;
uniform vec4 uEmber1;
uniform vec4 uEmber2;

varying vec2 vUv;

float pick(vec4 a, vec4 b, vec4 c, float i) {
  vec4 v = i < 4.0 ? a : (i < 8.0 ? b : c);
  float k = mod(i, 4.0);
  return k < 0.5 ? v.x : (k < 1.5 ? v.y : (k < 2.5 ? v.z : v.w));
}

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float ang = atan(p.y, p.x) + PI;

  float half_ = uBandWidth * 0.5;
  float band = 1.0 - smoothstep(half_ * 0.7, half_, abs(r - uBandRadius));
  if (band <= 0.001) discard;

  float slot = ang / TAU * uCount;
  float idx = floor(slot);
  float f = fract(slot);

  float lit = pick(uLit0, uLit1, uLit2, idx);
  float ember = pick(uEmber0, uEmber1, uEmber2, idx);

  float rnd = hash21(vec2(idx, uSeed));
  vec2 local = vec2((f - 0.5) * 1.5 + 0.5, (r - uBandRadius) / uBandWidth * 1.5 + 0.5);
  if (local.x < 0.0 || local.x > 1.0 || local.y < 0.0 || local.y > 1.0) discard;

  float atlasIdx = mod(idx * 5.0 + floor(uSeed * 7.0), uGrid * uGrid);
  vec2 cell = vec2(mod(atlasIdx, uGrid), floor(atlasIdx / uGrid));
  float ink = texture2D(uAtlas, (cell + local) / uGrid).a * band;

  // 未点亮时只留一个极暗的刻痕，点亮后整枚发金光
  float base = ink * 0.09;
  float on = ink * lit * 1.9;
  float emberGlow = ink * ember;

  // 每枚符印外面一圈小凹槽
  float slotRing = strokeAA(sdRing(p, uBandRadius, half_ * 0.92), 0.0022);
  slotRing *= 0.35 + 0.65 * rnd;

  float heat = 0.45 + lit * 0.15;
  vec3 col = applyState(ritualTint(heat), base + on + slotRing * 0.25);
  // 余烬：熄灭瞬间那一下红
  col += uBlood * emberGlow * 2.4;

  float alpha = clamp(base + on + emberGlow + slotRing * 0.4, 0.0, 1.0) * uOpacity;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}

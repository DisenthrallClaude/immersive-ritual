// L3 卦象层：八卦变体，倾斜悬浮。
//
// 视觉意图：八卦的三条爻是全场唯一的"直线段"，所以它们必须被处理得
// 最脏——每一爻的两端都被噪声啃掉一截，中间粗细不均。倾斜 23° 加章动
// 摇摆之后，这一层在画面里读作一枚缓慢转动的罗盘，给整个阵法定"术"的调子。

#pragma use "sdf.glsl"
#pragma use "noise.glsl"
#pragma use "palette.glsl"

uniform float uSeed;
uniform float uActive; // 当前被强调的卦位 0..7，负数为无

varying vec2 vUv;
varying float vWarp;

// 八卦的爻线编码：1 为阳（整条），0 为阴（断开）
// 乾111 兑110 离101 震100 巽011 坎010 艮001 坤000
float yaoAt(float gua, float level) {
  float g = floor(gua + 0.5);
  float l = floor(level + 0.5);
  float bit = mod(floor(g / pow(2.0, 2.0 - l)), 2.0);
  return bit;
}

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r > 1.04) discard;
  float ang = atan(p.y, p.x) + PI;

  float acc = 0.0;
  float glow = 0.0;

  // 内外两道环，把八卦夹在中间
  acc += strokeAA(sdRing(p, 0.98, 0.0), 0.0038) * arcMask(ang, 8.0, 0.14, uSeed);
  acc += strokeAA(sdRing(p, 0.42, 0.0), 0.003) * arcMask(ang, 13.0, 0.24, uSeed + 1.7);
  glow += glowAA(sdRing(p, 0.42, 0.0), 0.02) * 0.35;

  // 八个卦位
  float slot = ang / TAU * 8.0;
  float gi = floor(slot);
  float f = fract(slot);
  float aCenter = (gi + 0.5) / 8.0 * TAU - PI;
  // 旋转到该卦位的本地坐标：x 沿径向，y 沿切向
  vec2 dir = vec2(cos(aCenter), sin(aCenter));
  vec2 tan_ = vec2(-dir.y, dir.x);
  vec2 lp = vec2(dot(p, dir), dot(p, tan_));

  float emphasize = step(0.0, uActive) * (1.0 - step(0.5, abs(gi - uActive)));

  float guaAcc = 0.0;
  for (int i = 0; i < 3; i++) {
    float lvl = float(i);
    float rad = 0.55 + lvl * 0.13;
    float halfLen = 0.135 + 0.012 * lvl;
    float bit = yaoAt(gi, lvl);
    float rnd = hash21(vec2(gi * 3.0 + lvl, uSeed));
    // 每条爻两端被蚀掉的量不同
    float eat = 0.012 + rnd * 0.03;
    float thick = 0.016 + rnd * 0.006;

    if (bit > 0.5) {
      float d = sdSegment(lp, vec2(rad, -halfLen + eat), vec2(rad, halfLen - eat), thick);
      guaAcc += strokeAA(d, 0.0);
    } else {
      float gap = 0.038 + rnd * 0.012;
      float d1 = sdSegment(lp, vec2(rad, -halfLen + eat), vec2(rad, -gap), thick);
      float d2 = sdSegment(lp, vec2(rad, gap), vec2(rad, halfLen - eat), thick);
      guaAcc += strokeAA(d1, 0.0) + strokeAA(d2, 0.0);
    }
  }
  // 爻上再叠一层磨损，让实心块不至于像色板
  float wear = 0.5 + 0.5 * fbm3(vec3(p * 13.0, uSeed * 3.7), 3);
  guaAcc *= smoothstep(0.12, 0.7, wear);

  acc += guaAcc * (1.0 + emphasize * 0.8);
  glow += guaAcc * emphasize * 0.6;

  // 卦位之间的分隔短线
  float sepFade = smoothstep(0.02, 0.06, min(f, 1.0 - f));
  float sep = sdSegment(p, dir * 0.46, dir * 0.96, 0.0);
  acc += strokeAA(sep, 0.0026) * (1.0 - sepFade) * 0.9;

  float edge = 1.0 - smoothstep(0.95, 1.04, r);
  acc = clamp(acc, 0.0, 1.0) * edge;
  glow *= edge;

  float heat = 0.36 + uEnergy * 0.22 + emphasize * 0.2;
  vec3 col = applyState(ritualTint(heat), acc * 1.9 + glow * 1.2);
  float alpha = clamp(acc + glow * 0.45, 0.0, 1.0) * uOpacity;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}

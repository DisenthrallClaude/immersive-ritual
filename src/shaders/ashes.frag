// 灰烬粒子的着色。加性混合，所以颜色只能给很低的值——
// 五千粒加起来才刚好把黑背景抬起一点点。

uniform vec3 uGold;
uniform vec3 uBlood;

varying float vAlpha;
varying float vHeat;

void main() {
  // 用 gl_PointCoord 现算一个软点，比采样贴图省一次纹理读取
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float core = exp(-d * d * 22.0);
  float halo = exp(-d * 5.0) * 0.25;

  vec3 col = mix(uGold, uBlood * 1.4, clamp(vHeat, 0.0, 1.0));
  float a = (core + halo) * vAlpha;
  if (a < 0.002) discard;
  gl_FragColor = vec4(col * a, a);
}

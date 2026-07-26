// 空间中央的垂直裂缝。
//
// 视觉意图：裂缝内部必须比背景的纯黑"更黑"。屏幕上做不到比 #000 更暗，
// 所以改用两个办法制造这个错觉：一是裂缝边缘立刻拉起一圈高亮的腐蚀金
// 和暗红丝线，靠对比把中间压下去；二是内部叠一层极低频的负向噪点，
// 让那块黑有"密度"而不是"空"。
//
// 边缘的屏幕空间折射由后期的 grade pass 完成（它拿得到整帧的颜色），
// 这里只输出裂缝本身的形状与自发光，并把形状写进 alpha 供后期取用。

#pragma use "noise.glsl"
#pragma use "sdf.glsl"
#pragma use "palette.glsl"

uniform float uOpen;   // 撑开程度 0..1
uniform float uSeed;

varying vec2 vUv;

void main() {
  vec2 p = (vUv - 0.5) * 2.0;

  // 裂缝的中轴不是直线：沿 y 抖动，像被撕开的口子
  float wobble = fbm3(vec3(0.0, p.y * 2.4, uSeed), 4) * 0.16;
  wobble += snoise(vec3(0.0, p.y * 9.0, uSeed + uTime * 0.15)) * 0.02;
  float x = p.x - wobble;

  // 宽度沿 y 呈纺锤形，两端收成尖
  float taper = pow(max(0.0, 1.0 - abs(p.y)), 0.62);
  float halfW = (0.012 + uOpen * 0.16) * taper;
  // 边缘也被噪声啃过
  halfW *= 0.78 + 0.42 * fbm3(vec3(3.0, p.y * 7.0, uSeed * 2.0), 3);

  float d = abs(x) - halfW;

  // 内部：比黑更黑。用负的颜色贡献没有意义，改为完全不透明的纯黑
  // 再叠一层向内衰减的噪点，制造深度。
  float inside = 1.0 - smoothstep(-0.004, 0.004, d);
  float depth = fbm3(vec3(p * 3.2, uTime * 0.1 + uSeed), 4) * 0.5 + 0.5;
  vec3 voidCol = vec3(0.0) + uBlood * 0.045 * depth * inside;

  // 边缘：腐蚀金高光 + 向外渗的暗红丝线
  float edge = exp(-max(d, 0.0) / (0.012 + uOpen * 0.02));
  float thread = exp(-max(d, 0.0) / (0.09 + uOpen * 0.12));
  thread *= 0.35 + 0.65 * fbm3(vec3(p.x * 12.0, p.y * 5.0 - uTime * 0.5, uSeed), 3);

  vec3 col = voidCol;
  col += uGold * edge * (1.1 + uOpen * 2.2) * taper;
  col += uBlood * thread * (0.5 + uOpen * 1.3) * taper;

  float alpha = clamp(inside + edge * 0.95 + thread * 0.35, 0.0, 1.0);
  alpha *= smoothstep(1.02, 0.86, abs(p.y));
  alpha *= uOpacity;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}

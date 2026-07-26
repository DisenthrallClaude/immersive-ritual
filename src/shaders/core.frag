// L4 能量核心的着色。
//
// 视觉意图：菲涅尔把边缘拉成一圈骨灰白的冷光，内部则是暗红的、
// 会流动的"血"。刻意让核心的最亮处远低于 bloom 阈值的两倍——
// 核心一旦过曝，它就从"密度极高的东西"变成"一团白"，整个阵法的
// 纵深感会随之消失。

#pragma use "noise.glsl"
#pragma use "palette.glsl"

uniform float uPulse;

varying vec3 vNormalW;
varying vec3 vViewDir;
varying float vDisp;
varying vec3 vLocal;

void main() {
  vec3 n = normalize(vNormalW);
  vec3 v = normalize(vViewDir);
  float fres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.6);

  float beat = pow(abs(sin(uPulse * 3.14159265)), 0.35);

  // 内部流动的血纹：沿局部坐标的低频噪声，随时间缓慢推移
  float vein = fbm3(vLocal * 6.4 + vec3(0.0, uTime * 0.22, 0.0), 4);
  vein = smoothstep(-0.15, 0.45, vein);

  // 起伏的凸起处更热，凹陷处更暗，读起来像有东西顶着表面
  float ridge = smoothstep(-0.02, 0.05, vDisp);

  // 内部压到只剩一层暗红的底，靠脉动和菲涅尔撑起体积。
  // 内部一实，核心就从'密度极高的能量'变成'一颗红色星球'。
  vec3 inner = uBlood * (0.5 + beat * 0.95) * (0.2 + vein * 0.8) * (0.45 + ridge * 0.7);
  vec3 rim = uBone * fres * (0.55 + uEnergy * 0.6);
  vec3 goldSeam = uGold * pow(vein, 3.0) * (0.5 + beat * 0.9) * uEnergy;

  vec3 col = inner + rim + goldSeam;
  // 满能量时也不能突破 bloom 阈值太多：核心一旦纯白，
  // 它就从"密度极高的东西"退化成一块白斑，周围所有层次跟着消失。
  col = applyState(col, 0.52 + uEnergy * 0.28);

  // 边缘略微透明，核心才像是"能量"而不是塑料球
  // 中心半透、边缘不透：读起来才是一团被壳裹住的东西
  float alpha = clamp(0.16 + fres * 0.78 + vein * 0.2 + beat * 0.1, 0.0, 1.0) * uOpacity;
  gl_FragColor = vec4(col, alpha);
}

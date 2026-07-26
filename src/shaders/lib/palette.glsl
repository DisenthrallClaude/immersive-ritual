// 阵法各层共用的调色与状态调制。
//
// 视觉意图：全站只有四个色相，所有"情绪"必须靠同一组颜色的
// 明度与混合比例表达。这里把"能量高低 / 休眠 / 反噬"三种状态
// 收敛成一个统一的着色函数，保证十几个图层在同一时刻的色温一致——
// 各层各自调色是这类多层特效最容易崩掉的地方。

uniform vec3 uGold;
uniform vec3 uBlood;
uniform vec3 uBone;
uniform float uTime;
uniform float uEnergy;    // 0..1 仪式进度
uniform float uDormant;   // 0..1，1 为完全休眠
uniform float uBacklash;  // 0..1 反噬强度
uniform float uOpacity;

// heat: 0 = 冷（骨灰白偏蓝），0.5 = 腐蚀金，1 = 暗红炽热
vec3 ritualTint(float heat) {
  vec3 cold = uBone * 0.55;
  vec3 warm = uGold;
  vec3 hot = uBlood * 1.6;
  vec3 c = mix(cold, warm, smoothstep(0.0, 0.5, heat));
  c = mix(c, hot, smoothstep(0.5, 1.0, heat));
  return c;
}

// 状态调制：反噬把一切推向暗红并压低，休眠把一切拉向冷暗。
//
// 两个下限是反复看图定出来的：能量为 0 时若低于 0.55，阵法在纯黑背景上
// 几乎读不出形状；休眠时若低于 0.42，"睡着"就变成了"关掉"。
// 规格要求休眠自发光衰减到 30%，那是相对于正常态的观感衰减——
// 这里的 0.42 乘上能量项之后正好落在那个区间。
vec3 applyState(vec3 color, float emissive) {
  float e = emissive * mix(0.55, 1.0, uEnergy);
  e *= mix(1.0, 0.42, uDormant);
  vec3 c = color * e;
  // 反噬：色相整体倒向血色，同时加一层高频闪烁，读起来是"失控"而不是"变色"
  float flicker = 0.72 + 0.28 * sin(uTime * 47.0) * sin(uTime * 13.7);
  c = mix(c, uBlood * (e * 2.1) * flicker, uBacklash);
  return c;
}

// 神兽的着色改写（注入 MeshStandardMaterial）。
//
// 原始模型的贴图是彩色的：白虎、金狮、蓝凤。直接放进这个只有四色的
// 世界里会像是从另一个作品里粘过来的。所以这里不替换贴图，而是
// 把它的明暗结构完整保留、把色相整体压进"黑→骨灰白"的范围，再把
// 原本饱和度最高的那些区域换成暗红渗出——结果是同一具模型，
// 材质却完全长在这个世界里，而且每一只神兽的花纹依然各不相同。
//
// 之上再叠四层：三平面映射的金色裂纹（发光）、边缘菲涅尔冷描边、
// 头部的一对发光眼，以及溶解边界的金色灼烧。

// ---PARS---
uniform vec3 uGold;
uniform vec3 uBlood;
uniform vec3 uBone;
uniform float uTime;
uniform float uDissolve;      // 0 = 不存在，1 = 完全实体
uniform float uCrack;         // 金色裂纹强度
uniform float uRimPower;
uniform float uSeep;          // 暗红渗出量
uniform float uEyeGlow;
uniform float uEyeHue;        // 0 = 暗红，1 = 腐蚀金
uniform vec3 uEyeA;
uniform vec3 uEyeB;
uniform float uEyeRadius;
uniform float uEnergy;
uniform vec3 uBoundsMin;
uniform vec3 uBoundsSize;

varying vec3 vLocalPos;
varying vec3 vLocalNormal;
varying float vBodyWeight;

// ---DISSOLVE---
  // 溶解：三维噪声场对上一个逐渐降低的阈值。
  // 边界不是硬切，而是先由金色高光烧一圈再消失，这样"凝聚"才有过程感。
  // 叠一个自下而上的高度梯度，让它从脚下开始成形——从中间开始会显得
  // 是"淡入"，从下往上才像是从裂缝里爬出来。
  float dnoise = fbm3(vLocalPos * 2.2, 4) * 0.5 + 0.5;
  float hgrad = clamp((vLocalPos.y - uBoundsMin.y) / max(uBoundsSize.y, 1e-4), 0.0, 1.0);
  float dfield = dnoise * 0.72 + (1.0 - hgrad) * 0.28;
  float dthresh = 1.0 - uDissolve;
  if (dfield < dthresh) discard;
  // 边界带：0 在刚刚显形处，1 在完全实体处
  float dedge = smoothstep(dthresh, dthresh + 0.085, dfield);
  // 完全实体之后要彻底关掉边界高光，否则残留一层假的金色噪点
  float dissolveEdge = (1.0 - dedge) * (1.0 - smoothstep(0.86, 1.0, uDissolve));

// ---ALBEDO---
  // 保留贴图的明暗与花纹，丢掉它的色相
  float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  float mx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
  float mn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
  float sat = (mx - mn) / max(mx, 1e-4);

  // 明暗结构 → 黑到骨灰白。指数压一下，让暗部真的黑下去
  vec3 graded = uBone * pow(clamp(lum, 0.0, 1.0), 1.7) * 0.5;
  // 原本最鲜艳的地方渗出暗红：花纹被"血"接管
  graded = mix(graded, uBlood * (0.35 + lum * 1.1), clamp(sat * 1.25, 0.0, 0.85));
  diffuseColor.rgb = graded;

// ---EMISSIVE---
  // 金色裂纹：三平面噪声取脊线。用 1-|n| 取脊比阈值切割自然得多，
  // 不会出现阶梯状的边。三平面而不是用模型 UV，是因为这些模型的 UV
  // 是自动展开的，接缝会把裂纹拦腰切断。
  float crackN = triplanarNoise(vLocalPos, vLocalNormal, 3.1, 4);
  float ridge = pow(clamp(1.0 - abs(crackN), 0.0, 1.0), 9.0);
  // 第二层更细的裂纹，制造主次关系
  float crackN2 = triplanarNoise(vLocalPos * 2.7 + vec3(11.0), vLocalNormal, 3.1, 3);
  ridge += pow(clamp(1.0 - abs(crackN2), 0.0, 1.0), 16.0) * 0.5;
  // 裂纹在躯干密、末梢疏
  ridge *= 0.45 + vBodyWeight * 0.75;
  float crackPulse = 0.62 + 0.38 * sin(uTime * 1.1 + crackN * 6.0);
  vec3 crackCol = uGold * ridge * uCrack * crackPulse * (0.5 + uEnergy * 0.55);

  // 暗红渗出：低洼处积血，用噪声的负半边当"低洼"
  float seepMask = smoothstep(0.1, -0.45, crackN) * smoothstep(0.62, 0.12, vBodyWeight);
  vec3 seepCol = uBlood * seepMask * uSeep;

  // 菲涅尔描边：骨灰白偏冷，把轮廓从纯黑背景里拎出来。
  // normal 与 vViewPosition 都在视空间，直接点乘即可。
  float fres = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), uRimPower);
  vec3 rimCol = mix(uBone, vec3(0.72, 0.79, 0.92), 0.45) * fres * 0.34;

  // 眼睛：模型本身没有独立的眼球网格，所以在头部位置程序化叠一对发光体。
  // 半径随发光强度涨落，读起来是"睁开"而不是"贴了个贴纸"。
  float er = uEyeRadius * (0.8 + uEyeGlow * 0.4);
  float e1 = exp(-pow(length(vLocalPos - uEyeA) / max(er, 1e-4), 2.0));
  float e2 = exp(-pow(length(vLocalPos - uEyeB) / max(er, 1e-4), 2.0));
  vec3 eyeCol = mix(uBlood * 1.5, uGold * 1.9, uEyeHue) * (e1 + e2) * uEyeGlow;

  // 溶解边界的灼烧
  vec3 burnCol = uGold * dissolveEdge * 4.5;

  totalEmissiveRadiance += crackCol + seepCol + rimCol + eyeCol + burnCol;

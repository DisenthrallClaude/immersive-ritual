// 祭坛材质改写（注入 altar.glb 自带的 MeshStandardMaterial）。
//
// 原模型是一具偏暖的木质/铜质供桌。它本身做得不错，但色相不属于这个
// 世界。这里的做法和神兽一致：保留它全部的雕花明暗，把色相压成冷石，
// 再程序化地长出三样东西——
//   苔藓  低洼处的哑光结壳。不能用绿色（会破坏四色约束），
//         改用"更暗、更粗糙、略偏骨白"来表达，读起来仍然是苔。
//   血迹  自上而下的流挂，越靠近台面越浓，边缘有干涸的深色轮廓。
//   刻痕  台面上极暗的金色符纹，只有被点光源扫到时才浮现。
//
// 粗糙度也要一起改：整块石头如果 roughness 均匀，光一扫过去就露馅。

// ---VPARS---
varying vec3 vLocalPos;
varying vec3 vLocalNormal;

// ---VBODY---
  // 祭坛本身不做任何顶点位移：它是全场唯一绝对静止的东西，
  // 其余一切都在动，这份静止才是"重量"的来源。
  vLocalPos = position;
  vLocalNormal = objectNormal;

// ---PARS---
uniform vec3 uGold;
uniform vec3 uBlood;
uniform vec3 uBone;
uniform float uTime;
uniform float uEnergy;
uniform float uBacklash;
uniform float uFlame;   // 0 = 祭坛，>0 = 蜡烛（把原贴图里的焰色当自发光加回来）
uniform vec3 uBoundsMin;
uniform vec3 uBoundsSize;

varying vec3 vLocalPos;
varying vec3 vLocalNormal;

// ---ALBEDO---
  // 蜡烛和祭坛共用这套 patch，但它们要的脏度完全不同：
  // 祭坛是被反复使用过的石台，越脏越有份量；蜡烛是仪式中"新点上"的，
  // 一旦也长满苔藓和血挂，就会糊成一根根看不出是什么的暗红方块。
  float isCandle = step(0.5, uFlame);

  float aLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  float aMx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
  float aMn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
  float aSat = (aMx - aMn) / max(aMx, 1e-4);
  // 原贴图里"又亮又艳"的地方就是烛焰。压色相之前先把它记下来，
  // 之后当作自发光加回去——同一套 patch 因此可以同时服务祭坛和蜡烛。
  float warmSpark = smoothstep(0.52, 0.95, aLum) * smoothstep(0.12, 0.45, aSat);
  // 冷石基底：保留雕花的明暗，色相压到中性偏蓝。
  // 蜡烛抬高上限，否则蜡身的竖纹在这么暗的场里完全读不出来。
  vec3 stone = mix(
    vec3(0.028, 0.030, 0.034),
    uBone * mix(0.30, 0.46, isCandle),
    pow(clamp(aLum, 0.0, 1.0), mix(1.6, 1.15, isCandle))
  );

  vec3 nrm = normalize(vLocalNormal);
  float upness = clamp(nrm.y, 0.0, 1.0);
  float hNorm = clamp((vLocalPos.y - uBoundsMin.y) / max(uBoundsSize.y, 1e-4), 0.0, 1.0);

  // 苔藓：朝上的、低处的、噪声低洼的面上结壳
  float mossN = triplanarNoise(vLocalPos * 1.0, nrm, 4.4, 4) * 0.5 + 0.5;
  float moss = smoothstep(0.44, 0.72, mossN) * upness * (1.0 - smoothstep(0.15, 0.62, hNorm));
  moss *= 1.0 - isCandle;
  stone = mix(stone, vec3(0.045, 0.049, 0.043), moss * 0.9);

  // 血迹：从台面往下的流挂。用被纵向拉长的噪声做流痕，
  // 再乘一个自上而下的衰减，形成"淌下来又干掉"的形状。
  vec3 streakP = vec3(vLocalPos.x * 5.5, vLocalPos.y * 0.85, vLocalPos.z * 5.5);
  float streak = fbm3(streakP, 4) * 0.5 + 0.5;
  float bloodMask = smoothstep(0.58, 0.86, streak) * smoothstep(0.05, 0.55, hNorm);
  bloodMask *= 0.35 + 0.65 * (1.0 - upness * 0.7);
  bloodMask *= 1.0 - isCandle * 0.82;
  // 干涸的深色边：血迹边缘比中心更暗
  float crust = smoothstep(0.52, 0.60, streak) - smoothstep(0.62, 0.9, streak);
  stone = mix(stone, uBlood * 0.42, bloodMask * 0.75);
  stone = mix(stone, uBlood * 0.12, crust * 0.5);

  diffuseColor.rgb = stone;

// ---ROUGHNESS---
  // 粗糙度跟着材质走：苔藓最哑，血迹半干微亮，石面中等
  // 金属度不在这里改：metalnessFactor 要到下一个 include 才声明，
  // 直接在 JS 里把材质的 metalness 压到 0.05 更省事也更明确。
  float rn = triplanarNoise(vLocalPos * 1.0, nrm, 8.0, 3) * 0.5 + 0.5;
  roughnessFactor = clamp(0.62 + rn * 0.3 + moss * 0.25 - bloodMask * 0.22, 0.18, 1.0);

// ---EMISSIVE---
  // 台面刻痕：只在顶面、且只有靠近台面高度的地方
  float top = smoothstep(0.72, 0.95, hNorm) * smoothstep(0.55, 0.9, upness);
  float carveN = triplanarNoise(vLocalPos * 3.4 + vec3(5.0), nrm, 5.0, 4);
  float carve = pow(clamp(1.0 - abs(carveN), 0.0, 1.0), 12.0) * top;
  vec3 carveCol = uGold * carve * (0.25 + uEnergy * 1.6);

  // 反噬时整座祭坛的缝隙里渗出血光
  vec3 seepCol = uBlood * bloodMask * uBacklash * 1.6;

  // 烛焰：只有蜡烛把 uFlame 开起来。焰心带一点不规则的明灭，
  // 完全稳定的火焰会立刻读成"贴图"。
  float flicker = 0.72 + 0.28 * sin(uTime * 11.3 + vLocalPos.y * 7.0)
                        * sin(uTime * 6.7 + vLocalPos.x * 4.0);
  vec3 flameCol = mix(uGold, vec3(1.0, 0.86, 0.62), 0.35) * warmSpark * uFlame * flicker;

  totalEmissiveRadiance += carveCol + seepCol + flameCol;

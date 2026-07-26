/**
 * 着色器装配。
 *
 * 每个 shader 单独成文件（便于阅读与改），在这里做两件事：
 * 1. 解析 `#pragma use "xxx.glsl"`，把共享库拼进去。Vite 的 ?raw 只是
 *    把文本原样给我，没有 include 机制，自己实现一个十行的解析器
 *    比引入 glslify 之类的插件更可控。
 * 2. 把注入式 patch（神兽、祭坛）按 `// ---段名---` 切成片段，
 *    供 onBeforeCompile 插到 three 内置着色器的对应位置。
 */

import noiseLib from './lib/noise.glsl?raw';
import sdfLib from './lib/sdf.glsl?raw';
import paletteLib from './lib/palette.glsl?raw';

import planeVertRaw from './plane.vert?raw';
import outerRingRaw from './outerRing.frag?raw';
import runeRingRaw from './runeRing.frag?raw';
import trigramRaw from './trigram.frag?raw';
import sigilRingRaw from './sigilRing.frag?raw';
import coreVertRaw from './core.vert?raw';
import coreFragRaw from './core.frag?raw';
import filamentVertRaw from './filament.vert?raw';
import filamentFragRaw from './filament.frag?raw';
import ashesVertRaw from './ashes.vert?raw';
import ashesFragRaw from './ashes.frag?raw';
import shardsVertRaw from './shards.vert?raw';
import shardsFragRaw from './shards.frag?raw';
import riftFragRaw from './rift.frag?raw';
import fullscreenVertRaw from './fullscreen.vert?raw';
import gradeFragRaw from './grade.frag?raw';
import beastVertRaw from './beast.vert.glsl?raw';
import beastFragRaw from './beast.frag.glsl?raw';
import altarRaw from './altar.glsl?raw';

const LIB: Record<string, string> = {
  'noise.glsl': noiseLib,
  'sdf.glsl': sdfLib,
  'palette.glsl': paletteLib,
};

/** 展开 #pragma use，重复引用的库只插一次 */
function resolve(src: string): string {
  const seen = new Set<string>();
  return src.replace(/^[ \t]*#pragma[ \t]+use[ \t]+"([^"]+)"[ \t]*$/gm, (_m, name: string) => {
    if (seen.has(name)) return '';
    seen.add(name);
    const lib = LIB[name];
    if (lib === undefined) throw new Error(`未知的 shader 库: ${name}`);
    return lib;
  });
}

/** 按 `// ---段名---` 切分 patch 文件 */
function sections(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  const parts = src.split(/^\/\/[ \t]*---([A-Z]+)---[ \t]*$/gm);
  // parts[0] 是文件头注释，之后按 [名字, 内容] 成对出现
  for (let i = 1; i < parts.length; i += 2) out[parts[i]] = parts[i + 1] ?? '';
  return out;
}

export const SH = {
  planeVert: resolve(planeVertRaw),
  outerRing: resolve(outerRingRaw),
  runeRing: resolve(runeRingRaw),
  trigram: resolve(trigramRaw),
  sigilRing: resolve(sigilRingRaw),
  coreVert: resolve(coreVertRaw),
  coreFrag: resolve(coreFragRaw),
  filamentVert: resolve(filamentVertRaw),
  filamentFrag: resolve(filamentFragRaw),
  ashesVert: resolve(ashesVertRaw),
  ashesFrag: resolve(ashesFragRaw),
  shardsVert: resolve(shardsVertRaw),
  shardsFrag: resolve(shardsFragRaw),
  riftFrag: resolve(riftFragRaw),
  fullscreenVert: resolve(fullscreenVertRaw),
  gradeFrag: resolve(gradeFragRaw),
};

const beastVert = sections(beastVertRaw);
const beastFrag = sections(beastFragRaw);
const altar = sections(altarRaw);

export const PATCH = {
  beast: {
    vertexPars: noiseLib + '\n' + (beastVert.PARS ?? ''),
    vertexBody: beastVert.BODY ?? '',
    fragmentPars: noiseLib + '\n' + (beastFrag.PARS ?? ''),
    fragmentDissolve: beastFrag.DISSOLVE ?? '',
    fragmentAlbedo: beastFrag.ALBEDO ?? '',
    fragmentEmissive: beastFrag.EMISSIVE ?? '',
  },
  altar: {
    vertexPars: altar.VPARS ?? '',
    vertexBody: altar.VBODY ?? '',
    fragmentPars: noiseLib + '\n' + (altar.PARS ?? ''),
    fragmentAlbedo: altar.ALBEDO ?? '',
    fragmentRoughness: altar.ROUGHNESS ?? '',
    fragmentEmissive: altar.EMISSIVE ?? '',
  },
} as const;

/**
 * 字体子集化。
 *
 * 中文字体动辄 5~25MB，整包上网页必然拖垮首屏。但这个作品里中文字
 * 的总量其实只有两百来个——全部来自写死的文案。所以做法是：
 * 扫描源码里出现的每一个汉字，只把这些字打进子集，把字体压到 100KB 以内。
 *
 * 扫描而不是手写字表，是因为手写的表一定会和文案改动脱节：
 * 改了一句提示语忘了更新字表，那个字就会以"豆腐块"出现在线上。
 *
 * 用法：node scripts/subset-fonts.mjs
 * 依赖：python3 + fonttools + brotli（pip install fonttools brotli）
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.fonts-cache');
const OUT = join(ROOT, 'public', 'fonts');

const SOURCES = [
  {
    name: 'kai',
    file: 'LXGWWenKai-Regular.ttf',
    url: 'https://github.com/lxgw/LxgwWenKai/releases/download/v1.510/LXGWWenKai-Regular.ttf',
    kind: 'cjk',
  },
  {
    name: 'song',
    file: 'NotoSerifSC.ttf',
    url: 'https://raw.githubusercontent.com/google/fonts/main/ofl/notoserifsc/NotoSerifSC%5Bwght%5D.ttf',
    kind: 'cjk',
  },
  {
    name: 'cinzel',
    file: 'Cinzel.ttf',
    url: 'https://raw.githubusercontent.com/google/fonts/main/ofl/cinzel/Cinzel%5Bwght%5D.ttf',
    kind: 'latin',
  },
  {
    name: 'cormorant',
    file: 'CormorantGaramond.ttf',
    url: 'https://raw.githubusercontent.com/google/fonts/main/ofl/cormorantgaramond/CormorantGaramond%5Bwght%5D.ttf',
    kind: 'latin',
  },
];

/** 递归收集需要扫描的文件 */
function collect(dir, exts, acc = []) {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) collect(p, exts, acc);
    else if (exts.some((e) => p.endsWith(e))) acc.push(p);
  }
  return acc;
}

// CJK 统一表意文字 + 扩展A + 中文标点
const CJK = /[　-〿㐀-䶿一-鿿＀-￯]/u;

/**
 * 只从"会被渲染的字符串"里取字，不扫注释。
 *
 * 这一点很关键：本工程的注释是中文的，总量比文案大一个数量级。
 * 直接扫全文会把一千多个只存在于源码里的汉字打进字体，
 * 子集立刻从 60KB 涨到 250KB——而那些字一个都不会显示出来。
 */
function stripComments(src) {
  // 先摘掉块注释，再摘行注释。顺序反了会把块注释里的 // 当成行注释起点。
  return src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
}

function extractLiterals(src) {
  const out = [];
  // 单引号 / 双引号 / 模板串。够用即可——这里只需要把汉字捞出来，
  // 不需要真的解析 JS。
  const re = /'([^'\\\n]|\\.)*'|"([^"\\\n]|\\.)*"|`([^`\\]|\\.)*`/g;
  let m;
  while ((m = re.exec(src)) !== null) out.push(m[0]);
  return out.join('');
}

function gatherGlyphs() {
  const files = [
    ...collect(join(ROOT, 'src'), ['.ts']),
    join(ROOT, 'index.html'),
  ].filter(existsSync);

  const chars = new Set();
  for (const f of files) {
    const raw = readFileSync(f, 'utf8');
    // HTML 里正文直接躺在标签之间，没有字符串字面量可摘
    const text = f.endsWith('.html') ? raw.replace(/<style[\s\S]*?<\/style>/g, ' ') : extractLiterals(stripComments(raw));
    for (const ch of text) if (CJK.test(ch)) chars.add(ch);
  }
  // 界面上还会出现由程序拼出来的日期与序号
  for (const ch of '0123456789年月日时分秒·—…、。，：；！？「」（）／%') chars.add(ch);
  return [...chars].sort().join('');
}

const LATIN =
  ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~·—…‘’“”';

function fetchIfMissing(src) {
  const dest = join(CACHE, src.file);
  if (existsSync(dest) && statSync(dest).size > 50_000) return dest;
  mkdirSync(CACHE, { recursive: true });
  process.stdout.write(`下载 ${src.file} …\n`);
  execFileSync('curl', ['-sSL', '--fail', '-o', dest, src.url], { stdio: 'inherit' });
  return dest;
}

/**
 * 变量字体先实例化到单一字重再子集。
 * 不做这一步的话，整条 wght 轴会被原样带进 woff2——
 * 思源宋体的子集会因此从 60KB 涨到近 400KB。
 */
function instanceIfVariable(src, name) {
  const out = join(CACHE, `${name}-static.ttf`);
  if (existsSync(out)) return out;
  try {
    execFileSync('python3', ['-m', 'fontTools.varLib.instancer', src, 'wght=400', '-o', out], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    return out;
  } catch {
    // 静态字体本来就没有轴，实例化失败是预期内的
    return src;
  }
}

function subset(src, text, outFile) {
  execFileSync(
    'python3',
    [
      '-m', 'fontTools.subset', src,
      `--text=${text}`,
      '--flavor=woff2',
      `--output-file=${outFile}`,
      // 变量字体先实例化到常规字重，不然子集里会带着整条字重轴
      '--layout-features=kern,liga,calt',
      '--desubroutinize',
      '--no-hinting',
      '--drop-tables+=DSIG',
      '--name-IDs=1,2,3,4,6',
    ],
    { stdio: 'inherit' },
  );
}

mkdirSync(OUT, { recursive: true });
const cjkText = gatherGlyphs();
writeFileSync(join(CACHE, 'glyphs.txt'), cjkText, 'utf8');
process.stdout.write(`扫描到 ${[...cjkText].length} 个中文字符\n`);

for (const src of SOURCES) {
  const file = instanceIfVariable(fetchIfMissing(src), src.name);
  const out = join(OUT, `${src.name}-sub.woff2`);
  subset(file, src.kind === 'cjk' ? cjkText + LATIN : LATIN, out);
  const kb = (statSync(out).size / 1024).toFixed(1);
  process.stdout.write(`${src.name}-sub.woff2  ${kb} KB\n`);
}

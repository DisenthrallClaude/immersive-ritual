import { rm, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * 构建产物里只保留压缩过的模型。
 *
 * public/models/ 下的原始 GLB 是仓库里的源资产（单个 65~90MB，共 837MB），
 * 运行时只在压缩版缺失时才会被读到——而压缩版是一起发布的，所以生产环境
 * 永远走不到那条路。vite 会把整个 public/ 原样拷进 dist，不清掉的话
 * 一个静态站点要背着 837MB 用不上的文件。
 */
function pruneRawModels(): Plugin {
  return {
    name: 'prune-raw-models',
    apply: 'build',
    async closeBundle() {
      const dir = join('dist', 'models');
      let entries: string[];
      try {
        entries = await readdir(dir);
      } catch {
        return;
      }
      for (const name of entries) {
        if (name.endsWith('.glb')) await rm(join(dir, name), { force: true });
      }
    },
  };
}

export default defineConfig({
  plugins: [pruneRawModels()],
  // 相对路径产物，方便丢到任意静态托管的子目录下
  base: './',
  build: {
    target: 'es2022',
    assetsInlineLimit: 4096,
    rollupOptions: {
      output: {
        // three 与 mediapipe 体量差异极大且缓存周期不同，拆开可以让
        // 改动业务代码时不必让用户重新下载 10MB+ 的第三方包
        manualChunks: {
          three: ['three'],
          mediapipe: ['@mediapipe/tasks-vision'],
        },
      },
    },
  },
  server: {
    host: true,
    port: 5173,
  },
  assetsInclude: ['**/*.glsl'],
});

import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  return {
    base: './',
    define: { __DEMO__: JSON.stringify(demo) },
    plugins: demo ? [viteSingleFile()] : [],
    server: { proxy: { '/api': { target: 'http://localhost:8787', ws: true }, '/ipfs': 'http://localhost:8787' }, fs: { allow: ['..'] } },
    build: { outDir: demo ? '../dist-demo' : '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 }
  };
});

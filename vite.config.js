import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// Emit /sw.js with every built asset precached, so the editor works offline.
const offline = () => ({
  name: 'cp-sw',
  apply: 'build',
  generateBundle(_, bundle) {
    const assets = Object.keys(bundle).filter((f) => f.startsWith('assets/')).map((f) => '/' + f);
    const src = readFileSync(new URL('./sw/sw.js', import.meta.url), 'utf8')
      .replace('__VERSION__', Date.now().toString(36))
      .replace('__ASSETS__', JSON.stringify(assets));
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: src });
  },
});

export default defineConfig({
  plugins: [offline()],
  build: {
    target: 'es2022',
    cssMinify: true,
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('@codemirror') || id.includes('@lezer') || id.includes('codemirror/')) return 'cm';
        },
      },
    },
  },
});

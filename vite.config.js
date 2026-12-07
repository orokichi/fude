import { defineConfig } from 'vite';
export default defineConfig({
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

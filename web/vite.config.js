import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

export default defineConfig({
  plugins: [preact()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
    cssMinify: true,
  },
  server: {
    port: 5173,
    host: true,
    proxy: { '/api': 'http://localhost:8090' },
  },
});

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Relative asset paths: the Android WebView loads the bundle from local files.
  base: './',
  build: { outDir: 'dist', target: 'es2022' },
});

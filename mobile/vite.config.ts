import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Relative asset paths: the Android WebView loads the bundle from local files.
  base: './',
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version) },
  // Unminified: this is a test app, and readable names make on-device crash reports useful.
  build: { outDir: 'dist', target: 'es2022', minify: false },
});

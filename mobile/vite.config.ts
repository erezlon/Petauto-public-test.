import legacy from '@vitejs/plugin-legacy';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    react(),
    // Any Android phone: Android 7+ WebViews that were never updated still get
    // a working app (transpiled syntax, polyfilled APIs such as Array.at).
    legacy({ targets: ['chrome >= 64', 'android >= 7'], modernPolyfills: true }),
  ],
  // Relative asset paths: the Android WebView loads the bundle from local files.
  base: './',
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version) },
  build: { outDir: 'dist' },
});

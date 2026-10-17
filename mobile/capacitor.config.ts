import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.petauto.app',
  appName: 'PetAuto',
  webDir: 'dist',
  plugins: {
    // Route fetch() through the native HTTP stack: the API needs no CORS
    // allow-list for the app, and requests are not subject to WebView CORS.
    CapacitorHttp: { enabled: true },
  },
};

export default config;

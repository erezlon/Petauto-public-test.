import { Capacitor } from '@capacitor/core';

// The same build is served by the API as a web app at /app (owners) and
// /clinic (clinics), installable from the browser (docs/mobile-app.md,
// "Web app and PWA"). Only there: the manifest for the right flavour, its
// theme colour, and the service worker (public/sw.js) that keeps the installed
// app opening offline. Inside the Android app none of this applies.
const FLAVOURS = {
  app: { manifest: '/manifest-owner.webmanifest', theme: '#0b5e73' },
  clinic: { manifest: '/manifest-clinic.webmanifest', theme: '#1e3a5f' },
} as const;

export function setupWebApp() {
  if (Capacitor.isNativePlatform()) return;
  const base = /^\/(app|clinic)(?=\/|$)/.exec(window.location.pathname)?.[1] as keyof typeof FLAVOURS | undefined;
  if (!base) return; // vite dev server, or served from somewhere else
  const flavour = FLAVOURS[base];

  const link = document.createElement('link');
  link.rel = 'manifest';
  link.href = flavour.manifest;
  document.head.appendChild(link);

  let theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!theme) {
    theme = document.createElement('meta');
    theme.name = 'theme-color';
    document.head.appendChild(theme);
  }
  theme.content = flavour.theme;

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(`/${base}/sw.js`, { scope: `/${base}/` }).catch(() => {});
    });
  }
}

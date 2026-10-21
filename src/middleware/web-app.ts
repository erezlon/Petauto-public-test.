import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';

/**
 * The app's web build (mobile/dist), served by the API so the same app runs in
 * a browser and installs as a PWA. The owner app lives under /app and the
 * clinic app under /clinic; both are single-page apps whose index.html is
 * served for every path below them (the app itself has no routes, so there is
 * nothing to match). Build assets have hashed names and are cached forever;
 * index.html, the manifests and the service worker are always revalidated.
 */
export interface WebApp {
  dir: string;
  /** CSP hashes of the inline scripts in index.html (@vitejs/plugin-legacy adds a few). */
  scriptHashes: string[];
}

export const WEB_APP_PATHS = ['/app', '/clinic'] as const;

export function loadWebApp(webDir: string): WebApp | undefined {
  const dir = path.resolve(webDir);
  const index = path.join(dir, 'index.html');
  if (!existsSync(index)) return undefined;
  const html = readFileSync(index, 'utf8');
  const scriptHashes: string[] = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\ssrc\s*=/i.test(m[1]!) || m[2]!.trim() === '') continue;
    scriptHashes.push(`'sha256-${createHash('sha256').update(m[2]!).digest('base64')}'`);
  }
  return { dir, scriptHashes };
}

export function registerWebApp(app: Express, web: WebApp) {
  const index = path.join(web.dir, 'index.html');
  const serveStatic = express.static(web.dir, {
    index: false,
    redirect: false,
    setHeaders: (res, file) => {
      const hashed = path.relative(web.dir, file).startsWith(`assets${path.sep}`);
      res.setHeader('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
  const sendIndex: express.RequestHandler = (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(index);
  };
  app.get('/', (_req, res) => void res.redirect('/app'));
  // Files at the root too (manifest icons and the service worker use absolute paths).
  app.use(serveStatic);
  for (const prefix of WEB_APP_PATHS) {
    app.use(prefix, serveStatic); // ./assets/… relative to /app/ or /clinic/
    app.get([prefix, `${prefix}/*rest`], sendIndex);
  }
}

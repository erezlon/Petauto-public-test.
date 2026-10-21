import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { useHarness } from '../helpers/harness.js';

// A stand-in for mobile/dist: index.html with one inline script (as
// @vitejs/plugin-legacy adds) and a hashed asset.
const webDir = mkdtempSync(path.join(tmpdir(), 'petauto-web-'));
const INLINE = 'window.__vite_is_modern_browser=true';
writeFileSync(
  path.join(webDir, 'index.html'),
  `<!doctype html><html><head><script type="module">${INLINE}</script></head><body><div id="root">web app</div></body></html>`,
);
mkdirSync(path.join(webDir, 'assets'));
writeFileSync(path.join(webDir, 'assets', 'x.js'), 'console.log("x")');
writeFileSync(path.join(webDir, 'manifest-owner.webmanifest'), '{"name":"PetAuto"}');
afterAll(() => rmSync(webDir, { recursive: true, force: true }));

const h = useHarness({ WEB_DIR: webDir });

describe('web app (WEB_DIR)', () => {
  it('serves the owner and clinic apps as single-page apps', async () => {
    for (const url of ['/app', '/app/', '/app/pets/123', '/clinic', '/clinic/anything', '/clinic/a/b?x=1']) {
      const res = await request(h.app).get(url);
      expect(res.status, url).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.headers['cache-control']).toBe('no-cache');
      expect(res.text).toContain('web app');
    }
  });

  it('redirects / to the owner app', async () => {
    const res = await request(h.app).get('/');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/app');
  });

  it('serves build assets at the root and below each app, cached forever', async () => {
    for (const url of ['/assets/x.js', '/app/assets/x.js', '/clinic/assets/x.js']) {
      const res = await request(h.app).get(url);
      expect(res.status, url).toBe(200);
      expect(res.headers['content-type']).toContain('javascript');
      expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
      expect(res.text).toBe('console.log("x")');
    }
    const manifest = await request(h.app).get('/manifest-owner.webmanifest').expect(200);
    expect(manifest.headers['cache-control']).toBe('no-cache');
    await request(h.app).get('/assets/missing.js').expect(404);
  });

  it('lets the app run under the CSP: inline scripts by hash, images and fonts from here', async () => {
    const res = await request(h.app).get('/app').expect(200);
    const csp = String(res.headers['content-security-policy']);
    const hash = `'sha256-${createHash('sha256').update(INLINE).digest('base64')}'`;
    expect(csp).toMatch(new RegExp(`script-src 'self' data: ${hash.replace(/[+/=]/g, '\\$&')}`));
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("font-src 'self'");
    expect(csp).toContain("worker-src 'self'");
  });

  it('keeps the API, docs and health endpoints', async () => {
    await request(h.app).get('/healthz').expect(200, { status: 'ok' });
    await request(h.app).get('/readyz').expect(200, { status: 'ready' });
    await request(h.app).get('/v1/openapi.json').expect(200);
    const docs = await request(h.app).get('/docs/');
    expect(docs.status).toBe(200);
    const res = await request(h.app).get('/v1/nope');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({ code: 'not_found', status: 404 });
    // Unknown paths outside the apps are still API-style 404s.
    const other = await request(h.app).get('/something');
    expect(other.status).toBe(404);
    expect(other.headers['content-type']).toContain('application/problem+json');
  });
});

describe('without a web build', () => {
  const bare = useHarness({ WEB_DIR: path.join(webDir, 'does-not-exist') });

  it('serves nothing at / or /app', async () => {
    const root = await request(bare.app).get('/');
    expect(root.status).toBe(404);
    expect(root.headers['content-type']).toContain('application/problem+json');
    await request(bare.app).get('/app').expect(404);
    const csp = String((await request(bare.app).get('/healthz')).headers['content-security-policy']);
    expect(csp).toContain("script-src 'self';");
  });
});

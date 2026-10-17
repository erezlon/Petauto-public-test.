import { createHmac, timingSafeEqual } from 'node:crypto';
import express, { type Router } from 'express';
import type { Db } from '../db.js';
import type { ObjectStorage } from './storage.js';

/**
 * Object storage in Postgres for the free test deployment (DEMO_MODE without
 * S3). It mimics S3 presigned URLs: the API hands out short-lived links to its
 * own /v1/blobs endpoint, signed with HMAC. An upload link is bound to one key,
 * content type and exact size; a download link to one key. The signature is
 * the only credential, so these routes allow any origin (like a bucket's CORS).
 */
export interface DbStorageOptions {
  db: Db;
  /** Public base URL of this API, as clients reach it (e.g. https://x.onrender.com). */
  publicBaseUrl: string;
  /** 32+ bytes; derived from DEMO_SECRET. */
  signingKey: Buffer;
  maxUploadBytes: number;
}

interface Claims {
  op: 'put' | 'get';
  k: string;
  exp: number; // unix seconds
  ct?: string; // put: exact Content-Type
  sz?: number; // put: exact size
  fn?: string; // get: download file name
}

export function createDbStorage(opts: DbStorageOptions): ObjectStorage & { router: Router } {
  const { db } = opts;
  const base = opts.publicBaseUrl.replace(/\/+$/, '');

  const mac = (payload: string) => createHmac('sha256', opts.signingKey).update(payload).digest('base64url');
  const sign = (c: Claims) => {
    const payload = Buffer.from(JSON.stringify(c)).toString('base64url');
    return `${payload}.${mac(payload)}`;
  };
  function verify(token: string, op: Claims['op']): Claims | null {
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;
    const expected = Buffer.from(mac(payload));
    const given = Buffer.from(sig);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    try {
      const c = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Claims;
      return c.op === op && c.exp * 1000 > Date.now() ? c : null;
    } catch {
      return null;
    }
  }
  const exp = (ttlSec: number) => Math.floor(Date.now() / 1000) + ttlSec;

  async function store(key: string, body: Uint8Array, contentType: string) {
    const data = { contentType, sizeBytes: body.byteLength, body: Buffer.from(body) };
    await db.storedObject.upsert({ where: { key }, create: { key, ...data }, update: data });
  }

  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Methods', 'GET, PUT');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.set('Access-Control-Max-Age', '600');
    if (req.method === 'OPTIONS') return void res.sendStatus(204);
    next();
  });
  router.put('/:token', express.raw({ type: () => true, limit: opts.maxUploadBytes }), async (req, res, next) => {
    try {
      const c = verify(String(req.params.token), 'put');
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      // Same rules as a presigned S3 PUT: signed type and exact length.
      if (!c || req.get('content-type') !== c.ct || body.byteLength !== c.sz) return void res.sendStatus(403);
      await store(c.k, body, c.ct!);
      res.sendStatus(200);
    } catch (err) {
      next(err);
    }
  });
  router.get('/:token', async (req, res, next) => {
    try {
      const c = verify(String(req.params.token), 'get');
      if (!c) return void res.sendStatus(403);
      const obj = await db.storedObject.findUnique({ where: { key: c.k } });
      if (!obj) return void res.sendStatus(404);
      res.set('Content-Type', obj.contentType);
      res.set('Cache-Control', 'private, max-age=300');
      res.set('X-Content-Type-Options', 'nosniff');
      if (c.fn) res.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(c.fn)}`);
      res.send(Buffer.from(obj.body));
    } catch (err) {
      next(err);
    }
  });

  return {
    router,
    async presignUpload(key, contentType, sizeBytes, expiresInSec) {
      const token = sign({ op: 'put', k: key, ct: contentType, sz: sizeBytes, exp: exp(expiresInSec) });
      return {
        url: `${base}/v1/blobs/${token}`,
        method: 'PUT',
        headers: { 'Content-Type': contentType, 'Content-Length': String(sizeBytes) },
        expiresAt: new Date(Date.now() + expiresInSec * 1000),
      };
    },
    presignDownload: async (key, expiresInSec, fileName) =>
      `${base}/v1/blobs/${sign({ op: 'get', k: key, exp: exp(expiresInSec), ...(fileName ? { fn: fileName } : {}) })}`,
    async head(key) {
      const o = await db.storedObject.findUnique({ where: { key }, select: { sizeBytes: true, contentType: true } });
      return o ? { sizeBytes: o.sizeBytes, contentType: o.contentType } : null;
    },
    put: (key, body, contentType) =>
      store(key, typeof body === 'string' ? new TextEncoder().encode(body) : body, contentType),
    async delete(key) {
      await db.storedObject.deleteMany({ where: { key } });
    },
    async get(key) {
      const o = await db.storedObject.findUnique({ where: { key }, select: { body: true } });
      return o ? new Uint8Array(o.body) : null;
    },
    async list(prefix) {
      const rows = await db.storedObject.findMany({
        where: { key: { startsWith: prefix } },
        select: { key: true },
        orderBy: { key: 'asc' },
      });
      return rows.map((r) => r.key);
    },
  };
}

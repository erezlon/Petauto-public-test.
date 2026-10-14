import type { Db } from '../../lib/db.js';
import type { ObjectStorage } from '../../lib/storage/storage.js';

/**
 * External anchors for the audit hash chain. The chain proves rows weren't
 * edited one by one; an anchor written to write-once storage (S3 Object Lock,
 * outside the database's control) also proves the log wasn't rewritten as a
 * whole by someone with database superuser access.
 */
export const ANCHOR_PREFIX = 'audit-anchors/';

export interface AuditAnchor {
  lastId: string;
  lastHash: string;
  at: string;
}

export async function anchorAuditChain(db: Db, storage: ObjectStorage): Promise<AuditAnchor | null> {
  const last = await db.auditLog.findFirst({ orderBy: { id: 'desc' }, select: { id: true, hash: true } });
  if (!last) return null;
  const anchor: AuditAnchor = { lastId: last.id.toString(), lastHash: last.hash, at: new Date().toISOString() };
  // ISO timestamps sort lexically, so the newest anchor is the last key.
  await storage.put(`${ANCHOR_PREFIX}${anchor.at}.json`, JSON.stringify(anchor), 'application/json');
  return anchor;
}

/** Checks the most recent anchors still match the database (default: last 24). */
export async function verifyAnchors(
  db: Db,
  storage: ObjectStorage,
  lastN = 24,
): Promise<{ ok: boolean; checked: number; mismatch?: AuditAnchor }> {
  const keys = (await storage.list(ANCHOR_PREFIX)).slice(-lastN);
  for (const key of keys) {
    const body = await storage.get(key);
    if (!body) continue;
    const anchor = JSON.parse(new TextDecoder().decode(body)) as AuditAnchor;
    const row = await db.auditLog.findUnique({ where: { id: BigInt(anchor.lastId) }, select: { hash: true } });
    if (row?.hash !== anchor.lastHash) return { ok: false, checked: keys.length, mismatch: anchor };
  }
  return { ok: true, checked: keys.length };
}

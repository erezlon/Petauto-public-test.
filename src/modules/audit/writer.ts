import { createHash } from 'node:crypto';
import type { Db, Prisma } from '../../lib/db.js';
import type { RequestCtx } from '../../lib/request-ctx.js';

export type AuditAction =
  | 'READ'
  | 'LIST'
  | 'CREATE'
  | 'AMEND'
  | 'MARK_IN_ERROR'
  | 'GRANT'
  | 'REVOKE'
  | 'UPLOAD_URL'
  | 'UPLOAD_COMPLETE'
  | 'DOWNLOAD_URL'
  | 'LOOKUP'
  | 'EXPORT'
  | 'SHRED'
  | 'ISSUE'
  | 'PAY'
  | 'VOID'
  | 'BOOK'
  | 'CONFIRM'
  | 'CANCEL'
  | 'LOGIN';

export type AuditResource =
  | 'VISIT'
  | 'VACCINATION'
  | 'ATTACHMENT'
  | 'ACCESS_GRANT'
  | 'PET'
  | 'PET_RECORDS'
  | 'PATIENT_LIST'
  | 'AUDIT_LOG'
  | 'CLINIC_STAFF'
  | 'INVOICE'
  | 'APPOINTMENT'
  | 'SESSION';

export type AuditActorRole = 'OWNER' | 'VET' | 'CLINIC_STAFF' | 'PLATFORM_ADMIN' | 'SYSTEM';

export interface AuditEntry {
  actorRole: AuditActorRole;
  action: AuditAction;
  outcome: 'ALLOWED' | 'DENIED';
  resourceType: AuditResource;
  resourceId?: string | null | undefined;
  petId?: string | null | undefined;
  clinicId?: string | null | undefined;
  reason?: string | null | undefined;
}

type Client = Db | Prisma.TransactionClient;

// One lock id for the whole chain; serializes audit inserts so each row can
// point at its predecessor. Held only until the surrounding transaction commits.
const CHAIN_LOCK = 0x70_61_75_64; // "paud"

interface HashedFields {
  at: Date;
  actorId: string | null;
  actorRole: string;
  action: string;
  outcome: string;
  resourceType: string;
  resourceId: string | null;
  petId: string | null;
  clinicId: string | null;
  requestId: string | null;
  ip: string | null;
  userAgent: string | null;
  reason: string | null;
}

export function auditHash(prevHash: string | null, f: HashedFields): string {
  const canonical = JSON.stringify([
    prevHash,
    f.at.toISOString(),
    f.actorId,
    f.actorRole,
    f.action,
    f.outcome,
    f.resourceType,
    f.resourceId,
    f.petId,
    f.clinicId,
    f.requestId,
    f.ip,
    f.userAgent,
    f.reason,
  ]);
  return createHash('sha256').update(canonical).digest('hex');
}

async function append(tx: Prisma.TransactionClient, fields: HashedFields) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CHAIN_LOCK}::bigint)`;
  const last = await tx.auditLog.findFirst({ orderBy: { id: 'desc' }, select: { hash: true } });
  const prevHash = last?.hash ?? null;
  await tx.auditLog.create({
    data: { ...fields, outcome: fields.outcome as 'ALLOWED' | 'DENIED', prevHash, hash: auditHash(prevHash, fields) },
  });
}

/**
 * Appends an audit entry. Pass a transaction client to make the entry commit
 * (or roll back) together with the change it describes; pass the root client
 * for reads and denials, which must be recorded on their own.
 */
export async function writeAudit(
  client: Client,
  ctx: Pick<RequestCtx, 'requestId' | 'ip' | 'userAgent'> & { actor?: { id: string } | null },
  entry: AuditEntry,
) {
  const fields: HashedFields = {
    at: new Date(),
    actorId: ctx.actor?.id ?? null,
    actorRole: entry.actorRole,
    action: entry.action,
    outcome: entry.outcome,
    resourceType: entry.resourceType,
    resourceId: entry.resourceId ?? null,
    petId: entry.petId ?? null,
    clinicId: entry.clinicId ?? null,
    requestId: ctx.requestId ?? null,
    ip: ctx.ip ?? null,
    userAgent: ctx.userAgent ?? null,
    reason: entry.reason?.slice(0, 500) ?? null,
  };
  if ('$transaction' in client) {
    await (client as Db).$transaction((tx) => append(tx, fields));
  } else {
    await append(client, fields);
  }
}

export const SYSTEM_CTX = { requestId: 'system', ip: undefined, userAgent: undefined, actor: null };

/** Recomputes the chain end to end. Run by `npm run audit:verify` and in tests. */
export async function verifyAuditChain(
  db: Db,
  batchSize = 1000,
): Promise<{ ok: boolean; checked: number; brokenAtId?: bigint }> {
  let prevHash: string | null = null;
  let checked = 0;
  let cursor: bigint | undefined;
  for (;;) {
    const rows = await db.auditLog.findMany({
      orderBy: { id: 'asc' },
      take: batchSize,
      ...(cursor !== undefined ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (rows.length === 0) return { ok: true, checked };
    for (const row of rows) {
      if (row.prevHash !== prevHash || row.hash !== auditHash(prevHash, row))
        return { ok: false, checked, brokenAtId: row.id };
      prevHash = row.hash;
      checked++;
    }
    cursor = rows.at(-1)!.id;
  }
}

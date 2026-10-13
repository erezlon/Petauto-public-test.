import type { Db } from '../../lib/db.js';
import type { Actor } from '../../middleware/authenticate.js';
import { assertCanManagePet, type CustodyFacts } from './policy.js';

export const custodySelect = { ownerId: true, organizationId: true, deletedAt: true } as const;

/** Organizations (verified only) where the user is staff. */
export async function verifiedOrgIdsOf(db: Db, userId: string): Promise<Set<string>> {
  const rows = await db.organizationStaff.findMany({
    where: { userId, organization: { status: 'VERIFIED' } },
    select: { organizationId: true },
  });
  return new Set(rows.map((r) => r.organizationId));
}

export async function isCustodian(db: Db, actorId: string, pet: CustodyFacts): Promise<boolean> {
  if (pet.deletedAt) return false;
  if (pet.ownerId === actorId) return true;
  return pet.organizationId !== null && (await verifiedOrgIdsOf(db, actorId)).has(pet.organizationId);
}

export async function assertCustodian(db: Db, actor: Actor, pet: CustodyFacts | null): Promise<void> {
  assertCanManagePet(actor, pet, pet?.organizationId ? await verifiedOrgIdsOf(db, actor.id) : undefined);
}

/** Who to notify about a pet: its owner, or the admins of the organization holding it. */
export async function custodianUserIds(
  db: Db,
  pet: { ownerId: string | null; organizationId: string | null },
): Promise<string[]> {
  if (pet.ownerId) return [pet.ownerId];
  if (!pet.organizationId) return [];
  const admins = await db.organizationStaff.findMany({
    where: { organizationId: pet.organizationId, role: 'ORG_ADMIN' },
    select: { userId: true },
  });
  return admins.map((a) => a.userId);
}

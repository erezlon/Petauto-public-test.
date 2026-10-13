import type { Actor } from '../../middleware/authenticate.js';
import { notFound } from '../../lib/errors.js';

export interface CustodyFacts {
  ownerId: string | null;
  organizationId: string | null;
  deletedAt: Date | null;
}

/**
 * Who may manage a pet (profile, record sharing, lost reports, membership):
 * its owner, or staff of the verified organization holding it. Vets get
 * record access separately, through grants (records/access.ts).
 *
 * Failing returns 404, not 403, so pet ids can't be probed.
 */
export function assertCanManagePet(
  actor: Actor,
  pet: CustodyFacts | null,
  actorVerifiedOrgIds: ReadonlySet<string> = new Set(),
): asserts pet {
  if (!pet || pet.deletedAt) throw notFound();
  if (pet.ownerId !== null && pet.ownerId === actor.id) return;
  if (pet.organizationId !== null && actorVerifiedOrgIds.has(pet.organizationId)) return;
  throw notFound();
}

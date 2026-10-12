import type { Actor } from '../../middleware/authenticate.js';
import { notFound } from '../../lib/errors.js';

/**
 * Who may manage a pet's profile. Today only its owner. Phase 3 adds vets
 * (read-only, via clinic access grants), and shelter custody would extend
 * this one function rather than every handler.
 *
 * Failing returns 404, not 403, so pet ids can't be probed.
 */
export function assertCanManagePet(actor: Actor, pet: { ownerId: string; deletedAt: Date | null } | null): asserts pet {
  if (!pet || pet.deletedAt || pet.ownerId !== actor.id) throw notFound();
}

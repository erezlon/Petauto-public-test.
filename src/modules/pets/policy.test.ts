import { describe, expect, it } from 'vitest';
import type { Actor } from '../../middleware/authenticate.js';
import { assertCanManagePet } from './policy.js';

const actor: Actor = { id: 'u1', platformRole: 'USER', status: 'ACTIVE', locale: 'he' };
const owned = { ownerId: 'u1', organizationId: null, deletedAt: null };
const orgPet = { ownerId: null, organizationId: 'org1', deletedAt: null };

describe('assertCanManagePet', () => {
  it('allows the owner', () => {
    expect(() => assertCanManagePet(actor, owned)).not.toThrow();
  });

  it('allows staff of the verified organization holding the pet', () => {
    expect(() => assertCanManagePet(actor, orgPet, new Set(['org1']))).not.toThrow();
    expect(() => assertCanManagePet(actor, orgPet, new Set(['org2']))).toThrow(
      expect.objectContaining({ status: 404 }),
    );
    expect(() => assertCanManagePet(actor, orgPet)).toThrow(expect.objectContaining({ status: 404 }));
  });

  it.each([
    ['another owner', { ...owned, ownerId: 'u2' }],
    ['a deleted pet', { ...owned, deletedAt: new Date() }],
    ['a missing pet', null],
  ])('hides %s as 404', (_label, pet) => {
    expect(() => assertCanManagePet(actor, pet)).toThrow(expect.objectContaining({ status: 404 }));
  });

  it('gives platform admins no implicit access to pets', () => {
    expect(() => assertCanManagePet({ ...actor, id: 'admin', platformRole: 'PLATFORM_ADMIN' }, owned)).toThrow();
  });
});

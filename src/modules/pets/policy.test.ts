import { describe, expect, it } from 'vitest';
import type { Actor } from '../../middleware/authenticate.js';
import { assertCanManagePet } from './policy.js';

const actor: Actor = {
  id: 'u1',
  platformRole: 'USER',
  status: 'ACTIVE',
  locale: 'he',
};

describe('assertCanManagePet', () => {
  it('allows the owner', () => {
    expect(() => assertCanManagePet(actor, { ownerId: 'u1', deletedAt: null })).not.toThrow();
  });

  it.each([
    ['another owner', { ownerId: 'u2', deletedAt: null }],
    ['a deleted pet', { ownerId: 'u1', deletedAt: new Date() }],
    ['a missing pet', null],
  ])('hides %s as 404', (_label, pet) => {
    expect(() => assertCanManagePet(actor, pet)).toThrow(expect.objectContaining({ status: 404 }));
  });

  it('gives platform admins no implicit access to pets', () => {
    expect(() =>
      assertCanManagePet({ ...actor, id: 'admin', platformRole: 'PLATFORM_ADMIN' }, { ownerId: 'u1', deletedAt: null }),
    ).toThrow();
  });
});

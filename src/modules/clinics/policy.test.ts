import { describe, expect, it } from 'vitest';
import type { Actor } from '../../middleware/authenticate.js';
import { assertCanChangeClinicStatus, assertCanManageClinic, canManageClinic } from './policy.js';

const user: Actor = { id: 'u', platformRole: 'USER', status: 'ACTIVE', locale: 'he' };
const admin: Actor = { ...user, platformRole: 'PLATFORM_ADMIN' };

describe('clinic policy', () => {
  it('lets clinic admins and platform admins manage', () => {
    expect(canManageClinic(user, ['CLINIC_ADMIN'])).toBe(true);
    expect(canManageClinic(admin, [])).toBe(true);
  });

  it('does not let vets, other users or anonymous callers manage', () => {
    expect(canManageClinic(user, ['VET'])).toBe(false);
    expect(canManageClinic(user, [])).toBe(false);
    expect(canManageClinic(undefined, [])).toBe(false);
    expect(() => assertCanManageClinic(user, ['VET'])).toThrow(expect.objectContaining({ status: 403 }));
  });

  it('reserves status changes for platform admins', () => {
    expect(() => assertCanChangeClinicStatus(admin)).not.toThrow();
    expect(() => assertCanChangeClinicStatus(user)).toThrow(expect.objectContaining({ status: 403 }));
  });
});

import type { ClinicRole } from '../../generated/prisma/enums.js';
import { forbidden } from '../../lib/errors.js';
import type { Actor } from '../../middleware/authenticate.js';

export const canManageClinic = (actor: Actor | undefined, rolesAtClinic: ClinicRole[]): boolean =>
  !!actor && (actor.platformRole === 'PLATFORM_ADMIN' || rolesAtClinic.includes('CLINIC_ADMIN'));

/** Clinic admins manage their own clinic; platform admins manage all. */
export function assertCanManageClinic(actor: Actor, rolesAtClinic: ClinicRole[]): void {
  if (!canManageClinic(actor, rolesAtClinic)) throw forbidden();
}

/** Activating/deactivating a clinic is a platform decision. */
export function assertCanChangeClinicStatus(actor: Actor): void {
  if (actor.platformRole !== 'PLATFORM_ADMIN') throw forbidden();
}

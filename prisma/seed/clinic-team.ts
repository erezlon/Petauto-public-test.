import type { Deps } from '../../src/deps.js';

/**
 * Clinic-side demo for the PetAuto Clinic app: a clinic manager at the demo
 * clinic, and a vet whose licence is waiting for an admin to verify it.
 * Idempotent.
 */
export async function seedClinicTeam(
  { db }: Pick<Deps, 'db'>,
  people: { manager: { id: string }; pendingVet: { id: string } },
) {
  const clinic = await db.clinic.findFirstOrThrow({
    where: { name: { path: ['he'], equals: 'מרפאה וטרינרית אלון – רחביה' } },
  });
  await db.clinicStaff.upsert({
    where: { clinicId_userId_role: { clinicId: clinic.id, userId: people.manager.id, role: 'CLINIC_ADMIN' } },
    update: {},
    create: { clinicId: clinic.id, userId: people.manager.id, role: 'CLINIC_ADMIN' },
  });
  await db.vetProfile.upsert({
    where: { userId: people.pendingVet.id },
    update: {},
    create: { userId: people.pendingVet.id, licenseNumber: 'IL-DEMO-2002', status: 'PENDING' },
  });
  return { clinic: clinic.id };
}

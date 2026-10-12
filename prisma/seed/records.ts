import type { Deps } from '../../src/deps.js';
import { newId } from '../../src/lib/ids.js';
import { createGrantsService } from '../../src/modules/records/grants.service.js';
import { createVisitsService } from '../../src/modules/records/visits.service.js';
import type { CreateVisitBody } from '../../src/modules/records/schemas.js';
import type { z } from 'zod';

const ctxFor = (userId: string, platformRole: 'USER' | 'PLATFORM_ADMIN' = 'USER') => ({
  actor: { id: userId, platformRole, status: 'ACTIVE' as const, locale: 'he' as const },
  requestId: 'seed',
  ip: undefined,
  userAgent: 'seed',
  locale: 'he' as const,
});

/**
 * Demo medical data: a verified vet at the Rehavia clinic, the demo owner's
 * consent and grant, and one visit with a rabies vaccination. Goes through the
 * real services, so it is encrypted and audited like production data.
 * Idempotent: skipped if the dog already has a visit.
 */
export async function seedRecords(
  deps: Deps,
  owner: { id: string },
  vetUserId: string,
): Promise<{ visitsCreated: number }> {
  const { db, config } = deps;
  const clinic = await db.clinic.findFirstOrThrow({
    where: { name: { path: ['he'], equals: 'מרפאה וטרינרית אלון – רחביה' } },
  });
  const dog = await db.pet.findFirstOrThrow({ where: { ownerId: owner.id, microchipNumber: '376098100000001' } });
  if (await db.visit.count({ where: { petId: dog.id } })) return { visitsCreated: 0 };

  await db.vetProfile.upsert({
    where: { userId: vetUserId },
    update: {},
    create: { userId: vetUserId, licenseNumber: 'IL-DEMO-1001', status: 'VERIFIED', reviewedAt: new Date() },
  });
  await db.clinicStaff.upsert({
    where: { clinicId_userId_role: { clinicId: clinic.id, userId: vetUserId, role: 'VET' } },
    update: {},
    create: { clinicId: clinic.id, userId: vetUserId, role: 'VET' },
  });
  await db.consent.create({
    data: {
      id: newId(),
      userId: owner.id,
      type: 'MEDICAL_DATA_PROCESSING',
      version: config.PRIVACY_POLICY_VERSION,
      granted: true,
    },
  });
  await createGrantsService(deps).grant(ctxFor(owner.id), dog.id, { clinicId: clinic.id, canWrite: true });

  const visit: z.infer<typeof CreateVisitBody> = {
    clinicId: clinic.id,
    visitedAt: new Date(Date.now() - 30 * 86_400_000).toISOString(),
    reason: 'בדיקה שנתית וחיסון כלבת',
    diagnosis: 'בריא. משקל תקין.',
    treatment: 'חיסון כלבת שנתי',
    weightGrams: 24_300,
    vaccinations: [
      {
        vaccineCode: 'RABIES',
        productName: 'Rabisin',
        batchNumber: 'DEMO-2026-01',
        administeredAt: new Date(Date.now() - 30 * 86_400_000).toISOString(),
        nextDueAt: new Date(Date.now() + 335 * 86_400_000).toISOString(),
      },
    ],
  };
  await createVisitsService(deps).create(ctxFor(vetUserId), dog.id, visit);
  return { visitsCreated: 1 };
}

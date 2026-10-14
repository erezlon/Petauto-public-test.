import request from 'supertest';
import { createClinic } from './clinics.js';
import { registerAdmin, registerUser, type Harness, type TestUser } from './harness.js';

export interface RecordsWorld {
  admin: TestUser;
  owner: TestUser;
  petId: string;
  clinicA: string;
  clinicB: string;
  vetA: TestUser;
  vetB: TestUser;
  clinicAdminA: TestUser;
}

export async function addVet(h: Harness, admin: TestUser, clinicId: string, verified = true): Promise<TestUser> {
  const vet = await registerUser(h);
  await h.deps.db.vetProfile.create({
    data: { userId: vet.id, licenseNumber: `IL-${vet.id.slice(-8)}`, status: verified ? 'VERIFIED' : 'PENDING' },
  });
  await h.deps.db.clinicStaff.create({ data: { clinicId, userId: vet.id, role: 'VET' } });
  return vet;
}

/** Owner with one pet, two clinics each with a verified vet. No grants yet. */
export async function recordsWorld(h: Harness): Promise<RecordsWorld> {
  const admin = await registerAdmin(h);
  const owner = await registerUser(h);
  const pet = await request(h.app)
    .post('/v1/pets')
    .set(owner.auth)
    .send({ name: 'רקס', species: 'DOG', microchipNumber: '376098100555555' });
  const clinicA = (await createClinic(h, admin)).id;
  const clinicB = (await createClinic(h, admin)).id;
  const vetA = await addVet(h, admin, clinicA);
  const vetB = await addVet(h, admin, clinicB);
  const clinicAdminA = await registerUser(h);
  await h.deps.db.clinicStaff.create({ data: { clinicId: clinicA, userId: clinicAdminA.id, role: 'CLINIC_ADMIN' } });
  return { admin, owner, petId: pet.body.id, clinicA, clinicB, vetA, vetB, clinicAdminA };
}

export const giveConsent = (h: Harness, user: TestUser) =>
  request(h.app)
    .post('/v1/me/consents')
    .set(user.auth)
    .send({ type: 'MEDICAL_DATA_PROCESSING', granted: true })
    .expect(201);

export async function grant(h: Harness, w: RecordsWorld, clinicId: string, canWrite = true) {
  const res = await request(h.app)
    .post(`/v1/pets/${w.petId}/access-grants`)
    .set(w.owner.auth)
    .send({ clinicId, canWrite });
  if (res.status !== 201) throw new Error(`grant failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}

export const visitBody = (clinicId: string, over: Record<string, unknown> = {}) => ({
  clinicId,
  visitedAt: new Date(Date.now() - 3600_000).toISOString(),
  reason: 'צולע ברגל אחורית ימין',
  diagnosis: 'Suspected cranial cruciate ligament rupture',
  treatment: 'Meloxicam 0.1 mg/kg once daily, 7 days; rest',
  notes: 'ملاحظة: يحتاج إلى أشعة',
  weightGrams: 32_500,
  vaccinations: [],
  ...over,
});

export async function createVisit(
  h: Harness,
  vet: TestUser,
  petId: string,
  clinicId: string,
  over: Record<string, unknown> = {},
) {
  const res = await request(h.app).post(`/v1/pets/${petId}/visits`).set(vet.auth).send(visitBody(clinicId, over));
  if (res.status !== 201) throw new Error(`visit failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { id: string } & Record<string, unknown>;
}

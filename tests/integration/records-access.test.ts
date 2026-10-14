import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { useHarness } from '../helpers/harness.js';
import { addVet, createVisit, giveConsent, grant, recordsWorld, visitBody } from '../helpers/records.js';

const h = useHarness();

const auditRows = (petId: string) => h.deps.db.auditLog.findMany({ where: { petId }, orderBy: { id: 'asc' } });

describe('access grants', () => {
  it('require medical-data consent, then can be listed and revoked', async () => {
    const w = await recordsWorld(h);
    const noConsent = await request(h.app)
      .post(`/v1/pets/${w.petId}/access-grants`)
      .set(w.owner.auth)
      .send({ clinicId: w.clinicA });
    expect(noConsent.status).toBe(409);
    expect(noConsent.body.code).toBe('consent_required');

    await giveConsent(h, w.owner);
    const grantId = await grant(h, w, w.clinicA);
    const dup = await request(h.app)
      .post(`/v1/pets/${w.petId}/access-grants`)
      .set(w.owner.auth)
      .send({ clinicId: w.clinicA });
    expect(dup.status).toBe(409);

    const list = await request(h.app).get(`/v1/pets/${w.petId}/access-grants`).set(w.owner.auth).expect(200);
    expect(list.body.items).toEqual([expect.objectContaining({ id: grantId, status: 'ACTIVE', canWrite: true })]);

    await request(h.app).delete(`/v1/pets/${w.petId}/access-grants/${grantId}`).set(w.owner.auth).expect(204);
    const after = await request(h.app).get(`/v1/pets/${w.petId}/access-grants`).set(w.owner.auth).expect(200);
    expect(after.body.items[0].status).toBe('REVOKED');
    // A new grant can be issued after revocation.
    await grant(h, w, w.clinicA, false);
  });

  it('are only manageable by the owner', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.vetA);
    expect(
      (await request(h.app).post(`/v1/pets/${w.petId}/access-grants`).set(w.vetA.auth).send({ clinicId: w.clinicA }))
        .status,
    ).toBe(404);
    expect((await request(h.app).get(`/v1/pets/${w.petId}/access-grants`).set(w.vetA.auth)).status).toBe(404);
  });

  it('expired grants stop access and can be replaced', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    const grantId = await grant(h, w, w.clinicA);
    await h.deps.db.petAccessGrant.update({ where: { id: grantId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(
      (await request(h.app).get(`/v1/pets/${w.petId}/visits`).query({ clinicId: w.clinicA }).set(w.vetA.auth)).status,
    ).toBe(404);
    await grant(h, w, w.clinicA);
    await request(h.app).get(`/v1/pets/${w.petId}/visits`).query({ clinicId: w.clinicA }).set(w.vetA.auth).expect(200);
  });

  it('are all revoked when the owner withdraws medical-data consent or deletes the pet', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    await grant(h, w, w.clinicB);
    await request(h.app)
      .post('/v1/me/consents')
      .set(w.owner.auth)
      .send({ type: 'MEDICAL_DATA_PROCESSING', granted: false })
      .expect(201);
    expect(await h.deps.db.petAccessGrant.count({ where: { petId: w.petId, revokedAt: null } })).toBe(0);

    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    await request(h.app).delete(`/v1/pets/${w.petId}`).set(w.owner.auth).expect(204);
    expect(await h.deps.db.petAccessGrant.count({ where: { petId: w.petId, revokedAt: null } })).toBe(0);
    const systemRevokes = await h.deps.db.auditLog.count({
      where: { petId: w.petId, action: 'REVOKE', actorRole: 'SYSTEM' },
    });
    expect(systemRevokes).toBe(3);
  });
});

describe('who can write records', () => {
  it('a verified vet with a write grant, acting for that clinic', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    const visit = await createVisit(h, w.vetA, w.petId, w.clinicA, {
      vaccinations: [
        {
          vaccineCode: 'RABIES',
          administeredAt: new Date(Date.now() - 3600_000).toISOString(),
          nextDueAt: '2027-10-01T00:00:00Z',
          batchNumber: 'B-77',
        },
      ],
    });
    expect(visit).toMatchObject({
      status: 'FINAL',
      diagnosis: 'Suspected cranial cruciate ligament rupture',
      notes: 'ملاحظة: يحتاج إلى أشعة',
      weightGrams: 32_500,
      contentAvailable: true,
      vet: { id: w.vetA.id },
      vaccinations: [
        { vaccineCode: 'RABIES', vaccineName: { he: 'כלבת', en: 'Rabies', ar: 'داء الكلب' }, batchNumber: 'B-77' },
      ],
    });
  });

  it('refuses everyone else, and audits each refusal', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA, false); // read-only
    const unverified = await addVet(h, w.admin, w.clinicA, false);
    const post = (who: typeof w.vetA, clinicId: string) =>
      request(h.app).post(`/v1/pets/${w.petId}/visits`).set(who.auth).send(visitBody(clinicId));

    expect((await post(w.vetA, w.clinicA)).status).toBe(403); // read-only grant
    expect((await post(w.vetB, w.clinicB)).status).toBe(404); // no grant
    expect((await post(w.vetB, w.clinicA)).status).toBe(404); // not staff at A
    expect((await post(unverified, w.clinicA)).status).toBe(404); // licence not verified
    expect((await post(w.clinicAdminA, w.clinicA)).status).toBe(404); // admin, not a vet
    expect((await post(w.owner, w.clinicA)).status).toBe(404); // owners don't write

    const denied = (await auditRows(w.petId)).filter((r) => r.outcome === 'DENIED');
    expect(denied).toHaveLength(6);
    expect(denied.map((r) => r.reason)).toEqual(
      expect.arrayContaining([
        'no write access',
        'no access grant for this clinic',
        'not a vet at the acting clinic',
        'vet licence not verified',
      ]),
    );
    expect(await h.deps.db.visit.count()).toBe(0);
  });

  it('validates clinical input', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    const future = await request(h.app)
      .post(`/v1/pets/${w.petId}/visits`)
      .set(w.vetA.auth)
      .send(visitBody(w.clinicA, { visitedAt: new Date(Date.now() + 86_400_000).toISOString() }));
    expect(future.status).toBe(400);
    const badDue = await request(h.app)
      .post(`/v1/pets/${w.petId}/visits`)
      .set(w.vetA.auth)
      .send(
        visitBody(w.clinicA, {
          vaccinations: [
            { vaccineCode: 'RABIES', administeredAt: '2026-01-10T00:00:00Z', nextDueAt: '2026-01-01T00:00:00Z' },
          ],
        }),
      );
    expect(badDue.status).toBe(400);
  });
});

describe('who can read records', () => {
  it('the owner sees everything; strangers and platform admins see nothing', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    const visit = await createVisit(h, w.vetA, w.petId, w.clinicA);

    const list = await request(h.app).get(`/v1/pets/${w.petId}/visits`).set(w.owner.auth).expect(200);
    expect(list.body.items.map((v: { id: string }) => v.id)).toEqual([visit.id]);
    await request(h.app).get(`/v1/pets/${w.petId}/visits/${visit.id}`).set(w.owner.auth).expect(200);

    const stranger = w.vetB; // a vet, but not for this pet
    expect((await request(h.app).get(`/v1/pets/${w.petId}/visits`).set(stranger.auth)).status).toBe(404);
    expect((await request(h.app).get(`/v1/pets/${w.petId}/visits/${visit.id}`).set(w.admin.auth)).status).toBe(404);
    expect((await request(h.app).get(`/v1/pets/${w.petId}/vaccinations`).set(w.admin.auth)).status).toBe(404);
  });

  it('shared history follows the grant; each clinic always keeps its own records', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    const grantA = await grant(h, w, w.clinicA);
    const grantB = await grant(h, w, w.clinicB);
    const byA = await createVisit(h, w.vetA, w.petId, w.clinicA);
    const byB = await createVisit(h, w.vetB, w.petId, w.clinicB);
    const ids = async (vet: typeof w.vetA, clinicId: string) =>
      (await request(h.app).get(`/v1/pets/${w.petId}/visits`).query({ clinicId }).set(vet.auth).expect(200)).body.items
        .map((v: { id: string }) => v.id)
        .sort();

    expect(await ids(w.vetB, w.clinicB)).toEqual([byA.id, byB.id].sort()); // full history with grant

    await request(h.app).delete(`/v1/pets/${w.petId}/access-grants/${grantB}`).set(w.owner.auth).expect(204);
    expect(await ids(w.vetB, w.clinicB)).toEqual([byB.id]); // own record only
    expect(
      (await request(h.app).get(`/v1/pets/${w.petId}/visits/${byA.id}`).query({ clinicId: w.clinicB }).set(w.vetB.auth))
        .status,
    ).toBe(404);
    // ...and can no longer write.
    expect(
      (await request(h.app).post(`/v1/pets/${w.petId}/visits`).set(w.vetB.auth).send(visitBody(w.clinicB))).status,
    ).toBe(403);

    await request(h.app).delete(`/v1/pets/${w.petId}/access-grants/${grantA}`).set(w.owner.auth).expect(204);
    expect(await ids(w.vetA, w.clinicA)).toEqual([byA.id]);
  });

  it('a clinic with neither a grant nor its own records sees nothing', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    await createVisit(h, w.vetA, w.petId, w.clinicA);
    expect(
      (await request(h.app).get(`/v1/pets/${w.petId}/visits`).query({ clinicId: w.clinicB }).set(w.vetB.auth)).status,
    ).toBe(404);
  });
});

describe('patients list and chip lookup', () => {
  it('lists pets that granted access, for the clinic’s staff only', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    const res = await request(h.app).get(`/v1/clinics/${w.clinicA}/patients`).set(w.clinicAdminA.auth).expect(200);
    expect(res.body.items).toEqual([
      expect.objectContaining({
        petId: w.petId,
        name: 'רקס',
        owner: expect.objectContaining({ lastName: 'Cohen' }),
        grant: expect.objectContaining({ canWrite: true }),
      }),
    ]);
    expect(
      (await request(h.app).get(`/v1/clinics/${w.clinicB}/patients`).set(w.vetB.auth).expect(200)).body.items,
    ).toHaveLength(0);
    expect((await request(h.app).get(`/v1/clinics/${w.clinicA}/patients`).set(w.vetB.auth)).status).toBe(403);
  });

  it('finds a pet by chip for verified vets, with no owner details, and audits every lookup', async () => {
    const w = await recordsWorld(h);
    const res = await request(h.app)
      .get('/v1/pets/lookup')
      .query({ chip: '376098100555555', clinicId: w.clinicB })
      .set(w.vetB.auth)
      .expect(200);
    expect(res.body).toEqual({
      petId: w.petId,
      name: 'רקס',
      species: 'DOG',
      breed: null,
      sex: 'UNKNOWN',
      clinicHasAccess: false,
    });
    expect(
      (
        await request(h.app)
          .get('/v1/pets/lookup')
          .query({ chip: '376098100000000', clinicId: w.clinicB })
          .set(w.vetB.auth)
      ).status,
    ).toBe(404);
    expect(
      (await request(h.app).get('/v1/pets/lookup').query({ chip: '376098100555555' }).set(w.owner.auth)).status,
    ).toBe(403);
    expect(
      (
        await request(h.app)
          .get('/v1/pets/lookup')
          .query({ chip: '376098100555555', clinicId: w.clinicA })
          .set(w.vetB.auth)
      ).status,
    ).toBe(403);
    await request(h.app).get('/v1/pets/lookup').query({ chip: '376098100555555' }).set(w.admin.auth).expect(200);
    const lookups = await h.deps.db.auditLog.findMany({ where: { action: 'LOOKUP' } });
    expect(lookups.map((l) => l.outcome).sort()).toEqual(['ALLOWED', 'ALLOWED', 'DENIED']);
  });
});

import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { EMERGENCY_DAILY_CAP_PER_VET } from '../../src/modules/records/emergency.service.js';
import { useHarness } from '../helpers/harness.js';
import { addVet, createVisit, giveConsent, grant, recordsWorld, visitBody } from '../helpers/records.js';

const h = useHarness();
const REASON = 'Brought in unconscious after a road accident; owner unreachable';

describe('emergency (break-glass) access', () => {
  it('gives the clinic 24h read/write access, notifies the owner and queues an admin review', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    await createVisit(h, w.vetA, w.petId, w.clinicA); // history from another clinic

    const res = await request(h.app)
      .post(`/v1/pets/${w.petId}/emergency-access`)
      .set(w.vetB.auth)
      .send({ clinicId: w.clinicB, reason: REASON })
      .expect(201);
    const hours = (new Date(res.body.expiresAt).getTime() - Date.now()) / 3600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);

    // Full history and write access for clinic B.
    const list = await request(h.app)
      .get(`/v1/pets/${w.petId}/visits`)
      .query({ clinicId: w.clinicB })
      .set(w.vetB.auth)
      .expect(200);
    expect(list.body.items).toHaveLength(1);
    await request(h.app).post(`/v1/pets/${w.petId}/visits`).set(w.vetB.auth).send(visitBody(w.clinicB)).expect(201);

    // Owner was notified (in-app + e-mail) and sees the reason on the grant.
    const inbox = await request(h.app).get('/v1/me/notifications').set(w.owner.auth).expect(200);
    expect(inbox.body.items.map((n: { type: string }) => n.type)).toEqual(
      expect.arrayContaining(['EMERGENCY_ACCESS', 'VISIT_RECORDED']),
    );
    expect(h.deps.mailer.sent.some((m) => m.template === 'notification' && m.data.type === 'EMERGENCY_ACCESS')).toBe(
      true,
    );
    const grants = await request(h.app).get(`/v1/pets/${w.petId}/access-grants`).set(w.owner.auth).expect(200);
    expect(grants.body.items.find((g: { kind: string }) => g.kind === 'EMERGENCY')).toMatchObject({
      emergencyReason: REASON,
      status: 'ACTIVE',
    });

    // Admin review: INAPPROPRIATE revokes immediately.
    const queue = await request(h.app).get('/v1/admin/emergency-access').set(w.admin.auth).expect(200);
    expect(queue.body.items).toEqual([
      expect.objectContaining({
        grantId: res.body.grantId,
        reason: REASON,
        vet: expect.objectContaining({ id: w.vetB.id }),
      }),
    ]);
    await request(h.app)
      .post(`/v1/admin/emergency-access/${res.body.grantId}/review`)
      .set(w.admin.auth)
      .send({ outcome: 'INAPPROPRIATE', note: 'Owner was reachable' })
      .expect(204);
    expect(
      (
        await request(h.app)
          .get(`/v1/pets/${w.petId}/visits`)
          .query({ clinicId: w.clinicB })
          .set(w.vetB.auth)
          .expect(200)
      ).body.items,
    ).toHaveLength(1); // own record only
    await request(h.app)
      .post(`/v1/admin/emergency-access/${res.body.grantId}/review`)
      .set(w.admin.auth)
      .send({ outcome: 'APPROPRIATE' })
      .expect(409);
    expect((await request(h.app).get('/v1/admin/emergency-access').set(w.admin.auth)).body.items).toHaveLength(0);
  });

  it('is refused for unverified vets, opted-out pets, clinics that already have access, and above the daily cap', async () => {
    const w = await recordsWorld(h);
    const open = (vet: typeof w.vetA, clinicId: string, petId = w.petId) =>
      request(h.app).post(`/v1/pets/${petId}/emergency-access`).set(vet.auth).send({ clinicId, reason: REASON });

    const unverified = await addVet(h, w.admin, w.clinicB, false);
    expect((await open(unverified, w.clinicB)).status).toBe(403);
    expect((await open(w.owner, w.clinicA)).status).toBe(403);
    expect(
      (
        await request(h.app)
          .post(`/v1/pets/${w.petId}/emergency-access`)
          .set(w.vetA.auth)
          .send({ clinicId: w.clinicA, reason: 'short' })
      ).status,
    ).toBe(400);

    await request(h.app)
      .patch(`/v1/pets/${w.petId}`)
      .set(w.owner.auth)
      .send({ emergencyAccessAllowed: false })
      .expect(200);
    expect((await open(w.vetA, w.clinicA)).status).toBe(403);
    await request(h.app)
      .patch(`/v1/pets/${w.petId}`)
      .set(w.owner.auth)
      .send({ emergencyAccessAllowed: true })
      .expect(200);

    await open(w.vetA, w.clinicA).expect(201);
    expect((await open(w.vetA, w.clinicA)).status).toBe(409);

    // Daily cap: fill it with other pets.
    for (let i = 1; i < EMERGENCY_DAILY_CAP_PER_VET; i++) {
      const pet = await request(h.app)
        .post('/v1/pets')
        .set(w.owner.auth)
        .send({ name: `p${i}`, species: 'CAT' });
      await open(w.vetA, w.clinicA, pet.body.id).expect(201);
    }
    const extra = await request(h.app).post('/v1/pets').set(w.owner.auth).send({ name: 'extra', species: 'CAT' });
    expect((await open(w.vetA, w.clinicA, extra.body.id)).status).toBe(429);
    expect(await h.deps.db.auditLog.count({ where: { action: 'GRANT', outcome: 'DENIED' } })).toBeGreaterThanOrEqual(4);
  });

  it('is superseded by the owner’s own grant and revocable by the owner', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    const res = await request(h.app)
      .post(`/v1/pets/${w.petId}/emergency-access`)
      .set(w.vetA.auth)
      .send({ clinicId: w.clinicA, reason: REASON })
      .expect(201);
    await grant(h, w, w.clinicA, false); // owner's own read-only grant replaces it
    const grants = (await request(h.app).get(`/v1/pets/${w.petId}/access-grants`).set(w.owner.auth)).body.items;
    expect(grants.find((g: { id: string }) => g.id === res.body.grantId).status).toBe('REVOKED');
    expect(
      grants.find((g: { kind: string; status: string }) => g.kind === 'OWNER' && g.status === 'ACTIVE'),
    ).toBeTruthy();
  });
});

describe('notifications', () => {
  it('lists, counts unread, marks read; never leaks another user’s notifications or medical content', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    const visit = await createVisit(h, w.vetA, w.petId, w.clinicA);
    const inbox = await request(h.app).get('/v1/me/notifications').set(w.owner.auth).expect(200);
    expect(inbox.body.unreadCount).toBe(1);
    expect(inbox.body.items[0]).toMatchObject({
      type: 'VISIT_RECORDED',
      read: false,
      data: { petId: w.petId, visitId: visit.id, petName: 'רקס' },
    });
    expect(JSON.stringify(inbox.body)).not.toMatch(/cruciate|Meloxicam/);

    const id = inbox.body.items[0].id;
    await request(h.app).post(`/v1/me/notifications/${id}/read`).set(w.vetA.auth).expect(404);
    await request(h.app).post(`/v1/me/notifications/${id}/read`).set(w.owner.auth).expect(204);
    expect(
      (await request(h.app).get('/v1/me/notifications').query({ unreadOnly: 'true' }).set(w.owner.auth)).body.items,
    ).toHaveLength(0);
    await request(h.app).post('/v1/me/notifications/read-all').set(w.owner.auth).expect(204);
  });
});

describe('clinic staff changes are audited', () => {
  it('records adding and removing staff', async () => {
    const w = await recordsWorld(h);
    const vet = await addVet(h, w.admin, w.clinicB);
    await request(h.app)
      .post(`/v1/clinics/${w.clinicA}/staff`)
      .set(w.clinicAdminA.auth)
      .send({ email: vet.email, role: 'VET' })
      .expect(201);
    await request(h.app)
      .delete(`/v1/clinics/${w.clinicA}/staff/${vet.id}`)
      .query({ role: 'VET' })
      .set(w.clinicAdminA.auth)
      .expect(204);
    const rows = await h.deps.db.auditLog.findMany({ where: { resourceType: 'CLINIC_STAFF' }, orderBy: { id: 'asc' } });
    expect(rows.map((r) => [r.action, r.resourceId, r.actorId, r.reason])).toEqual([
      ['GRANT', vet.id, w.clinicAdminA.id, 'VET'],
      ['REVOKE', vet.id, w.clinicAdminA.id, 'VET'],
    ]);
  });
});

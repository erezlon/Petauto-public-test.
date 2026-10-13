import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { lapseEndedMemberships } from '../../src/modules/membership/service.js';
import { eraseNow } from '../helpers/erasure.js';
import { registerAdmin, registerUser, useHarness } from '../helpers/harness.js';
import { seedPlans, shelter } from '../helpers/membership.js';
import { createClinic } from '../helpers/clinics.js';
import { addVet, createVisit } from '../helpers/records.js';
import { verified } from '../helpers/rewards.js';

const h = useHarness();

describe('organizations', () => {
  it('apply → verify → hold pets; staff manage them through the normal pet endpoints', async () => {
    const admin = await registerAdmin(h);
    const unverified = await registerUser(h);
    const body = {
      name: { he: 'עמותה' },
      type: 'AMUTA',
      registrationNumber: '580123456',
      phone: '03-500-0999',
      email: 'a@x.example',
    };
    expect((await request(h.app).post('/v1/organizations').set(unverified.auth).send(body)).status).toBe(403);

    const orgAdmin = await verified(h);
    expect(
      (
        await request(h.app)
          .post('/v1/organizations')
          .set(orgAdmin.auth)
          .send({ ...body, registrationNumber: '12345' })
      ).status,
    ).toBe(400);
    const org = await request(h.app).post('/v1/organizations').set(orgAdmin.auth).send(body).expect(201);
    expect(org.body).toMatchObject({ status: 'PENDING', registrationNumber: '580123456' });
    expect((await request(h.app).post('/v1/organizations').set(orgAdmin.auth).send(body)).status).toBe(409);
    // Unverified: invisible to the public, can't hold pets.
    await request(h.app).get(`/v1/organizations/${org.body.id}`).expect(404);
    expect(
      (
        await request(h.app)
          .post(`/v1/organizations/${org.body.id}/pets`)
          .set(orgAdmin.auth)
          .send({ name: 'x', species: 'CAT' })
      ).status,
    ).toBe(403);

    expect((await request(h.app).get('/v1/admin/organizations').set(admin.auth)).body.items).toHaveLength(1);
    await request(h.app)
      .post(`/v1/admin/organizations/${org.body.id}/review`)
      .set(admin.auth)
      .send({ decision: 'VERIFIED' })
      .expect(200);
    await request(h.app).get(`/v1/organizations/${org.body.id}`).expect(200);

    const pet = await request(h.app)
      .post(`/v1/organizations/${org.body.id}/pets`)
      .set(orgAdmin.auth)
      .send({ name: 'מיצי', species: 'CAT' })
      .expect(201);
    expect(pet.body).toMatchObject({ ownerId: null, organizationId: org.body.id });
    expect((await request(h.app).get('/v1/pets').set(orgAdmin.auth)).body.items).toHaveLength(0); // not their personal pet
    expect(
      (await request(h.app).get(`/v1/organizations/${org.body.id}/pets`).set(orgAdmin.auth)).body.items,
    ).toHaveLength(1);

    const member = await verified(h);
    await request(h.app)
      .post(`/v1/organizations/${org.body.id}/staff`)
      .set(orgAdmin.auth)
      .send({ email: member.email, role: 'ORG_MEMBER' })
      .expect(201);
    await request(h.app)
      .patch(`/v1/pets/${pet.body.id}`)
      .set(member.auth)
      .send({ breed: 'Domestic shorthair' })
      .expect(200);
    const stranger = await verified(h);
    expect((await request(h.app).get(`/v1/pets/${pet.body.id}`).set(stranger.auth)).status).toBe(404);
    expect(
      (
        await request(h.app)
          .post(`/v1/organizations/${org.body.id}/staff`)
          .set(member.auth)
          .send({ email: stranger.email, role: 'ORG_MEMBER' })
      ).status,
    ).toBe(403);
    expect(
      (await request(h.app).delete(`/v1/organizations/${org.body.id}/staff/${orgAdmin.id}`).set(orgAdmin.auth)).status,
    ).toBe(409); // last admin
  });

  it('only organization pets can be listed for sponsorship', async () => {
    const owner = await verified(h);
    const pet = await request(h.app).post('/v1/pets').set(owner.auth).send({ name: 'Rex', species: 'DOG' });
    expect(
      (await request(h.app).patch(`/v1/pets/${pet.body.id}`).set(owner.auth).send({ listedForSponsorship: true }))
        .status,
    ).toBe(400);
  });
});

describe('plans, quotes and coverage', () => {
  it('lists plans by species and estimates coverage (illustrative)', async () => {
    const admin = await registerAdmin(h);
    await seedPlans(h, admin);
    await h.deps.db.service.create({
      data: { id: '00000000-0000-7000-8000-00000000aaaa', code: 'SURGERY', name: { he: 'ניתוח' }, category: 'SURGERY' },
    });
    const plans = await request(h.app).get('/v1/membership/plans').query({ species: 'DOG' }).expect(200);
    expect(plans.body.items.map((p: { code: string }) => p.code)).toEqual(['BASIC', 'PLUS']);
    expect(plans.body.items[1]).toMatchObject({
      insured: true,
      multiPetDiscounts: [
        { fromCount: 2, discountPercent: 10 },
        { fromCount: 3, discountPercent: 15 },
      ],
    });
    expect((await request(h.app).get('/v1/membership/plans').query({ species: 'RABBIT' })).body.items).toHaveLength(0);

    const plus = plans.body.items[1];
    const est = await request(h.app)
      .post('/v1/membership/coverage-check')
      .send({
        planId: plus.id,
        serviceCode: 'SURGERY',
        amountAgorot: 310_000,
        membershipStartDate: '2026-01-01',
        visitDate: '2026-06-01',
      })
      .expect(200);
    expect(est.body).toMatchObject({
      covered: true,
      planPays: { amountAgorot: 240_000 },
      ownerPays: { amountAgorot: 70_000 },
      disclaimer: expect.stringMatching(/not a claim decision/),
    });
    expect(
      (await request(h.app).post('/v1/membership/coverage-check').send({ planId: plus.id, amountAgorot: 100 })).status,
    ).toBe(400);
  });

  it('prices each additional pet with the multi-pet discount, and quotes match enrollments', async () => {
    const admin = await registerAdmin(h);
    const { basic, plus } = await seedPlans(h, admin);
    const owner = await verified(h);
    const ids: string[] = [];
    for (const name of ['A', 'B', 'C'])
      ids.push(
        (
          await request(h.app)
            .post('/v1/pets')
            .set(owner.auth)
            .send({ name, species: 'DOG', dateOfBirth: '2022-01-01' })
        ).body.id,
      );

    const quote = await request(h.app)
      .post('/v1/membership/quote')
      .set(owner.auth)
      .send({ planId: plus.id, petIds: ids })
      .expect(200);
    expect(quote.body.lines.map((l: { discountPercent: number }) => l.discountPercent)).toEqual([0, 10, 15]);
    expect(quote.body.total).toEqual({ amountAgorot: 9_900 + 8_910 + 8_415, currency: 'ILS' });

    const enrolled = [];
    for (const id of ids)
      enrolled.push(
        (await request(h.app).post(`/v1/pets/${id}/memberships`).set(owner.auth).send({ planId: plus.id }).expect(201))
          .body,
      );
    expect(enrolled.map((m) => [m.status, m.discountPercent, m.price.amountAgorot])).toEqual([
      ['PENDING', 0, 9_900],
      ['PENDING', 10, 8_910],
      ['PENDING', 15, 8_415],
    ]);
    expect(
      (await request(h.app).post(`/v1/pets/${ids[0]}/memberships`).set(owner.auth).send({ planId: basic.id })).status,
    ).toBe(409); // one live membership per pet

    // Cancelling a pending one frees the slot; the remaining prices are fixed.
    await request(h.app).post(`/v1/memberships/${enrolled[0].id}/cancel`).set(owner.auth).expect(200);
    const mine = await request(h.app).get('/v1/me/memberships').set(owner.auth).expect(200);
    expect(mine.body.items.filter((m: { status: string }) => m.status === 'CANCELLED')).toHaveLength(1);
    expect(
      (
        await request(h.app)
          .post(`/v1/pets/${ids[0]}/memberships`)
          .set(owner.auth)
          .send({ planId: basic.id })
          .expect(201)
      ).body.discountPercent,
    ).toBe(15);
  });

  it('checks eligibility and custody', async () => {
    const admin = await registerAdmin(h);
    const { plus } = await seedPlans(h, admin);
    const owner = await verified(h);
    const rabbit = await request(h.app).post('/v1/pets').set(owner.auth).send({ name: 'R', species: 'RABBIT' });
    const old = await request(h.app)
      .post('/v1/pets')
      .set(owner.auth)
      .send({ name: 'O', species: 'DOG', dateOfBirth: '2012-01-01' });
    expect(
      (await request(h.app).post(`/v1/pets/${rabbit.body.id}/memberships`).set(owner.auth).send({ planId: plus.id }))
        .status,
    ).toBe(409);
    expect(
      (await request(h.app).post(`/v1/pets/${old.body.id}/memberships`).set(owner.auth).send({ planId: plus.id })).body
        .detail,
    ).toMatch(/96 months/);
    const stranger = await verified(h);
    expect(
      (await request(h.app).post(`/v1/pets/${old.body.id}/memberships`).set(stranger.auth).send({ planId: plus.id }))
        .status,
    ).toBe(404);
  });
});

describe('sponsorship', () => {
  it('a sponsor buys a homeless pet a membership; sponsored pets count toward the sponsor’s discount', async () => {
    const admin = await registerAdmin(h);
    const { plus } = await seedPlans(h, admin);
    const orgAdmin = await verified(h);
    const { petId } = await shelter(h, admin, orgAdmin);

    const available = await request(h.app).get('/v1/sponsorships/available').expect(200);
    expect(available.body.items).toEqual([
      expect.objectContaining({
        petId,
        name: 'שוקו',
        organization: expect.objectContaining({ name: { he: 'עמותת ארבע כפות (דמו)', en: 'Four Paws (demo)' } }),
      }),
    ]);

    // The sponsor already pays for their own dog, so the sponsored one is their 2nd membership.
    const sponsor = await verified(h);
    const own = await request(h.app)
      .post('/v1/pets')
      .set(sponsor.auth)
      .send({ name: 'Own', species: 'DOG', dateOfBirth: '2021-01-01' });
    await request(h.app)
      .post(`/v1/pets/${own.body.id}/memberships`)
      .set(sponsor.auth)
      .send({ planId: plus.id })
      .expect(201);

    const s = await request(h.app)
      .post(`/v1/pets/${petId}/sponsorships`)
      .set(sponsor.auth)
      .send({ planId: plus.id })
      .expect(201);
    expect(s.body).toMatchObject({
      status: 'ACTIVE',
      petName: 'שוקו',
      membership: { payerUserId: sponsor.id, sponsored: true, discountPercent: 10, status: 'PENDING' },
    });
    expect((await request(h.app).get('/v1/me/notifications').set(orgAdmin.auth)).body.items[0].type).toBe(
      'SPONSORSHIP_STARTED',
    );
    expect((await request(h.app).get('/v1/sponsorships/available')).body.items).toHaveLength(0);

    const other = await verified(h);
    expect(
      (await request(h.app).post(`/v1/pets/${petId}/sponsorships`).set(other.auth).send({ planId: plus.id })).status,
    ).toBe(409);

    await request(h.app).post(`/v1/sponsorships/${s.body.id}/end`).set(sponsor.auth).expect(200);
    expect((await request(h.app).get('/v1/me/sponsorships').set(sponsor.auth)).body.items[0]).toMatchObject({
      status: 'ENDED',
      membership: { status: 'CANCELLED' },
    });
    expect((await request(h.app).get('/v1/sponsorships/available')).body.items).toHaveLength(1);
  });

  it('adoption: custody moves to the adopter; the sponsored membership runs out without renewing', async () => {
    const admin = await registerAdmin(h);
    const { plus } = await seedPlans(h, admin);
    const orgAdmin = await verified(h);
    const { orgId, petId } = await shelter(h, admin, orgAdmin);
    const sponsor = await verified(h);
    const s = await request(h.app)
      .post(`/v1/pets/${petId}/sponsorships`)
      .set(sponsor.auth)
      .send({ planId: plus.id })
      .expect(201);
    await request(h.app).post(`/v1/admin/memberships/${s.body.membership.id}/activate`).set(admin.auth).expect(200);

    const adopter = await verified(h);
    await request(h.app)
      .post(`/v1/organizations/${orgId}/pets/${petId}/adopt`)
      .set(orgAdmin.auth)
      .send({ adopterEmail: adopter.email })
      .expect(200);

    const pet = await request(h.app).get(`/v1/pets/${petId}`).set(adopter.auth).expect(200);
    expect(pet.body).toMatchObject({ ownerId: adopter.id, organizationId: null, listedForSponsorship: false });
    expect((await request(h.app).get(`/v1/pets/${petId}`).set(orgAdmin.auth)).status).toBe(404); // the shelter let go
    const after = (await request(h.app).get('/v1/me/sponsorships').set(sponsor.auth)).body.items[0];
    expect(after).toMatchObject({ status: 'ADOPTED', membership: { status: 'ACTIVE', renews: false } });
    expect((await request(h.app).get('/v1/me/notifications').set(adopter.auth)).body.items[0].type).toBe('PET_ADOPTED');

    // When the paid period ends, the membership lapses.
    await h.deps.db.membership.update({
      where: { id: s.body.membership.id },
      data: { endsAt: new Date(Date.now() - 1000) },
    });
    expect(await lapseEndedMemberships(h.deps.db)).toEqual({ lapsed: 1 });
    expect((await request(h.app).get(`/v1/pets/${petId}/memberships`).set(adopter.auth)).body.items[0].status).toBe(
      'LAPSED',
    );
  });

  it('suspending an organization removes its pets from the listing; erasing a sponsor ends their sponsorships', async () => {
    const admin = await registerAdmin(h);
    const { plus } = await seedPlans(h, admin);
    const orgAdmin = await verified(h);
    const { orgId, petId } = await shelter(h, admin, orgAdmin);
    const sponsor = await verified(h);
    await request(h.app).post(`/v1/pets/${petId}/sponsorships`).set(sponsor.auth).send({ planId: plus.id }).expect(201);
    await eraseNow(h, sponsor);
    expect(await h.deps.db.sponsorship.findFirst({ where: { petId } })).toMatchObject({ status: 'ENDED' });
    expect((await request(h.app).get('/v1/sponsorships/available')).body.items).toHaveLength(1);

    await request(h.app)
      .post(`/v1/admin/organizations/${orgId}/review`)
      .set(admin.auth)
      .send({ decision: 'SUSPENDED' })
      .expect(200);
    expect((await request(h.app).get('/v1/sponsorships/available')).body.items).toHaveLength(0);
    expect((await request(h.app).get(`/v1/pets/${petId}`).set(orgAdmin.auth)).status).toBe(404); // suspended staff lose custody rights
  });
});

describe('medical records for shelter pets', () => {
  it('organization staff share records with a clinic, and are notified of visits', async () => {
    const admin = await registerAdmin(h);
    const orgAdmin = await verified(h);
    const { petId } = await shelter(h, admin, orgAdmin);
    const clinicId = (await createClinic(h, admin)).id;
    const vet = await addVet(h, admin, clinicId);
    await request(h.app)
      .post('/v1/me/consents')
      .set(orgAdmin.auth)
      .send({ type: 'MEDICAL_DATA_PROCESSING', granted: true })
      .expect(201);
    await request(h.app).post(`/v1/pets/${petId}/access-grants`).set(orgAdmin.auth).send({ clinicId }).expect(201);
    const visit = await createVisit(h, vet, petId, clinicId);
    expect((await request(h.app).get(`/v1/pets/${petId}/visits`).set(orgAdmin.auth).expect(200)).body.items[0].id).toBe(
      visit.id,
    );
    expect(
      (await request(h.app).get('/v1/me/notifications').set(orgAdmin.auth)).body.items.map(
        (n: { type: string }) => n.type,
      ),
    ).toContain('VISIT_RECORDED');
    const patients = await request(h.app).get(`/v1/clinics/${clinicId}/patients`).set(vet.auth).expect(200);
    expect(patients.body.items[0]).toMatchObject({
      owner: null,
      organization: { name: { he: 'עמותת ארבע כפות (דמו)' } },
    });
  });
});

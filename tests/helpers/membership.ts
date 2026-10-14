import request from 'supertest';
import type { Harness, TestUser } from './harness.js';

export async function seedPlans(h: Harness, admin: TestUser) {
  await request(h.app)
    .put('/v1/admin/membership/pricing-rules')
    .set(admin.auth)
    .send({
      rules: [
        { fromCount: 2, discountPercent: 10 },
        { fromCount: 3, discountPercent: 15 },
      ],
    })
    .expect(200);
  const basic = await request(h.app)
    .post('/v1/admin/membership/plans')
    .set(admin.auth)
    .send({
      code: 'BASIC',
      name: { he: 'בסיסי', en: 'Basic', ar: 'أساسي' },
      priceAgorot: 4_900,
      interval: 'MONTH',
      species: ['DOG', 'CAT'],
      coverage: [{ serviceCategory: 'PREVENTIVE', coveragePercent: 20 }],
    })
    .expect(201);
  const plus = await request(h.app)
    .post('/v1/admin/membership/plans')
    .set(admin.auth)
    .send({
      code: 'PLUS',
      name: { he: 'פלוס', en: 'Plus', ar: 'بلس' },
      priceAgorot: 9_900,
      interval: 'MONTH',
      species: ['DOG', 'CAT'],
      maxEntryAgeMonths: 96,
      partnerCode: 'partner-demo',
      coverage: [
        { serviceCategory: 'PREVENTIVE', coveragePercent: 50 },
        {
          serviceCategory: 'SURGERY',
          coveragePercent: 80,
          perVisitDeductibleAgorot: 10_000,
          annualCapAgorot: 1_000_000,
          waitingPeriodDays: 30,
        },
        { serviceCategory: 'EMERGENCY', coveragePercent: 70, perVisitDeductibleAgorot: 15_000, waitingPeriodDays: 14 },
      ],
    })
    .expect(201);
  return { basic: basic.body, plus: plus.body };
}

/** A verified organization with an admin, holding one dog listed for sponsorship. */
export async function shelter(h: Harness, admin: TestUser, orgAdmin: TestUser) {
  const org = await request(h.app)
    .post('/v1/organizations')
    .set(orgAdmin.auth)
    .send({
      name: { he: 'עמותת ארבע כפות (דמו)', en: 'Four Paws (demo)' },
      type: 'AMUTA',
      registrationNumber: '58-0123456',
      phone: '03-500-0999',
      email: 'info@fourpaws.example',
      citySlug: 'tel-aviv-yafo',
    })
    .expect(201);
  await request(h.app)
    .post(`/v1/admin/organizations/${org.body.id}/review`)
    .set(admin.auth)
    .send({ decision: 'VERIFIED' })
    .expect(200);
  const pet = await request(h.app)
    .post(`/v1/organizations/${org.body.id}/pets`)
    .set(orgAdmin.auth)
    .send({ name: 'שוקו', species: 'DOG', dateOfBirth: '2023-02-01' })
    .expect(201);
  await request(h.app)
    .patch(`/v1/pets/${pet.body.id}`)
    .set(orgAdmin.auth)
    .send({ listedForSponsorship: true })
    .expect(200);
  return { orgId: org.body.id as string, petId: pet.body.id as string };
}

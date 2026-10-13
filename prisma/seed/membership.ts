import type { Deps } from '../../src/deps.js';
import { newId } from '../../src/lib/ids.js';

/** Demo plans (fictional; not an insurance offer), multi-pet discounts, and a demo shelter with pets to sponsor. */
export async function seedMembership({ db }: Pick<Deps, 'db'>, orgAdminId: string) {
  if (await db.membershipPlan.count()) return { plans: 0, organizations: 0 };
  await db.pricingRule.createMany({
    data: [
      { id: newId(), planId: null, fromCount: 2, discountPercent: 10 },
      { id: newId(), planId: null, fromCount: 3, discountPercent: 15 },
    ],
  });
  const plans = [
    {
      code: 'BASIC',
      name: { he: 'בסיסי', en: 'Basic', ar: 'أساسي' },
      description: {
        he: 'הנחות על טיפול מונע וחיסונים',
        en: 'Discounts on preventive care and vaccines',
        ar: 'خصومات على الرعاية الوقائية واللقاحات',
      },
      priceAgorot: 4_900,
      partnerCode: null,
      rules: [{ serviceCategory: 'PREVENTIVE', coveragePercent: 20 }],
    },
    {
      code: 'PLUS',
      name: { he: 'פלוס', en: 'Plus', ar: 'بلس' },
      description: {
        he: 'כולל ביטוח ניתוחים וחירום דרך שותף מורשה',
        en: 'Includes surgery and emergency cover via a licensed partner',
        ar: 'يشمل تغطية الجراحة والطوارئ عبر شريك مرخص',
      },
      priceAgorot: 9_900,
      partnerCode: 'partner-demo',
      maxEntryAgeMonths: 96,
      rules: [
        { serviceCategory: 'PREVENTIVE', coveragePercent: 50 },
        { serviceCategory: 'DIAGNOSTICS', coveragePercent: 60, perVisitDeductibleAgorot: 5_000, waitingPeriodDays: 14 },
        {
          serviceCategory: 'SURGERY',
          coveragePercent: 80,
          perVisitDeductibleAgorot: 10_000,
          annualCapAgorot: 1_500_000,
          waitingPeriodDays: 30,
        },
        {
          serviceCategory: 'EMERGENCY',
          coveragePercent: 70,
          perVisitDeductibleAgorot: 15_000,
          annualCapAgorot: 1_000_000,
          waitingPeriodDays: 14,
        },
      ],
    },
  ];
  for (const p of plans) {
    await db.membershipPlan.create({
      data: {
        id: newId(),
        code: p.code,
        name: p.name,
        description: p.description,
        priceAgorot: p.priceAgorot,
        interval: 'MONTH',
        species: ['DOG', 'CAT'],
        maxEntryAgeMonths: p.maxEntryAgeMonths ?? null,
        partnerCode: p.partnerCode,
        rules: { create: p.rules.map((r) => ({ id: newId(), ...r })) },
      },
    });
  }
  const orgId = newId();
  await db.organization.create({
    data: {
      id: orgId,
      name: { he: 'עמותת ארבע כפות (דמו)', en: 'Four Paws Rescue (demo)', ar: 'جمعية أربع كفوف (تجريبي)' },
      type: 'AMUTA',
      registrationNumber: '580000001',
      phoneE164: '+97235000999',
      email: 'info@fourpaws.example',
      citySlug: 'tel-aviv-yafo',
      status: 'VERIFIED',
      reviewedAt: new Date(),
      staff: { create: { userId: orgAdminId, role: 'ORG_ADMIN' } },
    },
  });
  await db.pet.createMany({
    data: [
      {
        id: newId(),
        organizationId: orgId,
        name: 'לוקי',
        species: 'DOG',
        breed: 'Mixed',
        sex: 'MALE',
        dateOfBirth: new Date('2023-04-01'),
        dobIsEstimate: true,
        listedForSponsorship: true,
      },
      {
        id: newId(),
        organizationId: orgId,
        name: 'פיסטוק',
        species: 'CAT',
        sex: 'FEMALE',
        dateOfBirth: new Date('2024-06-01'),
        dobIsEstimate: true,
        listedForSponsorship: true,
      },
    ],
  });
  return { plans: plans.length, organizations: 1 };
}

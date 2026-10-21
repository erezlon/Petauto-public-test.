import type { Deps } from '../../src/deps.js';
import { newId } from '../../src/lib/ids.js';
import type { LocalizedText } from '../../src/lib/i18n/index.js';
import { computeTotals, ensureBillingSettings } from '../../src/modules/billing/service.js';

const DAY_MS = 86_400_000;

/** Codes match src/modules/records/vaccines.ts so recorded vaccinations auto-draft their lines. */
const PRICE_LIST: { code: string; name: LocalizedText; ils: number; sortOrder: number }[] = [
  { code: 'EXAM', name: { he: 'בדיקה כללית', en: 'General examination', ar: 'فحص عام' }, ils: 250, sortOrder: 10 },
  { code: 'RABIES', name: { he: 'חיסון כלבת', en: 'Rabies vaccine', ar: 'لقاح داء الكلب' }, ils: 120, sortOrder: 20 },
  {
    code: 'DHPP',
    name: { he: 'חיסון משושה (DHPP)', en: 'DHPP vaccine', ar: 'اللقاح السداسي (DHPP)' },
    ils: 180,
    sortOrder: 21,
  },
  {
    code: 'FVRCP',
    name: { he: 'חיסון משולש לחתולים (FVRCP)', en: 'FVRCP vaccine (feline)', ar: 'اللقاح الثلاثي للقطط (FVRCP)' },
    ils: 160,
    sortOrder: 22,
  },
  { code: 'DEWORM', name: { he: 'טיפול נגד תולעים', en: 'Deworming', ar: 'علاج الديدان' }, ils: 60, sortOrder: 30 },
  { code: 'NAIL', name: { he: 'גזירת ציפורניים', en: 'Nail trim', ar: 'تقليم الأظافر' }, ils: 40, sortOrder: 40 },
  { code: 'XRAY', name: { he: 'צילום רנטגן', en: 'X-ray', ar: 'أشعة سينية' }, ils: 350, sortOrder: 50 },
  { code: 'BLOOD', name: { he: 'בדיקת דם', en: 'Blood panel', ar: 'فحص دم' }, ils: 420, sortOrder: 60 },
];

/** A plausible-looking, obviously fake ח.פ. derived from the clinic id. */
const fakeTaxId = (clinicId: string) => `51${clinicId.replace(/\D/g, '').padEnd(7, '0').slice(0, 7)}`;

/**
 * Billing demo: a price list and billing settings for every seeded clinic,
 * lines on the draft the demo visit opened, and one issued plus one paid
 * invoice for avi.cohen@example.co.il's dog at the Rehavia clinic. Idempotent.
 */
export async function seedBilling(
  { db }: Pick<Deps, 'db'>,
  people: { avi: { id: string }; vet: { id: string } },
): Promise<{ clinics: number; priceItems: number; invoicesCreated: number }> {
  const clinics = await db.clinic.findMany({ where: { deletedAt: null }, select: { id: true, name: true } });
  let priceItems = 0;
  for (const clinic of clinics) {
    const name = clinic.name as LocalizedText;
    await db.clinicBilling.upsert({
      where: { clinicId: clinic.id },
      update: {},
      create: {
        clinicId: clinic.id,
        legalName: `${name.he} בע״מ`,
        taxId: fakeTaxId(clinic.id),
        footerNote: 'תודה שבחרתם בנו. לתשלום בהעברה בנקאית: בנק הדגמה 99, סניף 001, חשבון 123456 (נתוני הדגמה).',
      },
    });
    for (const item of PRICE_LIST) {
      await db.clinicPriceItem.upsert({
        where: { clinicId_code: { clinicId: clinic.id, code: item.code } },
        update: {},
        create: {
          id: newId(),
          clinicId: clinic.id,
          code: item.code,
          name: item.name,
          unitPriceAgorot: item.ils * 100,
          sortOrder: item.sortOrder,
        },
      });
      priceItems++;
    }
  }

  const rehavia = await db.clinic.findFirst({
    where: { name: { path: ['he'], equals: 'מרפאה וטרינרית אלון – רחביה' } },
  });
  if (!rehavia) return { clinics: clinics.length, priceItems, invoicesCreated: 0 };
  await ensureBillingSettings(db, rehavia.id);
  const items = await db.clinicPriceItem.findMany({ where: { clinicId: rehavia.id } });
  const byCode = new Map(items.map((i) => [i.code, i]));
  const linesFor = (codes: string[]) =>
    codes.map((code, i) => {
      const item = byCode.get(code)!;
      return {
        id: newId(),
        priceItemId: item.id,
        description: (item.name as LocalizedText).he,
        quantity: 1,
        unitPriceAgorot: item.unitPriceAgorot,
        vatRateBps: item.vatRateBps,
        totalAgorot: item.unitPriceAgorot,
        sortOrder: i,
      };
    });

  // The demo visit (seedRecords) opened an empty draft before the price list existed: fill it in.
  const demoDraft = await db.invoice.findFirst({
    where: { clinicId: rehavia.id, status: 'DRAFT', visitId: { not: null }, lines: { none: {} } },
  });
  if (demoDraft) {
    const lines = linesFor(['EXAM', 'RABIES']);
    await db.invoice.update({
      where: { id: demoDraft.id },
      data: { ...computeTotals(lines), lines: { createMany: { data: lines } } },
    });
  }

  const dog = await db.pet.findFirst({ where: { ownerId: people.avi.id }, orderBy: { createdAt: 'asc' } });
  if (!dog || (await db.invoice.count({ where: { petId: dog.id } })) > 0)
    return { clinics: clinics.length, priceItems, invoicesCreated: 0 };

  const now = Date.now();
  const demo: { codes: string[]; status: 'ISSUED' | 'PAID'; daysAgo: number; notes: string }[] = [
    { codes: ['EXAM', 'DHPP', 'DEWORM'], status: 'PAID', daysAgo: 60, notes: 'חיסון שנתי' },
    { codes: ['EXAM', 'BLOOD'], status: 'ISSUED', daysAgo: 5, notes: 'בדיקת דם לפני ניתוח' },
  ];
  let created = 0;
  for (const d of demo) {
    const lines = linesFor(d.codes);
    const issuedAt = new Date(now - d.daysAgo * DAY_MS);
    const { nextNumber } = await db.clinicBilling.update({
      where: { clinicId: rehavia.id },
      data: { nextNumber: { increment: 1 } },
      select: { nextNumber: true },
    });
    await db.invoice.create({
      data: {
        id: newId(),
        clinicId: rehavia.id,
        petId: dog.id,
        ownerId: people.avi.id,
        createdById: people.vet.id,
        number: nextNumber - 1,
        status: d.status,
        notes: d.notes,
        issuedAt,
        dueAt: new Date(`${new Date(issuedAt.getTime() + 14 * DAY_MS).toISOString().slice(0, 10)}T00:00:00Z`),
        ...(d.status === 'PAID'
          ? { paidAt: new Date(issuedAt.getTime() + 2 * DAY_MS), paymentMethod: 'CARD_DESK' }
          : {}),
        ...computeTotals(lines),
        lines: { createMany: { data: lines } },
      },
    });
    created++;
  }
  return { clinics: clinics.length, priceItems, invoicesCreated: created };
}

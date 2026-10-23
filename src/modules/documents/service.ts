import type { Deps } from '../../deps.js';
import type { InvoiceStatus } from '../../generated/prisma/enums.js';
import { conflict, forbidden, notFound } from '../../lib/errors.js';
import { pickText, type Locale, type LocalizedText } from '../../lib/i18n/index.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import { BUSINESS_TIME_ZONE, localTimeIn } from '../../lib/time.js';
import { dayStart, nextDayStart } from '../appointments/service.js';
import { writeAudit, type AuditActorRole } from '../audit/writer.js';
import { createBillingService, type BillingService } from '../billing/service.js';
import { createChatService } from '../chat/service.js';
import { createCrmService } from '../crm/service.js';
import { activeGrantWhere, resolveRecordAccess } from '../records/access.js';
import { createGrantsService } from '../records/grants.service.js';
import { VACCINES, type VaccineCode } from '../records/vaccines.js';
import { certificateDate, renderCertificateHtml, toCsv, type CsvCell } from './html.js';

/** The member number shown on cards and certificates: the last 8 hex characters of the pet id, "XXXX XXXX". */
export const memberNoOf = (petId: string) => {
  const tail = petId.replace(/-/g, '').slice(-8).toUpperCase();
  return `${tail.slice(0, 4)} ${tail.slice(4)}`;
};

const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`.trim();
const shekels = (agorot: number) => (agorot / 100).toFixed(2);
const INVOICE_PAGE = 100;
const INVOICE_PAGES_MAX = 50;

const CSV_LABELS = {
  pet: { he: 'חיית מחמד', en: 'Pet', ar: 'الحيوان الأليف' },
  species: { he: 'סוג', en: 'Species', ar: 'النوع' },
  breed: { he: 'גזע', en: 'Breed', ar: 'السلالة' },
  microchip: { he: 'שבב', en: 'Microchip', ar: 'الشريحة' },
  memberNo: { he: 'מספר חבר', en: 'Member no.', ar: 'رقم العضوية' },
  owner: { he: 'בעלים', en: 'Owner', ar: 'المالك' },
  phone: { he: 'טלפון', en: 'Phone', ar: 'هاتف' },
  email: { he: 'דוא״ל', en: 'Email', ar: 'البريد الإلكتروني' },
  lastVisit: { he: 'ביקור אחרון', en: 'Last visit', ar: 'آخر زيارة' },
  nextVaccineDue: { he: 'חיסון הבא', en: 'Next vaccine due', ar: 'موعد التطعيم التالي' },
  balanceDue: { he: 'יתרה לתשלום ₪', en: 'Balance due ₪', ar: 'الرصيد المستحق ₪' },
  number: { he: 'מספר', en: 'Number', ar: 'رقم' },
  date: { he: 'תאריך', en: 'Date', ar: 'التاريخ' },
  status: { he: 'סטטוס', en: 'Status', ar: 'الحالة' },
  subtotal: { he: 'לפני מע״מ', en: 'Subtotal', ar: 'المجموع قبل الضريبة' },
  vat: { he: 'מע״מ', en: 'VAT', ar: 'ضريبة القيمة المضافة' },
  total: { he: 'סה״כ', en: 'Total', ar: 'الإجمالي' },
  paidOn: { he: 'שולם בתאריך', en: 'Paid on', ar: 'تم الدفع في' },
  method: { he: 'אמצעי תשלום', en: 'Method', ar: 'طريقة الدفع' },
} as const satisfies Record<string, LocalizedText>;

/**
 * Documents and exports: the vaccination certificate, CSV files for the desk
 * and the accountant, and two reception shortcuts (send every due recall,
 * message a patient's owner). Everything reuses the owning module's service
 * so access rules and audit entries stay in one place.
 */
export function createDocumentsService(deps: Deps) {
  const { db } = deps;
  const grants = createGrantsService(deps);
  const billing: BillingService = createBillingService(deps);
  const crm = createCrmService(deps);
  const chat = createChatService(deps);

  /** The clinic (existing, not deleted) and the caller's roles there; 403 unless they are staff. */
  async function requireStaff(ctx: RequestCtx, clinicId: string) {
    const clinic = await db.clinic.findUnique({
      where: { id: clinicId },
      select: { id: true, name: true, timeZone: true, deletedAt: true },
    });
    if (!clinic || clinic.deletedAt) throw notFound();
    const staff = await db.clinicStaff.findMany({ where: { clinicId, userId: ctx.actor.id }, select: { role: true } });
    if (staff.length === 0) throw forbidden();
    const roles = staff.map((s) => s.role);
    const auditRole: AuditActorRole = roles.includes('VET') ? 'VET' : 'CLINIC_STAFF';
    return { clinic: { ...clinic, name: clinic.name as LocalizedText }, roles, auditRole };
  }

  return {
    /**
     * Printable vaccination certificate: the owner (or the organization holding
     * the pet), or a verified vet of a clinic the owner shares the pet with.
     * Denials are audited and answered with 404, like the rest of the records.
     */
    async certificate(ctx: RequestCtx, petId: string, clinicId: string | undefined, locale: Locale) {
      const access = await resolveRecordAccess(deps, ctx, petId, clinicId, {
        action: 'EXPORT',
        resourceType: 'PET_RECORDS',
        resourceId: petId,
      });
      if (access.kind === 'vet' && !access.sharedHistory) {
        // The clinic's own records alone don't make a certificate: the owner's grant is needed.
        await writeAudit(db, ctx, {
          actorRole: 'VET',
          action: 'EXPORT',
          outcome: 'DENIED',
          resourceType: 'PET_RECORDS',
          resourceId: petId,
          petId,
          clinicId,
          reason: 'no access grant for this clinic',
        });
        throw notFound();
      }
      const [pet, vaccinations, clinic, vet] = await Promise.all([
        db.pet.findUniqueOrThrow({
          where: { id: petId },
          include: {
            owner: { select: { firstName: true, lastName: true } },
            organization: { select: { name: true } },
          },
        }),
        db.vaccination.findMany({
          where: { petId, visit: { status: 'FINAL' } },
          include: {
            visit: {
              select: {
                clinic: { select: { name: true } },
                vet: { select: { firstName: true, lastName: true } },
              },
            },
          },
          orderBy: [{ administeredAt: 'desc' }, { id: 'asc' }],
        }),
        clinicId
          ? db.clinic.findUniqueOrThrow({
              where: { id: clinicId },
              select: { name: true, address: true, phoneE164: true, timeZone: true },
            })
          : null,
        clinicId
          ? db.user.findUniqueOrThrow({ where: { id: ctx.actor.id }, select: { firstName: true, lastName: true } })
          : null,
      ]);
      // The latest rabies dose (the list is newest first).
      const rabies = vaccinations.find((v) => v.vaccineCode === 'RABIES');
      const html = renderCertificateHtml(
        {
          pet: {
            name: pet.name,
            species: pet.species,
            breed: pet.breed,
            sex: pet.sex,
            dateOfBirth: pet.dateOfBirth,
            dobIsEstimate: pet.dobIsEstimate,
            microchipNumber: pet.microchipNumber,
            memberNo: memberNoOf(pet.id),
          },
          ownerName: pet.owner
            ? fullName(pet.owner)
            : pet.organization
              ? pickText(pet.organization.name as LocalizedText, locale).value
              : null,
          vaccinations: vaccinations.map((v) => ({
            vaccineName: VACCINES[v.vaccineCode as VaccineCode] ?? VACCINES.OTHER,
            productName: v.productName,
            batchNumber: v.batchNumber,
            administeredAt: v.administeredAt,
            nextDueAt: v.nextDueAt,
            clinicName: v.visit.clinic.name as LocalizedText,
            vetName: fullName(v.visit.vet),
          })),
          rabies: rabies ? { givenOn: rabies.administeredAt, validUntil: rabies.nextDueAt } : null,
          clinic:
            clinic && vet
              ? {
                  name: clinic.name as LocalizedText,
                  address: clinic.address as LocalizedText,
                  phone: clinic.phoneE164,
                  vetName: fullName(vet),
                }
              : null,
          issuedAt: new Date(),
          timeZone: clinic?.timeZone ?? BUSINESS_TIME_ZONE,
        },
        locale,
      );
      // Logged before the document leaves: if the audit write fails, nothing is returned.
      await writeAudit(db, ctx, {
        actorRole: access.kind === 'owner' ? 'OWNER' : 'VET',
        action: 'EXPORT',
        outcome: 'ALLOWED',
        resourceType: 'PET_RECORDS',
        resourceId: petId,
        petId,
        clinicId,
        reason: `vaccination certificate, ${vaccinations.length} vaccinations`,
      });
      return html;
    },

    /** The patients list as a spreadsheet for the desk. Staff only (the list enforces it). */
    async patientsCsv(ctx: RequestCtx, clinicId: string, locale: Locale) {
      const { clinic, auditRole } = await requireStaff(ctx, clinicId);
      const items = await grants.patients(ctx, clinicId, { sort: 'name' });
      const L = (k: keyof typeof CSV_LABELS) => CSV_LABELS[k][locale];
      const date = (iso: string | null) => (iso ? certificateDate(new Date(iso), locale, clinic.timeZone) : null);
      const rows: CsvCell[][] = [
        [
          L('pet'),
          L('species'),
          L('breed'),
          L('microchip'),
          L('memberNo'),
          L('owner'),
          L('phone'),
          L('email'),
          L('lastVisit'),
          L('nextVaccineDue'),
          L('balanceDue'),
        ],
        ...items.map((p) => [
          p.name,
          p.species,
          p.breed,
          p.microchipNumber,
          memberNoOf(p.petId),
          p.owner ? fullName(p.owner) : p.organization ? pickText(p.organization.name, locale).value : null,
          p.owner?.phone ?? p.organization?.phone ?? null,
          p.owner?.email ?? null,
          date(p.lastVisitAt),
          date(p.nextVaccineDueAt),
          shekels(p.balanceDueAgorot),
        ]),
      ];
      await writeAudit(db, ctx, {
        actorRole: auditRole,
        action: 'EXPORT',
        outcome: 'ALLOWED',
        resourceType: 'PATIENT_LIST',
        clinicId,
        reason: `patients.csv, ${items.length} rows`,
      });
      return toCsv(rows);
    },

    /** Invoices as a spreadsheet for the accountant, through the billing list (its access rules apply). */
    async invoicesCsv(
      ctx: RequestCtx,
      clinicId: string,
      q: { status?: InvoiceStatus | undefined; from?: string | undefined; to?: string | undefined },
      locale: Locale,
    ) {
      const { clinic, auditRole } = await requireStaff(ctx, clinicId);
      // The date range narrows the query (an invoice is issued on or after the day it was opened), so
      // the page cap applies to the rows asked for; hitting it is reported, never a shorter file.
      const dates = {
        ...(q.from ? { from: dayStart(q.from, clinic.timeZone) } : {}),
        ...(q.to ? { to: nextDayStart(q.to, clinic.timeZone) } : {}),
      };
      const all = [];
      let cursor: string | undefined;
      for (let page = 0; ; page++) {
        if (page === INVOICE_PAGES_MAX)
          throw conflict('conflict', `More than ${INVOICE_PAGE * INVOICE_PAGES_MAX} invoices; narrow the date range`);
        const res = await billing.list(ctx.actor, clinicId, { status: q.status, dates, cursor, limit: INVOICE_PAGE });
        all.push(...res.items);
        if (!res.nextCursor) break;
        cursor = res.nextCursor;
      }
      // The invoice's date is the day it was issued; drafts go by the day they were opened.
      const instantOf = (inv: { issuedAt: string | null; createdAt: string }) =>
        new Date(inv.issuedAt ?? inv.createdAt);
      const items = all.filter((inv) => {
        const day = localTimeIn(instantOf(inv), clinic.timeZone).date;
        return (!q.from || day >= q.from) && (!q.to || day <= q.to);
      });
      const date = (d: Date | null) => (d ? certificateDate(d, locale, clinic.timeZone) : null);
      const L = (k: keyof typeof CSV_LABELS) => CSV_LABELS[k][locale];
      const rows: CsvCell[][] = [
        [
          L('number'),
          L('date'),
          L('status'),
          L('pet'),
          L('owner'),
          L('subtotal'),
          L('vat'),
          L('total'),
          L('paidOn'),
          L('method'),
        ],
        ...items.map((inv) => [
          inv.numberLabel,
          date(instantOf(inv)),
          inv.status,
          inv.petName,
          inv.ownerName,
          shekels(inv.subtotalAgorot),
          shekels(inv.vatAgorot),
          shekels(inv.totalAgorot),
          date(inv.paidAt ? new Date(inv.paidAt) : null),
          inv.paymentMethod,
        ]),
      ];
      await writeAudit(db, ctx, {
        actorRole: auditRole,
        action: 'EXPORT',
        outcome: 'ALLOWED',
        resourceType: 'INVOICE',
        clinicId,
        reason: `invoices.csv, ${items.length} rows${q.status ? ` (${q.status})` : ''}`,
      });
      return toCsv(rows);
    },

    /** Sends the vaccine recall to every due row not reminded in the last 14 days. */
    sendAllRecalls: (ctx: RequestCtx, clinicId: string, days: number) => crm.sendAllRecalls(ctx, clinicId, days),

    /**
     * Opens (or finds) the chat between a staff member and the owner of a pet
     * shared with the clinic. The chat service's rules apply unchanged: a
     * verified e-mail is needed, and a block by the owner answers 409.
     */
    async contactOwner(ctx: RequestCtx, clinicId: string, petId: string) {
      await requireStaff(ctx, clinicId);
      const grant = await db.petAccessGrant.findFirst({
        where: { clinicId, petId, ...activeGrantWhere(), pet: { deletedAt: null } },
        select: { pet: { select: { ownerId: true } } },
      });
      if (!grant) throw forbidden();
      // Pets held by an organization have no single owner to message.
      if (!grant.pet.ownerId) throw notFound();
      const c = await chat.open(ctx.actor, { userId: grant.pet.ownerId });
      if (!c.canSend && !c.blockedByMe) throw conflict('conflict', 'The owner does not accept messages from you');
      return { conversationId: c.id };
    },
  };
}

export type DocumentsService = ReturnType<typeof createDocumentsService>;

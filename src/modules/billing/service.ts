import { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ClinicRole, InvoiceStatus, PaymentMethod } from '../../generated/prisma/enums.js';
import { decodeCursor, encodeCursor } from '../../lib/cursor.js';
import { violatedUniqueIndex } from '../../lib/db.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { pickText, type Locale, type LocalizedText } from '../../lib/i18n/index.js';
import { newId } from '../../lib/ids.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import type { Actor } from '../../middleware/authenticate.js';
import { SYSTEM_CTX, writeAudit, type AuditActorRole } from '../audit/writer.js';
import { notify } from '../notifications/service.js';
import { renderInvoiceHtml } from './html.js';
import type {
  CreateInvoiceBody,
  CreatePriceItemBody,
  UpdateBillingSettingsBody,
  UpdateInvoiceBody,
  UpdatePriceItemBody,
} from './schemas.js';

export type BillingDeps = Pick<Deps, 'db' | 'payments' | 'mailer' | 'logger' | 'config'>;
type Db = Deps['db'];
type Tx = Prisma.TransactionClient;
type Client = Db | Tx;

export const DUE_DAYS_DEFAULT = 14;
const DAY_MS = 86_400_000;

// ───────────────────────────── Money ────────────────────────────────────────

export interface LineAmounts {
  quantity: number;
  unitPriceAgorot: number;
  vatRateBps: number;
}

/** VAT share of a VAT-included amount: amount × rate / (10000 + rate), rounded to the agora. */
export const vatOf = (totalAgorot: number, vatRateBps: number) =>
  Math.round((totalAgorot * vatRateBps) / (10_000 + vatRateBps));

/** Totals from VAT-included lines: total = Σ qty × unit; vat = Σ vatOf(line); subtotal = total − vat. */
export function computeTotals(lines: LineAmounts[]) {
  let totalAgorot = 0;
  let vatAgorot = 0;
  for (const l of lines) {
    const lineTotal = l.quantity * l.unitPriceAgorot;
    totalAgorot += lineTotal;
    vatAgorot += vatOf(lineTotal, l.vatRateBps);
  }
  return { totalAgorot, vatAgorot, subtotalAgorot: totalAgorot - vatAgorot };
}

// ───────────────────────────── Settings ─────────────────────────────────────

/** The clinic's billing settings, created with defaults on first use. */
export async function ensureBillingSettings(client: Client, clinicId: string) {
  return client.clinicBilling.upsert({ where: { clinicId }, update: {}, create: { clinicId } });
}

const settingsDto = (s: Prisma.ClinicBillingGetPayload<object>) => ({
  clinicId: s.clinicId,
  legalName: s.legalName,
  taxId: s.taxId,
  invoicePrefix: s.invoicePrefix,
  vatRateBps: s.vatRateBps,
  autoDraftOnVisit: s.autoDraftOnVisit,
  onlinePayments: s.onlinePayments,
  footerNote: s.footerNote,
  nextNumber: s.nextNumber,
  updatedAt: s.updatedAt.toISOString(),
});

const priceItemDto = (p: Prisma.ClinicPriceItemGetPayload<object>, locale: Locale) => ({
  id: p.id,
  clinicId: p.clinicId,
  code: p.code,
  name: p.name as LocalizedText,
  displayName: pickText(p.name as LocalizedText, locale).value,
  unitPriceAgorot: p.unitPriceAgorot,
  vatRateBps: p.vatRateBps,
  active: p.active,
  sortOrder: p.sortOrder,
  updatedAt: p.updatedAt.toISOString(),
});

// ───────────────────────────── Invoices ─────────────────────────────────────

export const invoiceInclude = {
  lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
  pet: { select: { id: true, name: true, species: true } },
  owner: { select: { id: true, firstName: true, lastName: true } },
  clinic: { select: { id: true, name: true, address: true, phoneE164: true, billing: true } },
} satisfies Prisma.InvoiceInclude;

export type InvoiceRow = Prisma.InvoiceGetPayload<{ include: typeof invoiceInclude }>;

const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
const displayName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`.trim();
const numberLabel = (inv: { number: number | null }, prefix: string | undefined) =>
  inv.number === null ? null : `${prefix ?? 'INV'}-${inv.number}`;

export function invoiceSummaryDto(inv: InvoiceRow) {
  return {
    id: inv.id,
    clinicId: inv.clinicId,
    clinicName: inv.clinic.name as LocalizedText,
    number: inv.number,
    numberLabel: numberLabel(inv, inv.clinic.billing?.invoicePrefix),
    status: inv.status,
    currency: inv.currency,
    petId: inv.petId,
    petName: inv.pet?.name ?? null,
    ownerId: inv.ownerId,
    ownerName: inv.owner ? displayName(inv.owner) : null,
    visitId: inv.visitId,
    subtotalAgorot: inv.subtotalAgorot,
    vatAgorot: inv.vatAgorot,
    totalAgorot: inv.totalAgorot,
    issuedAt: inv.issuedAt?.toISOString() ?? null,
    dueAt: dateOnly(inv.dueAt),
    paidAt: inv.paidAt?.toISOString() ?? null,
    paymentMethod: inv.paymentMethod,
    createdAt: inv.createdAt.toISOString(),
    updatedAt: inv.updatedAt.toISOString(),
  };
}

export function invoiceDto(inv: InvoiceRow) {
  const b = inv.clinic.billing;
  return {
    ...invoiceSummaryDto(inv),
    notes: inv.notes,
    paymentId: inv.paymentId,
    canPayOnline: inv.status === 'ISSUED' && (b?.onlinePayments ?? true),
    lines: inv.lines.map((l) => ({
      id: l.id,
      priceItemId: l.priceItemId,
      description: l.description,
      quantity: l.quantity,
      unitPriceAgorot: l.unitPriceAgorot,
      vatRateBps: l.vatRateBps,
      totalAgorot: l.totalAgorot,
    })),
    clinic: {
      id: inv.clinic.id,
      name: inv.clinic.name as LocalizedText,
      legalName: b?.legalName ?? null,
      taxId: b?.taxId ?? null,
      address: inv.clinic.address as LocalizedText,
      phone: inv.clinic.phoneE164,
      footerNote: b?.footerNote ?? null,
    },
    pet: inv.pet ? { id: inv.pet.id, name: inv.pet.name, species: inv.pet.species } : null,
    owner: inv.owner ? { id: inv.owner.id, displayName: displayName(inv.owner) } : null,
  };
}

export type InvoiceDto = ReturnType<typeof invoiceDto>;

type LineInput = z.infer<typeof CreateInvoiceBody>['lines'][number];

/**
 * Resolves line inputs into stored lines: a price item supplies description
 * (in the request locale), price and VAT rate; free lines bring their own.
 */
async function buildLines(
  client: Client,
  clinicId: string,
  inputs: LineInput[],
  locale: Locale,
  defaultVatBps: number,
  invoiceId: string,
) {
  const ids = [...new Set(inputs.flatMap((l) => (l.priceItemId ? [l.priceItemId] : [])))];
  const items = ids.length ? await client.clinicPriceItem.findMany({ where: { id: { in: ids }, clinicId } }) : [];
  const byId = new Map(items.map((i) => [i.id, i]));
  const errors = inputs.flatMap((l, i) =>
    l.priceItemId && !byId.has(l.priceItemId)
      ? [{ path: `body.lines.${i}.priceItemId`, message: 'Unknown price item for this clinic' }]
      : [],
  );
  if (errors.length) throw badRequest(errors);
  return inputs.map((l, i) => {
    const item = l.priceItemId ? byId.get(l.priceItemId) : undefined;
    const unitPriceAgorot = l.unitPriceAgorot ?? item!.unitPriceAgorot;
    const vatRateBps = l.vatRateBps ?? item?.vatRateBps ?? defaultVatBps;
    return {
      id: newId(),
      invoiceId,
      priceItemId: item?.id ?? null,
      description: l.description ?? pickText(item!.name as LocalizedText, locale).value,
      quantity: l.quantity,
      unitPriceAgorot,
      vatRateBps,
      totalAgorot: l.quantity * unitPriceAgorot,
      sortOrder: i,
    };
  });
}

/**
 * Opens a draft invoice for a freshly recorded visit when the clinic has
 * autoDraftOnVisit: EXAM from the price list plus one line per vaccination
 * whose code is a price item. Never throws; the visit must stand regardless.
 */
export async function autoDraftInvoiceForVisit(
  { db, logger }: Pick<Deps, 'db' | 'logger'>,
  visit: { id: string; clinicId: string; petId: string; createdById: string; locale: Locale },
): Promise<string | null> {
  try {
    const settings = await ensureBillingSettings(db, visit.clinicId);
    if (!settings.autoDraftOnVisit) return null;
    const [pet, vaccinations, items] = await Promise.all([
      db.pet.findUnique({ where: { id: visit.petId }, select: { ownerId: true } }),
      db.vaccination.findMany({ where: { visitId: visit.id }, select: { vaccineCode: true } }),
      db.clinicPriceItem.findMany({ where: { clinicId: visit.clinicId, active: true } }),
    ]);
    const byCode = new Map(items.map((i) => [i.code, i]));
    const wanted = ['EXAM', ...vaccinations.map((v) => v.vaccineCode)];
    const inputs: LineInput[] = wanted.flatMap((code) => {
      const item = byCode.get(code);
      return item ? [{ priceItemId: item.id, quantity: 1 }] : [];
    });
    const id = newId();
    const lines = await buildLines(db, visit.clinicId, inputs, visit.locale, settings.vatRateBps, id);
    await db.invoice.create({
      data: {
        id,
        clinicId: visit.clinicId,
        petId: visit.petId,
        ownerId: pet?.ownerId ?? null,
        visitId: visit.id,
        createdById: visit.createdById,
        ...computeTotals(lines),
        lines: { createMany: { data: lines.map(({ invoiceId: _i, ...l }) => l) } },
      },
    });
    return id;
  } catch (err) {
    logger.error({ err, visitId: visit.id }, 'auto-draft invoice failed');
    return null;
  }
}

/** Marks an invoice paid from a provider webhook. True when the payment belongs to an invoice. */
export async function markInvoicePaidOnline(deps: BillingDeps, paymentId: string): Promise<boolean> {
  const { db } = deps;
  const inv = await db.invoice.findUnique({ where: { paymentId }, include: invoiceInclude });
  if (!inv) return false;
  const paid = await db.$transaction(async (tx) => {
    const { count } = await tx.invoice.updateMany({
      where: { id: inv.id, status: 'ISSUED' },
      data: { status: 'PAID', paidAt: new Date(), paymentMethod: 'CARD_ONLINE' },
    });
    if (count === 1)
      await writeAudit(tx, SYSTEM_CTX, {
        actorRole: 'SYSTEM',
        action: 'PAY',
        outcome: 'ALLOWED',
        resourceType: 'INVOICE',
        resourceId: inv.id,
        petId: inv.petId,
        clinicId: inv.clinicId,
        reason: 'CARD_ONLINE',
      });
    return count === 1;
  });
  if (paid && inv.ownerId)
    await notify(deps, inv.ownerId, 'INVOICE_PAID', {
      invoiceId: inv.id,
      clinicId: inv.clinicId,
      clinicName: inv.clinic.name as Prisma.InputJsonObject,
      totalAgorot: inv.totalAgorot,
    });
  return true;
}

export function createBillingService(deps: BillingDeps) {
  const { db, payments } = deps;

  async function rolesAt(actor: Actor, clinicId: string): Promise<ClinicRole[]> {
    const rows = await db.clinicStaff.findMany({ where: { clinicId, userId: actor.id }, select: { role: true } });
    return rows.map((r) => r.role);
  }

  /**
   * Staff of the clinic (or a platform admin). `write: 'admin'` is the clinic
   * admin's own area (settings, price list); `write: 'staff'` lets vets act too.
   */
  async function requireStaff(actor: Actor, clinicId: string, level: 'read' | 'staff' | 'admin') {
    const clinic = await db.clinic.findUnique({ where: { id: clinicId }, select: { id: true, deletedAt: true } });
    if (!clinic || clinic.deletedAt) throw notFound();
    const roles = await rolesAt(actor, clinicId);
    const isAdmin = actor.platformRole === 'PLATFORM_ADMIN' || roles.includes('CLINIC_ADMIN');
    const isStaff = isAdmin || roles.includes('VET');
    if (level === 'admin' ? !isAdmin : !isStaff) throw forbidden();
    const auditRole: AuditActorRole =
      actor.platformRole === 'PLATFORM_ADMIN' ? 'PLATFORM_ADMIN' : roles.includes('VET') ? 'VET' : 'CLINIC_STAFF';
    return { roles, auditRole };
  }

  async function loadInvoice(clinicId: string, id: string) {
    const inv = await db.invoice.findUnique({ where: { id }, include: invoiceInclude });
    if (!inv || inv.clinicId !== clinicId) throw notFound();
    return inv;
  }

  async function loadMine(actor: Actor, id: string) {
    const inv = await db.invoice.findUnique({ where: { id }, include: invoiceInclude });
    if (!inv || inv.ownerId !== actor.id || inv.status === 'DRAFT' || inv.status === 'VOID') throw notFound();
    return inv;
  }

  /** Resolves pet/owner for a draft: the owner follows the pet unless given explicitly. */
  async function resolveParties(body: { petId?: string | null; ownerId?: string | null }) {
    const out: { petId?: string | null; ownerId?: string | null } = {};
    if (body.petId !== undefined) {
      out.petId = body.petId;
      if (body.petId) {
        const pet = await db.pet.findUnique({ where: { id: body.petId }, select: { ownerId: true } });
        if (!pet) throw badRequest([{ path: 'body.petId', message: 'Unknown pet' }]);
        out.ownerId = pet.ownerId;
      }
    }
    if (body.ownerId !== undefined) {
      if (body.ownerId) {
        const owner = await db.user.findUnique({ where: { id: body.ownerId }, select: { status: true } });
        if (!owner || owner.status === 'ERASED') throw badRequest([{ path: 'body.ownerId', message: 'Unknown owner' }]);
      }
      out.ownerId = body.ownerId;
    }
    return out;
  }

  const InvoiceCursor = z.object({ t: z.iso.datetime(), id: z.uuid() });

  async function pageInvoices(where: Prisma.InvoiceWhereInput, q: { cursor?: string | undefined; limit: number }) {
    const after = decodeCursor(InvoiceCursor, q.cursor);
    const rows = await db.invoice.findMany({
      where: {
        ...where,
        ...(after
          ? { OR: [{ createdAt: { lt: new Date(after.t) } }, { createdAt: new Date(after.t), id: { lt: after.id } }] }
          : {}),
      },
      include: invoiceInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
    });
    const page = rows.slice(0, q.limit);
    const last = page.at(-1);
    return {
      items: page.map(invoiceSummaryDto),
      nextCursor: rows.length > q.limit && last ? encodeCursor({ t: last.createdAt.toISOString(), id: last.id }) : null,
    };
  }

  async function notifyOwner(inv: InvoiceRow, type: 'INVOICE_ISSUED' | 'INVOICE_PAID' | 'INVOICE_REMINDER') {
    if (!inv.ownerId) return;
    await notify(deps, inv.ownerId, type, {
      invoiceId: inv.id,
      clinicId: inv.clinicId,
      clinicName: inv.clinic.name as Prisma.InputJsonObject,
      totalAgorot: inv.totalAgorot,
    });
  }

  return {
    testMode: payments.name === 'fake',

    // ── Settings ──
    async getSettings(actor: Actor, clinicId: string) {
      await requireStaff(actor, clinicId, 'read');
      return settingsDto(await ensureBillingSettings(db, clinicId));
    },

    async updateSettings(actor: Actor, clinicId: string, body: z.infer<typeof UpdateBillingSettingsBody>) {
      await requireStaff(actor, clinicId, 'admin');
      await ensureBillingSettings(db, clinicId);
      return settingsDto(await db.clinicBilling.update({ where: { clinicId }, data: body }));
    },

    // ── Price list ──
    async listPriceItems(actor: Actor, clinicId: string, includeInactive: boolean, locale: Locale) {
      await requireStaff(actor, clinicId, 'read');
      const rows = await db.clinicPriceItem.findMany({
        where: { clinicId, ...(includeInactive ? {} : { active: true }) },
        orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
      });
      return { items: rows.map((p) => priceItemDto(p, locale)) };
    },

    async createPriceItem(actor: Actor, clinicId: string, body: z.infer<typeof CreatePriceItemBody>, locale: Locale) {
      await requireStaff(actor, clinicId, 'admin');
      const settings = await ensureBillingSettings(db, clinicId);
      try {
        const row = await db.clinicPriceItem.create({
          data: {
            id: newId(),
            clinicId,
            code: body.code,
            name: body.name,
            unitPriceAgorot: body.unitPriceAgorot,
            vatRateBps: body.vatRateBps ?? settings.vatRateBps,
            sortOrder: body.sortOrder ?? 0,
          },
        });
        return priceItemDto(row, locale);
      } catch (err) {
        if (violatedUniqueIndex(err) !== null) throw conflict('conflict', `Code ${body.code} already exists`);
        throw err;
      }
    },

    async updatePriceItem(
      actor: Actor,
      clinicId: string,
      id: string,
      body: z.infer<typeof UpdatePriceItemBody>,
      locale: Locale,
    ) {
      await requireStaff(actor, clinicId, 'admin');
      const existing = await db.clinicPriceItem.findUnique({ where: { id } });
      if (!existing || existing.clinicId !== clinicId) throw notFound();
      try {
        return priceItemDto(await db.clinicPriceItem.update({ where: { id }, data: body }), locale);
      } catch (err) {
        if (violatedUniqueIndex(err) !== null) throw conflict('conflict', `Code ${body.code} already exists`);
        throw err;
      }
    },

    async deactivatePriceItem(actor: Actor, clinicId: string, id: string) {
      await requireStaff(actor, clinicId, 'admin');
      const { count } = await db.clinicPriceItem.updateMany({ where: { id, clinicId }, data: { active: false } });
      if (count === 0) throw notFound();
    },

    // ── Clinic-side invoices ──
    async list(
      actor: Actor,
      clinicId: string,
      q: {
        status?: InvoiceStatus | undefined;
        petId?: string | undefined;
        /** Invoice date (issued, or opened while a draft) window: from inclusive, to exclusive. */
        dates?: { from?: Date | undefined; to?: Date | undefined } | undefined;
        cursor?: string | undefined;
        limit: number;
      },
    ) {
      await requireStaff(actor, clinicId, 'read');
      const { from, to } = q.dates ?? {};
      return pageInvoices(
        {
          clinicId,
          ...(q.status ? { status: q.status } : {}),
          ...(q.petId ? { petId: q.petId } : {}),
          // Issued on or after `from` (a draft: opened on or after); opened before `to` (issuing comes later).
          ...(from ? { OR: [{ issuedAt: { gte: from } }, { issuedAt: null, createdAt: { gte: from } }] } : {}),
          ...(to ? { createdAt: { lt: to } } : {}),
        },
        q,
      );
    },

    async get(actor: Actor, clinicId: string, id: string) {
      await requireStaff(actor, clinicId, 'read');
      return invoiceDto(await loadInvoice(clinicId, id));
    },

    async html(actor: Actor, clinicId: string, id: string, locale: Locale) {
      await requireStaff(actor, clinicId, 'read');
      return renderInvoiceHtml(invoiceDto(await loadInvoice(clinicId, id)), locale);
    },

    async create(ctx: RequestCtx, clinicId: string, body: z.infer<typeof CreateInvoiceBody>) {
      const { actor } = ctx;
      await requireStaff(actor, clinicId, 'staff');
      const settings = await ensureBillingSettings(db, clinicId);
      const parties = await resolveParties(body);
      if (body.visitId) {
        const visit = await db.visit.findUnique({
          where: { id: body.visitId },
          select: { clinicId: true, petId: true },
        });
        if (!visit || visit.clinicId !== clinicId)
          throw badRequest([{ path: 'body.visitId', message: 'Not a visit of this clinic' }]);
        if (parties.petId === undefined) Object.assign(parties, await resolveParties({ petId: visit.petId }));
      }
      const id = newId();
      const lines = await buildLines(db, clinicId, body.lines, ctx.locale, settings.vatRateBps, id);
      try {
        await db.invoice.create({
          data: {
            id,
            clinicId,
            petId: parties.petId ?? null,
            ownerId: parties.ownerId ?? null,
            visitId: body.visitId ?? null,
            createdById: actor.id,
            notes: body.notes ?? null,
            dueAt: body.dueAt ? toDate(body.dueAt) : null,
            ...computeTotals(lines),
            lines: { createMany: { data: lines.map(({ invoiceId: _i, ...l }) => l) } },
          },
        });
      } catch (err) {
        if (violatedUniqueIndex(err) === 'Invoice_visitId_key')
          throw conflict('conflict', 'This visit already has an invoice');
        throw err;
      }
      return invoiceDto(await loadInvoice(clinicId, id));
    },

    async update(ctx: RequestCtx, clinicId: string, id: string, body: z.infer<typeof UpdateInvoiceBody>) {
      await requireStaff(ctx.actor, clinicId, 'staff');
      const inv = await loadInvoice(clinicId, id);
      if (inv.status !== 'DRAFT') throw conflict('conflict', `Invoice is ${inv.status}; only drafts can be edited`);
      const settings = await ensureBillingSettings(db, clinicId);
      const parties = await resolveParties(body);
      const lines = body.lines
        ? await buildLines(db, clinicId, body.lines, ctx.locale, settings.vatRateBps, id)
        : undefined;
      await db.$transaction(async (tx) => {
        if (lines) await tx.invoiceLine.deleteMany({ where: { invoiceId: id } });
        const { count } = await tx.invoice.updateMany({
          where: { id, status: 'DRAFT' },
          data: {
            ...parties,
            ...(body.notes !== undefined ? { notes: body.notes } : {}),
            ...(body.dueAt !== undefined ? { dueAt: body.dueAt ? toDate(body.dueAt) : null } : {}),
            ...(lines ? computeTotals(lines) : {}),
          },
        });
        if (count !== 1) throw conflict('conflict', 'Invoice changed concurrently');
        if (lines?.length) await tx.invoiceLine.createMany({ data: lines });
      });
      return invoiceDto(await loadInvoice(clinicId, id));
    },

    async issue(ctx: RequestCtx, clinicId: string, id: string) {
      const { auditRole } = await requireStaff(ctx.actor, clinicId, 'staff');
      const inv = await loadInvoice(clinicId, id);
      if (inv.status !== 'DRAFT') throw conflict('conflict', `Invoice is ${inv.status}`);
      if (inv.lines.length === 0) throw conflict('conflict', 'An invoice needs at least one line to be issued');
      const now = new Date();
      await db.$transaction(async (tx) => {
        await ensureBillingSettings(tx, clinicId);
        const { nextNumber } = await tx.clinicBilling.update({
          where: { clinicId },
          data: { nextNumber: { increment: 1 } },
          select: { nextNumber: true },
        });
        const number = nextNumber - 1;
        const { count } = await tx.invoice.updateMany({
          where: { id, status: 'DRAFT' },
          data: {
            number,
            status: 'ISSUED',
            issuedAt: now,
            dueAt: inv.dueAt ?? toDate(new Date(now.getTime() + DUE_DAYS_DEFAULT * DAY_MS).toISOString().slice(0, 10)),
          },
        });
        if (count !== 1) throw conflict('conflict', 'Invoice changed concurrently');
        await writeAudit(tx, ctx, {
          actorRole: auditRole,
          action: 'ISSUE',
          outcome: 'ALLOWED',
          resourceType: 'INVOICE',
          resourceId: id,
          petId: inv.petId,
          clinicId,
          reason: `number ${number}`,
        });
      });
      const issued = await loadInvoice(clinicId, id);
      await notifyOwner(issued, 'INVOICE_ISSUED');
      return invoiceDto(issued);
    },

    async recordPayment(
      ctx: RequestCtx,
      clinicId: string,
      id: string,
      body: { method: Exclude<PaymentMethod, 'CARD_ONLINE'>; reference?: string | undefined },
    ) {
      const { auditRole } = await requireStaff(ctx.actor, clinicId, 'staff');
      const inv = await loadInvoice(clinicId, id);
      if (inv.status !== 'ISSUED')
        throw conflict('conflict', `Invoice is ${inv.status}; only issued invoices take a payment`);
      await db.$transaction(async (tx) => {
        const { count } = await tx.invoice.updateMany({
          where: { id, status: 'ISSUED' },
          data: { status: 'PAID', paidAt: new Date(), paymentMethod: body.method },
        });
        if (count !== 1) throw conflict('conflict', 'Invoice changed concurrently');
        await writeAudit(tx, ctx, {
          actorRole: auditRole,
          action: 'PAY',
          outcome: 'ALLOWED',
          resourceType: 'INVOICE',
          resourceId: id,
          petId: inv.petId,
          clinicId,
          reason: body.reference ? `${body.method} ${body.reference}` : body.method,
        });
      });
      const paid = await loadInvoice(clinicId, id);
      await notifyOwner(paid, 'INVOICE_PAID');
      return invoiceDto(paid);
    },

    async void(ctx: RequestCtx, clinicId: string, id: string, reason: string) {
      const { auditRole } = await requireStaff(ctx.actor, clinicId, 'staff');
      const inv = await loadInvoice(clinicId, id);
      if (inv.status === 'PAID') throw conflict('conflict', 'A paid invoice cannot be voided');
      if (inv.status === 'VOID') throw conflict('conflict', 'Invoice is already void');
      const notes = inv.notes ? `${inv.notes}\n[VOID] ${reason}` : `[VOID] ${reason}`;
      await db.$transaction(async (tx) => {
        const { count } = await tx.invoice.updateMany({
          where: { id, status: { in: ['DRAFT', 'ISSUED'] } },
          data: { status: 'VOID', notes },
        });
        if (count !== 1) throw conflict('conflict', 'Invoice changed concurrently');
        await writeAudit(tx, ctx, {
          actorRole: auditRole,
          action: 'VOID',
          outcome: 'ALLOWED',
          resourceType: 'INVOICE',
          resourceId: id,
          petId: inv.petId,
          clinicId,
          reason,
        });
      });
      if (inv.paymentId)
        await payments
          .cancelPayment({ paymentId: inv.paymentId })
          .catch((err) => deps.logger.warn({ err, invoiceId: id }, 'could not cancel invoice payment'));
      return invoiceDto(await loadInvoice(clinicId, id));
    },

    // ── Owner side ──
    async myInvoices(actor: Actor, q: { cursor?: string | undefined; limit: number }) {
      return pageInvoices({ ownerId: actor.id, status: { in: ['ISSUED', 'PAID'] } }, q);
    },

    async myInvoice(actor: Actor, id: string) {
      return invoiceDto(await loadMine(actor, id));
    },

    async myInvoiceHtml(actor: Actor, id: string, locale: Locale) {
      return renderInvoiceHtml(invoiceDto(await loadMine(actor, id)), locale);
    },

    async pay(actor: Actor, id: string, locale: Locale) {
      const inv = await loadMine(actor, id);
      if (inv.status !== 'ISSUED') throw conflict('conflict', 'The invoice is not awaiting payment');
      if (!(inv.clinic.billing?.onlinePayments ?? true))
        throw new AppError(409, 'conflict', 'This clinic takes payment at the desk only');
      const label = numberLabel(inv, inv.clinic.billing?.invoicePrefix) ?? id.slice(-8);
      const payment = await payments.createPayment({
        amountAgorot: inv.totalAgorot,
        currency: 'ILS',
        description: `${pickText(inv.clinic.name as LocalizedText, locale).value} ${label}`,
        metadata: { kind: 'invoice', invoiceId: id, clinicId: inv.clinicId },
        idempotencyKey: `invoice:${id}`,
      });
      await db.invoice.updateMany({ where: { id, status: 'ISSUED' }, data: { paymentId: payment.paymentId } });
      return { paymentId: payment.paymentId, clientSecret: payment.clientSecret, testMode: payments.name === 'fake' };
    },

    /** Demo only: completes the online payment without a card when no real provider is configured. */
    async testPay(actor: Actor, id: string) {
      if (payments.name !== 'fake') throw notFound();
      const inv = await loadMine(actor, id);
      if (inv.status !== 'ISSUED' || !inv.paymentId)
        throw conflict('conflict', 'The invoice is not awaiting an online payment');
      await markInvoicePaidOnline(deps, inv.paymentId);
      return invoiceDto(await loadMine(actor, id));
    },
  };
}

export type BillingService = ReturnType<typeof createBillingService>;

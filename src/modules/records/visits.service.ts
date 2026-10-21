import { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { decodeCursor, encodeCursor } from '../../lib/cursor.js';
import { violatedUniqueIndex } from '../../lib/db.js';
import { AppError, notFound } from '../../lib/errors.js';
import type { LocalizedText } from '../../lib/i18n/index.js';
import { newId } from '../../lib/ids.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import { writeAudit } from '../audit/writer.js';
import { autoDraftInvoiceForVisit } from '../billing/service.js';
import { notify } from '../notifications/service.js';
import { custodianUserIds } from '../pets/custody.js';
import { auditRole, canSeeVisit, resolveRecordAccess, type RecordAccess } from './access.js';
import type { AmendVisitBody, CreateVisitBody } from './schemas.js';
import { VACCINES, type VaccineCode } from './vaccines.js';

export const visitInclude = {
  clinic: { select: { id: true, name: true } },
  vet: { select: { id: true, firstName: true, lastName: true } },
  vaccinations: { orderBy: { administeredAt: 'asc' } },
  attachments: { where: { status: { not: 'REJECTED' } }, orderBy: { createdAt: 'asc' } },
  supersededBy: { select: { id: true } },
} satisfies Prisma.VisitInclude;

export type VisitRow = Prisma.VisitGetPayload<{ include: typeof visitInclude }>;

type VisitContent = Omit<z.infer<typeof CreateVisitBody>, 'clinicId'>;

const ENCRYPTED_FIELDS = ['reason', 'diagnosis', 'treatment', 'notes', 'changeReason', 'statusReason'] as const;
const slot = (petId: string, field: string, recordId: string) => ({ petId, field: `Visit.${field}`, recordId });
const VisitCursor = z.object({ t: z.iso.datetime(), id: z.uuid() });

const conflict = (detail: string) => new AppError(409, 'conflict', detail);

export function createVisitsService(deps: Pick<Deps, 'db' | 'cipher' | 'mailer' | 'logger' | 'config'>) {
  const { db, cipher } = deps;

  /** Decrypts, or reports the content as unavailable once the pet's key was shredded. */
  async function decryptAll(v: VisitRow) {
    try {
      const fields = await Promise.all(
        ENCRYPTED_FIELDS.map((f) => cipher.decryptOptional(slot(v.petId, f, v.id), v[`${f}Enc`])),
      );
      const fileNames = await Promise.all(
        v.attachments.map((a) =>
          cipher.decrypt({ petId: v.petId, field: 'Attachment.fileName', recordId: a.id }, a.fileNameEnc),
        ),
      );
      return { available: true, fields, fileNames };
    } catch {
      return {
        available: false,
        fields: ENCRYPTED_FIELDS.map(() => null),
        fileNames: v.attachments.map(() => '[unavailable]'),
      };
    }
  }

  async function toDto(v: VisitRow) {
    const { available, fields, fileNames } = await decryptAll(v);
    const [reason, diagnosis, treatment, notes, changeReason, statusReason] = fields;
    const attachments = await Promise.all(
      v.attachments.map(async (a, i) => ({
        id: a.id,
        fileName: fileNames[i]!,
        contentType: a.contentType,
        sizeBytes: a.sizeBytes,
        status: a.status,
        createdAt: a.createdAt.toISOString(),
      })),
    );
    return {
      id: v.id,
      petId: v.petId,
      clinic: { id: v.clinic.id, name: v.clinic.name as LocalizedText },
      vet: v.vet,
      visitedAt: v.visitedAt.toISOString(),
      status: v.status,
      statusAt: v.statusAt?.toISOString() ?? null,
      statusReason: statusReason ?? null,
      supersedesId: v.supersedesId,
      supersededById: v.supersededBy?.id ?? null,
      changeReason: changeReason ?? null,
      reason: reason ?? null,
      diagnosis: diagnosis ?? null,
      treatment: treatment ?? null,
      notes: notes ?? null,
      weightGrams: v.weightGrams,
      contentAvailable: available,
      vaccinations: v.vaccinations.map(toVaccinationDto),
      attachments,
      createdAt: v.createdAt.toISOString(),
    };
  }

  /** Encrypts before any transaction opens, so KMS latency never holds locks. */
  async function encryptContent(petId: string, visitId: string, c: VisitContent & { changeReason?: string }) {
    const enc = (field: string, value: string | undefined) =>
      cipher.encryptOptional(slot(petId, field, visitId), value);
    const [reasonEnc, diagnosisEnc, treatmentEnc, notesEnc, changeReasonEnc] = await Promise.all([
      enc('reason', c.reason),
      enc('diagnosis', c.diagnosis),
      enc('treatment', c.treatment),
      enc('notes', c.notes),
      enc('changeReason', c.changeReason),
    ]);
    return { reasonEnc, diagnosisEnc, treatmentEnc, notesEnc, changeReasonEnc };
  }

  const vaccinationRows = (petId: string, visitId: string, c: VisitContent) =>
    c.vaccinations.map((v) => ({
      id: newId(),
      petId,
      visitId,
      vaccineCode: v.vaccineCode,
      productName: v.productName ?? null,
      batchNumber: v.batchNumber ?? null,
      administeredAt: new Date(v.administeredAt),
      nextDueAt: v.nextDueAt ? new Date(v.nextDueAt) : null,
    }));

  async function requireWriter(
    ctx: RequestCtx,
    petId: string,
    clinicId: string,
    action: 'CREATE' | 'AMEND' | 'MARK_IN_ERROR',
    resourceId?: string,
  ) {
    const access = await resolveRecordAccess(deps, ctx, petId, clinicId, { action, resourceType: 'VISIT', resourceId });
    if (access.kind !== 'vet' || !access.canWrite) {
      await writeAudit(db, ctx, {
        actorRole: auditRole(access),
        action,
        outcome: 'DENIED',
        resourceType: 'VISIT',
        resourceId,
        petId,
        clinicId,
        reason: 'no write access',
      });
      throw new AppError(403, 'forbidden');
    }
    return access;
  }

  async function loadVisible(
    ctx: RequestCtx,
    access: RecordAccess,
    petId: string,
    visitId: string,
    clinicId: string | undefined,
  ) {
    const visit = await db.visit.findUnique({ where: { id: visitId }, include: visitInclude });
    if (!visit || visit.petId !== petId || !canSeeVisit(access, visit)) {
      await writeAudit(db, ctx, {
        actorRole: auditRole(access),
        action: 'READ',
        outcome: 'DENIED',
        resourceType: 'VISIT',
        resourceId: visitId,
        petId,
        clinicId,
        reason: 'visit not visible',
      });
      throw notFound();
    }
    return visit;
  }

  return {
    toDto,

    async create(ctx: RequestCtx, petId: string, body: z.infer<typeof CreateVisitBody>) {
      const { clinicId, ...content } = body;
      await requireWriter(ctx, petId, clinicId, 'CREATE');
      const id = newId();
      const encrypted = await encryptContent(petId, id, content);
      await db.$transaction(async (tx) => {
        await tx.visit.create({
          data: {
            id,
            petId,
            clinicId,
            vetId: ctx.actor.id,
            visitedAt: new Date(content.visitedAt),
            weightGrams: content.weightGrams ?? null,
            ...encrypted,
          },
        });
        if (content.vaccinations.length) await tx.vaccination.createMany({ data: vaccinationRows(petId, id, content) });
        await writeAudit(tx, ctx, {
          actorRole: 'VET',
          action: 'CREATE',
          outcome: 'ALLOWED',
          resourceType: 'VISIT',
          resourceId: id,
          petId,
          clinicId,
        });
      });
      const created = await db.visit.findUniqueOrThrow({ where: { id }, include: visitInclude });
      // Billing opens a draft invoice for the desk; it never fails the visit (logs and continues).
      await autoDraftInvoiceForVisit(deps, { id, clinicId, petId, createdById: ctx.actor.id, locale: ctx.locale });
      const pet = await db.pet.findUniqueOrThrow({
        where: { id: petId },
        select: { ownerId: true, organizationId: true, name: true },
      });
      for (const userId of await custodianUserIds(db, pet))
        await notify(deps, userId, 'VISIT_RECORDED', {
          petId,
          petName: pet.name,
          clinicId,
          clinicName: created.clinic.name as LocalizedText,
          visitId: id,
        });
      return toDto(created);
    },

    async list(
      ctx: RequestCtx,
      petId: string,
      q: { clinicId?: string; includeHistory?: boolean; cursor?: string; limit: number },
    ) {
      const access = await resolveRecordAccess(deps, ctx, petId, q.clinicId, {
        action: 'LIST',
        resourceType: 'PET_RECORDS',
        resourceId: petId,
      });
      const after = decodeCursor(VisitCursor, q.cursor);
      const rows = await db.visit.findMany({
        where: {
          petId,
          ...(q.includeHistory ? {} : { status: 'FINAL' }),
          ...(access.kind === 'vet' && !access.sharedHistory ? { clinicId: access.clinicId } : {}),
          ...(after
            ? { OR: [{ visitedAt: { lt: new Date(after.t) } }, { visitedAt: new Date(after.t), id: { lt: after.id } }] }
            : {}),
        },
        include: visitInclude,
        orderBy: [{ visitedAt: 'desc' }, { id: 'desc' }],
        take: q.limit + 1,
      });
      const page = rows.slice(0, q.limit);
      await writeAudit(db, ctx, {
        actorRole: auditRole(access),
        action: 'LIST',
        outcome: 'ALLOWED',
        resourceType: 'PET_RECORDS',
        resourceId: petId,
        petId,
        clinicId: q.clinicId,
        reason: `${page.length} visits`,
      });
      const last = page.at(-1);
      return {
        items: await Promise.all(page.map(toDto)),
        nextCursor:
          rows.length > q.limit && last ? encodeCursor({ t: last.visitedAt.toISOString(), id: last.id }) : null,
      };
    },

    async get(ctx: RequestCtx, petId: string, visitId: string, clinicId: string | undefined) {
      const access = await resolveRecordAccess(deps, ctx, petId, clinicId, {
        action: 'READ',
        resourceType: 'VISIT',
        resourceId: visitId,
      });
      const visit = await loadVisible(ctx, access, petId, visitId, clinicId);
      // Logged before the data leaves: if the audit write fails, nothing is returned.
      await writeAudit(db, ctx, {
        actorRole: auditRole(access),
        action: 'READ',
        outcome: 'ALLOWED',
        resourceType: 'VISIT',
        resourceId: visitId,
        petId,
        clinicId,
      });
      return toDto(visit);
    },

    /** Creates a new version; the original becomes AMENDED. Only the authoring clinic amends. */
    async amend(ctx: RequestCtx, petId: string, visitId: string, body: z.infer<typeof AmendVisitBody>) {
      const { clinicId, changeReason, ...content } = body;
      const access = await requireWriter(ctx, petId, clinicId, 'AMEND', visitId);
      const original = await loadVisible(ctx, access, petId, visitId, clinicId);
      if (original.clinicId !== clinicId)
        throw new AppError(403, 'forbidden', 'Only the clinic that wrote a record can amend it');
      if (original.status !== 'FINAL') throw conflict(`Visit is ${original.status}; amend the current version`);
      const id = newId();
      const encrypted = await encryptContent(petId, id, { ...content, changeReason });
      try {
        await db.$transaction(async (tx) => {
          await tx.visit.create({
            data: {
              id,
              petId,
              clinicId,
              vetId: ctx.actor.id,
              visitedAt: new Date(content.visitedAt),
              weightGrams: content.weightGrams ?? null,
              supersedesId: visitId,
              ...encrypted,
            },
          });
          await tx.visit.update({ where: { id: visitId }, data: { status: 'AMENDED', statusAt: new Date() } });
          if (content.vaccinations.length)
            await tx.vaccination.createMany({ data: vaccinationRows(petId, id, content) });
          await writeAudit(tx, ctx, {
            actorRole: 'VET',
            action: 'AMEND',
            outcome: 'ALLOWED',
            resourceType: 'VISIT',
            resourceId: id,
            petId,
            clinicId,
            reason: `supersedes ${visitId}`,
          });
        });
      } catch (err) {
        // A concurrent amendment of the same version won.
        if (violatedUniqueIndex(err) === 'Visit_supersedesId_key') throw conflict('This version was already amended');
        throw err;
      }
      return toDto(await db.visit.findUniqueOrThrow({ where: { id }, include: visitInclude }));
    },

    async markInError(ctx: RequestCtx, petId: string, visitId: string, clinicId: string, reason: string) {
      const access = await requireWriter(ctx, petId, clinicId, 'MARK_IN_ERROR', visitId);
      const visit = await loadVisible(ctx, access, petId, visitId, clinicId);
      if (visit.clinicId !== clinicId)
        throw new AppError(403, 'forbidden', 'Only the clinic that wrote a record can retract it');
      if (visit.status !== 'FINAL') throw conflict(`Visit is ${visit.status}`);
      const statusReasonEnc = await cipher.encrypt(slot(petId, 'statusReason', visitId), reason);
      await db.$transaction(async (tx) => {
        const { count } = await tx.visit.updateMany({
          where: { id: visitId, status: 'FINAL' },
          data: { status: 'ENTERED_IN_ERROR', statusAt: new Date(), statusReasonEnc },
        });
        if (count !== 1) throw conflict('Visit changed concurrently');
        await writeAudit(tx, ctx, {
          actorRole: 'VET',
          action: 'MARK_IN_ERROR',
          outcome: 'ALLOWED',
          resourceType: 'VISIT',
          resourceId: visitId,
          petId,
          clinicId,
        });
      });
      return toDto(await db.visit.findUniqueOrThrow({ where: { id: visitId }, include: visitInclude }));
    },

    /** Vaccinations from current (FINAL) visits the caller can see. */
    async vaccinations(ctx: RequestCtx, petId: string, clinicId: string | undefined) {
      const access = await resolveRecordAccess(deps, ctx, petId, clinicId, {
        action: 'LIST',
        resourceType: 'VACCINATION',
        resourceId: petId,
      });
      const rows = await db.vaccination.findMany({
        where: {
          petId,
          visit: {
            status: 'FINAL',
            ...(access.kind === 'vet' && !access.sharedHistory ? { clinicId: access.clinicId } : {}),
          },
        },
        orderBy: [{ administeredAt: 'desc' }, { id: 'asc' }],
      });
      await writeAudit(db, ctx, {
        actorRole: auditRole(access),
        action: 'LIST',
        outcome: 'ALLOWED',
        resourceType: 'VACCINATION',
        resourceId: petId,
        petId,
        clinicId,
        reason: `${rows.length} vaccinations`,
      });
      return rows.map(toVaccinationDto);
    },
  };
}

export const toVaccinationDto = (v: {
  id: string;
  visitId: string;
  vaccineCode: string;
  productName: string | null;
  batchNumber: string | null;
  administeredAt: Date;
  nextDueAt: Date | null;
}) => ({
  id: v.id,
  visitId: v.visitId,
  vaccineCode: v.vaccineCode as VaccineCode,
  vaccineName: VACCINES[v.vaccineCode as VaccineCode] ?? VACCINES.OTHER,
  productName: v.productName,
  batchNumber: v.batchNumber,
  administeredAt: v.administeredAt.toISOString(),
  nextDueAt: v.nextDueAt?.toISOString() ?? null,
});

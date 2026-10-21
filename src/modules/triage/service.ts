import type { Deps } from '../../deps.js';
import {
  AiDeclinedError,
  TriageResultSchema,
  type PetContext,
  type TriageResult,
  type TriageUrgency,
} from '../../lib/ai/provider.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AppError, notFound } from '../../lib/errors.js';
import type { Locale, LocalizedText } from '../../lib/i18n/index.js';
import { newId } from '../../lib/ids.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import { writeAudit } from '../audit/writer.js';
import { notify } from '../notifications/service.js';
import { custodianUserIds } from '../pets/custody.js';
import { auditRole, resolveRecordAccess, type RecordAccess } from '../records/access.js';
import { createVisitsService } from '../records/visits.service.js';
import { decodeImages } from './images.js';
import type { CreateTriageBody } from './schemas.js';

const DOWNLOAD_URL_TTL_SEC = 300;
const LIST_LIMIT = 50;

/** Shown with every note: the vet decides, the assistant only supports. */
export const TRIAGE_DISCLAIMER: Record<Locale, string> = {
  he: 'תמיכת החלטה מבוססת בינה מלאכותית עבור הווטרינר/ית המטפל/ת. זו אינה אבחנה: הבדיקה הקלינית ושיקול הדעת המקצועי קובעים.',
  en: 'AI decision support for the treating veterinarian. This is not a diagnosis: the clinical examination and professional judgement decide.',
  ar: 'دعم قرار بالذكاء الاصطناعي للطبيب البيطري المعالج. هذا ليس تشخيصًا: الفحص السريري والتقدير المهني هما الفيصل.',
};

const noteInclude = {
  vet: { select: { id: true, firstName: true, lastName: true } },
  clinic: { select: { id: true, name: true } },
} satisfies Prisma.TriageNoteInclude;
type NoteRow = Prisma.TriageNoteGetPayload<{ include: typeof noteInclude }>;

const slot = (petId: string, field: 'description' | 'result', noteId: string) => ({
  petId,
  field: `TriageNote.${field}`,
  recordId: noteId,
});

/**
 * Clinical decision support for vets: a case description and photos go to the
 * AI provider together with the pet's record, and the answer is kept on the
 * pet's file, encrypted, where the owner can see it too. Vets need write
 * access through an owner grant, like recording a visit; every call is audited.
 */
export function createTriageService(deps: Deps) {
  const { db, cipher, storage, config } = deps;
  const visits = createVisitsService(deps);

  async function requireWriter(ctx: RequestCtx, petId: string, clinicId: string) {
    const access = await resolveRecordAccess(deps, ctx, petId, clinicId, {
      action: 'EXPORT',
      resourceType: 'PET_RECORDS',
      resourceId: petId,
    });
    if (access.kind !== 'vet' || !access.canWrite) {
      await writeAudit(db, ctx, {
        actorRole: auditRole(access),
        action: 'EXPORT',
        outcome: 'DENIED',
        resourceType: 'PET_RECORDS',
        resourceId: petId,
        petId,
        clinicId,
        reason: 'no write access',
      });
      throw new AppError(403, 'forbidden');
    }
    return access;
  }

  /** Profile and the record as this vet may see it, read through the normal (audited) record paths. */
  async function context(ctx: RequestCtx, petId: string, clinicId: string): Promise<PetContext> {
    const pet = await db.pet.findUniqueOrThrow({ where: { id: petId } });
    const [visitPage, vaccinations] = await Promise.all([
      visits.list(ctx, petId, { clinicId, limit: 50 }),
      visits.vaccinations(ctx, petId, clinicId),
    ]);
    return {
      locale: ctx.locale,
      today: new Date().toISOString().slice(0, 10),
      pet: {
        name: pet.name,
        species: pet.species,
        breed: pet.breed,
        sex: pet.sex,
        neutered: pet.neutered,
        dateOfBirth: pet.dateOfBirth?.toISOString().slice(0, 10) ?? null,
        dobIsEstimate: pet.dobIsEstimate,
      },
      lifestyle: (pet.lifestyle as Record<string, unknown> | null) ?? null,
      visits: visitPage.items.map((v) => ({
        date: v.visitedAt.slice(0, 10),
        status: v.status,
        reason: v.reason,
        diagnosis: v.diagnosis,
        treatment: v.treatment,
        notes: v.notes,
        weightKg: v.weightGrams ? v.weightGrams / 1000 : null,
      })),
      vaccinations: vaccinations.map((v) => ({
        name: v.productName ? `${v.vaccineCode} (${v.productName})` : v.vaccineCode,
        date: v.administeredAt.slice(0, 10),
        nextDue: v.nextDueAt?.slice(0, 10) ?? null,
      })),
    };
  }

  async function toDto(n: NoteRow, locale: Locale) {
    const [description, resultJson, images] = await Promise.all([
      cipher.decrypt(slot(n.petId, 'description', n.id), n.descriptionEnc),
      cipher.decrypt(slot(n.petId, 'result', n.id), n.resultEnc),
      Promise.all(n.imageKeys.map(async (key) => ({ url: await storage.presignDownload(key, DOWNLOAD_URL_TTL_SEC) }))),
    ]);
    return {
      id: n.id,
      petId: n.petId,
      clinicId: n.clinicId,
      vet: n.vet,
      description,
      result: TriageResultSchema.parse(JSON.parse(resultJson)) as TriageResult,
      images,
      urgency: n.urgency as TriageUrgency,
      model: n.model,
      createdAt: n.createdAt.toISOString(),
      disclaimer: TRIAGE_DISCLAIMER[locale],
    };
  }

  /** A vet without shared history sees only what their own clinic asked. */
  const visibleWhere = (access: RecordAccess): Prisma.TriageNoteWhereInput =>
    access.kind === 'vet' && !access.sharedHistory ? { clinicId: access.clinicId } : {};

  const declined = (err: unknown): never => {
    if (err instanceof AiDeclinedError) throw new AppError(422, 'ai_declined');
    deps.logger.error({ err }, 'triage assistant call failed');
    throw new AppError(502, 'upstream_unavailable');
  };

  return {
    async create(ctx: RequestCtx, petId: string, body: CreateTriageBody) {
      const images = decodeImages(body.images);
      if (!deps.ai) throw new AppError(503, 'ai_unavailable');
      const ai = deps.ai;
      const { clinicId } = body;
      await requireWriter(ctx, petId, clinicId);
      const since = new Date(Date.now() - 86_400_000);
      const used = await db.triageNote.count({ where: { vetId: ctx.actor.id, createdAt: { gte: since } } });
      if (used >= config.AI_TRIAGE_DAILY_PER_VET) throw new AppError(429, 'too_many_requests');

      const id = newId();
      const pc = await context(ctx, petId, clinicId);
      // Logged before the data leaves: a failed call is still an export.
      await writeAudit(db, ctx, {
        actorRole: 'VET',
        action: 'EXPORT',
        outcome: 'ALLOWED',
        resourceType: 'PET_RECORDS',
        resourceId: id,
        petId,
        clinicId,
        reason: `Sent to the triage assistant (${ai.model})`,
      });
      const result = await ai
        .triage({
          locale: ctx.locale,
          context: pc,
          description: body.description,
          images: images.map((img) => ({ mediaType: img.contentType, dataBase64: img.dataBase64 })),
        })
        .catch(declined);

      const imageKeys = images.map((img, i) => `triage/${petId}/${id}/${i + 1}.${img.ext}`);
      await Promise.all(images.map((img, i) => storage.put(imageKeys[i]!, img.bytes, img.contentType)));
      const [descriptionEnc, resultEnc] = await Promise.all([
        cipher.encrypt(slot(petId, 'description', id), body.description),
        cipher.encrypt(slot(petId, 'result', id), JSON.stringify(result)),
      ]);
      const note = await db.triageNote.create({
        data: {
          id,
          petId,
          clinicId,
          vetId: ctx.actor.id,
          descriptionEnc,
          resultEnc,
          imageKeys,
          urgency: result.urgency,
          model: ai.model,
        },
        include: noteInclude,
      });
      const pet = await db.pet.findUniqueOrThrow({
        where: { id: petId },
        select: { ownerId: true, organizationId: true, name: true },
      });
      for (const userId of await custodianUserIds(db, pet))
        await notify(deps, userId, 'TRIAGE_RECORDED', {
          petId,
          petName: pet.name,
          clinicId,
          clinicName: note.clinic.name as LocalizedText,
        });
      return toDto(note, ctx.locale);
    },

    async list(ctx: RequestCtx, petId: string, clinicId: string | undefined) {
      const access = await resolveRecordAccess(deps, ctx, petId, clinicId, {
        action: 'LIST',
        resourceType: 'PET_RECORDS',
        resourceId: petId,
      });
      const rows = await db.triageNote.findMany({
        where: { petId, ...visibleWhere(access) },
        include: noteInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: LIST_LIMIT,
      });
      await writeAudit(db, ctx, {
        actorRole: auditRole(access),
        action: 'LIST',
        outcome: 'ALLOWED',
        resourceType: 'PET_RECORDS',
        resourceId: petId,
        petId,
        clinicId,
        reason: `${rows.length} triage notes`,
      });
      return { items: await Promise.all(rows.map((n) => toDto(n, ctx.locale))) };
    },

    async get(ctx: RequestCtx, petId: string, noteId: string, clinicId: string | undefined) {
      const access = await resolveRecordAccess(deps, ctx, petId, clinicId, {
        action: 'READ',
        resourceType: 'PET_RECORDS',
        resourceId: noteId,
      });
      const note = await db.triageNote.findFirst({
        where: { id: noteId, petId, ...visibleWhere(access) },
        include: noteInclude,
      });
      if (!note) {
        await writeAudit(db, ctx, {
          actorRole: auditRole(access),
          action: 'READ',
          outcome: 'DENIED',
          resourceType: 'PET_RECORDS',
          resourceId: noteId,
          petId,
          clinicId,
          reason: 'triage note not visible',
        });
        throw notFound();
      }
      await writeAudit(db, ctx, {
        actorRole: auditRole(access),
        action: 'READ',
        outcome: 'ALLOWED',
        resourceType: 'PET_RECORDS',
        resourceId: noteId,
        petId,
        clinicId,
      });
      return toDto(note, ctx.locale);
    },
  };
}

import type { Deps } from '../../deps.js';
import { AppError, notFound } from '../../lib/errors.js';
import { newId } from '../../lib/ids.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import { writeAudit } from '../audit/writer.js';
import { auditRole, canSeeVisit, resolveRecordAccess } from './access.js';

const UPLOAD_URL_TTL_SEC = 600;
const DOWNLOAD_URL_TTL_SEC = 300;

export function createAttachmentsService(deps: Pick<Deps, 'db' | 'cipher' | 'storage'>) {
  const { db, cipher, storage } = deps;
  const nameSlot = (petId: string, attachmentId: string) => ({
    petId,
    field: 'Attachment.fileName',
    recordId: attachmentId,
  });

  async function visitPetId(visitId: string) {
    const visit = await db.visit.findUnique({
      where: { id: visitId },
      select: { petId: true, clinicId: true, status: true },
    });
    if (!visit) throw notFound();
    return visit;
  }

  /** Only the authoring clinic, with write access, attaches files to a current version. */
  async function requireAuthoringWriter(
    ctx: RequestCtx,
    visitId: string,
    clinicId: string,
    action: 'UPLOAD_URL' | 'UPLOAD_COMPLETE',
  ) {
    const visit = await visitPetId(visitId);
    const access = await resolveRecordAccess(deps, ctx, visit.petId, clinicId, {
      action,
      resourceType: 'ATTACHMENT',
      resourceId: visitId,
    });
    if (access.kind !== 'vet' || !access.canWrite || visit.clinicId !== clinicId) {
      await writeAudit(db, ctx, {
        actorRole: auditRole(access),
        action,
        outcome: 'DENIED',
        resourceType: 'ATTACHMENT',
        resourceId: visitId,
        petId: visit.petId,
        clinicId,
        reason: 'not a writer at the authoring clinic',
      });
      throw new AppError(403, 'forbidden');
    }
    if (visit.status !== 'FINAL') throw new AppError(409, 'conflict', `Visit is ${visit.status}`);
    return visit;
  }

  const toDto = async (
    petId: string,
    a: {
      id: string;
      fileNameEnc: Uint8Array;
      contentType: string;
      sizeBytes: number;
      status: 'PENDING_UPLOAD' | 'READY' | 'REJECTED';
      createdAt: Date;
    },
  ) => ({
    id: a.id,
    fileName: await cipher.decrypt(nameSlot(petId, a.id), a.fileNameEnc),
    contentType: a.contentType,
    sizeBytes: a.sizeBytes,
    status: a.status,
    createdAt: a.createdAt.toISOString(),
  });

  return {
    async createUpload(
      ctx: RequestCtx,
      visitId: string,
      body: { clinicId: string; fileName: string; contentType: string; sizeBytes: number },
    ) {
      const visit = await requireAuthoringWriter(ctx, visitId, body.clinicId, 'UPLOAD_URL');
      const id = newId();
      const s3Key = `records/${visit.petId}/${visitId}/${id}`; // no file name in the key: names can identify people
      const fileNameEnc = await cipher.encrypt(nameSlot(visit.petId, id), body.fileName);
      const row = await db.$transaction(async (tx) => {
        const created = await tx.attachment.create({
          data: {
            id,
            visitId,
            s3Key,
            fileNameEnc,
            contentType: body.contentType,
            sizeBytes: body.sizeBytes,
            uploadedById: ctx.actor.id,
          },
        });
        await writeAudit(tx, ctx, {
          actorRole: 'VET',
          action: 'UPLOAD_URL',
          outcome: 'ALLOWED',
          resourceType: 'ATTACHMENT',
          resourceId: id,
          petId: visit.petId,
          clinicId: body.clinicId,
        });
        return created;
      });
      const upload = await storage.presignUpload(s3Key, body.contentType, body.sizeBytes, UPLOAD_URL_TTL_SEC);
      return {
        attachment: await toDto(visit.petId, row),
        upload: { ...upload, expiresAt: upload.expiresAt.toISOString() },
      };
    },

    /** Confirms the upload: the stored object must match the declared type and size. */
    async complete(ctx: RequestCtx, visitId: string, attachmentId: string, clinicId: string) {
      const visit = await requireAuthoringWriter(ctx, visitId, clinicId, 'UPLOAD_COMPLETE');
      const attachment = await db.attachment.findUnique({ where: { id: attachmentId } });
      if (!attachment || attachment.visitId !== visitId) throw notFound();
      if (attachment.status !== 'PENDING_UPLOAD')
        throw new AppError(409, 'conflict', `Attachment is ${attachment.status}`);
      const object = await storage.head(attachment.s3Key);
      if (!object) throw new AppError(400, 'upload_not_found');
      const matches = object.sizeBytes === attachment.sizeBytes && object.contentType === attachment.contentType;
      const status = matches ? ('READY' as const) : ('REJECTED' as const);
      const row = await db.$transaction(async (tx) => {
        const updated = await tx.attachment.update({
          where: { id: attachmentId },
          data: { status, completedAt: new Date() },
        });
        await writeAudit(tx, ctx, {
          actorRole: 'VET',
          action: 'UPLOAD_COMPLETE',
          outcome: matches ? 'ALLOWED' : 'DENIED',
          resourceType: 'ATTACHMENT',
          resourceId: attachmentId,
          petId: visit.petId,
          clinicId,
          reason: matches ? null : 'object does not match declared type/size',
        });
        return updated;
      });
      if (!matches) await storage.delete(attachment.s3Key);
      return toDto(visit.petId, row);
    },

    async downloadUrl(ctx: RequestCtx, visitId: string, attachmentId: string, clinicId: string | undefined) {
      const visit = await visitPetId(visitId);
      const access = await resolveRecordAccess(deps, ctx, visit.petId, clinicId, {
        action: 'DOWNLOAD_URL',
        resourceType: 'ATTACHMENT',
        resourceId: attachmentId,
      });
      const attachment = await db.attachment.findUnique({ where: { id: attachmentId } });
      if (
        !attachment ||
        attachment.visitId !== visitId ||
        attachment.status !== 'READY' ||
        !canSeeVisit(access, visit)
      ) {
        await writeAudit(db, ctx, {
          actorRole: auditRole(access),
          action: 'DOWNLOAD_URL',
          outcome: 'DENIED',
          resourceType: 'ATTACHMENT',
          resourceId: attachmentId,
          petId: visit.petId,
          clinicId,
          reason: 'attachment not available',
        });
        throw notFound();
      }
      const fileName = await cipher.decrypt(nameSlot(visit.petId, attachment.id), attachment.fileNameEnc);
      await writeAudit(db, ctx, {
        actorRole: auditRole(access),
        action: 'DOWNLOAD_URL',
        outcome: 'ALLOWED',
        resourceType: 'ATTACHMENT',
        resourceId: attachmentId,
        petId: visit.petId,
        clinicId,
      });
      return {
        url: await storage.presignDownload(attachment.s3Key, DOWNLOAD_URL_TTL_SEC, fileName),
        expiresAt: new Date(Date.now() + DOWNLOAD_URL_TTL_SEC * 1000).toISOString(),
      };
    },
  };
}

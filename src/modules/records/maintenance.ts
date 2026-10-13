import type { Deps } from '../../deps.js';

/**
 * Attachments whose upload was never confirmed: delete any object that
 * arrived and mark them REJECTED, so they can't linger half-uploaded.
 */
export async function cleanupAbandonedUploads(
  { db, storage, logger }: Pick<Deps, 'db' | 'storage' | 'logger'>,
  olderThanHours = 24,
) {
  const cutoff = new Date(Date.now() - olderThanHours * 3600_000);
  const stale = await db.attachment.findMany({
    where: { status: 'PENDING_UPLOAD', createdAt: { lt: cutoff } },
    select: { id: true, s3Key: true },
  });
  for (const a of stale) {
    await storage
      .delete(a.s3Key)
      .catch((err) => logger.warn({ err, attachmentId: a.id }, 'could not delete abandoned upload'));
    await db.attachment.updateMany({
      where: { id: a.id, status: 'PENDING_UPLOAD' },
      data: { status: 'REJECTED', completedAt: new Date() },
    });
  }
  return { abandonedUploads: stale.length };
}

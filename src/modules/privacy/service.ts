import type { Deps } from '../../deps.js';
import type { DataRequest } from '../../generated/prisma/client.js';
import type { DataRequestStatus, DataRequestType } from '../../generated/prisma/enums.js';
import { AppError, conflict, unauthenticated } from '../../lib/errors.js';
import { newId } from '../../lib/ids.js';

const DOWNLOAD_URL_TTL_SEC = 15 * 60;
/** Export bundles are deleted by an S3 lifecycle rule after this. */
export const EXPORT_RETENTION_DAYS = 7;

export function createPrivacyService({ db, storage, passwords, config, mailer }: Deps) {
  async function toDto(r: DataRequest) {
    const exportAvailable =
      r.type === 'EXPORT' &&
      r.status === 'COMPLETED' &&
      r.artifactKey &&
      r.completedAt &&
      Date.now() - r.completedAt.getTime() < EXPORT_RETENTION_DAYS * 86_400_000;
    return {
      id: r.id,
      type: r.type,
      status: r.status,
      executeAfter: r.executeAfter.toISOString(),
      createdAt: r.createdAt.toISOString(),
      completedAt: r.completedAt?.toISOString() ?? null,
      downloadUrl: exportAvailable ? await storage.presignDownload(r.artifactKey!, DOWNLOAD_URL_TTL_SEC) : null,
    };
  }

  const openRequest = (userId: string, type: DataRequestType) =>
    db.dataRequest.findFirst({
      where: { userId, type, status: { in: ['PENDING', 'PROCESSING'] } },
    });

  return {
    async requestExport(userId: string) {
      if (await openRequest(userId, 'EXPORT')) throw conflict('conflict', 'An export is already in progress');
      const row = await db.dataRequest.create({
        data: { id: newId(), userId, type: 'EXPORT', executeAfter: new Date() },
      });
      return toDto(row);
    },

    async list(userId: string) {
      const rows = await db.dataRequest.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      return Promise.all(rows.map(toDto));
    },

    /**
     * Schedules account erasure after a grace period. The user can still log in
     * (e.g. to cancel); sessions end when the erasure runs.
     */
    async requestErasure(userId: string, password: string) {
      const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
      if (!(await passwords.verify(user.passwordHash, password))) throw unauthenticated('invalid_credentials');
      if (await openRequest(userId, 'ERASURE')) throw conflict('conflict', 'Erasure is already scheduled');
      const executeAfter = new Date(Date.now() + config.ERASURE_GRACE_DAYS * 86_400_000);
      const [row] = await db.$transaction([
        db.dataRequest.create({
          data: { id: newId(), userId, type: 'ERASURE', executeAfter },
        }),
        db.user.update({
          where: { id: userId },
          data: { status: 'PENDING_ERASURE' },
        }),
      ]);
      await mailer.send({
        to: user.email,
        template: 'erasure-scheduled',
        locale: user.locale,
        data: { date: executeAfter.toISOString().slice(0, 10), link: `${config.APP_BASE_URL}/account` },
      });
      return toDto(row);
    },

    async cancelErasure(userId: string) {
      // Only PENDING can be cancelled; once the job has claimed it, it runs.
      const pending = await db.dataRequest.findFirst({
        where: { userId, type: 'ERASURE', status: 'PENDING' },
      });
      if (!pending) throw new AppError(409, 'conflict', 'No cancellable erasure request');
      const [row] = await db.$transaction([
        db.dataRequest.update({
          where: { id: pending.id },
          data: { status: 'CANCELLED', completedAt: new Date() },
        }),
        db.user.update({ where: { id: userId }, data: { status: 'ACTIVE' } }),
      ]);
      return toDto(row);
    },

    async adminList(q: {
      cursor?: string | undefined;
      limit: number;
      status?: DataRequestStatus | undefined;
      type?: DataRequestType | undefined;
    }) {
      const rows = await db.dataRequest.findMany({
        where: {
          ...(q.status ? { status: q.status } : {}),
          ...(q.type ? { type: q.type } : {}),
        },
        orderBy: { id: 'asc' },
        take: q.limit + 1,
        ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      });
      const items = rows.slice(0, q.limit).map((r) => ({
        id: r.id,
        userId: r.userId,
        type: r.type,
        status: r.status,
        executeAfter: r.executeAfter.toISOString(),
        createdAt: r.createdAt.toISOString(),
        completedAt: r.completedAt?.toISOString() ?? null,
        error: r.error,
      }));
      return {
        items,
        nextCursor: rows.length > q.limit ? (items.at(-1)?.id ?? null) : null,
      };
    },
  };
}

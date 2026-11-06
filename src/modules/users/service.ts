import type { Deps } from '../../deps.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ConsentType, Locale } from '../../generated/prisma/enums.js';
import { AppError, conflict, notFound } from '../../lib/errors.js';
import type { LocalizedText } from '../../lib/i18n/index.js';
import { newId } from '../../lib/ids.js';
import { PHOTO_CONTENT_TYPES, PHOTO_MAX_BYTES } from '../pets/schemas.js';
import { revokeAllGrants } from '../records/grants.service.js';

type UserRow = Prisma.UserGetPayload<{ include: { vetProfile: true } }>;
type VetRow = NonNullable<UserRow['vetProfile']>;

export const toVetProfileDto = (v: VetRow) => ({
  licenseNumber: v.licenseNumber,
  status: v.status,
  bio: (v.bio as LocalizedText | null) ?? null,
  reviewedAt: v.reviewedAt?.toISOString() ?? null,
});

export const toUserDto = (u: Omit<UserRow, 'vetProfile'> & { vetProfile?: VetRow | null }) => ({
  id: u.id,
  email: u.email,
  emailVerified: u.emailVerified !== null,
  phone: u.phoneE164,
  firstName: u.firstName,
  lastName: u.lastName,
  locale: u.locale,
  country: u.country,
  currency: u.currency,
  platformRole: u.platformRole,
  status: u.status,
  vetProfile: u.vetProfile ? toVetProfileDto(u.vetProfile) : null,
  // Only the profile endpoints hand out the signed link (withPhoto); listings carry null.
  photoUrl: null as string | null,
  createdAt: u.createdAt.toISOString(),
});

const PHOTO_URL_TTL_SEC = 300;
const UPLOAD_URL_TTL_SEC = 600;
const EXTENSIONS: Record<(typeof PHOTO_CONTENT_TYPES)[number], string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
};
const photoPrefix = (userId: string) => `users/${userId}/photo/`;

export function createUsersService({ db, config, storage }: Deps) {
  /** The profile with a short-lived link to its photo. */
  const withPhoto = async (u: Parameters<typeof toUserDto>[0] & { photoKey: string | null }) => ({
    ...toUserDto(u),
    photoUrl: u.photoKey ? await storage.presignDownload(u.photoKey, PHOTO_URL_TTL_SEC) : null,
  });
  const getMe = async (userId: string) =>
    withPhoto(
      await db.user.findUniqueOrThrow({
        where: { id: userId },
        include: { vetProfile: true },
      }),
    );

  return {
    getMe,

    /** A signed upload slot for a profile photo (same rules as pet photos). */
    async createPhotoUpload(userId: string, contentType: (typeof PHOTO_CONTENT_TYPES)[number], sizeBytes: number) {
      const key = `${photoPrefix(userId)}${newId()}.${EXTENSIONS[contentType]}`;
      const upload = await storage.presignUpload(key, contentType, sizeBytes, UPLOAD_URL_TTL_SEC);
      return { key, upload: { ...upload, expiresAt: upload.expiresAt.toISOString() } };
    },

    /** Attaches an uploaded photo after checking the object exists and is acceptable. */
    async setPhoto(userId: string, key: string) {
      if (!key.startsWith(photoPrefix(userId)) || key.includes('..'))
        throw new AppError(400, 'upload_not_found', 'Key does not belong to this account');
      const object = await storage.head(key);
      const typeOk = (PHOTO_CONTENT_TYPES as readonly string[]).includes(object?.contentType ?? '');
      if (!object || !typeOk || object.sizeBytes > PHOTO_MAX_BYTES) throw new AppError(400, 'upload_not_found');
      const before = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { photoKey: true } });
      await db.user.update({ where: { id: userId }, data: { photoKey: key } });
      if (before.photoKey && before.photoKey !== key) await storage.delete(before.photoKey);
      return getMe(userId);
    },

    async removePhoto(userId: string) {
      const u = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { photoKey: true } });
      if (!u.photoKey) return;
      await db.user.update({ where: { id: userId }, data: { photoKey: null } });
      await storage.delete(u.photoKey);
    },

    async updateMe(
      userId: string,
      patch: {
        firstName?: string;
        lastName?: string;
        phone?: string | null;
        locale?: Locale;
        country?: string;
        currency?: string;
      },
    ) {
      if (patch.phone) {
        const taken = await db.user.findFirst({
          where: { phoneE164: patch.phone, NOT: { id: userId } },
          select: { id: true },
        });
        if (taken) throw conflict('phone_taken');
      }
      await db.user.update({
        where: { id: userId },
        data: {
          ...(patch.firstName !== undefined ? { firstName: patch.firstName } : {}),
          ...(patch.lastName !== undefined ? { lastName: patch.lastName } : {}),
          ...(patch.phone !== undefined ? { phoneE164: patch.phone } : {}),
          ...(patch.locale !== undefined ? { locale: patch.locale } : {}),
          ...(patch.country !== undefined ? { country: patch.country } : {}),
          ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
        },
      });
      return getMe(userId);
    },

    /** Current state per consent type (latest ledger entry wins). */
    async listConsents(userId: string) {
      const rows = await db.consent.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      });
      const latest = new Map<ConsentType, (typeof rows)[number]>();
      for (const row of rows) if (!latest.has(row.type)) latest.set(row.type, row);
      return [...latest.values()].map((c) => ({
        type: c.type,
        version: c.version,
        granted: c.granted,
        recordedAt: c.createdAt.toISOString(),
      }));
    },

    async recordConsent(userId: string, type: ConsentType, granted: boolean) {
      const row = await db.consent.create({
        data: {
          id: newId(),
          userId,
          type,
          granted,
          version: type === 'TERMS_OF_SERVICE' ? config.TERMS_VERSION : config.PRIVACY_POLICY_VERSION,
        },
      });
      if (type === 'MEDICAL_DATA_PROCESSING' && !granted) {
        // Withdrawing consent stops sharing: every clinic loses access.
        const pets = await db.pet.findMany({ where: { ownerId: userId }, select: { id: true } });
        await revokeAllGrants(
          db,
          pets.map((p) => p.id),
          'medical data consent withdrawn',
        );
      }
      return {
        type: row.type,
        version: row.version,
        granted: row.granted,
        recordedAt: row.createdAt.toISOString(),
      };
    },

    async submitVetProfile(userId: string, input: { licenseNumber: string; bio?: LocalizedText | undefined }) {
      const existing = await db.vetProfile.findUnique({ where: { userId } });
      if (existing && existing.status !== 'REJECTED')
        throw conflict('conflict', `Vet profile is already ${existing.status}`);
      const licenseOwner = await db.vetProfile.findUnique({
        where: { licenseNumber: input.licenseNumber },
      });
      if (licenseOwner && licenseOwner.userId !== userId)
        throw conflict('conflict', 'Licence number already registered');
      const data = {
        licenseNumber: input.licenseNumber,
        bio: input.bio ?? undefined,
        status: 'PENDING' as const,
        reviewedAt: null,
        reviewedById: null,
      };
      const row = await db.vetProfile.upsert({
        where: { userId },
        create: { userId, ...data },
        update: data,
      });
      return toVetProfileDto(row);
    },

    async adminListUsers(q: {
      cursor?: string | undefined;
      limit: number;
      q?: string | undefined;
      status?: UserRow['status'] | undefined;
    }) {
      const rows = await db.user.findMany({
        where: {
          ...(q.status ? { status: q.status } : {}),
          ...(q.q
            ? {
                OR: [
                  { email: { contains: q.q, mode: 'insensitive' } },
                  { firstName: { contains: q.q, mode: 'insensitive' } },
                  { lastName: { contains: q.q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        orderBy: { id: 'asc' },
        take: q.limit + 1,
        ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      });
      const items = rows.slice(0, q.limit).map(toUserDto);
      return {
        items,
        nextCursor: rows.length > q.limit ? (items.at(-1)?.id ?? null) : null,
      };
    },

    async adminUpdateUser(
      adminId: string,
      userId: string,
      patch: {
        status?: 'ACTIVE' | 'SUSPENDED';
        platformRole?: 'USER' | 'PLATFORM_ADMIN';
      },
    ) {
      if (adminId === userId) throw new AppError(409, 'conflict', 'Admins cannot change their own status or role');
      const user = await db.user.findUnique({ where: { id: userId } });
      if (!user) throw notFound();
      if (user.status === 'ERASED' || user.status === 'PENDING_ERASURE')
        throw conflict('conflict', `User is ${user.status}`);
      const updated = await db.$transaction(async (tx) => {
        const u = await tx.user.update({
          where: { id: userId },
          data: {
            ...(patch.status ? { status: patch.status } : {}),
            ...(patch.platformRole ? { platformRole: patch.platformRole } : {}),
          },
        });
        if (patch.status === 'SUSPENDED') {
          await tx.refreshToken.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
        return u;
      });
      return withPhoto(updated);
    },

    async adminListVets(q: { cursor?: string | undefined; limit: number; status: VetRow['status'] }) {
      const rows = await db.vetProfile.findMany({
        where: { status: q.status },
        include: { user: { select: { firstName: true, lastName: true, email: true } } },
        orderBy: { userId: 'asc' },
        take: q.limit + 1,
        ...(q.cursor ? { cursor: { userId: q.cursor }, skip: 1 } : {}),
      });
      const items = rows.slice(0, q.limit).map((v) => ({
        ...toVetProfileDto(v),
        userId: v.userId,
        firstName: v.user.firstName,
        lastName: v.user.lastName,
        email: v.user.email,
        submittedAt: v.updatedAt.toISOString(),
      }));
      return {
        items,
        nextCursor: rows.length > q.limit ? (items.at(-1)?.userId ?? null) : null,
      };
    },

    async adminReviewVet(adminId: string, userId: string, decision: 'VERIFIED' | 'REJECTED') {
      const profile = await db.vetProfile.findUnique({ where: { userId } });
      if (!profile) throw notFound();
      if (profile.status !== 'PENDING') throw conflict('conflict', `Vet profile is ${profile.status}`);
      const row = await db.vetProfile.update({
        where: { userId },
        data: {
          status: decision,
          reviewedById: adminId,
          reviewedAt: new Date(),
        },
      });
      return toVetProfileDto(row);
    },
  };
}

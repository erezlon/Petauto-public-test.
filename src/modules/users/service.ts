import type { Deps } from '../../deps.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ConsentType, Locale } from '../../generated/prisma/enums.js';
import { AppError, conflict, notFound } from '../../lib/errors.js';
import type { LocalizedText } from '../../lib/i18n/index.js';
import { newId } from '../../lib/ids.js';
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
  createdAt: u.createdAt.toISOString(),
});

export function createUsersService({ db, config }: Deps) {
  const getMe = async (userId: string) =>
    toUserDto(
      await db.user.findUniqueOrThrow({
        where: { id: userId },
        include: { vetProfile: true },
      }),
    );

  return {
    getMe,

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

    async recordConsent(
      userId: string,
      type: 'MEDICAL_DATA_PROCESSING' | 'MARKETING' | 'AI_ASSISTANT',
      granted: boolean,
    ) {
      const row = await db.consent.create({
        data: {
          id: newId(),
          userId,
          type,
          granted,
          version: config.PRIVACY_POLICY_VERSION,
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
      return toUserDto(updated);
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

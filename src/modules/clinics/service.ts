import { z } from 'zod';
import type { Deps } from '../../deps.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ClinicRole } from '../../generated/prisma/enums.js';
import { decodeCursor, encodeCursor } from '../../lib/cursor.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { pickText, type Locale, type LocalizedText } from '../../lib/i18n/index.js';
import { newId } from '../../lib/ids.js';
import { israelLocalTime, localTimeIn } from '../../lib/time.js';
import { isInServiceArea, OUTSIDE_ISRAEL } from '../../lib/geo.js';
import type { Actor } from '../../middleware/authenticate.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import { writeAudit } from '../audit/writer.js';
import { isOpenAt } from './hours.js';
import { assertCanChangeClinicStatus, assertCanManageClinic, canManageClinic } from './policy.js';
import { createClinicsRepository } from './repository.js';
import type { CreateClinicBody, SpecialHoursBody, UpdateClinicBody } from './schemas.js';

const clinicInclude = (today: Date) =>
  ({
    hours: { orderBy: [{ dayOfWeek: 'asc' }, { opensAt: 'asc' }] },
    specialHours: { where: { date: { gte: today } }, orderBy: [{ date: 'asc' }, { opensAt: 'asc' }] },
    services: { include: { service: true } },
  }) satisfies Prisma.ClinicInclude;

type ClinicRow = Prisma.ClinicGetPayload<{ include: ReturnType<typeof clinicInclude> }>;

const NearCursor = z.object({ d: z.number(), id: z.uuid() });
const SearchCursor = z.object({ n: z.string(), id: z.uuid() });
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

export function createClinicsService({ db }: Pick<Deps, 'db'>) {
  const repo = createClinicsRepository(db);

  /** "today" in Israel as a DATE value, for special-hours queries. */
  const israelToday = () => new Date(`${israelLocalTime(new Date()).date}T00:00:00Z`);

  function toDto(c: ClinicRow, location: { lat: number; lng: number }, locale: Locale) {
    const now = localTimeIn(new Date(), c.timeZone);
    const special = c.specialHours.map((s) => ({
      date: dateOnly(s.date),
      closed: s.closed,
      opensAt: s.opensAt,
      closesAt: s.closesAt,
      note: (s.note as LocalizedText | null) ?? null,
    }));
    return {
      id: c.id,
      name: c.name as LocalizedText,
      address: c.address as LocalizedText,
      city: { slug: c.citySlug, name: c.cityName as LocalizedText },
      display: {
        name: pickText(c.name as LocalizedText, locale),
        address: pickText(c.address as LocalizedText, locale),
        city: pickText(c.cityName as LocalizedText, locale),
      },
      phone: c.phoneE164,
      email: c.email,
      website: c.website,
      location,
      is24h: c.is24h,
      status: c.status,
      countryCode: c.countryCode,
      timeZone: c.timeZone,
      openNow: isOpenAt({ is24h: c.is24h, weekly: c.hours, special }, now),
      onlineBooking: c.onlineBooking,
      slotMinutes: c.slotMinutes,
      hours: c.hours.map(({ dayOfWeek, opensAt, closesAt }) => ({ dayOfWeek, opensAt, closesAt })),
      specialHours: special,
      services: c.services
        .map((s) => ({
          code: s.service.code,
          name: s.service.name as LocalizedText,
          category: s.service.category as never,
          priceFromAgorot: s.priceFromAgorot,
          currency: 'ILS' as const,
        }))
        .sort((a, b) => a.code.localeCompare(b.code)),
      updatedAt: c.updatedAt.toISOString(),
    };
  }

  /** Loads full DTOs for ids, preserving the given order. */
  async function loadMany(ids: string[], locale: Locale) {
    const [rows, locations] = await Promise.all([
      db.clinic.findMany({ where: { id: { in: ids } }, include: clinicInclude(israelToday()) }),
      repo.locations(ids),
    ]);
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.map((id) => toDto(byId.get(id)!, locations.get(id)!, locale));
  }

  async function rolesAt(actor: Actor | undefined, clinicId: string): Promise<ClinicRole[]> {
    if (!actor) return [];
    const rows = await db.clinicStaff.findMany({ where: { clinicId, userId: actor.id }, select: { role: true } });
    return rows.map((r) => r.role);
  }

  async function loadForManagement(actor: Actor, clinicId: string) {
    const clinic = await db.clinic.findUnique({
      where: { id: clinicId },
      select: { id: true, deletedAt: true, countryCode: true },
    });
    if (!clinic || clinic.deletedAt) throw notFound();
    assertCanManageClinic(actor, await rolesAt(actor, clinicId));
    return clinic;
  }

  async function resolveServiceIds(codes: string[]) {
    const services = await db.service.findMany({ where: { code: { in: codes } } });
    const byCode = new Map(services.map((s) => [s.code, s.id]));
    const unknown = codes.filter((c) => !byCode.has(c));
    if (unknown.length)
      throw badRequest(unknown.map((c) => ({ path: 'body.services', message: `Unknown service code ${c}` })));
    return byCode;
  }

  async function replaceServices(
    tx: Prisma.TransactionClient,
    clinicId: string,
    services: { code: string; priceFromAgorot: number | null }[],
  ) {
    const ids = await resolveServiceIds(services.map((s) => s.code));
    await tx.clinicService.deleteMany({ where: { clinicId } });
    await tx.clinicService.createMany({
      data: services.map((s) => ({ clinicId, serviceId: ids.get(s.code)!, priceFromAgorot: s.priceFromAgorot })),
    });
  }

  const get = async (actor: Actor | undefined, clinicId: string, locale: Locale) => {
    const clinic = await db.clinic.findUnique({ where: { id: clinicId }, select: { status: true, deletedAt: true } });
    if (!clinic || clinic.deletedAt) throw notFound();
    // Inactive clinics are visible to the people who manage them only.
    if (clinic.status !== 'ACTIVE' && !canManageClinic(actor, await rolesAt(actor, clinicId))) throw notFound();
    return (await loadMany([clinicId], locale))[0]!;
  };

  return {
    get,

    async listServices() {
      const rows = await db.service.findMany({ orderBy: [{ category: 'asc' }, { code: 'asc' }] });
      return rows.map((s) => ({ code: s.code, name: s.name as LocalizedText, category: s.category as never }));
    },

    async near(
      q: {
        lat: number;
        lng: number;
        radiusKm: number;
        service?: string;
        openNow?: boolean;
        cursor?: string;
        limit: number;
      },
      locale: Locale,
    ) {
      const rows = await repo.near({
        origin: { lat: q.lat, lng: q.lng },
        radiusMeters: q.radiusKm * 1000,
        service: q.service,
        openAt: q.openNow ? new Date() : undefined,
        after: decodeCursor(NearCursor, q.cursor),
        limit: q.limit + 1,
      });
      const pageRows = rows.slice(0, q.limit);
      const clinics = await loadMany(
        pageRows.map((r) => r.id),
        locale,
      );
      const last = pageRows.at(-1);
      return {
        items: clinics.map((c, i) => ({ ...c, distanceMeters: Math.round(pageRows[i]!.distance) })),
        nextCursor: rows.length > q.limit && last ? encodeCursor({ d: last.distance, id: last.id }) : null,
      };
    },

    async search(q: { city?: string; q?: string; service?: string; cursor?: string; limit: number }, locale: Locale) {
      const rows = await repo.search({
        city: q.city,
        text: q.q,
        service: q.service,
        after: decodeCursor(SearchCursor, q.cursor),
        limit: q.limit + 1,
      });
      const pageRows = rows.slice(0, q.limit);
      const last = pageRows.at(-1);
      return {
        items: await loadMany(
          pageRows.map((r) => r.id),
          locale,
        ),
        nextCursor: rows.length > q.limit && last ? encodeCursor({ n: last.sortName, id: last.id }) : null,
      };
    },

    async create(input: z.infer<typeof CreateClinicBody>, locale: Locale = 'he') {
      const id = newId();
      await db.$transaction(async (tx) => {
        await repo.insertClinic(tx, {
          id,
          name: input.name,
          address: input.address,
          citySlug: input.citySlug,
          cityName: input.cityName,
          phoneE164: input.phone,
          email: input.email ?? null,
          website: input.website ?? null,
          location: input.location,
          is24h: input.is24h,
          countryCode: input.countryCode,
          timeZone: input.timeZone,
        });
        if (input.hours.length)
          await tx.clinicHours.createMany({ data: input.hours.map((h) => ({ id: newId(), clinicId: id, ...h })) });
        if (input.services.length) await replaceServices(tx, id, input.services);
      });
      return (await loadMany([id], locale))[0]!;
    },

    async update(actor: Actor, clinicId: string, patch: z.infer<typeof UpdateClinicBody>, locale: Locale) {
      const current = await loadForManagement(actor, clinicId);
      if (patch.status !== undefined) assertCanChangeClinicStatus(actor);
      const { location, phone, name, address, cityName, ...rest } = patch;
      const country = patch.countryCode ?? current.countryCode;
      if (country === 'IL' && (location || patch.countryCode)) {
        const where = location ?? (await repo.locations([clinicId])).get(clinicId)!;
        if (!isInServiceArea(where)) throw badRequest([{ path: 'body.location', message: OUTSIDE_ISRAEL }]);
      }
      await db.$transaction(async (tx) => {
        await tx.clinic.update({
          where: { id: clinicId },
          data: {
            ...rest,
            ...(phone !== undefined ? { phoneE164: phone } : {}),
            ...(name !== undefined ? { name } : {}),
            ...(address !== undefined ? { address } : {}),
            ...(cityName !== undefined ? { cityName } : {}),
          },
        });
        if (location) await repo.updateLocation(tx, clinicId, location);
      });
      return get(actor, clinicId, locale);
    },

    async replaceHours(
      actor: Actor,
      clinicId: string,
      hours: { dayOfWeek: number; opensAt: string; closesAt: string }[],
      locale: Locale,
    ) {
      await loadForManagement(actor, clinicId);
      await db.$transaction([
        db.clinicHours.deleteMany({ where: { clinicId } }),
        db.clinicHours.createMany({ data: hours.map((h) => ({ id: newId(), clinicId, ...h })) }),
        db.clinic.update({ where: { id: clinicId }, data: { updatedAt: new Date() } }),
      ]);
      return get(actor, clinicId, locale);
    },

    async replaceSpecialHours(
      actor: Actor,
      clinicId: string,
      days: z.infer<typeof SpecialHoursBody>['days'],
      locale: Locale,
    ) {
      await loadForManagement(actor, clinicId);
      const today = israelLocalTime(new Date()).date;
      const maxDate = new Date(Date.now() + 366 * 86_400_000).toISOString().slice(0, 10);
      const outOfRange = days.filter((d) => d.date < today || d.date > maxDate);
      if (outOfRange.length) {
        throw badRequest(
          outOfRange.map((d) => ({ path: 'body.days', message: `${d.date} must be between today and one year ahead` })),
        );
      }
      const todayDate = new Date(`${today}T00:00:00Z`);
      await db.$transaction([
        db.clinicSpecialHours.deleteMany({ where: { clinicId, date: { gte: todayDate } } }),
        db.clinicSpecialHours.createMany({
          data: days.map((d) => ({
            id: newId(),
            clinicId,
            date: new Date(`${d.date}T00:00:00Z`),
            closed: d.closed,
            opensAt: d.opensAt ?? null,
            closesAt: d.closesAt ?? null,
            note: d.note ?? undefined,
          })),
        }),
        db.clinic.update({ where: { id: clinicId }, data: { updatedAt: new Date() } }),
      ]);
      return get(actor, clinicId, locale);
    },

    async replaceServices(
      actor: Actor,
      clinicId: string,
      services: { code: string; priceFromAgorot: number | null }[],
      locale: Locale,
    ) {
      await loadForManagement(actor, clinicId);
      await db.$transaction(async (tx) => {
        await replaceServices(tx, clinicId, services);
        await tx.clinic.update({ where: { id: clinicId }, data: { updatedAt: new Date() } });
      });
      return get(actor, clinicId, locale);
    },

    /** The team, readable by everyone who works at the clinic (tasks are assigned to colleagues); managed by its admins. */
    async listStaff(actor: Actor, clinicId: string) {
      const clinic = await db.clinic.findUnique({ where: { id: clinicId }, select: { id: true, deletedAt: true } });
      if (!clinic || clinic.deletedAt) throw notFound();
      if (actor.platformRole !== 'PLATFORM_ADMIN' && !(await rolesAt(actor, clinicId)).length) throw forbidden();
      const rows = await db.clinicStaff.findMany({
        where: { clinicId },
        include: { user: { include: { vetProfile: true } } },
        orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
      });
      return rows.map((r) => ({
        userId: r.userId,
        firstName: r.user.firstName,
        lastName: r.user.lastName,
        email: r.user.email,
        role: r.role,
        vetLicenseNumber: r.user.vetProfile?.licenseNumber ?? null,
        since: r.createdAt.toISOString(),
      }));
    },

    async addStaff(ctx: RequestCtx, clinicId: string, email: string, role: ClinicRole) {
      const { actor } = ctx;
      await loadForManagement(actor, clinicId);
      const user = await db.user.findUnique({ where: { email }, include: { vetProfile: true } });
      // Same answer for "no such user" and "not eligible", so this can't probe accounts.
      if (!user || user.status !== 'ACTIVE') throw notFound();
      if (role === 'VET' && user.vetProfile?.status !== 'VERIFIED') {
        throw new AppError(409, 'conflict', 'Only users with a verified vet licence can be added as vets');
      }
      const existing = await db.clinicStaff.findUnique({
        where: { clinicId_userId_role: { clinicId, userId: user.id, role } },
      });
      if (existing) throw conflict('conflict', 'Already a staff member with this role');
      await db.$transaction(async (tx) => {
        await tx.clinicStaff.create({ data: { clinicId, userId: user.id, role } });
        await writeAudit(tx, ctx, {
          actorRole: actor.platformRole === 'PLATFORM_ADMIN' ? 'PLATFORM_ADMIN' : 'CLINIC_STAFF',
          action: 'GRANT',
          outcome: 'ALLOWED',
          resourceType: 'CLINIC_STAFF',
          resourceId: user.id,
          clinicId,
          reason: role,
        });
      });
      return (await this.listStaff(actor, clinicId)).find((s) => s.userId === user.id && s.role === role)!;
    },

    async removeStaff(ctx: RequestCtx, clinicId: string, userId: string, role: ClinicRole) {
      const { actor } = ctx;
      await loadForManagement(actor, clinicId);
      if (role === 'CLINIC_ADMIN' && actor.platformRole !== 'PLATFORM_ADMIN') {
        const admins = await db.clinicStaff.count({ where: { clinicId, role: 'CLINIC_ADMIN' } });
        if (admins <= 1) throw new AppError(409, 'conflict', 'A clinic must keep at least one clinic admin');
      }
      await db.$transaction(async (tx) => {
        const { count } = await tx.clinicStaff.deleteMany({ where: { clinicId, userId, role } });
        if (count === 0) throw notFound();
        await writeAudit(tx, ctx, {
          actorRole: actor.platformRole === 'PLATFORM_ADMIN' ? 'PLATFORM_ADMIN' : 'CLINIC_STAFF',
          action: 'REVOKE',
          outcome: 'ALLOWED',
          resourceType: 'CLINIC_STAFF',
          resourceId: userId,
          clinicId,
          reason: role,
        });
      });
    },

    async myClinics(actor: Actor) {
      const rows = await db.clinicStaff.findMany({
        where: { userId: actor.id, clinic: { deletedAt: null } },
        include: { clinic: { select: { name: true, timeZone: true } } },
        orderBy: { createdAt: 'asc' },
      });
      const byClinic = new Map<
        string,
        { clinicId: string; name: LocalizedText; timeZone: string; roles: ClinicRole[] }
      >();
      for (const r of rows) {
        const entry = byClinic.get(r.clinicId) ?? {
          clinicId: r.clinicId,
          name: r.clinic.name as LocalizedText,
          timeZone: r.clinic.timeZone,
          roles: [],
        };
        entry.roles.push(r.role);
        byClinic.set(r.clinicId, entry);
      }
      return [...byClinic.values()];
    },
  };
}

export type ClinicsService = ReturnType<typeof createClinicsService>;

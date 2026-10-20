import type { Db } from '../../lib/db.js';
import { Prisma } from '../../lib/db.js';
import type { LatLng } from '../../lib/geo.js';
import type { LocalTime } from '../../lib/time.js';

// Raw SQL for everything Prisma can't express: the PostGIS column (it can't
// be read, written, or used in create()) and distance queries.

const point = ({ lat, lng }: LatLng) =>
  Prisma.sql`ST_SetSRID(ST_MakePoint(${lng}::float8, ${lat}::float8), 4326)::geography`;

const PUBLIC_VISIBLE = Prisma.sql`c."deletedAt" IS NULL AND c.status = 'ACTIVE'`;

const offersService = (code: string | undefined) =>
  code
    ? Prisma.sql`AND EXISTS (SELECT 1 FROM "ClinicService" cs JOIN "Service" s ON s.id = cs."serviceId"
                             WHERE cs."clinicId" = c.id AND s.code = ${code})`
    : Prisma.empty;

/**
 * SQL twin of hours.isOpenAt; both are tested against the same cases. Takes a
 * fixed local time (tests), or an instant that each clinic reads in its own
 * time zone.
 */
const openAt = (at: LocalTime | Date | undefined) => {
  if (!at) return Prisma.empty;
  let date, dow, time;
  if (at instanceof Date) {
    const local = Prisma.sql`(${at}::timestamptz AT TIME ZONE c."timeZone")`;
    date = Prisma.sql`(${local})::date`;
    dow = Prisma.sql`EXTRACT(DOW FROM ${local})::int`;
    time = Prisma.sql`to_char(${local}, 'HH24:MI')`;
  } else {
    date = Prisma.sql`${at.date}::date`;
    dow = Prisma.sql`${at.dayOfWeek}`;
    time = Prisma.sql`${at.time}`;
  }
  return Prisma.sql`AND (CASE
    WHEN EXISTS (SELECT 1 FROM "ClinicSpecialHours" sp WHERE sp."clinicId" = c.id AND sp.date = ${date})
    THEN EXISTS (SELECT 1 FROM "ClinicSpecialHours" sp WHERE sp."clinicId" = c.id AND sp.date = ${date}
                 AND NOT sp.closed AND sp."opensAt" <= ${time} AND ${time} < sp."closesAt")
    ELSE c."is24h" OR EXISTS (SELECT 1 FROM "ClinicHours" h WHERE h."clinicId" = c.id
                 AND h."dayOfWeek" = ${dow} AND h."opensAt" <= ${time} AND ${time} < h."closesAt")
  END)`;
};

export interface NearRow {
  id: string;
  distance: number;
}

export function createClinicsRepository(db: Db) {
  return {
    /** Inserts the clinic row (location included) inside the caller's transaction. */
    async insertClinic(
      tx: Prisma.TransactionClient,
      c: {
        id: string;
        name: unknown;
        address: unknown;
        citySlug: string;
        cityName: unknown;
        phoneE164: string;
        email: string | null;
        website: string | null;
        location: LatLng;
        is24h: boolean;
        countryCode: string;
        timeZone: string;
      },
    ) {
      await tx.$executeRaw`
        INSERT INTO "Clinic" (id, name, address, "citySlug", "cityName", "phoneE164", email, website, location, "is24h",
                              "countryCode", "timeZone", "updatedAt")
        VALUES (${c.id}::uuid, ${JSON.stringify(c.name)}::jsonb, ${JSON.stringify(c.address)}::jsonb, ${c.citySlug},
                ${JSON.stringify(c.cityName)}::jsonb, ${c.phoneE164}, ${c.email}, ${c.website}, ${point(c.location)},
                ${c.is24h}, ${c.countryCode}, ${c.timeZone}, now())`;
    },

    async updateLocation(tx: Prisma.TransactionClient, id: string, location: LatLng) {
      await tx.$executeRaw`UPDATE "Clinic" SET location = ${point(location)}, "updatedAt" = now() WHERE id = ${id}::uuid`;
    },

    async locations(ids: string[]): Promise<Map<string, LatLng>> {
      if (ids.length === 0) return new Map();
      const rows = await db.$queryRaw<{ id: string; lat: number; lng: number }[]>`
        SELECT id, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
        FROM "Clinic" WHERE id = ANY(${ids}::uuid[])`;
      return new Map(rows.map((r) => [r.id, { lat: r.lat, lng: r.lng }]));
    },

    /**
     * Clinics within `radiusMeters`, nearest first. Keyset pagination on
     * (distance, id). ST_DWithin uses the GiST index on location.
     */
    async near(q: {
      origin: LatLng;
      radiusMeters: number;
      service?: string | undefined;
      openAt?: LocalTime | Date | undefined;
      after?: { d: number; id: string } | undefined;
      limit: number;
    }): Promise<NearRow[]> {
      const origin = point(q.origin);
      return db.$queryRaw<NearRow[]>`
        SELECT id, distance FROM (
          SELECT c.id, ST_Distance(c.location, ${origin}) AS distance
          FROM "Clinic" c
          WHERE ${PUBLIC_VISIBLE}
            AND ST_DWithin(c.location, ${origin}, ${q.radiusMeters}::float8)
            ${offersService(q.service)}
            ${openAt(q.openAt)}
        ) ranked
        ${q.after ? Prisma.sql`WHERE (distance, id) > (${q.after.d}::float8, ${q.after.id}::uuid)` : Prisma.empty}
        ORDER BY distance, id
        LIMIT ${q.limit}`;
    },

    /**
     * Directory listing ordered by Hebrew name, using the ICU he-IL collation
     * explicitly so the order does not depend on the database default locale.
     * `q` matches name/address in any language.
     */
    async search(q: {
      city?: string | undefined;
      text?: string | undefined;
      service?: string | undefined;
      after?: { n: string; id: string } | undefined;
      limit: number;
    }): Promise<{ id: string; sortName: string }[]> {
      const like = q.text ? `%${q.text.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : undefined;
      return db.$queryRaw`
        SELECT c.id, c.name->>'he' AS "sortName"
        FROM "Clinic" c
        WHERE ${PUBLIC_VISIBLE}
          ${q.city ? Prisma.sql`AND c."citySlug" = ${q.city}` : Prisma.empty}
          ${
            like
              ? Prisma.sql`AND (c.name->>'he' ILIKE ${like} OR c.name->>'en' ILIKE ${like} OR c.name->>'ar' ILIKE ${like}
                         OR c.address->>'he' ILIKE ${like} OR c.address->>'en' ILIKE ${like} OR c.address->>'ar' ILIKE ${like})`
              : Prisma.empty
          }
          ${offersService(q.service)}
          ${q.after ? Prisma.sql`AND (c.name->>'he' COLLATE "he-IL-x-icu", c.id) > (${q.after.n}, ${q.after.id}::uuid)` : Prisma.empty}
        ORDER BY c.name->>'he' COLLATE "he-IL-x-icu", c.id
        LIMIT ${q.limit}`;
    },
  };
}

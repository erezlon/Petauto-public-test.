import type { Db, Prisma } from '../../lib/db.js';
import { Prisma as P } from '../../lib/db.js';
import type { LatLng } from '../../lib/geo.js';

/** ~300 m grid in degrees. Public views only ever see the snapped point. */
export const PUBLIC_GRID_DEG = 0.003;

const point = ({ lat, lng }: LatLng) =>
  P.sql`ST_SetSRID(ST_MakePoint(${lng}::float8, ${lat}::float8), 4326)::geography`;
const snapped = P.sql`ST_SnapToGrid(r."lastSeenLocation"::geometry, ${PUBLIC_GRID_DEG}::float8)`;

export function createRewardsRepository(db: Db) {
  return {
    async insertReport(
      tx: Prisma.TransactionClient,
      r: {
        id: string;
        petId: string;
        ownerId: string;
        lastSeenAt: Date;
        location: LatLng;
        description: string | null;
        expiresAt: Date;
      },
    ) {
      await tx.$executeRaw`
        INSERT INTO "LostPetReport" (id, "petId", "ownerId", "lastSeenAt", "lastSeenLocation", description, "expiresAt", "updatedAt")
        VALUES (${r.id}::uuid, ${r.petId}::uuid, ${r.ownerId}::uuid, ${r.lastSeenAt}, ${point(r.location)}, ${r.description}, ${r.expiresAt}, now())`;
    },

    /** Exact and public (snapped) coordinates for reports. */
    async locations(ids: string[]): Promise<Map<string, { exact: LatLng; approximate: LatLng }>> {
      if (ids.length === 0) return new Map();
      const rows = await db.$queryRaw<{ id: string; lat: number; lng: number; alat: number; alng: number }[]>`
        SELECT r.id,
               ST_Y(r."lastSeenLocation"::geometry) AS lat, ST_X(r."lastSeenLocation"::geometry) AS lng,
               ST_Y(${snapped}) AS alat, ST_X(${snapped}) AS alng
        FROM "LostPetReport" r WHERE r.id = ANY(${ids}::uuid[])`;
      return new Map(
        rows.map((r) => [r.id, { exact: { lat: r.lat, lng: r.lng }, approximate: { lat: r.alat, lng: r.alng } }]),
      );
    },

    /**
     * Open reports near a point. Filtering and distances use the snapped
     * point, so repeated searches can't triangulate the exact location; the
     * exact column only pre-filters through the GiST index (with a margin).
     */
    async nearOpen(origin: LatLng, radiusMeters: number, limit: number): Promise<{ id: string; distance: number }[]> {
      const o = point(origin);
      return db.$queryRaw`
        SELECT id, distance FROM (
          SELECT r.id, ST_Distance(${snapped}::geography, ${o}) AS distance
          FROM "LostPetReport" r
          WHERE r.status = 'OPEN' AND r."expiresAt" > now()
            AND ST_DWithin(r."lastSeenLocation", ${o}, ${radiusMeters + 500}::float8)
        ) x
        WHERE distance <= ${radiusMeters}::float8
        ORDER BY distance, id
        LIMIT ${limit}`;
    },
  };
}

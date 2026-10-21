import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { distanceKm } from '../../lib/distance.js';
import type { ApiRouter } from '../../openapi/route.js';

type Row = [
  name: string,
  country: string,
  admin1: string,
  lat: number,
  lng: number,
  pop: number,
  tz: string,
  terms: string,
];

const PlaceSchema = z
  .object({
    name: z.string(),
    countryCode: z.string().meta({ description: 'ISO 3166-1 alpha-2' }),
    region: z.string().meta({ description: 'GeoNames admin1 code' }),
    lat: z.number(),
    lng: z.number(),
    population: z.number().int(),
    timeZone: z.string(),
  })
  .meta({ id: 'Place' });

const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
const toPlace = (r: Row) => ({
  name: r[0],
  countryCode: r[1],
  region: r[2],
  lat: r[3],
  lng: r[4],
  population: r[5],
  timeZone: r[6],
});

/**
 * World cities of 15,000+ people (GeoNames, CC BY 4.0), searched in memory.
 * Names match in any script (alternate names), biggest cities first.
 */
export function registerPlaceRoutes(api: ApiRouter, deps: Deps) {
  let rows: Row[] | null = null;
  const load = () =>
    (rows ??= JSON.parse(gunzipSync(readFileSync(resolve(deps.config.CITIES_FILE))).toString('utf8')) as Row[]);

  api.route({
    method: 'get',
    path: '/v1/places/search',
    tags: ['places'],
    summary: 'Find a city anywhere in the world',
    description: 'Matches the start of the name or of any alternate name, in any script. Biggest cities first.',
    auth: 'public',
    query: z.object({
      q: z.string().trim().min(2).max(60),
      country: z
        .string()
        .regex(/^[A-Z]{2}$/)
        .optional(),
      limit: z.coerce.number().int().min(1).max(20).default(10),
    }),
    status: 200,
    response: z.object({ items: z.array(PlaceSchema), attribution: z.string() }),
    handler: async ({ query }) => {
      const q = fold(query.q);
      const exact: Row[] = [];
      const prefix: Row[] = [];
      for (const r of load()) {
        if (query.country && r[1] !== query.country) continue;
        const terms = r[7].split('|');
        if (terms.includes(q)) exact.push(r);
        else if (terms.some((t) => t.startsWith(q) || t.includes(` ${q}`) || t.includes(`-${q}`))) prefix.push(r);
        if (exact.length >= query.limit) break;
      }
      return {
        items: [...exact, ...prefix].slice(0, query.limit).map(toPlace),
        attribution: 'GeoNames (CC BY 4.0)',
      };
    },
  });

  api.route({
    method: 'get',
    path: '/v1/places/nearest',
    tags: ['places'],
    summary: 'The nearest city to a point',
    description: 'For naming "my location". Null when no city of 15,000+ people is within 100 km.',
    auth: 'public',
    query: z.object({
      lat: z.coerce.number().min(-90).max(90),
      lng: z.coerce.number().min(-180).max(180),
    }),
    status: 200,
    response: z.object({ place: PlaceSchema.nullable() }),
    handler: async ({ query }) => {
      const near: { r: Row; km: number }[] = [];
      for (const r of load()) {
        // Cheap box filter before the great-circle distance.
        if (Math.abs(r[3] - query.lat) > 1.5 || Math.abs(r[4] - query.lng) > 3) continue;
        const km = distanceKm(query, { lat: r[3], lng: r[4] });
        if (km <= 100) near.push({ r, km });
      }
      // Districts are listed as towns too (Paris 04...): within 10 km of the
      // nearest, the biggest place names the spot.
      const nearestKm = Math.min(...near.map((n) => n.km));
      const best = near.filter((n) => n.km <= nearestKm + 10).sort((a, b) => b.r[5] - a.r[5])[0]?.r ?? null;
      return { place: best ? toPlace(best) : null };
    },
  });
}

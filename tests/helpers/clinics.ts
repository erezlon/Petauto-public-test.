import request from 'supertest';
import { seedDirectory } from '../../prisma/seed/directory.js';
import type { Harness, TestUser } from './harness.js';

export const JAFFA_GATE = { lat: 31.7767, lng: 35.2275 };

/** Point `meters` north of an origin (good to ~0.5% at Israeli latitudes). */
export const north = (origin: { lat: number; lng: number }, meters: number) => ({
  lat: origin.lat + meters / 110_900,
  lng: origin.lng,
});

/** Great-circle distance (haversine, mean Earth radius) for cross-checking PostGIS. */
export function haversineMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_008.8;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const seedServices = async (h: Harness) => {
  await seedDirectoryServicesOnly(h);
};

async function seedDirectoryServicesOnly(h: Harness) {
  const { SERVICES } = await import('../../prisma/seed/directory-data.js');
  const { newId } = await import('../../src/lib/ids.js');
  await h.deps.db.service.createMany({ data: SERVICES.map((s) => ({ id: newId(), ...s })) });
}

export const seedAll = (h: Harness) => seedDirectory(h.deps.db);

let n = 0;
export async function createClinic(h: Harness, admin: TestUser, overrides: Record<string, unknown> = {}) {
  n += 1;
  const body = {
    name: { he: `מרפאה ${n}`, en: `Clinic ${n}` },
    address: { he: `רחוב הבדיקה ${n}, ירושלים`, en: `${n} Test St, Jerusalem` },
    citySlug: 'jerusalem',
    cityName: { he: 'ירושלים', en: 'Jerusalem', ar: 'القدس' },
    phone: '02-500-0001',
    location: JAFFA_GATE,
    ...overrides,
  };
  const res = await request(h.app).post('/v1/clinics').set(admin.auth).send(body);
  if (res.status !== 201) throw new Error(`create clinic failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { id: string } & Record<string, unknown>;
}

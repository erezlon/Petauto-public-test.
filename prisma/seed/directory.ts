import { createClinicsService } from '../../src/modules/clinics/service.js';
import { CreateClinicBody } from '../../src/modules/clinics/schemas.js';
import type { Db } from '../../src/lib/db.js';
import { newId } from '../../src/lib/ids.js';
import { CLINICS, SERVICES, cityName } from './directory-data.js';

/**
 * Seeds the service catalog and the demo clinics. Clinics go through the same
 * validation and service code as POST /v1/clinics. Idempotent: services are
 * upserted by code, clinics are skipped if one with the same Hebrew name exists.
 */
export async function seedDirectory(db: Db): Promise<{ services: number; clinicsCreated: number }> {
  for (const s of SERVICES) {
    await db.service.upsert({
      where: { code: s.code },
      update: { name: s.name, category: s.category },
      create: { id: newId(), ...s },
    });
  }
  const clinics = createClinicsService({ db });
  let clinicsCreated = 0;
  for (const c of CLINICS) {
    const exists = await db.clinic.findFirst({
      where: { name: { path: ['he'], equals: c.name.he } },
      select: { id: true },
    });
    if (exists) continue;
    const body = CreateClinicBody.parse({
      name: c.name,
      address: c.address,
      citySlug: c.citySlug,
      cityName: cityName(c.citySlug),
      phone: c.phone,
      location: c.location,
      is24h: c.is24h ?? false,
      hours: c.hours,
      services: c.services.map((code) => ({ code, priceFromAgorot: code === 'GENERAL_CHECKUP' ? 18_000 : null })),
    });
    await clinics.create(body);
    clinicsCreated++;
  }
  return { services: SERVICES.length, clinicsCreated };
}

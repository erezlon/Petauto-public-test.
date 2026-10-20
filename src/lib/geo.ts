import { z } from 'zod';

export const LatLngSchema = z
  .object({
    lat: z.coerce.number().min(-90).max(90),
    lng: z.coerce.number().min(-180).max(180),
  })
  .meta({ id: 'LatLng', description: 'WGS84 coordinates' });
export type LatLng = z.infer<typeof LatLngSchema>;

/**
 * Generous box around Israel, the West Bank and Gaza (Eilat to the Golan).
 * Used to catch swapped lat/lng and typos when clinics are created, not as a
 * statement about borders.
 */
const SERVICE_AREA = { minLat: 29.4, maxLat: 33.45, minLng: 34.2, maxLng: 35.95 };

export const isInServiceArea = ({ lat, lng }: LatLng): boolean =>
  lat >= SERVICE_AREA.minLat && lat <= SERVICE_AREA.maxLat && lng >= SERVICE_AREA.minLng && lng <= SERVICE_AREA.maxLng;

/** Message for an Israeli clinic placed outside Israel (usually swapped lat/lng). */
export const OUTSIDE_ISRAEL = 'An Israeli clinic must be in Israel (check that lat/lng are not swapped)';

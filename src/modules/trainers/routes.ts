import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { distanceKm } from '../../lib/distance.js';
import { pickText, type LocalizedText } from '../../lib/i18n/index.js';
import type { ApiRouter } from '../../openapi/route.js';
import { Money } from '../rewards/schemas.js';

const SpecialtySchema = z.enum(['PUPPY', 'OBEDIENCE', 'BEHAVIOR', 'AGILITY', 'REACTIVITY', 'CATS']);

const TrainerSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    citySlug: z.string(),
    location: z.object({ lat: z.number(), lng: z.number() }),
    distanceKm: z.number(),
    phone: z.string(),
    email: z.string().nullable(),
    specialties: z.array(z.string()),
    bio: z.string().nullable(),
    priceFrom: Money.nullable(),
    homeVisits: z.boolean(),
  })
  .meta({ id: 'Trainer' });

/** A directory of trainers, nearest first. Listed by the team; no bookings yet. */
export function registerTrainerRoutes(api: ApiRouter, { db }: Deps) {
  api.route({
    method: 'get',
    path: '/v1/trainers/near',
    tags: ['trainers'],
    summary: 'Trainers near a location',
    auth: 'public',
    query: z.object({
      lat: z.coerce.number().min(-90).max(90),
      lng: z.coerce.number().min(-180).max(180),
      radiusKm: z.coerce.number().min(1).max(300).default(30),
      specialty: SpecialtySchema.optional(),
    }),
    status: 200,
    response: z.object({ items: z.array(TrainerSchema) }),
    handler: async ({ query, req }) => {
      const rows = await db.trainer.findMany({
        where: query.specialty ? { specialties: { has: query.specialty } } : {},
      });
      const items = rows
        .map((t) => ({
          id: t.id,
          name: t.name,
          citySlug: t.citySlug,
          location: { lat: t.lat, lng: t.lng },
          distanceKm: Math.round(distanceKm(query, t) * 10) / 10,
          phone: t.phone,
          email: t.email,
          specialties: t.specialties,
          bio: t.bio ? pickText(t.bio as LocalizedText, req.ctx.locale).value : null,
          priceFrom: t.priceFromAgorot ? { amountAgorot: t.priceFromAgorot, currency: 'ILS' as const } : null,
          homeVisits: t.homeVisits,
        }))
        .filter((t) => t.distanceKm <= query.radiusKm)
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, 50);
      return { items };
    },
  });
}

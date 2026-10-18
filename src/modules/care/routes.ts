import { z } from 'zod';
import type { Deps } from '../../deps.js';
import { AppError, notFound } from '../../lib/errors.js';
import { newId } from '../../lib/ids.js';
import type { Actor } from '../../middleware/authenticate.js';
import type { ApiRouter } from '../../openapi/route.js';
import { Timestamp } from '../../openapi/schemas.js';
import { assertCustodian, custodySelect } from '../pets/custody.js';

const IsoDate = z.iso.date().meta({ description: 'YYYY-MM-DD' });
const day = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

const WeightSchema = z
  .object({ id: z.uuid(), kg: z.number(), measuredAt: IsoDate, createdAt: Timestamp })
  .meta({ id: 'PetWeight' });

const CareKindSchema = z.enum(['MEDICATION', 'FLEA_TICK', 'DEWORMING', 'GROOMING', 'NAILS', 'DENTAL', 'OTHER']);
const CareSchema = z
  .object({
    id: z.uuid(),
    kind: CareKindSchema,
    title: z.string(),
    notes: z.string().nullable(),
    everyDays: z.number().int().nullable().meta({ description: 'Null: one-off' }),
    nextDueAt: IsoDate,
    lastDoneAt: IsoDate.nullable(),
    overdue: z.boolean(),
  })
  .meta({ id: 'CareReminder' });

type CareRow = {
  id: string;
  kind: z.infer<typeof CareKindSchema>;
  title: string;
  notes: string | null;
  everyDays: number | null;
  nextDueAt: Date;
  lastDoneAt: Date | null;
};
const careDto = (c: CareRow) => ({
  id: c.id,
  kind: c.kind,
  title: c.title,
  notes: c.notes,
  everyDays: c.everyDays,
  nextDueAt: day(c.nextDueAt),
  lastDoneAt: c.lastDoneAt ? day(c.lastDoneAt) : null,
  overdue: day(c.nextDueAt) < day(new Date()),
});

/**
 * The owner's own care log: weights measured at home and recurring care
 * (flea and tick, deworming, medication, grooming). Not part of the medical
 * record, so not encrypted or audited; custodians only.
 */
export function registerCareRoutes(api: ApiRouter, { db }: Deps) {
  const tags = ['care'];
  const params = z.object({ petId: z.uuid() });

  async function pet(actor: Actor, petId: string) {
    const p = await db.pet.findUnique({ where: { id: petId }, select: custodySelect });
    if (!p || p.deletedAt) throw notFound();
    await assertCustodian(db, actor, p);
  }

  api.route({
    method: 'get',
    path: '/v1/pets/:petId/weights',
    tags,
    summary: 'Weights recorded at home, oldest first',
    auth: 'user',
    params,
    status: 200,
    response: z.object({ items: z.array(WeightSchema) }),
    errors: [404],
    handler: async ({ actor, params }) => {
      await pet(actor, params.petId);
      const rows = await db.petWeight.findMany({
        where: { petId: params.petId },
        orderBy: [{ measuredAt: 'asc' }, { id: 'asc' }],
        take: 500,
      });
      return {
        items: rows.map((w) => ({
          id: w.id,
          kg: w.grams / 1000,
          measuredAt: day(w.measuredAt),
          createdAt: w.createdAt.toISOString(),
        })),
      };
    },
  });

  api.route({
    method: 'post',
    path: '/v1/pets/:petId/weights',
    tags,
    summary: 'Record a weight',
    auth: 'user',
    params,
    body: z
      .object({ kg: z.number().positive().max(200), measuredAt: IsoDate.optional() })
      .meta({ id: 'AddWeightRequest' }),
    status: 201,
    response: WeightSchema,
    errors: [400, 404],
    handler: async ({ actor, params, body }) => {
      await pet(actor, params.petId);
      const measuredAt = body.measuredAt ? new Date(body.measuredAt) : new Date(day(new Date()));
      if (measuredAt > new Date()) throw new AppError(400, 'validation_failed', 'The date is in the future');
      const w = await db.petWeight.create({
        data: { id: newId(), petId: params.petId, grams: Math.round(body.kg * 1000), measuredAt },
      });
      return { id: w.id, kg: w.grams / 1000, measuredAt: day(w.measuredAt), createdAt: w.createdAt.toISOString() };
    },
  });

  api.route({
    method: 'delete',
    path: '/v1/pets/:petId/weights/:weightId',
    tags,
    summary: 'Delete a weight entry',
    auth: 'user',
    params: z.object({ petId: z.uuid(), weightId: z.uuid() }),
    status: 204,
    errors: [404],
    handler: async ({ actor, params }) => {
      await pet(actor, params.petId);
      const res = await db.petWeight.deleteMany({ where: { id: params.weightId, petId: params.petId } });
      if (!res.count) throw notFound();
    },
  });

  api.route({
    method: 'get',
    path: '/v1/pets/:petId/care',
    tags,
    summary: 'Care reminders, soonest first',
    auth: 'user',
    params,
    status: 200,
    response: z.object({ items: z.array(CareSchema) }),
    errors: [404],
    handler: async ({ actor, params }) => {
      await pet(actor, params.petId);
      const rows = await db.careReminder.findMany({
        where: { petId: params.petId, active: true },
        orderBy: [{ nextDueAt: 'asc' }, { id: 'asc' }],
      });
      return { items: rows.map(careDto) };
    },
  });

  api.route({
    method: 'post',
    path: '/v1/pets/:petId/care',
    tags,
    summary: 'Add a care reminder',
    auth: 'user',
    params,
    body: z
      .object({
        kind: CareKindSchema,
        title: z.string().trim().min(1).max(80),
        notes: z.string().trim().max(300).optional(),
        everyDays: z.number().int().min(1).max(730).optional(),
        nextDueAt: IsoDate,
      })
      .meta({ id: 'AddCareReminderRequest' }),
    status: 201,
    response: CareSchema,
    errors: [404],
    handler: async ({ actor, params, body }) => {
      await pet(actor, params.petId);
      if ((await db.careReminder.count({ where: { petId: params.petId, active: true } })) >= 30)
        throw new AppError(409, 'conflict', 'Up to 30 reminders per pet');
      const c = await db.careReminder.create({
        data: {
          id: newId(),
          petId: params.petId,
          kind: body.kind,
          title: body.title,
          notes: body.notes ?? null,
          everyDays: body.everyDays ?? null,
          nextDueAt: new Date(body.nextDueAt),
        },
      });
      return careDto(c);
    },
  });

  api.route({
    method: 'post',
    path: '/v1/pets/:petId/care/:careId/done',
    tags,
    summary: 'Mark done today',
    description: 'A recurring reminder moves to today plus `everyDays`; a one-off one is closed.',
    auth: 'user',
    params: z.object({ petId: z.uuid(), careId: z.uuid() }),
    status: 200,
    response: CareSchema.nullable(),
    errors: [404],
    handler: async ({ actor, params }) => {
      await pet(actor, params.petId);
      const c = await db.careReminder.findFirst({ where: { id: params.careId, petId: params.petId, active: true } });
      if (!c) throw notFound();
      const today = new Date(day(new Date()));
      const updated = await db.careReminder.update({
        where: { id: c.id },
        data: c.everyDays
          ? { lastDoneAt: today, nextDueAt: addDays(today, c.everyDays) }
          : { lastDoneAt: today, active: false },
      });
      return updated.active ? careDto(updated) : null;
    },
  });

  api.route({
    method: 'delete',
    path: '/v1/pets/:petId/care/:careId',
    tags,
    summary: 'Delete a care reminder',
    auth: 'user',
    params: z.object({ petId: z.uuid(), careId: z.uuid() }),
    status: 204,
    errors: [404],
    handler: async ({ actor, params }) => {
      await pet(actor, params.petId);
      const res = await db.careReminder.deleteMany({ where: { id: params.careId, petId: params.petId } });
      if (!res.count) throw notFound();
    },
  });
}

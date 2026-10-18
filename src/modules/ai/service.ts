import type { Deps } from '../../deps.js';
import { AiDeclinedError, InsightsSchema, type ChatTurn, type PetContext } from '../../lib/ai/provider.js';
import { AppError, notFound } from '../../lib/errors.js';
import { newId } from '../../lib/ids.js';
import type { RequestCtx } from '../../lib/request-ctx.js';
import { writeAudit } from '../audit/writer.js';
import { assertCustodian } from '../pets/custody.js';
import { createVisitsService } from '../records/visits.service.js';

/** Messages of history sent with each chat turn (the newest ones). */
const HISTORY_TURNS = 20;

export interface Lifestyle {
  activity?: 'LOW' | 'MODERATE' | 'HIGH' | undefined;
  home?: 'APARTMENT' | 'HOUSE' | 'HOUSE_WITH_YARD' | 'FARM' | undefined;
  diet?: 'DRY' | 'WET' | 'MIXED' | 'RAW' | 'HOMEMADE' | undefined;
  walksPerDay?: number | undefined;
  hoursAlonePerDay?: number | undefined;
  livesWith?: ('CHILDREN' | 'DOGS' | 'CATS' | 'OTHER_PETS')[] | undefined;
  notes?: string | undefined;
}

/**
 * The opt-in AI assistant: a structured "things you should know" overview and
 * a chat, both grounded in the pet's profile, lifestyle and medical record.
 * Owner only. Needs the AI_ASSISTANT consent and a configured provider; every
 * use writes an audit entry, and message text is encrypted with the pet's key.
 */
export function createAiService(deps: Deps) {
  const { db, cipher, config } = deps;
  const visits = createVisitsService(deps);
  const slot = (petId: string, id: string) => ({ petId, field: 'AiMessage.content', recordId: id });

  async function loadPet(ctx: RequestCtx, petId: string) {
    const pet = await db.pet.findUnique({ where: { id: petId } });
    if (!pet || pet.deletedAt) throw notFound();
    await assertCustodian(db, ctx.actor, pet);
    return pet;
  }

  async function consented(userId: string) {
    const latest = await db.consent.findFirst({
      where: { userId, type: 'AI_ASSISTANT' },
      orderBy: { createdAt: 'desc' },
      select: { granted: true },
    });
    return latest?.granted === true;
  }

  async function requireReady(ctx: RequestCtx) {
    if (!deps.ai) throw new AppError(503, 'ai_unavailable');
    if (!(await consented(ctx.actor.id))) throw new AppError(403, 'ai_consent_required');
    const since = new Date(Date.now() - 86_400_000);
    const used = await db.aiMessage.count({
      where: { role: 'USER', createdAt: { gte: since }, conversation: { userId: ctx.actor.id } },
    });
    if (used >= config.AI_DAILY_MESSAGES_PER_USER) throw new AppError(429, 'too_many_requests');
    return deps.ai;
  }

  /** Profile, lifestyle and record, read through the normal (audited) owner paths. */
  async function context(ctx: RequestCtx, petId: string): Promise<PetContext> {
    const pet = await loadPet(ctx, petId);
    const [visitPage, vaccinations] = await Promise.all([
      visits.list(ctx, petId, { limit: 50 }),
      visits.vaccinations(ctx, petId, undefined),
    ]);
    await writeAudit(db, ctx, {
      actorRole: 'OWNER',
      action: 'EXPORT',
      outcome: 'ALLOWED',
      resourceType: 'PET_RECORDS',
      resourceId: petId,
      petId,
      reason: `Sent to the AI assistant (${deps.ai?.model ?? 'none'})`,
    });
    return {
      locale: ctx.locale,
      today: new Date().toISOString().slice(0, 10),
      pet: {
        name: pet.name,
        species: pet.species,
        breed: pet.breed,
        sex: pet.sex,
        neutered: pet.neutered,
        dateOfBirth: pet.dateOfBirth?.toISOString().slice(0, 10) ?? null,
        dobIsEstimate: pet.dobIsEstimate,
      },
      lifestyle: (pet.lifestyle as Record<string, unknown> | null) ?? null,
      visits: visitPage.items.map((v) => ({
        date: v.visitedAt.slice(0, 10),
        status: v.status,
        reason: v.reason,
        diagnosis: v.diagnosis,
        treatment: v.treatment,
        notes: v.notes,
        weightKg: v.weightGrams ? v.weightGrams / 1000 : null,
      })),
      vaccinations: vaccinations.map((v) => ({
        name: v.productName ? `${v.vaccineCode} (${v.productName})` : v.vaccineCode,
        date: v.administeredAt.slice(0, 10),
        nextDue: v.nextDueAt?.slice(0, 10) ?? null,
      })),
    };
  }

  async function conversationFor(ctx: RequestCtx, petId: string) {
    return db.aiConversation.upsert({
      where: { petId_userId: { petId, userId: ctx.actor.id } },
      create: { id: newId(), petId, userId: ctx.actor.id },
      update: {},
    });
  }

  async function store(petId: string, conversationId: string, role: 'USER' | 'ASSISTANT', kind: string, text: string) {
    const id = newId();
    const row = await db.aiMessage.create({
      data: { id, conversationId, role, kind, contentEnc: await cipher.encrypt(slot(petId, id), text) },
    });
    return toDto(row, text);
  }

  function toDto(m: { id: string; role: 'USER' | 'ASSISTANT'; kind: string; createdAt: Date }, text: string) {
    const insights = m.kind === 'insights' ? InsightsSchema.safeParse(JSON.parse(text)) : null;
    return {
      id: m.id,
      role: m.role,
      kind: m.kind as 'chat' | 'insights',
      text: m.kind === 'insights' ? '' : text,
      insights: insights?.success ? insights.data : null,
      createdAt: m.createdAt.toISOString(),
    };
  }

  const declined = (err: unknown): never => {
    if (err instanceof AiDeclinedError) throw new AppError(422, 'ai_declined');
    deps.logger.error({ err }, 'AI assistant call failed');
    throw new AppError(502, 'upstream_unavailable');
  };

  return {
    async state(ctx: RequestCtx, petId: string) {
      await loadPet(ctx, petId);
      const conv = await db.aiConversation.findUnique({
        where: { petId_userId: { petId, userId: ctx.actor.id } },
        include: { messages: { orderBy: { id: 'asc' } } },
      });
      const messages = await Promise.all(
        (conv?.messages ?? []).map(async (m) => toDto(m, await cipher.decrypt(slot(petId, m.id), m.contentEnc))),
      );
      return { available: !!deps.ai, consented: await consented(ctx.actor.id), messages };
    },

    async lifestyle(ctx: RequestCtx, petId: string) {
      const pet = await loadPet(ctx, petId);
      return (pet.lifestyle as Lifestyle | null) ?? {};
    },

    async setLifestyle(ctx: RequestCtx, petId: string, lifestyle: Lifestyle) {
      await loadPet(ctx, petId);
      await db.pet.update({ where: { id: petId }, data: { lifestyle: JSON.parse(JSON.stringify(lifestyle)) } });
      return lifestyle;
    },

    async insights(ctx: RequestCtx, petId: string) {
      const ai = await requireReady(ctx);
      const pc = await context(ctx, petId);
      const conv = await conversationFor(ctx, petId);
      const result = await ai.insights(pc).catch(declined);
      return store(petId, conv.id, 'ASSISTANT', 'insights', JSON.stringify(result));
    },

    async ask(ctx: RequestCtx, petId: string, text: string) {
      const ai = await requireReady(ctx);
      const pc = await context(ctx, petId);
      const conv = await conversationFor(ctx, petId);
      const recent = await db.aiMessage.findMany({
        where: { conversationId: conv.id, kind: 'chat' },
        orderBy: { id: 'desc' },
        take: HISTORY_TURNS,
      });
      const history: ChatTurn[] = await Promise.all(
        recent.reverse().map(async (m) => ({
          role: m.role === 'USER' ? ('user' as const) : ('assistant' as const),
          content: await cipher.decrypt(slot(petId, m.id), m.contentEnc),
        })),
      );
      // The API needs alternating turns starting with the user; drop a leading assistant turn.
      while (history[0]?.role === 'assistant') history.shift();
      const question = await store(petId, conv.id, 'USER', 'chat', text);
      const answer = await ai.reply(pc, [...history, { role: 'user', content: text }]).catch(declined);
      return { question, answer: await store(petId, conv.id, 'ASSISTANT', 'chat', answer) };
    },

    async clear(ctx: RequestCtx, petId: string) {
      await loadPet(ctx, petId);
      await db.aiConversation.deleteMany({ where: { petId, userId: ctx.actor.id } });
    },
  };
}

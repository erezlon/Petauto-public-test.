import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AiDeclinedError, type AiAssistant, type ChatTurn, type PetContext } from '../../src/lib/ai/provider.js';
import { registerUser, useHarness } from '../helpers/harness.js';
import { createVisit, giveConsent, grant, recordsWorld } from '../helpers/records.js';

const h = useHarness();

/** Records what it was sent and answers predictably. */
function fakeAssistant() {
  const seen: { ctx: PetContext; history?: ChatTurn[] }[] = [];
  const ai: AiAssistant & { seen: typeof seen; decline: boolean } = {
    model: 'fake-model',
    seen,
    decline: false,
    async insights(ctx) {
      seen.push({ ctx });
      return {
        summary: `${ctx.pet.name} is a ${ctx.pet.species}.`,
        breedNotes: ['Large breeds are prone to joint problems.'],
        healthWatch: [{ title: 'Knee', detail: 'Follow up on the cruciate ligament.', urgency: 'soon' as const }],
        lifestyleTips: ['Two walks a day.'],
        nextSteps: [{ title: 'Rabies booster', when: 'next month' }],
      };
    },
    async reply(ctx, history) {
      seen.push({ ctx, history });
      if (this.decline) throw new AiDeclinedError();
      return `Answer #${history.length}`;
    },
    async triage(input) {
      if (this.decline) throw new AiDeclinedError();
      return {
        summary: `${input.context.pet.name}: ${input.description.slice(0, 40)}`,
        urgency: 'soon' as const,
        urgencyReason: 'Stable.',
        differentials: [
          { name: 'A', likelihood: 'high' as const, why: 'fits' },
          { name: 'B', likelihood: 'medium' as const, why: 'possible' },
          { name: 'C', likelihood: 'low' as const, why: 'unlikely' },
        ],
        redFlags: [],
        suggestedWorkup: ['Examination'],
        questionsToAsk: ['Since when?'],
        imageFindings: input.images.length ? input.images.map((_, i) => `photo ${i + 1}`) : ['no photo'],
        notes: '',
      };
    },
  };
  return ai;
}

const consentAi = (auth: Record<string, string>, granted = true) =>
  request(h.app).post('/v1/me/consents').set(auth).send({ type: 'AI_ASSISTANT', granted }).expect(201);

describe('AI assistant', () => {
  let ai: ReturnType<typeof fakeAssistant>;
  beforeEach(() => {
    ai = fakeAssistant();
    h.deps.ai = ai;
  });

  it('needs consent, then grounds insights and chat in the record, encrypted and audited', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    await createVisit(h, w.vetA, w.petId, w.clinicA);
    const base = `/v1/pets/${w.petId}/assistant`;

    const before = await request(h.app).get(base).set(w.owner.auth).expect(200);
    expect(before.body).toEqual({ available: true, consented: false, messages: [] });
    const denied = await request(h.app).post(`${base}/insights`).set(w.owner.auth).expect(403);
    expect(denied.body.code).toBe('ai_consent_required');
    expect(ai.seen).toHaveLength(0);

    await consentAi(w.owner.auth);
    await request(h.app)
      .put(`/v1/pets/${w.petId}/lifestyle`)
      .set(w.owner.auth)
      .send({ activity: 'HIGH', home: 'APARTMENT', walksPerDay: 2, livesWith: ['CHILDREN'] })
      .expect(200);

    const ins = await request(h.app).post(`${base}/insights`).set(w.owner.auth).expect(201);
    expect(ins.body).toMatchObject({
      role: 'ASSISTANT',
      kind: 'insights',
      insights: { healthWatch: [{ urgency: 'soon' }] },
    });
    expect(ai.seen[0]!.ctx).toMatchObject({
      pet: { name: 'רקס', species: 'DOG' },
      lifestyle: { activity: 'HIGH', walksPerDay: 2 },
      visits: [{ status: 'FINAL', weightKg: 32.5, diagnosis: 'Suspected cranial cruciate ligament rupture' }],
    });

    const a1 = await request(h.app)
      .post(`${base}/messages`)
      .set(w.owner.auth)
      .send({ text: 'Can he run?' })
      .expect(201);
    expect(a1.body.answer.text).toBe('Answer #1');
    const a2 = await request(h.app).post(`${base}/messages`).set(w.owner.auth).send({ text: 'And swim?' }).expect(201);
    expect(a2.body.answer.text).toBe('Answer #3'); // two earlier chat turns plus the new question
    expect(ai.seen.at(-1)!.history!.map((t) => t.role)).toEqual(['user', 'assistant', 'user']);

    // Stored encrypted, returned in order.
    const raw = await h.deps.db.aiMessage.findMany();
    expect(raw).toHaveLength(5);
    expect(raw.some((m) => Buffer.from(m.contentEnc).toString('utf8').includes('Can he run?'))).toBe(false);
    const after = await request(h.app).get(base).set(w.owner.auth).expect(200);
    expect(after.body.messages.map((m: { kind: string; text: string }) => m.text || m.kind)).toEqual([
      'insights',
      'Can he run?',
      'Answer #1',
      'And swim?',
      'Answer #3',
    ]);

    const audits = await h.deps.db.auditLog.count({ where: { petId: w.petId, action: 'EXPORT' } });
    expect(audits).toBe(3);

    // Only custodians; to anyone else (even a vet with a grant) the pet doesn't exist here.
    await request(h.app).get(base).set(w.vetA.auth).expect(404);

    await request(h.app).delete(base).set(w.owner.auth).expect(204);
    expect(await h.deps.db.aiMessage.count()).toBe(0);
  });

  it('reports a declined answer and a missing provider', async () => {
    const owner = await registerUser(h);
    const pet = await request(h.app)
      .post('/v1/pets')
      .set(owner.auth)
      .send({ name: 'Mitzi', species: 'CAT' })
      .expect(201);
    await consentAi(owner.auth);
    const base = `/v1/pets/${pet.body.id}/assistant`;

    ai.decline = true;
    const res = await request(h.app).post(`${base}/messages`).set(owner.auth).send({ text: 'hello' }).expect(422);
    expect(res.body.code).toBe('ai_declined');

    h.deps.ai = undefined;
    expect((await request(h.app).get(base).set(owner.auth).expect(200)).body.available).toBe(false);
    const off = await request(h.app).post(`${base}/insights`).set(owner.auth).expect(503);
    expect(off.body.code).toBe('ai_unavailable');

    // Withdrawn consent blocks again.
    h.deps.ai = ai;
    await consentAi(owner.auth, false);
    await request(h.app).post(`${base}/insights`).set(owner.auth).expect(403);
  });
});

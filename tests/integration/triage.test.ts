import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { AiDeclinedError, type AiAssistant, type TriageInput, type TriageResult } from '../../src/lib/ai/provider.js';
import { useHarness } from '../helpers/harness.js';
import { createVisit, giveConsent, grant, recordsWorld } from '../helpers/records.js';

const h = useHarness({ AI_TRIAGE_DAILY_PER_VET: '2' });

const RESULT: TriageResult = {
  summary: 'Acute right hind limb lameness in a large-breed dog.',
  urgency: 'soon',
  urgencyReason: 'Painful but stable, no systemic signs.',
  differentials: [
    { name: 'Cranial cruciate ligament rupture', likelihood: 'high', why: 'Breed, age, prior suspicion' },
    { name: 'Patellar luxation', likelihood: 'medium', why: 'Intermittent gait' },
    { name: 'Osteosarcoma', likelihood: 'low', why: 'Large breed; no swelling described' },
  ],
  redFlags: ['Non-weight-bearing with swelling'],
  suggestedWorkup: ['Orthopaedic exam', 'Stifle radiographs'],
  questionsToAsk: ['Any trauma?'],
  imageFindings: [],
  notes: '',
};

/** Deterministic triage; records what it was sent. */
function fakeAssistant() {
  const seen: TriageInput[] = [];
  const ai: AiAssistant & { seen: TriageInput[]; decline: boolean } = {
    model: 'fake-model',
    seen,
    decline: false,
    async insights() {
      throw new Error('not used');
    },
    async reply() {
      throw new Error('not used');
    },
    async triage(input) {
      seen.push(input);
      if (this.decline) throw new AiDeclinedError();
      return {
        ...RESULT,
        imageFindings: input.images.length ? input.images.map((_, i) => `photo ${i + 1}: swelling`) : ['no photo'],
      };
    },
  };
  return ai;
}

const b64 = (bytes: number[]) => Buffer.from(bytes).toString('base64');
const JPEG = b64([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00]);
const PNG = b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
const WEBP = b64([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);

const DESCRIPTION = 'Limping on the right hind leg since yesterday, cries when the stifle is flexed. No trauma known.';

const triageBody = (clinicId: string, over: Record<string, unknown> = {}) => ({
  clinicId,
  description: DESCRIPTION,
  images: [
    { contentType: 'image/jpeg', dataBase64: JPEG },
    { contentType: 'image/png', dataBase64: PNG },
  ],
  ...over,
});

async function worldWithGrant() {
  const w = await recordsWorld(h);
  await giveConsent(h, w.owner);
  await grant(h, w, w.clinicA);
  await createVisit(h, w.vetA, w.petId, w.clinicA);
  return w;
}

describe('vet triage assistant', () => {
  let ai: ReturnType<typeof fakeAssistant>;
  beforeEach(() => {
    ai = fakeAssistant();
    h.deps.ai = ai;
  });

  it('answers a vet with write access, keeps the note on the file for vet and owner, audited and encrypted', async () => {
    const w = await worldWithGrant();
    const base = `/v1/pets/${w.petId}/triage`;

    const res = await request(h.app)
      .post(base)
      .set(w.vetA.auth)
      .set('Accept-Language', 'he')
      .send(triageBody(w.clinicA))
      .expect(201);
    expect(res.body).toMatchObject({
      petId: w.petId,
      clinicId: w.clinicA,
      vet: { id: w.vetA.id, firstName: 'דנה', lastName: 'Cohen' },
      description: DESCRIPTION,
      urgency: 'soon',
      model: 'fake-model',
      result: { summary: RESULT.summary, urgencyReason: RESULT.urgencyReason, redFlags: RESULT.redFlags },
    });
    expect(res.body.result.imageFindings).toEqual(['photo 1: swelling', 'photo 2: swelling']);
    expect(res.body.images).toHaveLength(2);
    expect(res.body.images[0].url).toContain(encodeURIComponent(`triage/${w.petId}/${res.body.id}/1.jpg`));
    expect(res.body.images[1].url).toContain(encodeURIComponent(`triage/${w.petId}/${res.body.id}/2.png`));
    expect(res.body.disclaimer).toContain('אינה אבחנה');
    expect(typeof res.body.createdAt).toBe('string');

    // The provider got the locale, the record (as this clinic may see it) and the photos.
    expect(ai.seen).toHaveLength(1);
    expect(ai.seen[0]).toMatchObject({
      locale: 'he',
      description: DESCRIPTION,
      context: {
        pet: { name: 'רקס', species: 'DOG' },
        visits: [{ diagnosis: 'Suspected cranial cruciate ligament rupture', weightKg: 32.5 }],
      },
      images: [
        { mediaType: 'image/jpeg', dataBase64: JPEG },
        { mediaType: 'image/png', dataBase64: PNG },
      ],
    });

    // Stored encrypted; photos in object storage under the pet.
    const raw = await h.deps.db.triageNote.findUniqueOrThrow({ where: { id: res.body.id } });
    const dump = Buffer.concat([Buffer.from(raw.descriptionEnc), Buffer.from(raw.resultEnc)]).toString('latin1');
    for (const secret of ['Limping', 'cruciate', 'stifle']) expect(dump).not.toContain(secret);
    expect(raw.imageKeys).toEqual([`triage/${w.petId}/${res.body.id}/1.jpg`, `triage/${w.petId}/${res.body.id}/2.png`]);
    expect(h.deps.storage.objects.get(raw.imageKeys[1]!)?.contentType).toBe('image/png');

    // Audited as an export by the vet.
    const audit = await h.deps.db.auditLog.findFirst({ where: { petId: w.petId, action: 'EXPORT' } });
    expect(audit).toMatchObject({
      actorId: w.vetA.id,
      actorRole: 'VET',
      outcome: 'ALLOWED',
      resourceId: res.body.id,
      clinicId: w.clinicA,
      reason: 'Sent to the triage assistant (fake-model)',
    });

    // Listed for the vet (acting for the clinic) and for the owner; the owner was told.
    const forVet = await request(h.app).get(base).query({ clinicId: w.clinicA }).set(w.vetA.auth).expect(200);
    expect(forVet.body.items.map((n: { id: string }) => n.id)).toEqual([res.body.id]);
    const forOwner = await request(h.app).get(base).set(w.owner.auth).set('Accept-Language', 'en').expect(200);
    expect(forOwner.body.items[0]).toMatchObject({ id: res.body.id, description: DESCRIPTION });
    expect(forOwner.body.items[0].disclaimer).toContain('not a diagnosis');
    const one = await request(h.app).get(`${base}/${res.body.id}`).set(w.owner.auth).expect(200);
    expect(one.body.id).toBe(res.body.id);
    await request(h.app).get(`${base}/${res.body.id}`).query({ clinicId: w.clinicA }).set(w.vetA.auth).expect(200);

    const inbox = await request(h.app).get('/v1/me/notifications').set(w.owner.auth).expect(200);
    const note = inbox.body.items.find((n: { type: string }) => n.type === 'TRIAGE_RECORDED');
    expect(note.data).toMatchObject({ petId: w.petId, clinicName: { en: expect.stringContaining('Clinic') } });

    // Another clinic's vet: nothing to see here.
    await request(h.app).get(base).query({ clinicId: w.clinicB }).set(w.vetB.auth).expect(404);
    await request(h.app).get(`${base}/${res.body.id}`).query({ clinicId: w.clinicB }).set(w.vetB.auth).expect(404);
  });

  it('refuses vets without a write grant, and owners', async () => {
    const w = await worldWithGrant();
    const base = `/v1/pets/${w.petId}/triage`;

    // No grant at all: the pet does not exist for this clinic.
    await request(h.app).post(base).set(w.vetB.auth).send(triageBody(w.clinicB)).expect(404);
    // Read-only grant.
    await grant(h, w, w.clinicB, false);
    const ro = await request(h.app).post(base).set(w.vetB.auth).send(triageBody(w.clinicB)).expect(403);
    expect(ro.body.code).toBe('forbidden');
    // Owners never ask on behalf of a clinic.
    await request(h.app).post(base).set(w.owner.auth).send(triageBody(w.clinicA)).expect(404);
    await request(h.app).post(base).set(w.owner.auth).send({ description: DESCRIPTION, images: [] }).expect(400);
    expect(ai.seen).toHaveLength(0);
    expect(await h.deps.db.triageNote.count()).toBe(0);
  });

  it('validates photos: real image bytes of the declared type, at most four', async () => {
    const w = await worldWithGrant();
    const base = `/v1/pets/${w.petId}/triage`;

    const mismatch = await request(h.app)
      .post(base)
      .set(w.vetA.auth)
      .send(triageBody(w.clinicA, { images: [{ contentType: 'image/jpeg', dataBase64: PNG }] }))
      .expect(400);
    expect(mismatch.body.errors[0].path).toBe('body.images.0.dataBase64');

    const junk = await request(h.app)
      .post(base)
      .set(w.vetA.auth)
      .send(triageBody(w.clinicA, { images: [{ contentType: 'image/webp', dataBase64: b64([1, 2, 3, 4, 5]) }] }))
      .expect(400);
    expect(junk.body.code).toBe('validation_failed');

    await request(h.app)
      .post(base)
      .set(w.vetA.auth)
      .send(triageBody(w.clinicA, { images: [{ contentType: 'image/gif', dataBase64: JPEG }] }))
      .expect(400);

    const five = Array.from({ length: 5 }, () => ({ contentType: 'image/webp', dataBase64: WEBP }));
    await request(h.app)
      .post(base)
      .set(w.vetA.auth)
      .send(triageBody(w.clinicA, { images: five }))
      .expect(400);

    const tooBig = { contentType: 'image/jpeg', dataBase64: JPEG + 'A'.repeat(2_200_000) };
    await request(h.app)
      .post(base)
      .set(w.vetA.auth)
      .send(triageBody(w.clinicA, { images: [tooBig] }))
      .expect(400);

    await request(h.app)
      .post(base)
      .set(w.vetA.auth)
      .send(triageBody(w.clinicA, { description: 'short' }))
      .expect(400);
    expect(ai.seen).toHaveLength(0);

    // No photo at all is fine.
    const none = await request(h.app)
      .post(base)
      .set(w.vetA.auth)
      .send(triageBody(w.clinicA, { images: [] }))
      .expect(201);
    expect(none.body.images).toEqual([]);
    expect(none.body.result.imageFindings).toEqual(['no photo']);
  });

  it('caps each vet per day, and reports a declined answer or a missing provider', async () => {
    const w = await worldWithGrant();
    const base = `/v1/pets/${w.petId}/triage`;
    const body = triageBody(w.clinicA, { images: [] });

    await request(h.app).post(base).set(w.vetA.auth).send(body).expect(201);
    await request(h.app).post(base).set(w.vetA.auth).send(body).expect(201);
    const capped = await request(h.app).post(base).set(w.vetA.auth).send(body).expect(429);
    expect(capped.body.code).toBe('too_many_requests');
    expect(ai.seen).toHaveLength(2);

    // Room again once the day's notes are gone; a refusal stores nothing.
    await h.deps.db.triageNote.deleteMany();
    ai.decline = true;
    const declined = await request(h.app).post(base).set(w.vetA.auth).send(body).expect(422);
    expect(declined.body.code).toBe('ai_declined');
    expect(await h.deps.db.triageNote.count()).toBe(0);

    h.deps.ai = undefined;
    const off = await request(h.app).post(base).set(w.vetA.auth).send(body).expect(503);
    expect(off.body.code).toBe('ai_unavailable');
  });
});

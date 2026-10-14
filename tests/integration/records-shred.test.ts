import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { eraseNow } from '../helpers/erasure.js';
import { useHarness } from '../helpers/harness.js';
import { createVisit, giveConsent, grant, recordsWorld } from '../helpers/records.js';

const h = useHarness({ ERASURE_RECORDS_MODE: 'shred' });

describe('erasure in shred mode', () => {
  it('destroys the pet’s data key and files; retained rows become unreadable, not errors', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    const visit = await createVisit(h, w.vetA, w.petId, w.clinicA);
    const up = await request(h.app)
      .post(`/v1/visits/${visit.id}/attachments`)
      .set(w.vetA.auth)
      .send({ clinicId: w.clinicA, fileName: 'xray.pdf', contentType: 'application/pdf', sizeBytes: 10 })
      .expect(201);
    const key = decodeURIComponent(up.body.upload.url.replace('memory://upload/', ''));
    await h.deps.storage.put(key, new Uint8Array(10), 'application/pdf');
    await request(h.app)
      .post(`/v1/visits/${visit.id}/attachments/${up.body.attachment.id}/complete`)
      .set(w.vetA.auth)
      .send({ clinicId: w.clinicA })
      .expect(200);

    expect(await eraseNow(h, w.owner)).toEqual({ completed: 1, failed: 0 });
    expect(await h.deps.db.petDataKey.count()).toBe(0);
    expect(h.deps.storage.objects.has(key)).toBe(false);
    expect(await h.deps.db.auditLog.count({ where: { action: 'SHRED', petId: w.petId } })).toBe(1);

    // The clinic still has the row (it was never deleted), but the content is gone.
    const res = await request(h.app)
      .get(`/v1/pets/${w.petId}/visits/${visit.id}`)
      .query({ clinicId: w.clinicA })
      .set(w.vetA.auth)
      .expect(200);
    expect(res.body).toMatchObject({ contentAvailable: false, diagnosis: null, notes: null, weightGrams: 32_500 });
    expect(await h.deps.db.petDataKey.count()).toBe(0); // reading did not create a new key
  });
});

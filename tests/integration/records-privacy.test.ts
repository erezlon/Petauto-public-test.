import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { verifyAuditChain } from '../../src/modules/audit/writer.js';
import { processDueDataRequests } from '../../src/modules/privacy/processor.js';
import { eraseNow } from '../helpers/erasure.js';
import { useHarness } from '../helpers/harness.js';
import { createVisit, giveConsent, grant, recordsWorld } from '../helpers/records.js';

const h = useHarness(); // ERASURE_RECORDS_MODE defaults to retain

describe('data export with medical records', () => {
  it('includes decrypted records and grants, and is audited per pet', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    await createVisit(h, w.vetA, w.petId, w.clinicA);
    await request(h.app).post('/v1/me/data-export').set(w.owner.auth).expect(202);
    expect(await processDueDataRequests(h.deps)).toEqual({ completed: 1, failed: 0 });

    const key = [...h.deps.storage.objects.keys()].find((k) => k.startsWith('exports/'))!;
    const bundle = JSON.parse(new TextDecoder().decode(h.deps.storage.objects.get(key)!.body));
    expect(bundle.medicalRecords).toEqual([
      expect.objectContaining({
        petId: w.petId,
        diagnosis: 'Suspected cranial cruciate ligament rupture',
        contentAvailable: true,
      }),
    ]);
    expect(bundle.accessGrants).toEqual([expect.objectContaining({ clinicId: w.clinicA, canWrite: true })]);
    expect(await h.deps.db.auditLog.count({ where: { petId: w.petId, action: 'EXPORT' } })).toBe(1);
  });
});

describe('erasure in retain mode', () => {
  it('revokes all access; each clinic keeps only the records it wrote', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    await grant(h, w, w.clinicB);
    const byA = await createVisit(h, w.vetA, w.petId, w.clinicA);
    await createVisit(h, w.vetB, w.petId, w.clinicB);

    expect(await eraseNow(h, w.owner)).toEqual({ completed: 1, failed: 0 });
    expect(await h.deps.db.petAccessGrant.count({ where: { revokedAt: null } })).toBe(0);

    const seenByA = await request(h.app)
      .get(`/v1/pets/${w.petId}/visits`)
      .query({ clinicId: w.clinicA })
      .set(w.vetA.auth)
      .expect(200);
    expect(seenByA.body.items.map((v: { id: string }) => v.id)).toEqual([byA.id]);
    expect(seenByA.body.items[0]).toMatchObject({ contentAvailable: true, diagnosis: expect.any(String) });
    expect(await h.deps.db.petDataKey.count()).toBe(1);
    expect(await verifyAuditChain(h.deps.db)).toMatchObject({ ok: true });
  });
});

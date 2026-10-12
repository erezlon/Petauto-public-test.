import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { auditHash, verifyAuditChain } from '../../src/modules/audit/writer.js';
import { useHarness } from '../helpers/harness.js';
import { createVisit, giveConsent, grant, recordsWorld, visitBody, type RecordsWorld } from '../helpers/records.js';

const h = useHarness();

async function worldWithVisit() {
  const w = await recordsWorld(h);
  await giveConsent(h, w.owner);
  await grant(h, w, w.clinicA);
  const visit = await createVisit(h, w.vetA, w.petId, w.clinicA, {
    vaccinations: [{ vaccineCode: 'DHPP', administeredAt: new Date(Date.now() - 3600_000).toISOString() }],
  });
  return { w, visit };
}

const amend = (
  w: RecordsWorld,
  visitId: string,
  over: Record<string, unknown> = {},
  vet = w.vetA,
  clinicId = w.clinicA,
) =>
  request(h.app)
    .post(`/v1/pets/${w.petId}/visits/${visitId}/amend`)
    .set(vet.auth)
    .send({
      ...visitBody(clinicId, { diagnosis: 'Confirmed CCL rupture (x-ray)' }),
      changeReason: 'X-ray results',
      ...over,
    });

describe('encryption at rest', () => {
  it('stores no clinical plaintext in the database', async () => {
    const { w, visit } = await worldWithVisit();
    const [raw] = await h.deps.db.$queryRaw<
      Record<string, unknown>[]
    >`SELECT * FROM "Visit" WHERE id = ${visit.id}::uuid`;
    const dump = JSON.stringify(raw, (_k, v) => (v instanceof Uint8Array ? Buffer.from(v).toString('latin1') : v));
    for (const secret of ['cruciate', 'Meloxicam', 'צולע', 'يحتاج']) expect(dump).not.toContain(secret);
    expect(Buffer.from(raw!.diagnosisEnc as Uint8Array)[0]).toBe(0x01); // versioned ciphertext
    expect(await h.deps.db.petDataKey.count({ where: { petId: w.petId } })).toBe(1);
  });
});

describe('amendments and corrections', () => {
  it('amending creates a new version and keeps the original', async () => {
    const { w, visit } = await worldWithVisit();
    const res = await amend(w, visit.id, { vaccinations: [] });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      supersedesId: visit.id,
      changeReason: 'X-ray results',
      diagnosis: 'Confirmed CCL rupture (x-ray)',
      status: 'FINAL',
    });

    const current = await request(h.app).get(`/v1/pets/${w.petId}/visits`).set(w.owner.auth).expect(200);
    expect(current.body.items.map((v: { id: string }) => v.id)).toEqual([res.body.id]);
    const history = await request(h.app)
      .get(`/v1/pets/${w.petId}/visits`)
      .query({ includeHistory: 'true' })
      .set(w.owner.auth)
      .expect(200);
    const original = history.body.items.find((v: { id: string }) => v.id === visit.id);
    expect(original).toMatchObject({
      status: 'AMENDED',
      supersededById: res.body.id,
      diagnosis: 'Suspected cranial cruciate ligament rupture',
    });

    // Vaccinations follow the current version only.
    expect(
      (await request(h.app).get(`/v1/pets/${w.petId}/vaccinations`).set(w.owner.auth).expect(200)).body.items,
    ).toHaveLength(0);
    // An amended version can't be amended again.
    expect((await amend(w, visit.id)).status).toBe(409);
  });

  it('only the authoring clinic may amend or retract', async () => {
    const { w, visit } = await worldWithVisit();
    await grant(h, w, w.clinicB);
    expect((await amend(w, visit.id, {}, w.vetB, w.clinicB)).status).toBe(403);
    const retract = await request(h.app)
      .post(`/v1/pets/${w.petId}/visits/${visit.id}/entered-in-error`)
      .set(w.vetB.auth)
      .send({ clinicId: w.clinicB, reason: 'wrong pet' });
    expect(retract.status).toBe(403);
  });

  it('marking in error keeps the record, with the reason, and blocks further changes', async () => {
    const { w, visit } = await worldWithVisit();
    const res = await request(h.app)
      .post(`/v1/pets/${w.petId}/visits/${visit.id}/entered-in-error`)
      .set(w.vetA.auth)
      .send({ clinicId: w.clinicA, reason: 'Recorded on the wrong pet' })
      .expect(200);
    expect(res.body).toMatchObject({ status: 'ENTERED_IN_ERROR', statusReason: 'Recorded on the wrong pet' });
    expect((await request(h.app).get(`/v1/pets/${w.petId}/visits`).set(w.owner.auth)).body.items).toHaveLength(0);
    expect((await amend(w, visit.id)).status).toBe(409);
  });

  it('two concurrent amendments: exactly one wins', async () => {
    const { w, visit } = await worldWithVisit();
    const results = await Promise.all([amend(w, visit.id), amend(w, visit.id)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await h.deps.db.visit.count({ where: { supersedesId: visit.id } })).toBe(1);
  });
});

describe('database-enforced immutability', () => {
  it('rejects in-place edits and deletes of visits, even bypassing the API', async () => {
    const { visit } = await worldWithVisit();
    await expect(h.deps.db.visit.update({ where: { id: visit.id }, data: { weightGrams: 1 } })).rejects.toThrow(
      /immutable/,
    );
    await expect(h.deps.db.visit.delete({ where: { id: visit.id } })).rejects.toThrow(/cannot be deleted/);
    await expect(h.deps.db.visit.update({ where: { id: visit.id }, data: { statusAt: new Date() } })).rejects.toThrow(
      /only with the status/,
    );
  });

  it('rejects updates and deletes of audit entries', async () => {
    await worldWithVisit();
    const row = await h.deps.db.auditLog.findFirstOrThrow();
    await expect(h.deps.db.auditLog.update({ where: { id: row.id }, data: { reason: 'edited' } })).rejects.toThrow(
      /append-only/,
    );
    await expect(h.deps.db.auditLog.deleteMany({})).rejects.toThrow(/append-only/);
  });
});

describe('attachments', () => {
  const start = (w: RecordsWorld, visitId: string, over: Record<string, unknown> = {}) =>
    request(h.app)
      .post(`/v1/visits/${visitId}/attachments`)
      .set(w.vetA.auth)
      .send({
        clinicId: w.clinicA,
        fileName: 'צילום רנטגן - רקס.pdf',
        contentType: 'application/pdf',
        sizeBytes: 4096,
        ...over,
      });

  it('upload → complete → signed download with the original file name', async () => {
    const { w, visit } = await worldWithVisit();
    const up = await start(w, visit.id).expect(201);
    expect(up.body.attachment).toMatchObject({ status: 'PENDING_UPLOAD', fileName: 'צילום רנטגן - רקס.pdf' });
    const key = decodeURIComponent(up.body.upload.url.replace('memory://upload/', ''));
    expect(key).not.toContain('רנטגן'); // no names in object keys

    // Not downloadable until completed.
    await request(h.app)
      .get(`/v1/visits/${visit.id}/attachments/${up.body.attachment.id}/download-url`)
      .set(w.owner.auth)
      .expect(404);
    await h.deps.storage.put(key, new Uint8Array(4096), 'application/pdf');
    const done = await request(h.app)
      .post(`/v1/visits/${visit.id}/attachments/${up.body.attachment.id}/complete`)
      .set(w.vetA.auth)
      .send({ clinicId: w.clinicA })
      .expect(200);
    expect(done.body.status).toBe('READY');

    const dl = await request(h.app)
      .get(`/v1/visits/${visit.id}/attachments/${up.body.attachment.id}/download-url`)
      .set(w.owner.auth)
      .expect(200);
    expect(dl.body.url).toContain(encodeURIComponent('צילום רנטגן - רקס.pdf'));
    const visitDto = await request(h.app).get(`/v1/pets/${w.petId}/visits/${visit.id}`).set(w.owner.auth).expect(200);
    expect(visitDto.body.attachments).toEqual([
      expect.objectContaining({ status: 'READY', fileName: 'צילום רנטגן - רקס.pdf' }),
    ]);
    const [raw] = await h.deps.db.$queryRaw<{ fileNameEnc: Uint8Array }[]>`SELECT "fileNameEnc" FROM "Attachment"`;
    expect(Buffer.from(raw!.fileNameEnc).toString('utf8')).not.toContain('רנטגן');
  });

  it('rejects and deletes an upload that does not match what was declared', async () => {
    const { w, visit } = await worldWithVisit();
    const up = await start(w, visit.id).expect(201);
    const key = decodeURIComponent(up.body.upload.url.replace('memory://upload/', ''));
    await h.deps.storage.put(key, new Uint8Array(10), 'text/html');
    const res = await request(h.app)
      .post(`/v1/visits/${visit.id}/attachments/${up.body.attachment.id}/complete`)
      .set(w.vetA.auth)
      .send({ clinicId: w.clinicA })
      .expect(200);
    expect(res.body.status).toBe('REJECTED');
    expect(h.deps.storage.objects.has(key)).toBe(false);
  });

  it('validates type and size, and only the authoring clinic can attach', async () => {
    const { w, visit } = await worldWithVisit();
    expect((await start(w, visit.id, { contentType: 'text/html' })).status).toBe(400);
    expect((await start(w, visit.id, { sizeBytes: 26 * 1024 * 1024 })).status).toBe(400);
    expect((await start(w, visit.id, { fileName: '../../etc/passwd' })).status).toBe(400);
    await grant(h, w, w.clinicB);
    const other = await request(h.app)
      .post(`/v1/visits/${visit.id}/attachments`)
      .set(w.vetB.auth)
      .send({ clinicId: w.clinicB, fileName: 'x.pdf', contentType: 'application/pdf', sizeBytes: 10 });
    expect(other.status).toBe(403);
  });
});

describe('audit trail', () => {
  it('records every read and write with who, where and outcome, in an intact hash chain', async () => {
    const { w, visit } = await worldWithVisit();
    await request(h.app)
      .get(`/v1/pets/${w.petId}/visits/${visit.id}`)
      .query({ clinicId: w.clinicA })
      .set(w.vetA.auth)
      .set('X-Request-Id', 'trace-read-1')
      .expect(200);
    await request(h.app).get(`/v1/pets/${w.petId}/visits`).set(w.vetB.auth); // denied

    const rows = await h.deps.db.auditLog.findMany({ where: { petId: w.petId }, orderBy: { id: 'asc' } });
    expect(rows.map((r) => `${r.action}:${r.outcome}`)).toEqual([
      'GRANT:ALLOWED',
      'CREATE:ALLOWED',
      'READ:ALLOWED',
      'LIST:DENIED',
    ]);
    expect(rows[2]).toMatchObject({
      actorId: w.vetA.id,
      actorRole: 'VET',
      clinicId: w.clinicA,
      resourceId: visit.id,
      requestId: 'trace-read-1',
    });
    expect(JSON.stringify(rows, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).not.toContain('cruciate');

    expect(await verifyAuditChain(h.deps.db)).toMatchObject({ ok: true, checked: rows.length });
  });

  it('verification detects a forged entry', async () => {
    await worldWithVisit();
    const last = await h.deps.db.auditLog.findFirstOrThrow({ orderBy: { id: 'desc' } });
    const forged = { ...last, id: undefined, at: new Date(), reason: 'forged' };
    // Plausible-looking row whose hash does not cover its content.
    await h.deps.db.auditLog.create({
      data: {
        ...forged,
        id: undefined,
        prevHash: last.hash,
        hash: auditHash(last.hash, { ...forged, reason: 'original' }),
      } as never,
    });
    const result = await verifyAuditChain(h.deps.db);
    expect(result.ok).toBe(false);
  });

  it('owners see who accessed their pet; admins can query the log, which is itself audited', async () => {
    const { w, visit } = await worldWithVisit();
    await request(h.app)
      .get(`/v1/pets/${w.petId}/visits/${visit.id}`)
      .query({ clinicId: w.clinicA })
      .set(w.vetA.auth)
      .expect(200);

    const log = await request(h.app).get(`/v1/pets/${w.petId}/access-log`).set(w.owner.auth).expect(200);
    const read = log.body.items.find((e: { action: string }) => e.action === 'READ');
    expect(read).toMatchObject({
      outcome: 'ALLOWED',
      actor: { role: 'VET', name: 'דנה Cohen' },
      clinic: { id: w.clinicA },
    });
    expect((await request(h.app).get(`/v1/pets/${w.petId}/access-log`).set(w.vetA.auth)).status).toBe(404);

    const admin = await request(h.app).get('/v1/admin/audit').query({ petId: w.petId }).set(w.admin.auth).expect(200);
    expect(admin.body.items.length).toBeGreaterThanOrEqual(3);
    expect(await h.deps.db.auditLog.count({ where: { resourceType: 'AUDIT_LOG', actorId: w.admin.id } })).toBe(1);
    expect((await request(h.app).get('/v1/admin/audit').set(w.owner.auth)).status).toBe(403);
  });
});

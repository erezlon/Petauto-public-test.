import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { anchorAuditChain, verifyAnchors } from '../../src/modules/audit/anchor.js';
import { auditHash } from '../../src/modules/audit/writer.js';
import { cleanupAbandonedUploads } from '../../src/modules/records/maintenance.js';
import { useHarness } from '../helpers/harness.js';
import { createVisit, giveConsent, grant, recordsWorld } from '../helpers/records.js';
import { claim, pay, report, rewardStatus, rewardWorld, runJob, skipCoolOff } from '../helpers/rewards.js';

const h = useHarness();

describe('audit chain anchoring', () => {
  it('anchors the chain head and detects a wholesale rewrite of the log', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    await createVisit(h, w.vetA, w.petId, w.clinicA);
    const anchor = await anchorAuditChain(h.deps.db, h.deps.storage);
    expect(anchor).toMatchObject({ lastId: expect.any(String), lastHash: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(await verifyAnchors(h.deps.db, h.deps.storage)).toEqual({ ok: true, checked: 1 });

    // A superuser rewrites the whole log consistently (chain still verifies),
    // bypassing the trigger. The external anchor no longer matches.
    await h.deps.db.$executeRawUnsafe('ALTER TABLE "AuditLog" DISABLE TRIGGER "AuditLog_append_only"');
    const rows = await h.deps.db.auditLog.findMany({ orderBy: { id: 'asc' } });
    let prev: string | null = null;
    for (const r of rows) {
      const forged = { ...r, reason: 'rewritten' };
      const hash = auditHash(prev, forged);
      await h.deps.db.auditLog.update({ where: { id: r.id }, data: { reason: 'rewritten', prevHash: prev, hash } });
      prev = hash;
    }
    await h.deps.db.$executeRawUnsafe('ALTER TABLE "AuditLog" ENABLE TRIGGER "AuditLog_append_only"');
    const result = await verifyAnchors(h.deps.db, h.deps.storage);
    expect(result.ok).toBe(false);
    expect(result.mismatch?.lastId).toBe(anchor!.lastId);
  });

  it('does nothing on an empty log', async () => {
    expect(await anchorAuditChain(h.deps.db, h.deps.storage)).toBeNull();
  });
});

describe('abandoned uploads', () => {
  it('rejects uploads never confirmed after 24h and deletes any stray object', async () => {
    const w = await recordsWorld(h);
    await giveConsent(h, w.owner);
    await grant(h, w, w.clinicA);
    const visit = await createVisit(h, w.vetA, w.petId, w.clinicA);
    const up = await request(h.app)
      .post(`/v1/visits/${visit.id}/attachments`)
      .set(w.vetA.auth)
      .send({ clinicId: w.clinicA, fileName: 'x.pdf', contentType: 'application/pdf', sizeBytes: 10 })
      .expect(201);
    const key = decodeURIComponent(up.body.upload.url.replace('memory://upload/', ''));
    await h.deps.storage.put(key, new Uint8Array(10), 'application/pdf'); // uploaded but never confirmed
    expect(await cleanupAbandonedUploads(h.deps)).toEqual({ abandonedUploads: 0 }); // too recent
    await h.deps.db.attachment.updateMany({ data: { createdAt: new Date(Date.now() - 25 * 3600_000) } });
    expect(await cleanupAbandonedUploads(h.deps)).toEqual({ abandonedUploads: 1 });
    expect((await h.deps.db.attachment.findFirstOrThrow()).status).toBe('REJECTED');
    expect(h.deps.storage.objects.has(key)).toBe(false);
  });
});

describe('unclaimed rewards', () => {
  it('reminds the finder once, then refunds the owner after the deadline', async () => {
    const w = await rewardWorld(h);
    const { report: r } = await report(h, w, { rewardAgorot: 10_000 });
    await pay(h, r.rewardId!);
    const claimId = await claim(h, w.finder, r.id);
    await request(h.app).post(`/v1/lost-reports/${r.id}/claims/${claimId}/accept`).set(w.owner.auth).expect(200);
    await skipCoolOff(h);

    expect(await runJob(h)).toMatchObject({ waitingForPayee: 1, unclaimedRefunded: 0 });
    await runJob(h); // second run: no duplicate reminder
    const reminders = (await request(h.app).get('/v1/me/notifications').set(w.finder.auth)).body.items.filter(
      (n: { type: string }) => n.type === 'REWARD_PAYOUT_SETUP_NEEDED',
    );
    expect(reminders).toHaveLength(1);
    expect(
      h.deps.mailer.sent.filter((m) => m.to === w.finder.email && m.data.type === 'REWARD_PAYOUT_SETUP_NEEDED'),
    ).toHaveLength(1);

    await h.deps.db.reward.update({
      where: { id: r.rewardId! },
      data: { releaseEligibleAt: new Date(Date.now() - 61 * 86_400_000) },
    });
    expect(await runJob(h)).toMatchObject({ unclaimedRefunded: 1 });
    expect(await rewardStatus(h, r.rewardId!)).toBe('REFUNDED');
    expect((await request(h.app).get('/v1/me/notifications').set(w.finder.auth)).body.items[0].type).toBe(
      'REWARD_PAYOUT_EXPIRED',
    );
    const ledger = await h.deps.db.rewardEvent.findMany({ where: { rewardId: r.rewardId! }, orderBy: { at: 'asc' } });
    expect(ledger.map((e) => e.event)).toContain('UNCLAIMED_REFUND');
  });
});

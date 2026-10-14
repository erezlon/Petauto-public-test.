// Verifies the audit log end to end: the hash chain in the database, and the
// most recent external anchors. Exit code 1 if either fails.
import { createDeps } from '../bootstrap.js';
import { createS3Storage } from '../lib/storage/storage.js';
import { verifyAnchors } from '../modules/audit/anchor.js';
import { verifyAuditChain } from '../modules/audit/writer.js';

const deps = await createDeps();
try {
  const { config } = deps;
  const anchorStorage = config.AUDIT_ANCHOR_BUCKET
    ? createS3Storage({
        bucket: config.AUDIT_ANCHOR_BUCKET,
        region: config.S3_REGION,
        endpoint: config.S3_ENDPOINT,
        forcePathStyle: config.S3_FORCE_PATH_STYLE,
      })
    : deps.storage;
  const chain = await verifyAuditChain(deps.db);
  const anchors = await verifyAnchors(deps.db, anchorStorage);
  const ok = chain.ok && anchors.ok;
  deps.logger[ok ? 'info' : 'error'](
    { chain: { ...chain, brokenAtId: chain.brokenAtId?.toString() }, anchors },
    'audit chain verification',
  );
  process.exitCode = ok ? 0 : 1;
} finally {
  await deps.db.$disconnect();
}

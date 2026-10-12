// Verifies the audit log hash chain end to end. Exit code 1 if it is broken.
import { createDeps } from '../bootstrap.js';
import { verifyAuditChain } from '../modules/audit/writer.js';

const deps = await createDeps();
try {
  const result = await verifyAuditChain(deps.db);
  deps.logger[result.ok ? 'info' : 'error'](
    { ...result, brokenAtId: result.brokenAtId?.toString() },
    'audit chain verification',
  );
  process.exitCode = result.ok ? 0 : 1;
} finally {
  await deps.db.$disconnect();
}

// Scheduled job (every few minutes): expire reports, run due refunds and
// releases. Idempotent; overlapping runs are safe.
import { createDeps } from '../bootstrap.js';
import { processDueRewards } from '../modules/rewards/money.js';

const deps = await createDeps();
try {
  const result = await processDueRewards(deps);
  deps.logger.info(result, 'rewards job finished');
  process.exitCode = result.failed > 0 ? 1 : 0;
} finally {
  await deps.db.$disconnect();
}

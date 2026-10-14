// Scheduled job (EventBridge Scheduler -> ECS RunTask in AWS; `npm run job:privacy` locally).
// Processes due data exports and erasures, then exits.
import { createDeps } from '../bootstrap.js';
import { processDueDataRequests } from '../modules/privacy/processor.js';

const deps = await createDeps();
try {
  const result = await processDueDataRequests(deps);
  deps.logger.info(result, 'privacy job finished');
  process.exitCode = result.failed > 0 ? 1 : 0;
} finally {
  await deps.db.$disconnect();
}

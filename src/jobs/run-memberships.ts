// Scheduled job (daily): lapse memberships whose paid period has ended.
import { createDeps } from '../bootstrap.js';
import { lapseEndedMemberships } from '../modules/membership/service.js';

const deps = await createDeps();
try {
  deps.logger.info(await lapseEndedMemberships(deps.db), 'memberships job finished');
} finally {
  await deps.db.$disconnect();
}

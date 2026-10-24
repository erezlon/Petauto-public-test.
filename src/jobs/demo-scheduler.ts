// DEMO_MODE only: free hosting has no scheduler (EventBridge in AWS), so the
// API process runs the scheduled jobs itself. Each job is idempotent, so a
// missed or repeated tick is harmless; they only run while the service is awake.
import type { Deps } from '../deps.js';
import { lapseEndedMemberships } from '../modules/membership/service.js';
import { processDueDataRequests } from '../modules/privacy/processor.js';
import { remindUnpaidInvoices } from '../modules/billing/jobs.js';
import { remindAppointments } from '../modules/appointments/jobs.js';
import { cleanupAbandonedUploads } from '../modules/records/maintenance.js';
import { processDueRewards } from '../modules/rewards/money.js';

/** One pass over every job; a failing job is logged and does not stop the others. */
export async function runDemoJobs(deps: Deps): Promise<Record<string, 'ok' | 'failed'>> {
  const jobs: [string, () => Promise<unknown>][] = [
    ['rewards', () => processDueRewards(deps)],
    ['privacy-requests', () => processDueDataRequests(deps)],
    ['memberships', () => lapseEndedMemberships(deps.db)],
    ['upload-cleanup', () => cleanupAbandonedUploads(deps)],
    ['billing-reminders', () => remindUnpaidInvoices(deps)],
    ['appointment-reminders', () => remindAppointments(deps)],
  ];
  const outcome: Record<string, 'ok' | 'failed'> = {};
  for (const [name, run] of jobs) {
    try {
      deps.logger.info({ job: name, result: await run() }, 'demo job finished');
      outcome[name] = 'ok';
    } catch (err) {
      deps.logger.error({ job: name, err }, 'demo job failed');
      outcome[name] = 'failed';
    }
  }
  return outcome;
}

export function startDemoJobs(deps: Deps, intervalMin: number): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void runDemoJobs(deps).finally(() => (running = false));
  }, intervalMin * 60_000);
  timer.unref();
  return () => clearInterval(timer);
}

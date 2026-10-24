import { describe, expect, it } from 'vitest';
import { runDemoJobs } from '../../src/jobs/demo-scheduler.js';
import { useHarness } from '../helpers/harness.js';

const h = useHarness();

describe('DEMO_MODE in-process jobs', () => {
  it('runs every scheduled job in one pass', async () => {
    expect(await runDemoJobs(h.deps)).toEqual({
      rewards: 'ok',
      'privacy-requests': 'ok',
      memberships: 'ok',
      'upload-cleanup': 'ok',
      'billing-reminders': 'ok',
      'appointment-reminders': 'ok',
    });
  });
});

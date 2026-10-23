import { createApp } from './app.js';
import { createDeps } from './bootstrap.js';
import { startDemoJobs } from './jobs/demo-scheduler.js';

const deps = await createDeps();
const { app } = createApp(deps);
const server = app.listen(deps.config.PORT, () =>
  deps.logger.info({ port: deps.config.PORT }, 'petauto api listening'),
);
const stopJobs =
  (deps.config.DEMO_MODE || deps.config.JOBS_IN_PROCESS) && deps.config.DEMO_JOBS_INTERVAL_MIN > 0
    ? startDemoJobs(deps, deps.config.DEMO_JOBS_INTERVAL_MIN)
    : () => {};

// ECS sends SIGTERM on deploy; finish in-flight requests, then close the pool.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    deps.logger.info({ signal }, 'shutting down');
    stopJobs();
    server.close(async () => {
      await deps.db.$disconnect();
      await Promise.allSettled((deps.closeables ?? []).map((c) => c.close()));
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 25_000).unref();
  });
}

import { createApp } from './app.js';
import { createDeps } from './bootstrap.js';

const deps = await createDeps();
const { app } = createApp(deps);
const server = app.listen(deps.config.PORT, () =>
  deps.logger.info({ port: deps.config.PORT }, 'petauto api listening'),
);

// ECS sends SIGTERM on deploy; finish in-flight requests, then close the pool.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    deps.logger.info({ signal }, 'shutting down');
    server.close(async () => {
      await deps.db.$disconnect();
      await Promise.allSettled((deps.closeables ?? []).map((c) => c.close()));
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 25_000).unref();
  });
}

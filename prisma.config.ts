import { existsSync } from 'node:fs';
import { defineConfig, env } from 'prisma/config';

// Prisma 7 no longer loads .env itself. Load it for local CLI use only;
// in CI/AWS the variables come from the environment.
if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx --env-file-if-exists=.env prisma/seed/index.ts',
  },
  // Only migrate/diff/seed need a database. `prisma generate` (run on npm
  // install, including inside the Docker build) must work without one.
  ...(process.env.DATABASE_URL ? { datasource: { url: env('DATABASE_URL') } } : {}),
});

// Writes the generated OpenAPI document to openapi/openapi.json (committed, so
// reviewers see API changes in diffs; CI fails if it is stale).
import { writeFileSync } from 'node:fs';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { createTestDeps } from '../tests/helpers/deps.js';

const deps = await createTestDeps(
  loadConfig({
    ...process.env,
    DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://unused/unused',
    NODE_ENV: 'test',
  }),
);
const { openApi } = createApp(deps);
writeFileSync('openapi/openapi.json', `${JSON.stringify(openApi, null, 2)}\n`);
await deps.db.$disconnect();
console.log(`openapi/openapi.json: ${Object.keys(openApi.paths ?? {}).length} paths`);

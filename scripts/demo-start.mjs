// Entrypoint of the free test deployment (Dockerfile.demo, DEMO_MODE=true):
//   1. apply migrations, 2. seed the fictional demo data once, 3. start the API.
// Free hosting has no separate pre-deploy step, so this runs on every start;
// migrate deploy and the seed check are both no-ops when there is nothing to do.
import { execFileSync } from 'node:child_process';
import pg from 'pg';

const env = process.env;
if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

// Neon's "pooled" host (…-pooler.…) runs PgBouncer in transaction mode, which
// breaks the session-level lock migrations take. Use the direct host instead.
const url = new URL(env.DATABASE_URL);
if (url.hostname.includes('-pooler.')) {
  url.hostname = url.hostname.replace('-pooler.', '.');
  console.log('using the direct (non-pooled) database host');
}
env.DATABASE_URL = url.toString();

const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit', env });

run('npx', ['prisma', 'migrate', 'deploy']);

// For the app (node-postgres), sslmode=require already means full certificate
// verification; say so explicitly, which also silences pg's deprecation notice.
// (Prisma's migration engine above does not accept verify-full.)
if (url.searchParams.get('sslmode') === 'require') {
  url.searchParams.set('sslmode', 'verify-full');
  env.DATABASE_URL = url.toString();
}

const adminEmail = env.SEED_ADMIN_EMAIL ?? 'admin@petauto.local';
const client = new pg.Client({ connectionString: env.DATABASE_URL });
await client.connect();
// Every seed step is idempotent; run it when the admin or the community demo
// content (added later) is missing, so existing demo databases catch up.
let seeded;
try {
  const admin = await client.query('SELECT 1 FROM "User" WHERE email = $1', [adminEmail]);
  const posts = await client.query('SELECT 1 FROM "Post" LIMIT 1');
  const products = await client.query('SELECT 1 FROM "Product" LIMIT 1');
  const manager = await client.query('SELECT 1 FROM "User" WHERE email = $1', ['clinic.manager@example.co.il']);
  // Clinic billing and CRM demo data (0.9.0) for databases seeded before them.
  const prices = await client.query('SELECT 1 FROM "ClinicPriceItem" LIMIT 1');
  seeded =
    admin.rowCount > 0 && posts.rowCount > 0 && products.rowCount > 0 && manager.rowCount > 0 && prices.rowCount > 0;
} finally {
  await client.end();
}
if (seeded) console.log('demo data already present');
else run('npx', ['tsx', 'prisma/seed/index.ts']);

await import('../dist/src/server.js');

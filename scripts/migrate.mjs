// Migration task entrypoint (Docker target "migrate"). Runs with the RDS
// master (owner) credentials, never the app's:
//   1. prisma migrate deploy
//   2. infra/sql/app-role.sql (least-privilege runtime role), then sets the
//      app role's password from APP_DB_PASSWORD (Secrets Manager).
// DATABASE_URL may be given directly; otherwise it's built from
// MIGRATOR_USERNAME / MIGRATOR_PASSWORD / DB_HOST / DB_NAME (ECS secrets).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const env = process.env;
const url =
  env.DATABASE_URL ??
  `postgresql://${encodeURIComponent(env.MIGRATOR_USERNAME)}:${encodeURIComponent(env.MIGRATOR_PASSWORD)}@${env.DB_HOST}:5432/${env.DB_NAME}?sslmode=verify-full`;

execFileSync('npx', ['prisma', 'migrate', 'deploy'], { stdio: 'inherit', env: { ...env, DATABASE_URL: url } });

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query(readFileSync('infra/sql/app-role.sql', 'utf8'));
  if (env.APP_DB_PASSWORD)
    await client.query(`ALTER ROLE petauto_app PASSWORD ${client.escapeLiteral(env.APP_DB_PASSWORD)}`);
  console.log('migrations and app role applied');
} finally {
  await client.end();
}

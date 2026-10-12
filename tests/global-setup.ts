import { execFileSync } from 'node:child_process';

// Brings the test database to the latest migration once per run.
export default function setup() {
  const url = process.env.DATABASE_URL_TEST ?? 'postgresql://petauto:petauto@localhost:5432/petauto_test';
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url },
  });
}

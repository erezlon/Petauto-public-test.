// Bootstrap of a real deployment (scripts/start.mjs with DEMO_MODE off): the
// first PetAuto admin account, from SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD,
// and nothing fictional. Idempotent: an existing account is left as it is
// (change its password in the app), and without SEED_ADMIN_PASSWORD it only
// reports what is missing.
import { createDeps } from '../../src/bootstrap.js';
import { loadConfig } from '../../src/config/env.js';
import { createPasswordHasher } from '../../src/lib/auth/passwords.js';
import { newId } from '../../src/lib/ids.js';

const config = loadConfig();
const email = (process.env.SEED_ADMIN_EMAIL ?? config.SEED_ADMIN_EMAIL).trim().toLowerCase();
const password = process.env.SEED_ADMIN_PASSWORD;

const deps = await createDeps(config);
try {
  const admins = await deps.db.user.count({ where: { platformRole: 'PLATFORM_ADMIN', status: 'ACTIVE' } });
  const existing = await deps.db.user.findUnique({ where: { email }, select: { id: true, platformRole: true } });
  if (existing) {
    console.log(`bootstrap: ${email} exists (${existing.platformRole}); ${admins} active admin(s)`);
  } else if (!password || password.length < 10) {
    console.log(
      admins
        ? `bootstrap: ${admins} active admin(s); SEED_ADMIN_PASSWORD not set, no account created`
        : 'bootstrap: no admin account yet. Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (10+ characters) and restart',
    );
  } else {
    await deps.db.user.create({
      data: {
        id: newId(),
        email,
        passwordHash: await createPasswordHasher(config.PASSWORD_HASH_PROFILE).hash(password),
        emailVerified: new Date(),
        platformRole: 'PLATFORM_ADMIN',
        firstName: 'PetAuto',
        lastName: 'Admin',
        consents: {
          create: [
            { id: newId(), type: 'TERMS_OF_SERVICE', version: config.TERMS_VERSION, granted: true },
            { id: newId(), type: 'PRIVACY_POLICY', version: config.PRIVACY_POLICY_VERSION, granted: true },
          ],
        },
      },
    });
    console.log(`bootstrap: created the admin account ${email}`);
  }
} finally {
  await deps.db.$disconnect();
}

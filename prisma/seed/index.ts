// Development seed. Refuses to run in production.
// A platform admin, a demo owner with several pets, the service catalog and
// fictional clinics in Jerusalem, Tel Aviv-Yafo and Haifa.
import { loadConfig } from '../../src/config/env.js';
import { createPasswordHasher } from '../../src/lib/auth/passwords.js';
import { createDb } from '../../src/lib/db.js';
import { newId } from '../../src/lib/ids.js';
import { seedDirectory } from './directory.js';

const config = loadConfig();
if (config.NODE_ENV === 'production') throw new Error('Refusing to seed a production database');

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? 'admin@petauto.local';
const adminPassword = process.env.SEED_ADMIN_PASSWORD;
if (!adminPassword || adminPassword.length < 10) throw new Error('Set SEED_ADMIN_PASSWORD (10+ chars) in .env');

const db = createDb(config.DATABASE_URL);
const passwords = createPasswordHasher('standard');

async function upsertUser(
  email: string,
  password: string,
  data: { firstName: string; lastName: string; phoneE164?: string; locale?: 'he' | 'en' | 'ar' },
  admin = false,
) {
  return db.user.upsert({
    where: { email },
    update: {},
    create: {
      id: newId(),
      email,
      passwordHash: await passwords.hash(password),
      emailVerified: new Date(),
      platformRole: admin ? 'PLATFORM_ADMIN' : 'USER',
      ...data,
      consents: {
        create: [
          { id: newId(), type: 'TERMS_OF_SERVICE', version: config.TERMS_VERSION, granted: true },
          { id: newId(), type: 'PRIVACY_POLICY', version: config.PRIVACY_POLICY_VERSION, granted: true },
        ],
      },
    },
  });
}

try {
  await upsertUser(adminEmail, adminPassword, { firstName: 'מנהל', lastName: 'מערכת' }, true);
  const owner = await upsertUser('noa.levi@example.co.il', adminPassword, {
    firstName: 'נועה',
    lastName: 'לוי',
    phoneE164: '+972541234567',
  });
  if ((await db.pet.count({ where: { ownerId: owner.id } })) === 0) {
    await db.pet.createMany({
      data: [
        {
          id: newId(),
          ownerId: owner.id,
          name: 'שוקו',
          species: 'DOG',
          breed: 'Canaan Dog',
          sex: 'MALE',
          neutered: true,
          dateOfBirth: new Date('2019-05-01'),
          microchipNumber: '376098100000001',
        },
        {
          id: newId(),
          ownerId: owner.id,
          name: 'מיצי',
          species: 'CAT',
          sex: 'FEMALE',
          dateOfBirth: new Date('2022-01-01'),
          dobIsEstimate: true,
        },
      ],
    });
  }
  console.log('directory', await seedDirectory(db));
  console.log('seed complete');
} finally {
  await db.$disconnect();
}

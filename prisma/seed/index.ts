// Development and DEMO_MODE seed. Refuses to run in real production.
// A platform admin, demo owners with pets, the service catalog,
// fictional clinics in Jerusalem, Tel Aviv-Yafo and Haifa, a demo vet and one
// encrypted visit record, plus community content (posts, a lost dog, a chat).
import { createDeps } from '../../src/bootstrap.js';
import { loadConfig } from '../../src/config/env.js';
import { createPasswordHasher } from '../../src/lib/auth/passwords.js';
import { newId } from '../../src/lib/ids.js';
import { seedDirectory } from './directory.js';
import { seedMembership } from './membership.js';
import { seedRecords } from './records.js';
import { seedSocial } from './social.js';
import { seedExtras } from './extras.js';
import { seedClinicTeam } from './clinic-team.js';
import { seedBilling } from './billing.js';

const config = loadConfig();
if (config.NODE_ENV === 'production' && !config.DEMO_MODE) throw new Error('Refusing to seed a production database');

// Lower-cased like every address the app registers, so logins and the demo chip find it.
const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@petauto.local').trim().toLowerCase();
const adminPassword = process.env.SEED_ADMIN_PASSWORD;
if (!adminPassword || adminPassword.length < 10) throw new Error('Set SEED_ADMIN_PASSWORD (10+ chars) in .env');

const deps = await createDeps(config);
const { db } = deps;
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
  const vet = await upsertUser('yael.barak@example.co.il', adminPassword, {
    firstName: 'יעל',
    lastName: 'ברק',
    locale: 'he',
  });
  console.log('records', await seedRecords(deps, owner, vet.id));
  const shelterAdmin = await upsertUser('shelter@example.co.il', adminPassword, {
    firstName: 'מאיה',
    lastName: 'גולן',
  });
  console.log('membership', await seedMembership(deps, shelterAdmin.id));
  const avi = await upsertUser('avi.cohen@example.co.il', adminPassword, {
    firstName: 'אבי',
    lastName: 'כהן',
    phoneE164: '+972521234567',
  });
  console.log('social', await seedSocial(deps, { owner, vet, shelterAdmin, avi }));
  console.log('extras', await seedExtras(deps, { owner, vet, avi, shelterAdmin }));
  const manager = await upsertUser('clinic.manager@example.co.il', adminPassword, {
    firstName: 'רונית',
    lastName: 'שמש',
  });
  const pendingVet = await upsertUser('omer.katz@example.co.il', adminPassword, {
    firstName: 'עומר',
    lastName: 'כץ',
  });
  console.log('clinic team', await seedClinicTeam(deps, { manager, pendingVet }));
  console.log('billing', await seedBilling(deps, { avi, vet }));
  console.log('crm', await (await import('./crm.js')).seedCrm(deps, { vet, manager }));
  console.log(
    'demo clinic',
    await (await import('./demo-clinic.js')).seedDemoClinic(deps, { vet, manager, password: adminPassword }),
  );
  console.log('seed complete');
} finally {
  await db.$disconnect();
}

import type { Deps } from '../../src/deps.js';
import { newId } from '../../src/lib/ids.js';
import { israelLocalTime } from '../../src/lib/time.js';

const dateColumn = (daysFromToday: number) => {
  const today = israelLocalTime(new Date()).date;
  return new Date(new Date(`${today}T00:00:00Z`).getTime() + daysFromToday * 86_400_000);
};

/**
 * Clinic CRM demo for the Rehavia clinic: two notes on the demo dog (one
 * pinned) and three tasks for the team: one overdue, one due today and one
 * next week. Idempotent: skipped once the clinic has any notes or tasks.
 */
export async function seedCrm(
  { db, cipher }: Pick<Deps, 'db' | 'cipher'>,
  people: { vet: { id: string }; manager: { id: string } },
): Promise<{ notes: number; tasks: number }> {
  const clinic = await db.clinic.findFirstOrThrow({
    where: { name: { path: ['he'], equals: 'מרפאה וטרינרית אלון – רחביה' } },
  });
  const dog = await db.pet.findFirstOrThrow({ where: { microchipNumber: '376098100000001' } });
  const [notes, tasks] = await Promise.all([
    db.clinicNote.count({ where: { clinicId: clinic.id } }),
    db.clinicTask.count({ where: { clinicId: clinic.id } }),
  ]);
  if (notes > 0 || tasks > 0) return { notes: 0, tasks: 0 };

  const noteBodies: { body: string; pinned: boolean }[] = [
    {
      body: 'שוקו רגיש בכפות הרגליים – לבדוק ציפורניים בכל ביקור. הבעלים מעדיפה שיחת טלפון אחרי הצהריים.',
      pinned: true,
    },
    { body: 'הציע לבעלים חיסון לפטוספירוזיס בביקור הבא; חשופה לנחלים בטיולים.', pinned: false },
  ];
  for (const n of noteBodies) {
    const id = newId();
    await db.clinicNote.create({
      data: {
        id,
        clinicId: clinic.id,
        petId: dog.id,
        authorId: people.vet.id,
        pinned: n.pinned,
        bodyEnc: await cipher.encrypt({ petId: dog.id, field: 'ClinicNote.body', recordId: id }, n.body),
      },
    });
  }

  await db.clinicTask.createMany({
    data: [
      {
        id: newId(),
        clinicId: clinic.id,
        petId: dog.id,
        createdById: people.manager.id,
        assigneeId: people.vet.id,
        kind: 'FOLLOW_UP',
        title: 'שיחת מעקב אחרי החיסון – שוקו',
        details: 'לשאול אם היו תופעות לוואי ולתאם תור לשקילה.',
        dueAt: dateColumn(-3),
      },
      {
        id: newId(),
        clinicId: clinic.id,
        petId: dog.id,
        createdById: people.vet.id,
        assigneeId: people.manager.id,
        kind: 'CALL',
        title: 'להתקשר לנועה לוי – אישור תור',
        dueAt: dateColumn(0),
      },
      {
        id: newId(),
        clinicId: clinic.id,
        createdById: people.manager.id,
        assigneeId: people.vet.id,
        kind: 'OTHER',
        title: 'הזמנת מלאי חיסוני כלבת',
        details: '10 מנות Rabisin',
        dueAt: dateColumn(7),
      },
    ],
  });
  return { notes: noteBodies.length, tasks: 3 };
}

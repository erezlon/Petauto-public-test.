import type { Deps } from '../../src/deps.js';
import { newId } from '../../src/lib/ids.js';
import { createRewardsRepository } from '../../src/modules/rewards/repository.js';

interface People {
  owner: { id: string }; // Noa, the main demo owner
  vet: { id: string };
  shelterAdmin: { id: string };
  avi: { id: string }; // a second owner whose dog is lost
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

/**
 * Community demo content: posts and comments in he/en/ar, an open lost-pet
 * report in Tel Aviv, and a conversation about it. Runs once (skipped when
 * any post exists).
 */
export async function seedSocial({ db }: Pick<Deps, 'db'>, p: People) {
  if (await db.post.count()) return { posts: 0, lostReports: 0, conversations: 0 };

  const noaDog = await db.pet.findFirst({ where: { ownerId: p.owner.id, species: 'DOG' } });
  let aviDog = await db.pet.findFirst({ where: { ownerId: p.avi.id } });
  aviDog ??= await db.pet.create({
    data: {
      id: newId(),
      ownerId: p.avi.id,
      name: 'לוקי',
      species: 'DOG',
      breed: 'Golden Retriever',
      sex: 'MALE',
      neutered: true,
      dateOfBirth: new Date('2021-03-01'),
    },
  });

  const posts: { author: string; body: string; lang: 'he' | 'en' | 'ar'; petId?: string; ago: number }[] = [
    {
      author: p.vet.id,
      lang: 'he',
      ago: 60 * 30,
      body: 'טיפ מהמרפאה: עונת הקרציות עוד לא נגמרה. אחרי כל טיול בשטח פתוח, עברו על האוזניים, בין האצבעות ובבית השחי. מצאתם קרציה? הוציאו בפינצטה קרוב לעור, בלי לסובב.',
    },
    {
      author: p.shelterAdmin.id,
      lang: 'he',
      ago: 60 * 20,
      body: 'יום אימוץ בשבת הקרובה 10:00–14:00 בעמותה! 12 כלבים ו-8 חתולים מחכים לבית. אפשר גם לתת חסות דרך האפליקציה – החסות כוללת מנוי רפואי מלא 🐾',
    },
    {
      author: p.owner.id,
      lang: 'he',
      ago: 60 * 6,
      petId: noaDog?.id,
      body: 'שוקו קיבל היום את החיסון השנתי והיה גיבור אמיתי 💪🐕 מישהו מכיר גינת כלבים טובה ברחביה?',
    },
    {
      author: p.avi.id,
      lang: 'he',
      ago: 90,
      petId: aviDog.id,
      body: 'לוקי ברח הבוקר ליד פארק הירקון 😢 גולדן, קולר כחול, ידידותי מאוד. דיווחתי באפליקציה – אם ראיתם אותו, תשלחו לי הודעה!',
    },
    {
      author: p.vet.id,
      lang: 'en',
      ago: 45,
      body: 'Reminder: heatwave this week. Walk dogs early morning or after sunset, and never leave a pet in a parked car, even for a few minutes.',
    },
    {
      author: p.shelterAdmin.id,
      lang: 'ar',
      ago: 20,
      body: 'شكرًا لكل من تبرّع هذا الشهر! بفضلكم تلقّى 30 حيوانًا التطعيمات اللازمة ❤️',
    },
  ];
  const postIds: string[] = [];
  for (const post of posts) {
    const id = newId();
    postIds.push(id);
    await db.post.create({
      data: {
        id,
        authorId: post.author,
        body: post.body,
        lang: post.lang,
        petId: post.petId ?? null,
        createdAt: minutesAgo(post.ago),
      },
    });
  }
  const comment = (postIdx: number, authorId: string, body: string, ago: number) =>
    db.comment.create({
      data: { id: newId(), postId: postIds[postIdx]!, authorId, body, createdAt: minutesAgo(ago) },
    });
  await comment(0, p.owner.id, 'תודה! מצאתי אחת אצל שוקו בשבוע שעבר, טוב לדעת', 60 * 25);
  await comment(2, p.vet.id, 'גן הפעמון גדול ומוצל, ויש בו ברזייה לכלבים 🙂', 60 * 5);
  await comment(3, p.owner.id, 'שיתפתי בקבוצה של השכונה. מקווה שימצא מהר!', 60);

  // Avi's open lost-pet report, last seen in Yarkon Park.
  const reportId = newId();
  await db.$transaction((tx) =>
    createRewardsRepository(db).insertReport(tx, {
      id: reportId,
      petId: aviDog.id,
      ownerId: p.avi.id,
      lastSeenAt: minutesAgo(150),
      location: { lat: 32.0991, lng: 34.8076 },
      description: 'גולדן רטריבר, קולר כחול עם תג שם. ידידותי, נענה לשם לוקי.',
      expiresAt: new Date(Date.now() + 30 * 86_400_000),
    }),
  );

  // Noa wrote to Avi about Loki; Avi answered.
  const [userAId, userBId] = p.owner.id < p.avi.id ? [p.owner.id, p.avi.id] : [p.avi.id, p.owner.id];
  const conversationId = newId();
  const sent = minutesAgo(30);
  await db.conversation.create({
    data: { id: conversationId, userAId, userBId, lostReportId: reportId, lastMessageAt: minutesAgo(25) },
  });
  await db.message.createMany({
    data: [
      {
        id: newId(),
        conversationId,
        senderId: p.owner.id,
        body: 'היי אבי, נראה לי שראיתי גולדן עם קולר כחול ליד הנחל לפני חצי שעה',
        createdAt: sent,
      },
      {
        id: newId(),
        conversationId,
        senderId: p.avi.id,
        body: 'תודה רבה!! איפה בדיוק? אני יוצא לשם עכשיו',
        createdAt: minutesAgo(25),
      },
    ],
  });
  return { posts: posts.length, lostReports: 1, conversations: 1 };
}

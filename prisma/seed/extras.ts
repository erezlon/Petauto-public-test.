import type { Deps } from '../../src/deps.js';
import type { ProductCategory, Species } from '../../src/generated/prisma/enums.js';
import { newId } from '../../src/lib/ids.js';

interface People {
  owner: { id: string };
  vet: { id: string };
  avi: { id: string };
  shelterAdmin: { id: string };
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);
const daysFromNow = (d: number) => new Date(new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10));

// Real public dog parks; coordinates approximate.
const PARKS = [
  {
    name: 'גינת כלבים פארק הירקון',
    city: 'tel-aviv-yafo',
    lat: 32.0985,
    lng: 34.8085,
    d: 'פארק הירקון, ליד מועדון החתירה',
  },
  {
    name: 'גינת כלבים מאיר דיזנגוף',
    city: 'tel-aviv-yafo',
    lat: 32.0776,
    lng: 34.7739,
    d: 'גן מאיר, רחוב המלך ג׳ורג׳',
  },
  { name: 'גינת כלבים נמל תל אביב', city: 'tel-aviv-yafo', lat: 32.1, lng: 34.7745, d: 'צפונית לטיילת הנמל' },
  { name: 'גינת כלבים גן סאקר', city: 'jerusalem', lat: 31.7845, lng: 35.2075, d: 'גן סאקר, ירושלים' },
  { name: 'גינת כלבים המושבה הגרמנית', city: 'jerusalem', lat: 31.7638, lng: 35.2188, d: 'עמק רפאים, ירושלים' },
  { name: 'גינת כלבים גן הזיכרון חיפה', city: 'haifa', lat: 32.8166, lng: 34.9935, d: 'הכרמל, חיפה' },
  { name: 'גינת כלבים פארק הכט', city: 'haifa', lat: 32.8285, lng: 35.0255, d: 'פארק הכט, מפרץ חיפה' },
];

const COMMUNITIES = [
  { name: 'גולדנים בישראל', description: 'בעלי גולדן רטריבר: טיפים, מפגשים ותמונות' },
  { name: 'חתולי דירה', description: 'חתולי בית: העשרה, מזון וארגז חול' },
  { name: 'Adopted & loved', description: 'For everyone who adopted from a shelter or rescue' },
  { name: 'גורים ראשונים', description: 'גור ראשון? שאלו הכול על אילוף, שינה וחיסונים' },
  { name: 'هواة الطيور', description: 'لمحبي الببغاوات والبادجي والكناري' },
];

type P = {
  sku: string;
  he: string;
  en: string;
  ar: string;
  dHe: string;
  dEn: string;
  cat: ProductCategory;
  species: Species[];
  price: number;
  stock: number;
};

const PRODUCTS: P[] = [
  {
    sku: 'FD-DOG-ADULT-12',
    he: 'מזון יבש לכלב בוגר 12 ק״ג',
    en: 'Adult dog dry food 12 kg',
    ar: 'طعام جاف للكلاب البالغة 12 كغ',
    dHe: 'עוף ואורז, ללא צבעי מאכל',
    dEn: 'Chicken and rice, no artificial colours',
    cat: 'FOOD',
    species: ['DOG'],
    price: 28900,
    stock: 40,
  },
  {
    sku: 'FD-DOG-PUPPY-3',
    he: 'מזון לגורים 3 ק״ג',
    en: 'Puppy food 3 kg',
    ar: 'طعام للجراء 3 كغ',
    dHe: 'לגורים עד גיל שנה, גרגר קטן',
    dEn: 'For puppies up to 12 months, small kibble',
    cat: 'FOOD',
    species: ['DOG'],
    price: 11900,
    stock: 30,
  },
  {
    sku: 'FD-CAT-ADULT-4',
    he: 'מזון יבש לחתול 4 ק״ג',
    en: 'Adult cat dry food 4 kg',
    ar: 'طعام جاف للقطط 4 كغ',
    dHe: 'עם סלמון, לשמירה על פרווה',
    dEn: 'With salmon, for a healthy coat',
    cat: 'FOOD',
    species: ['CAT'],
    price: 13900,
    stock: 35,
  },
  {
    sku: 'FD-CAT-WET-12',
    he: 'מארז שימורים לחתול 12×85 גר׳',
    en: 'Wet cat food 12×85 g',
    ar: 'طعام رطب للقطط 12×85 غ',
    dHe: 'מבחר טעמים ברוטב',
    dEn: 'Mixed flavours in gravy',
    cat: 'FOOD',
    species: ['CAT'],
    price: 5490,
    stock: 60,
  },
  {
    sku: 'FD-RAB-HAY-1',
    he: 'חציר טימותי 1 ק״ג',
    en: 'Timothy hay 1 kg',
    ar: 'قش تيموثي 1 كغ',
    dHe: 'לארנבים ומכרסמים',
    dEn: 'For rabbits and rodents',
    cat: 'FOOD',
    species: ['RABBIT', 'RODENT'],
    price: 3490,
    stock: 25,
  },
  {
    sku: 'FD-BIRD-SEED-1',
    he: 'תערובת זרעים לתוכים 1 ק״ג',
    en: 'Parrot seed mix 1 kg',
    ar: 'خليط بذور للببغاوات 1 كغ',
    dHe: 'עם פירות יבשים',
    dEn: 'With dried fruit',
    cat: 'FOOD',
    species: ['BIRD'],
    price: 3990,
    stock: 20,
  },
  {
    sku: 'TR-DOG-DENTAL',
    he: 'חטיפי דנטל לכלב, 28 יח׳',
    en: 'Dental chews for dogs, 28 pcs',
    ar: 'أعواد لتنظيف أسنان الكلاب، 28 قطعة',
    dHe: 'מפחיתים אבנית',
    dEn: 'Help reduce tartar',
    cat: 'TREATS',
    species: ['DOG'],
    price: 6990,
    stock: 50,
  },
  {
    sku: 'TR-DOG-TRAIN',
    he: 'חטיפי אילוף קטנים',
    en: 'Training treats',
    ar: 'مكافآت للتدريب',
    dHe: 'חטיף רך בגודל ביס',
    dEn: 'Soft, bite-sized',
    cat: 'TREATS',
    species: ['DOG'],
    price: 2490,
    stock: 80,
  },
  {
    sku: 'TR-CAT-CREAMY',
    he: 'חטיף קרמי לחתולים, 15 יח׳',
    en: 'Creamy cat treats, 15 pcs',
    ar: 'مكافآت كريمية للقطط، 15 قطعة',
    dHe: 'טונה, ללא דגנים',
    dEn: 'Tuna, grain free',
    cat: 'TREATS',
    species: ['CAT'],
    price: 3490,
    stock: 45,
  },
  {
    sku: 'TY-DOG-ROPE',
    he: 'חבל משיכה',
    en: 'Rope tug toy',
    ar: 'حبل للعب والشد',
    dHe: 'כותנה קלועה, 40 ס״מ',
    dEn: 'Braided cotton, 40 cm',
    cat: 'TOYS',
    species: ['DOG'],
    price: 3990,
    stock: 30,
  },
  {
    sku: 'TY-DOG-BALL',
    he: 'כדור גומי עמיד',
    en: 'Tough rubber ball',
    ar: 'كرة مطاطية متينة',
    dHe: 'צף במים, מתאים ללעיסה',
    dEn: 'Floats, safe to chew',
    cat: 'TOYS',
    species: ['DOG'],
    price: 2990,
    stock: 40,
  },
  {
    sku: 'TY-DOG-PUZZLE',
    he: 'משחק חשיבה לכלב',
    en: 'Dog puzzle feeder',
    ar: 'لعبة ذكاء للكلاب',
    dHe: 'מאט אכילה ומעסיק',
    dEn: 'Slows eating and keeps them busy',
    cat: 'TOYS',
    species: ['DOG'],
    price: 7990,
    stock: 15,
  },
  {
    sku: 'TY-CAT-WAND',
    he: 'חכת נוצות לחתול',
    en: 'Feather wand',
    ar: 'عصا ريش للقطط',
    dHe: 'עם פעמון',
    dEn: 'With a bell',
    cat: 'TOYS',
    species: ['CAT'],
    price: 2490,
    stock: 35,
  },
  {
    sku: 'TY-CAT-SCRATCH',
    he: 'עמוד גירוד 70 ס״מ',
    en: 'Scratching post 70 cm',
    ar: 'عمود خدش 70 سم',
    dHe: 'סיסל טבעי',
    dEn: 'Natural sisal',
    cat: 'TOYS',
    species: ['CAT'],
    price: 11900,
    stock: 12,
  },
  {
    sku: 'HL-FLEA-DOG',
    he: 'טיפות נגד פרעושים וקרציות לכלב',
    en: 'Flea and tick spot-on for dogs',
    ar: 'قطرات ضد البراغيث والقراد للكلاب',
    dHe: '3 אמפולות, 10–25 ק״ג. מומלץ להתייעץ עם וטרינר',
    dEn: '3 pipettes, 10–25 kg. Ask your vet first',
    cat: 'HEALTH',
    species: ['DOG'],
    price: 8990,
    stock: 25,
  },
  {
    sku: 'HL-FLEA-CAT',
    he: 'טיפות נגד פרעושים לחתול',
    en: 'Flea spot-on for cats',
    ar: 'قطرات ضد البراغيث للقطط',
    dHe: '3 אמפולות. מומלץ להתייעץ עם וטרינר',
    dEn: '3 pipettes. Ask your vet first',
    cat: 'HEALTH',
    species: ['CAT'],
    price: 6990,
    stock: 25,
  },
  {
    sku: 'HL-JOINT',
    he: 'תוסף למפרקים',
    en: 'Joint supplement',
    ar: 'مكمل للمفاصل',
    dHe: 'גלוקוזאמין וכונדרויטין, 60 טבליות',
    dEn: 'Glucosamine and chondroitin, 60 tablets',
    cat: 'HEALTH',
    species: ['DOG', 'CAT'],
    price: 9900,
    stock: 20,
  },
  {
    sku: 'GR-SHAMPOO',
    he: 'שמפו עדין לחיות',
    en: 'Gentle pet shampoo',
    ar: 'شامبو لطيف للحيوانات',
    dHe: 'שיבולת שועל, ללא בישום',
    dEn: 'Oatmeal, fragrance free',
    cat: 'GROOMING',
    species: [],
    price: 3990,
    stock: 30,
  },
  {
    sku: 'GR-BRUSH',
    he: 'מברשת להסרת שיער מת',
    en: 'Deshedding brush',
    ar: 'فرشاة لإزالة الشعر الميت',
    dHe: 'לכלבים ולחתולים',
    dEn: 'For dogs and cats',
    cat: 'GROOMING',
    species: ['DOG', 'CAT'],
    price: 5990,
    stock: 20,
  },
  {
    sku: 'GR-NAILS',
    he: 'קוצץ ציפורניים',
    en: 'Nail clipper',
    ar: 'قصافة أظافر',
    dHe: 'עם מעצור בטיחות',
    dEn: 'With a safety guard',
    cat: 'GROOMING',
    species: [],
    price: 3490,
    stock: 25,
  },
  {
    sku: 'AC-HARNESS',
    he: 'רתמה מרופדת',
    en: 'Padded harness',
    ar: 'حزام صدر مبطن',
    dHe: 'מחזירי אור, מידות S–XL',
    dEn: 'Reflective, sizes S–XL',
    cat: 'ACCESSORIES',
    species: ['DOG'],
    price: 8990,
    stock: 20,
  },
  {
    sku: 'AC-LEASH',
    he: 'רצועה 2 מטר',
    en: 'Leash 2 m',
    ar: 'مقود 2 م',
    dHe: 'ניילון קלוע עם ידית מרופדת',
    dEn: 'Braided nylon, padded handle',
    cat: 'ACCESSORIES',
    species: ['DOG'],
    price: 4990,
    stock: 30,
  },
  {
    sku: 'AC-TAG',
    he: 'תג שם חרוט עם טלפון',
    en: 'Engraved ID tag',
    ar: 'قلادة اسم محفورة',
    dHe: 'נירוסטה, חריטה חינם',
    dEn: 'Stainless steel, free engraving',
    cat: 'ACCESSORIES',
    species: ['DOG', 'CAT'],
    price: 3990,
    stock: 50,
  },
  {
    sku: 'AC-CARRIER',
    he: 'כלוב נשיאה',
    en: 'Pet carrier',
    ar: 'حقيبة نقل',
    dHe: 'מאושר לטיסות, עד 8 ק״ג',
    dEn: 'Airline approved, up to 8 kg',
    cat: 'ACCESSORIES',
    species: ['CAT', 'DOG', 'RABBIT'],
    price: 17900,
    stock: 10,
  },
  {
    sku: 'AC-LITTER',
    he: 'חול מתגבש 10 ליטר',
    en: 'Clumping litter 10 L',
    ar: 'رمل متكتل 10 لتر',
    dHe: 'ללא אבק',
    dEn: 'Low dust',
    cat: 'ACCESSORIES',
    species: ['CAT'],
    price: 4490,
    stock: 40,
  },
  {
    sku: 'BD-DOG-M',
    he: 'מיטה אורתופדית לכלב',
    en: 'Orthopaedic dog bed',
    ar: 'سرير طبي للكلاب',
    dHe: 'קצף זיכרון, כיסוי נשלף לכביסה',
    dEn: 'Memory foam, washable cover',
    cat: 'BEDS',
    species: ['DOG'],
    price: 24900,
    stock: 8,
  },
  {
    sku: 'BD-CAT-CAVE',
    he: 'מערת שינה לחתול',
    en: 'Cat cave bed',
    ar: 'سرير كهف للقطط',
    dHe: 'לבד צמר רך',
    dEn: 'Soft wool felt',
    cat: 'BEDS',
    species: ['CAT'],
    price: 15900,
    stock: 10,
  },
];

const AR_DESCRIPTIONS: Record<string, string> = {
  'FD-DOG-ADULT-12': 'دجاج وأرز، بدون ألوان صناعية',
  'FD-DOG-PUPPY-3': 'للجراء حتى عمر سنة، حبيبات صغيرة',
  'FD-CAT-ADULT-4': 'بالسلمون، لفرو صحي',
  'FD-CAT-WET-12': 'نكهات متنوعة بالصلصة',
  'FD-RAB-HAY-1': 'للأرانب والقوارض',
  'FD-BIRD-SEED-1': 'مع فواكه مجففة',
  'TR-DOG-DENTAL': 'تساعد على تقليل الجير',
  'TR-DOG-TRAIN': 'طرية وبحجم لقمة',
  'TR-CAT-CREAMY': 'تونة، بدون حبوب',
  'TY-DOG-ROPE': 'قطن مجدول، 40 سم',
  'TY-DOG-BALL': 'تطفو على الماء وآمنة للمضغ',
  'TY-DOG-PUZZLE': 'تبطئ الأكل وتشغله',
  'TY-CAT-WAND': 'مع جرس',
  'TY-CAT-SCRATCH': 'سيزال طبيعي',
  'HL-FLEA-DOG': '3 أمبولات، 10–25 كغ. استشر الطبيب البيطري أولًا',
  'HL-FLEA-CAT': '3 أمبولات. استشر الطبيب البيطري أولًا',
  'HL-JOINT': 'جلوكوزامين وكوندرويتين، 60 قرصًا',
  'GR-SHAMPOO': 'بالشوفان، بدون عطر',
  'GR-BRUSH': 'للكلاب والقطط',
  'GR-NAILS': 'مع حاجز أمان',
  'AC-HARNESS': 'عاكس للضوء، مقاسات S–XL',
  'AC-LEASH': 'نايلون مجدول، مقبض مبطن',
  'AC-TAG': 'فولاذ مقاوم للصدأ، حفر مجاني',
  'AC-CARRIER': 'معتمدة للطيران، حتى 8 كغ',
  'AC-LITTER': 'قليل الغبار',
  'BD-DOG-M': 'إسفنج ذكي، غطاء قابل للغسل',
  'BD-CAT-CAVE': 'لباد صوف ناعم',
};

const TRAINERS = [
  {
    name: 'Dana Shamir',
    city: 'tel-aviv-yafo',
    lat: 32.0853,
    lng: 34.7818,
    s: ['PUPPY', 'OBEDIENCE'],
    price: 25000,
    home: true,
    he: 'מאלפת מוסמכת, אילוף חיובי לגורים ולכלבים צעירים',
  },
  {
    name: 'Omer Ben-David',
    city: 'tel-aviv-yafo',
    lat: 32.1093,
    lng: 34.8382,
    s: ['BEHAVIOR', 'REACTIVITY'],
    price: 35000,
    home: true,
    he: 'בעיות התנהגות, תגובתיות ברצועה ופחדים',
  },
  {
    name: 'Lior Agility Club',
    city: 'ramat-gan',
    lat: 32.0684,
    lng: 34.8248,
    s: ['AGILITY', 'OBEDIENCE'],
    price: 18000,
    home: false,
    he: 'חוגי אג׳יליטי בקבוצות קטנות',
  },
  {
    name: 'Rana Haddad',
    city: 'haifa',
    lat: 32.794,
    lng: 34.9896,
    s: ['PUPPY', 'BEHAVIOR'],
    price: 22000,
    home: true,
    he: 'אילוף בעברית ובערבית, ביקורי בית בחיפה והקריות',
  },
  {
    name: 'Yossi Peretz',
    city: 'jerusalem',
    lat: 31.7683,
    lng: 35.2137,
    s: ['OBEDIENCE', 'REACTIVITY'],
    price: 26000,
    home: true,
    he: '20 שנות ניסיון, אילוף צייתנות ותגובתיות',
  },
  {
    name: 'Michal Cats & Co',
    city: 'jerusalem',
    lat: 31.7767,
    lng: 35.1973,
    s: ['CATS', 'BEHAVIOR'],
    price: 30000,
    home: true,
    he: 'יועצת התנהגות לחתולים: שריטות, ארגז חול והכנסת חתול חדש',
  },
];

/** Groups and dog parks, the store catalogue, trainers and a care log for the demo dog. Idempotent. */
export async function seedExtras({ db }: Pick<Deps, 'db'>, p: People) {
  let products = 0;
  for (const x of PRODUCTS) {
    const description = { he: x.dHe, en: x.dEn, ar: AR_DESCRIPTIONS[x.sku] ?? x.dEn };
    const r = await db.product.upsert({
      where: { sku: x.sku },
      update: { description },
      create: {
        id: newId(),
        sku: x.sku,
        name: { he: x.he, en: x.en, ar: x.ar },
        description,
        category: x.cat,
        species: x.species,
        priceAgorot: x.price,
        stock: x.stock,
      },
    });
    if (r) products++;
  }

  if (!(await db.trainer.count()))
    await db.trainer.createMany({
      data: TRAINERS.map((t, i) => ({
        id: newId(),
        name: t.name,
        citySlug: t.city,
        lat: t.lat,
        lng: t.lng,
        phone: `+97250000${String(1001 + i)}`,
        specialties: t.s,
        bio: { he: t.he },
        priceFromAgorot: t.price,
        homeVisits: t.home,
      })),
    });

  let groups = 0;
  if (!(await db.chatGroup.count())) {
    for (const park of PARKS) {
      await db.chatGroup.create({
        data: {
          id: newId(),
          kind: 'DOG_PARK',
          name: park.name,
          description: park.d,
          citySlug: park.city,
          lat: park.lat,
          lng: park.lng,
        },
      });
      groups++;
    }
    for (const c of COMMUNITIES) {
      await db.chatGroup.create({
        data: {
          id: newId(),
          kind: 'COMMUNITY',
          name: c.name,
          description: c.description,
          createdById: p.shelterAdmin.id,
        },
      });
      groups++;
    }
    // Some life in the Yarkon park chat and the goldens group.
    const yarkon = await db.chatGroup.findFirstOrThrow({ where: { name: PARKS[0]!.name } });
    const goldens = await db.chatGroup.findFirstOrThrow({ where: { name: COMMUNITIES[0]!.name } });
    for (const [g, users] of [
      [yarkon, [p.avi.id, p.vet.id]],
      [goldens, [p.avi.id, p.shelterAdmin.id]],
    ] as const)
      await db.chatGroupMember.createMany({
        data: users.map((userId) => ({ groupId: g.id, userId, lastReadAt: new Date() })),
      });
    const msgs: [string, string, string, number][] = [
      [yarkon.id, p.avi.id, 'מישהו בגינה עכשיו? אנחנו בדרך עם כדור 🎾', 95],
      [yarkon.id, p.vet.id, 'Careful today, it is hot. Bring water, the tap near the gate is broken.', 80],
      [yarkon.id, p.avi.id, 'תודה! הבאנו בקבוק', 70],
      [goldens.id, p.shelterAdmin.id, 'מפגש גולדנים בשבת ב-9:00 בגינה בירקון, כולם מוזמנים', 300],
      [goldens.id, p.avi.id, 'נגיע! לוקי כבר מתרגש', 240],
    ];
    for (const [groupId, senderId, body, ago] of msgs)
      await db.chatGroupMessage.create({ data: { id: newId(), groupId, senderId, body, createdAt: minutesAgo(ago) } });
    await db.chatGroup.update({ where: { id: yarkon.id }, data: { lastMessageAt: minutesAgo(70) } });
    await db.chatGroup.update({ where: { id: goldens.id }, data: { lastMessageAt: minutesAgo(240) } });
  }

  const dog = await db.pet.findFirst({ where: { ownerId: p.owner.id, species: 'DOG' } });
  if (dog && !(await db.careReminder.count({ where: { petId: dog.id } }))) {
    await db.careReminder.createMany({
      data: [
        { id: newId(), petId: dog.id, kind: 'FLEA_TICK', title: 'Bravecto', everyDays: 90, nextDueAt: daysFromNow(6) },
        { id: newId(), petId: dog.id, kind: 'DEWORMING', title: 'Drontal', everyDays: 90, nextDueAt: daysFromNow(-2) },
        {
          id: newId(),
          petId: dog.id,
          kind: 'NAILS',
          title: 'גזירת ציפורניים',
          everyDays: 30,
          nextDueAt: daysFromNow(12),
        },
      ],
    });
    await db.petWeight.createMany({
      data: [180, 120, 60, 10].map((d, i) => ({
        id: newId(),
        petId: dog.id,
        grams: [24_100, 24_600, 24_300, 23_900][i]!,
        measuredAt: daysFromNow(-d),
      })),
    });
  }
  return { products, trainers: TRAINERS.length, groups };
}

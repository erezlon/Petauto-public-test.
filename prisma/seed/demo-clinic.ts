import type { Deps } from '../../src/deps.js';
import type { PaymentMethod, Sex, Species, TaskKind } from '../../src/generated/prisma/enums.js';
import type { TriageResult } from '../../src/lib/ai/provider.js';
import { createPasswordHasher } from '../../src/lib/auth/passwords.js';
import type { LocalizedText } from '../../src/lib/i18n/index.js';
import { newId } from '../../src/lib/ids.js';
import { localTimeIn } from '../../src/lib/time.js';
import { computeTotals, ensureBillingSettings } from '../../src/modules/billing/service.js';

const DAY_MS = 86_400_000;
const MIN_MS = 60_000;
const REHAVIA_HE = 'מרפאה וטרינרית אלון – רחביה';

// ───────────────────────────── Demo data ────────────────────────────────────

interface OwnerPlan {
  key: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
}

const OWNERS: OwnerPlan[] = [
  {
    key: 'daniel',
    email: 'daniel.mizrahi@example.co.il',
    firstName: 'דניאל',
    lastName: 'מזרחי',
    phone: '+972523456701',
  },
  {
    key: 'shira',
    email: 'shira.friedman@example.co.il',
    firstName: 'שירה',
    lastName: 'פרידמן',
    phone: '+972543456702',
  },
  { key: 'yossi', email: 'yossi.avraham@example.co.il', firstName: 'יוסי', lastName: 'אברהם', phone: '+972503456703' },
  { key: 'michal', email: 'michal.rozen@example.co.il', firstName: 'מיכל', lastName: 'רוזן', phone: '+972533456704' },
  { key: 'tamar', email: 'tamar.bendavid@example.co.il', firstName: 'תמר', lastName: 'בן-דוד', phone: '+972583456705' },
  { key: 'alon', email: 'alon.shapira@example.co.il', firstName: 'אלון', lastName: 'שפירא', phone: '+972526456706' },
  { key: 'rotem', email: 'rotem.hadad@example.co.il', firstName: 'רותם', lastName: 'חדד', phone: '+972546456707' },
  { key: 'amit', email: 'amit.peretz@example.co.il', firstName: 'עמית', lastName: 'פרץ', phone: '+972506456708' },
];

type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'PAID' | 'VOID';

interface VaccinePlan {
  code: string;
  product?: string;
  /** Next due date, in days from today. Default: a year after it was given. */
  dueIn?: number;
}

interface InvoicePlan {
  codes: string[];
  status: InvoiceStatus;
  method?: PaymentMethod;
  /** ISSUED: due date in days from today (default 14 days after the visit). */
  dueIn?: number;
  /** ISSUED: when the owner was last reminded, in days ago. */
  remindedDaysAgo?: number;
  notes?: string;
}

interface VisitPlan {
  daysAgo: number;
  time: string; // HH:mm, clinic local
  reason: string;
  diagnosis: string;
  treatment: string;
  weightGrams: number;
  vaccines?: VaccinePlan[];
  invoice: InvoicePlan;
}

interface PetPlan {
  chip: string;
  owner: string;
  name: string;
  species: Species;
  breed: string;
  sex: Sex;
  neutered: boolean;
  dob: string;
  visits: VisitPlan[];
}

const paid = (codes: string[], method: PaymentMethod, notes?: string): InvoicePlan => ({
  codes,
  status: 'PAID',
  method,
  ...(notes ? { notes } : {}),
});

/**
 * Vaccine due dates (latest dose per pet and vaccine decides the recall):
 *   overdue   — רקסי RABIES (−12 d), טופי FVRCP (−25 d), מקס DHPP (−40 d)
 *   ≤ 30 days — לונה RABIES (+5), נמר FVRCP (+12), בלה LEPTO (+20), במבי RHDV (+28)
 *   later     — everything else
 */
const PETS: PetPlan[] = [
  {
    chip: '376098100000101',
    owner: 'daniel',
    name: 'רקסי',
    species: 'DOG',
    breed: 'Labrador Retriever',
    sex: 'MALE',
    neutered: true,
    dob: '2018-03-12',
    visits: [
      {
        daysAgo: 377,
        time: '09:20',
        reason: 'בדיקה שנתית וחיסון כלבת',
        diagnosis: 'בריא. שיניים עם אבנית קלה.',
        treatment: 'חיסון כלבת. הומלץ על ניקוי שיניים.',
        weightGrams: 31_200,
        vaccines: [{ code: 'RABIES', product: 'Rabisin', dueIn: -12 }],
        invoice: paid(['EXAM', 'RABIES'], 'CARD_DESK'),
      },
      {
        daysAgo: 200,
        time: '10:40',
        reason: 'חיסון משושה וטיפול נגד תולעים',
        diagnosis: 'בריא.',
        treatment: 'חיסון DHPP, טיפול נגד תולעים.',
        weightGrams: 31_800,
        vaccines: [{ code: 'DHPP', product: 'Nobivac DHPPi' }],
        invoice: paid(['EXAM', 'DHPP', 'DEWORM'], 'CASH'),
      },
      {
        daysAgo: 95,
        time: '16:00',
        reason: 'צליעה ברגל אחורית ימין אחרי ריצה',
        diagnosis: 'מתיחת שריר. ללא ממצא בצילום.',
        treatment: 'מנוחה שבועיים, נוגד דלקת 5 ימים.',
        weightGrams: 32_100,
        invoice: paid(['EXAM', 'XRAY', 'MEDS'], 'CARD_ONLINE'),
      },
      {
        daysAgo: 12,
        time: '11:20',
        reason: 'מגרד את האוזן השמאלית',
        diagnosis: 'דלקת אוזן חיצונית קלה.',
        treatment: 'ניקוי אוזן וטיפות 7 ימים.',
        weightGrams: 31_900,
        invoice: paid(['EXAM', 'MEDS'], 'CARD_DESK'),
      },
    ],
  },
  {
    chip: '376098100000102',
    owner: 'shira',
    name: 'לונה',
    species: 'DOG',
    breed: 'Border Collie',
    sex: 'FEMALE',
    neutered: true,
    dob: '2021-07-04',
    visits: [
      {
        daysAgo: 360,
        time: '09:00',
        reason: 'בדיקה שנתית וחיסון כלבת',
        diagnosis: 'בריאה, במשקל תקין.',
        treatment: 'חיסון כלבת.',
        weightGrams: 18_400,
        vaccines: [{ code: 'RABIES', product: 'Rabisin', dueIn: 5 }],
        invoice: paid(['EXAM', 'RABIES'], 'BANK_TRANSFER'),
      },
      {
        daysAgo: 170,
        time: '12:00',
        reason: 'חיסונים: משושה ולפטוספירוזיס',
        diagnosis: 'בריאה.',
        treatment: 'חיסון DHPP ולפטוספירוזיס.',
        weightGrams: 18_900,
        vaccines: [
          { code: 'DHPP', product: 'Nobivac DHPPi' },
          { code: 'LEPTO', product: 'Nobivac L4' },
        ],
        invoice: paid(['EXAM', 'DHPP', 'LEPTO'], 'CARD_DESK'),
      },
      {
        daysAgo: 6,
        time: '17:20',
        reason: 'גירוד ואדמומיות בבטן',
        diagnosis: 'דרמטיטיס אלרגית עונתית.',
        treatment: 'אפוקוול 14 יום, שמפו רפואי.',
        weightGrams: 19_100,
        invoice: { codes: ['EXAM', 'MEDS'], status: 'ISSUED', dueIn: 8 },
      },
    ],
  },
  {
    chip: '376098100000103',
    owner: 'yossi',
    name: 'טופי',
    species: 'CAT',
    breed: 'Scottish Fold',
    sex: 'MALE',
    neutered: true,
    dob: '2020-11-20',
    visits: [
      {
        daysAgo: 520,
        time: '10:00',
        reason: 'חיסון משולש',
        diagnosis: 'בריא.',
        treatment: 'חיסון FVRCP.',
        weightGrams: 4_600,
        vaccines: [{ code: 'FVRCP', product: 'Purevax RCP' }],
        invoice: paid(['EXAM', 'FVRCP'], 'CASH'),
      },
      {
        daysAgo: 390,
        time: '10:20',
        reason: 'בדיקה שנתית וחיסון משולש',
        diagnosis: 'בריא. עלייה קלה במשקל.',
        treatment: 'חיסון FVRCP. הומלץ על מזון דיאטטי.',
        weightGrams: 5_100,
        vaccines: [{ code: 'FVRCP', product: 'Purevax RCP', dueIn: -25 }],
        invoice: paid(['EXAM', 'FVRCP'], 'CARD_DESK'),
      },
      {
        daysAgo: 130,
        time: '08:40',
        reason: 'ריח רע מהפה, אוכל פחות',
        diagnosis: 'דלקת חניכיים ואבנית.',
        treatment: 'ניקוי שיניים בהרדמה, בדיקת דם מקדימה.',
        weightGrams: 5_000,
        invoice: paid(['EXAM', 'BLOOD', 'DENTAL'], 'CARD_ONLINE'),
      },
      {
        daysAgo: 60,
        time: '13:00',
        reason: 'חיסון לוקמיה',
        diagnosis: 'בריא.',
        treatment: 'חיסון FeLV.',
        weightGrams: 4_900,
        vaccines: [{ code: 'FELV', product: 'Purevax FeLV' }],
        invoice: paid(['FELV'], 'CARD_DESK'),
      },
      {
        daysAgo: 34,
        time: '15:40',
        reason: 'משתין מחוץ לארגז החול',
        diagnosis: 'דלקת בדרכי השתן (FLUTD).',
        treatment: 'אנטיביוטיקה, מזון רפואי, ניטור.',
        weightGrams: 4_800,
        invoice: { codes: ['EXAM', 'ULTRASOUND', 'MEDS'], status: 'ISSUED', dueIn: -20, notes: 'תזכורת: טרם שולמה' },
      },
    ],
  },
  {
    chip: '376098100000104',
    owner: 'michal',
    name: 'במבי',
    species: 'RABBIT',
    breed: 'Holland Lop',
    sex: 'FEMALE',
    neutered: false,
    dob: '2023-02-14',
    visits: [
      {
        daysAgo: 337,
        time: '11:00',
        reason: 'בדיקה שנתית וחיסון RHDV',
        diagnosis: 'בריאה. שיניים תקינות.',
        treatment: 'חיסון RHDV.',
        weightGrams: 1_650,
        vaccines: [{ code: 'RHDV', product: 'Filavac VHD K C+V', dueIn: 28 }],
        invoice: paid(['EXAM', 'RHDV'], 'CARD_DESK'),
      },
      {
        daysAgo: 150,
        time: '14:20',
        reason: 'חיסון מיקסומטוזיס וגזירת ציפורניים',
        diagnosis: 'בריאה.',
        treatment: 'חיסון מיקסומטוזיס, גזירת ציפורניים.',
        weightGrams: 1_720,
        vaccines: [{ code: 'MYXOMATOSIS', product: 'Nobivac Myxo-RHD' }],
        invoice: paid(['MYXOMATOSIS', 'NAIL'], 'CASH'),
      },
    ],
  },
  {
    chip: '376098100000105',
    owner: 'tamar',
    name: 'קיווי',
    species: 'BIRD',
    breed: 'African Grey Parrot',
    sex: 'UNKNOWN',
    neutered: false,
    dob: '2015-06-01',
    visits: [
      {
        daysAgo: 470,
        time: '09:40',
        reason: 'בדיקה תקופתית וגזירת ציפורניים',
        diagnosis: 'בריא. נוצות במצב טוב.',
        treatment: 'גזירת ציפורניים ומקור.',
        weightGrams: 480,
        invoice: paid(['EXAM', 'NAIL'], 'CASH'),
      },
      {
        daysAgo: 210,
        time: '10:20',
        reason: 'בדיקת דם שנתית',
        diagnosis: 'ערכים תקינים.',
        treatment: 'ללא.',
        weightGrams: 475,
        invoice: paid(['EXAM', 'BLOOD'], 'BANK_TRANSFER'),
      },
      {
        daysAgo: 300,
        time: '12:40',
        reason: 'מורט נוצות בחזה',
        diagnosis: 'מריטת נוצות התנהגותית; ללא טפילים.',
        treatment: 'העשרה סביבתית, מעקב.',
        weightGrams: 465,
        invoice: paid(['EXAM'], 'CARD_DESK'),
      },
      {
        daysAgo: 180,
        time: '16:40',
        reason: 'מעקב מריטת נוצות',
        diagnosis: 'שיפור ניכר.',
        treatment: 'המשך העשרה.',
        weightGrams: 478,
        invoice: paid(['EXAM'], 'CARD_ONLINE'),
      },
      {
        daysAgo: 80,
        time: '09:00',
        reason: 'גזירת ציפורניים',
        diagnosis: 'בריא.',
        treatment: 'גזירת ציפורניים.',
        weightGrams: 482,
        invoice: paid(['NAIL'], 'CASH'),
      },
      {
        daysAgo: 20,
        time: '13:20',
        reason: 'בדיקה לפני טיסה – אישור בריאות',
        diagnosis: 'בריא, כשיר לטיסה.',
        treatment: 'אישור בריאות.',
        weightGrams: 480,
        invoice: { codes: ['EXAM'], status: 'VOID', notes: 'בוטלה – חויב בטעות (אישור בריאות ללא תשלום)' },
      },
    ],
  },
  {
    chip: '376098100000106',
    owner: 'alon',
    name: 'מקס',
    species: 'DOG',
    breed: 'German Shepherd',
    sex: 'MALE',
    neutered: false,
    dob: '2017-09-09',
    visits: [
      {
        daysAgo: 405,
        time: '08:20',
        reason: 'בדיקה שנתית וחיסון משושה',
        diagnosis: 'קשיות קלה בירכיים.',
        treatment: 'חיסון DHPP. הומלץ על תוסף למפרקים.',
        weightGrams: 38_500,
        vaccines: [{ code: 'DHPP', product: 'Nobivac DHPPi', dueIn: -40 }],
        invoice: paid(['EXAM', 'DHPP'], 'CARD_DESK'),
      },
      {
        daysAgo: 250,
        time: '11:40',
        reason: 'חיסון כלבת ולפטוספירוזיס',
        diagnosis: 'בריא.',
        treatment: 'חיסון כלבת ולפטוספירוזיס.',
        weightGrams: 38_900,
        vaccines: [
          { code: 'RABIES', product: 'Rabisin' },
          { code: 'LEPTO', product: 'Nobivac L4' },
        ],
        invoice: paid(['EXAM', 'RABIES', 'LEPTO'], 'BANK_TRANSFER'),
      },
      {
        daysAgo: 120,
        time: '15:00',
        reason: 'קושי לקום אחרי שכיבה',
        diagnosis: 'דיספלזיה של הירך, דרגה בינונית.',
        treatment: 'צילום ירכיים, נוגד דלקת, פיזיותרפיה.',
        weightGrams: 39_200,
        invoice: paid(['EXAM', 'XRAY', 'MEDS'], 'CARD_ONLINE'),
      },
      {
        daysAgo: 0,
        time: '08:20',
        reason: 'ביקורת ירכיים אחרי פיזיותרפיה',
        diagnosis: 'שיפור בטווח התנועה. כאב קל במישוש שמאל.',
        treatment: 'המשך פיזיותרפיה, התאמת מינון.',
        weightGrams: 38_700,
        invoice: { codes: ['EXAM', 'MEDS'], status: 'DRAFT' },
      },
    ],
  },
  {
    chip: '376098100000107',
    owner: 'rotem',
    name: 'נמר',
    species: 'CAT',
    breed: 'Bengal',
    sex: 'MALE',
    neutered: true,
    dob: '2022-04-18',
    visits: [
      {
        daysAgo: 353,
        time: '10:00',
        reason: 'בדיקה שנתית וחיסון משולש',
        diagnosis: 'בריא, פעיל מאוד.',
        treatment: 'חיסון FVRCP.',
        weightGrams: 5_400,
        vaccines: [{ code: 'FVRCP', product: 'Purevax RCP', dueIn: 12 }],
        invoice: paid(['EXAM', 'FVRCP'], 'CARD_DESK'),
      },
      {
        daysAgo: 18,
        time: '12:20',
        reason: 'הקאות חוזרות',
        diagnosis: 'כדורי פרווה; בדיקת דם תקינה.',
        treatment: 'משחה נגד כדורי פרווה, מזון ייעודי.',
        weightGrams: 5_300,
        invoice: paid(['EXAM', 'BLOOD', 'MEDS'], 'CARD_ONLINE'),
      },
    ],
  },
  {
    chip: '376098100000108',
    owner: 'amit',
    name: 'בלה',
    species: 'DOG',
    breed: 'French Bulldog',
    sex: 'FEMALE',
    neutered: true,
    dob: '2020-01-30',
    visits: [
      {
        daysAgo: 345,
        time: '09:40',
        reason: 'בדיקה שנתית וחיסון לפטוספירוזיס',
        diagnosis: 'בריאה. נשימה רועשת אופיינית לגזע.',
        treatment: 'חיסון לפטוספירוזיס.',
        weightGrams: 11_800,
        vaccines: [{ code: 'LEPTO', product: 'Nobivac L4', dueIn: 20 }],
        invoice: paid(['EXAM', 'LEPTO'], 'CASH'),
      },
      {
        daysAgo: 100,
        time: '10:20',
        reason: 'חיסון משושה וכלבת',
        diagnosis: 'בריאה.',
        treatment: 'חיסון DHPP וכלבת.',
        weightGrams: 12_100,
        vaccines: [
          { code: 'DHPP', product: 'Nobivac DHPPi' },
          { code: 'RABIES', product: 'Rabisin' },
        ],
        invoice: paid(['EXAM', 'DHPP', 'RABIES'], 'CARD_DESK'),
      },
      {
        daysAgo: 3,
        time: '18:00',
        reason: 'נשימה כבדה אחרי טיול בחום',
        diagnosis: 'תסמונת ברכיצפלית; ללא מצוקה בבדיקה.',
        treatment: 'הנחיות: טיולים בשעות קרירות; לשקול ניתוח להרחבת נחיריים.',
        weightGrams: 12_300,
        invoice: { codes: ['EXAM'], status: 'ISSUED', dueIn: 11 },
      },
    ],
  },
  {
    chip: '376098100000109',
    owner: 'daniel',
    name: 'סימבה',
    species: 'CAT',
    breed: 'Domestic Shorthair',
    sex: 'MALE',
    neutered: true,
    dob: '2019-08-08',
    visits: [
      {
        daysAgo: 450,
        time: '11:20',
        reason: 'חיסון משולש',
        diagnosis: 'בריא.',
        treatment: 'חיסון FVRCP.',
        weightGrams: 4_300,
        vaccines: [{ code: 'FVRCP', product: 'Purevax RCP' }],
        invoice: paid(['EXAM', 'FVRCP'], 'CARD_DESK'),
      },
      {
        daysAgo: 90,
        time: '13:40',
        reason: 'בדיקה שנתית, חיסון משולש וכלבת',
        diagnosis: 'בריא.',
        treatment: 'חיסון FVRCP וכלבת.',
        weightGrams: 4_500,
        vaccines: [
          { code: 'FVRCP', product: 'Purevax RCP' },
          { code: 'RABIES', product: 'Purevax Rabies' },
        ],
        invoice: paid(['EXAM', 'FVRCP', 'RABIES'], 'CASH'),
      },
      {
        daysAgo: 15,
        time: '09:20',
        reason: 'פצע בצוואר אחרי קטטה',
        diagnosis: 'מורסה קטנה.',
        treatment: 'ניקוז, אנטיביוטיקה 7 ימים.',
        weightGrams: 4_400,
        invoice: { codes: ['EXAM', 'MEDS'], status: 'ISSUED', dueIn: -1, remindedDaysAgo: 1 },
      },
    ],
  },
  {
    chip: '376098100000110',
    owner: 'michal',
    name: "צ'רלי",
    species: 'DOG',
    breed: 'Golden Retriever',
    sex: 'MALE',
    neutered: true,
    dob: '2016-12-25',
    visits: [
      {
        daysAgo: 480,
        time: '09:00',
        reason: 'חיסונים שנתיים',
        diagnosis: 'בריא.',
        treatment: 'חיסון כלבת ומשושה.',
        weightGrams: 33_000,
        vaccines: [
          { code: 'RABIES', product: 'Rabisin' },
          { code: 'DHPP', product: 'Nobivac DHPPi' },
        ],
        invoice: paid(['EXAM', 'RABIES', 'DHPP'], 'CARD_DESK'),
      },
      {
        daysAgo: 200,
        time: '14:00',
        reason: 'ניקוי שיניים',
        diagnosis: 'אבנית בינונית, חניכיים תקינות.',
        treatment: 'ניקוי שיניים בהרדמה.',
        weightGrams: 33_400,
        invoice: paid(['BLOOD', 'DENTAL'], 'CARD_ONLINE'),
      },
      {
        daysAgo: 115,
        time: '10:40',
        reason: 'חיסונים שנתיים ושעלת המכלאות לפני פנסיון',
        diagnosis: 'בריא.',
        treatment: 'חיסון כלבת, משושה ושעלת המכלאות.',
        weightGrams: 33_100,
        vaccines: [
          { code: 'RABIES', product: 'Rabisin' },
          { code: 'DHPP', product: 'Nobivac DHPPi' },
          { code: 'BORDETELLA', product: 'Nobivac KC' },
        ],
        invoice: paid(['EXAM', 'RABIES', 'DHPP', 'BORDETELLA'], 'OTHER', 'שולם בביט'),
      },
      {
        daysAgo: 8,
        time: '11:00',
        reason: 'בדיקת כלב מבוגר – בדיקת דם',
        diagnosis: 'ערכי כליות בגבול העליון; מעקב.',
        treatment: 'מזון כלייתי, בדיקה חוזרת בעוד 3 חודשים.',
        weightGrams: 32_600,
        invoice: { codes: ['EXAM', 'BLOOD'], status: 'DRAFT' },
      },
    ],
  },
];

/** Codes the visits above bill that prisma/seed/billing.ts does not carry (vaccine codes match records/vaccines.ts). */
const EXTRA_PRICE_ITEMS: { code: string; name: LocalizedText; ils: number; sortOrder: number }[] = [
  {
    code: 'LEPTO',
    name: { he: 'חיסון לפטוספירוזיס', en: 'Leptospirosis vaccine', ar: 'لقاح داء البريميات' },
    ils: 110,
    sortOrder: 23,
  },
  {
    code: 'BORDETELLA',
    name: { he: 'חיסון שעלת המכלאות', en: 'Bordetella vaccine', ar: 'لقاح السعال الديكي للكلاب' },
    ils: 95,
    sortOrder: 24,
  },
  {
    code: 'FELV',
    name: { he: 'חיסון לוקמיה לחתולים', en: 'FeLV vaccine', ar: 'لقاح لوكيميا القطط' },
    ils: 150,
    sortOrder: 25,
  },
  {
    code: 'RHDV',
    name: { he: 'חיסון RHDV לארנבים', en: 'RHDV vaccine (rabbit)', ar: 'لقاح RHDV للأرانب' },
    ils: 140,
    sortOrder: 26,
  },
  {
    code: 'MYXOMATOSIS',
    name: { he: 'חיסון מיקסומטוזיס', en: 'Myxomatosis vaccine', ar: 'لقاح الورام المخاطي' },
    ils: 130,
    sortOrder: 27,
  },
  {
    code: 'DENTAL',
    name: { he: 'ניקוי שיניים בהרדמה', en: 'Dental cleaning (anaesthesia)', ar: 'تنظيف الأسنان تحت التخدير' },
    ils: 650,
    sortOrder: 70,
  },
  {
    code: 'ULTRASOUND',
    name: { he: 'אולטרסאונד', en: 'Ultrasound', ar: 'تصوير بالموجات فوق الصوتية' },
    ils: 380,
    sortOrder: 55,
  },
  { code: 'MEDS', name: { he: 'תרופות', en: 'Medication', ar: 'أدوية' }, ils: 85, sortOrder: 80 },
];

interface TaskPlan {
  dueIn: number | null;
  kind: TaskKind;
  assignee: 'vet' | 'manager';
  pet?: string; // chip
  title: string;
  details?: string;
  doneDaysAgo?: number;
}

const TASKS: TaskPlan[] = [
  {
    dueIn: -4,
    kind: 'CALL',
    assignee: 'manager',
    pet: '376098100000103',
    title: 'להתקשר ליוסי אברהם – חשבונית פתוחה 20 יום',
    details: 'FLUTD, ביקור לפני חודש. להציע פריסה.',
  },
  {
    dueIn: -1,
    kind: 'RECALL',
    assignee: 'vet',
    pet: '376098100000101',
    title: 'ריקול חיסון כלבת – רקסי',
    details: 'RABIES',
  },
  {
    dueIn: 0,
    kind: 'FOLLOW_UP',
    assignee: 'vet',
    pet: '376098100000106',
    title: 'מעקב ירכיים אחרי פיזיותרפיה – מקס',
    details: 'לעדכן את תוכנית הטיפול לפי הביקור של היום.',
  },
  {
    dueIn: 0,
    kind: 'CALL',
    assignee: 'manager',
    pet: '376098100000102',
    title: 'לאשר הגעה לתור מחר – לונה',
    details: 'חיסון כלבת מתקרב (בעוד 5 ימים).',
  },
  {
    dueIn: 2,
    kind: 'RECALL',
    assignee: 'manager',
    pet: '376098100000107',
    title: 'ריקול חיסון משולש – נמר',
    details: 'FVRCP',
  },
  {
    dueIn: 4,
    kind: 'OTHER',
    assignee: 'vet',
    title: 'לעדכן פרוטוקול חיסוני ארנבים (RHDV2)',
    details: 'לבדוק זמינות Filavac במלאי.',
  },
  {
    dueIn: 6,
    kind: 'FOLLOW_UP',
    assignee: 'vet',
    pet: '376098100000108',
    title: 'מעקב נשימה – בלה',
    details: 'לשוחח על ניתוח להרחבת נחיריים.',
  },
  { dueIn: 14, kind: 'OTHER', assignee: 'manager', title: 'הזמנת מלאי: FVRCP ו-RHDV', details: '20 מנות מכל אחד.' },
  {
    dueIn: -6,
    kind: 'CALL',
    assignee: 'manager',
    pet: '376098100000104',
    title: 'תזכורת חיסון RHDV לבעלים – במבי',
    doneDaysAgo: 5,
  },
];

const NOTES: { pet: string; body: string; pinned: boolean; author: 'vet' | 'manager' }[] = [
  {
    pet: '376098100000106',
    body: 'רגיש במישוש ירך שמאל – להרים לשולחן בעדינות ובשניים. הבעלים מעדיף הודעת וואטסאפ על פני שיחה.',
    pinned: true,
    author: 'vet',
  },
  {
    pet: '376098100000103',
    body: 'חתול לחוץ במרפאה – להפעיל פרומון (Feliway) בחדר רבע שעה לפני הבדיקה ולשקול ביקור בסוף היום.',
    pinned: true,
    author: 'vet',
  },
  {
    pet: '376098100000102',
    body: 'אלרגיה עונתית – מגיבה טוב לאפוקוול. לבדוק עור ואוזניים בכל ביקור באביב.',
    pinned: false,
    author: 'vet',
  },
  {
    pet: '376098100000105',
    body: 'מריטת נוצות בעבר – לשאול על שינויים בבית (מעבר דירה, שעות לבד).',
    pinned: false,
    author: 'vet',
  },
  {
    pet: '376098100000108',
    body: 'ברכיצפלית – לא להרדים ללא הערכה מקדימה; חמצן זמין בחדר.',
    pinned: false,
    author: 'vet',
  },
  { pet: '376098100000104', body: 'הבעלים מבקשת תזכורת SMS יומיים לפני כל תור.', pinned: false, author: 'manager' },
];

const TRIAGE_DESCRIPTION =
  'רועה גרמני בן 9, זכר לא מסורס, 38.7 ק"ג. קושי לקום אחרי שכיבה ממושכת, צליעה דו-צדדית אחורית המחמירה אחרי מאמץ. ' +
  'כאב קל במישוש ירך שמאל, טווח תנועה מופחת בפשיטה. ללא חום, תיאבון תקין. צילום לפני 4 חודשים: דיספלזיה בינונית של הירכיים.';

const TRIAGE_RESULT: TriageResult = {
  summary:
    'כלב רועה גרמני מבוגר עם צליעה אחורית דו-צדדית כרונית, המחמירה אחרי מאמץ, על רקע דיספלזיה ידועה של הירכיים. ' +
    'הכאב ממוקד לירך שמאל וטווח התנועה מופחת, ללא סימנים סיסטמיים.',
  urgency: 'soon',
  urgencyReason: 'מצב כרוני מתקדם ללא סימני חירום; ראוי להעריך את הטיפול בכאב ולשלול החמרה מבנית בשבועות הקרובים.',
  differentials: [
    {
      name: 'דיספלזיה של הירך עם אוסטאוארתריטיס משנית',
      likelihood: 'high',
      why: 'אבחנה ידועה בצילום, דפוס כאב אחרי מאמץ, גיל וגזע.',
    },
    {
      name: 'קרע חלקי ברצועה הצולבת הקדמית',
      likelihood: 'medium',
      why: 'צליעה אחורית בכלב גדול; יש לבדוק יציבות הברך (drawer test).',
    },
    { name: 'מיאלופתיה ניוונית', likelihood: 'low', why: 'גזע נוטה; אך כאב במישוש מתאים פחות לתהליך נוירולוגי טהור.' },
    {
      name: 'ספונדילוזיס מותנית-עצית',
      likelihood: 'low',
      why: 'קושי לקום יכול לנבוע מהגב; לבדוק כאב במישוש עמוד השדרה.',
    },
  ],
  redFlags: ['איבוד שליטה על סוגרים', 'חולשה נוירולוגית מתקדמת או גרירת רגליים', 'כאב חריף פתאומי ללא נשיאת משקל'],
  suggestedWorkup: [
    'בדיקה אורתופדית מלאה כולל בדיקת ברכיים',
    'צילום ירכיים וברכיים השוואתי',
    'בדיקה נוירולוגית בסיסית (פרופריוצפציה)',
    'בדיקת דם לפני התאמת נוגדי דלקת',
  ],
  questionsToAsk: [
    'האם הצליעה החמירה בחודש האחרון?',
    'האם יש גרירת ציפורניים?',
    'איך הכלב מגיב לתוסף למפרקים ולפיזיותרפיה?',
  ],
  imageFindings: ['לא צורפו תמונות'],
  notes: 'סיוע AI לווטרינר בלבד; אינו מחליף בדיקה קלינית. ההמלצות מבוססות על התיאור והרשומה.',
};

// ───────────────────────────── Time helpers ─────────────────────────────────

/** YYYY-MM-DD shifted by whole days. */
const shiftDate = (date: string, days: number) =>
  new Date(new Date(`${date}T00:00:00Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);

/** The instant at which a clinic-local wall-clock time happens (handles daylight saving). */
function zoned(date: string, time: string, timeZone: string): Date {
  const guess = new Date(`${date}T${time}:00Z`);
  const local = localTimeIn(guess, timeZone);
  const asUtc = new Date(`${local.date}T${local.time}:00Z`).getTime();
  return new Date(guess.getTime() - (asUtc - guess.getTime()));
}

/** Date-only column value (UTC midnight of the local date). */
const dateColumn = (date: string) => new Date(`${date}T00:00:00Z`);

const addMinutes = (d: Date, minutes: number) => new Date(d.getTime() + minutes * MIN_MS);

/**
 * A rich, idempotent demo for the Rehavia clinic: 8 more owners with 10 pets
 * of mixed species, 2–6 visits each over the last 18 months, invoices in every
 * state, clinic notes and tasks, one AI triage note, and appointments around
 * "today" in the clinic's time zone. Upserts people, pets, grants and price
 * items by their unique keys; the dated data is created once (skipped while
 * any of the demo pets has a visit), so re-running changes nothing.
 */
export async function seedDemoClinic(
  { db, cipher, config }: Pick<Deps, 'db' | 'cipher' | 'config'>,
  people: { vet: { id: string }; manager: { id: string }; password: string },
) {
  const clinic = await db.clinic.findFirstOrThrow({ where: { name: { path: ['he'], equals: REHAVIA_HE } } });
  const tz = clinic.timeZone;
  const now = new Date();
  const today = localTimeIn(now, tz).date;
  const at = (daysFromToday: number, time: string) => zoned(shiftDate(today, daysFromToday), time, tz);

  // People and pets (upserted by e-mail / microchip).
  const passwordHash = await createPasswordHasher('standard').hash(people.password);
  const owners = new Map<string, { id: string }>();
  for (const o of OWNERS) {
    const user = await db.user.upsert({
      where: { email: o.email },
      update: {},
      create: {
        id: newId(),
        email: o.email,
        passwordHash,
        emailVerified: new Date(),
        firstName: o.firstName,
        lastName: o.lastName,
        phoneE164: o.phone,
        locale: 'he',
        consents: {
          create: [
            { id: newId(), type: 'TERMS_OF_SERVICE', version: config.TERMS_VERSION, granted: true },
            { id: newId(), type: 'PRIVACY_POLICY', version: config.PRIVACY_POLICY_VERSION, granted: true },
          ],
        },
      },
    });
    owners.set(o.key, user);
    const consent = await db.consent.findFirst({
      where: { userId: user.id, type: 'MEDICAL_DATA_PROCESSING' },
      orderBy: { createdAt: 'desc' },
    });
    if (!consent?.granted) {
      await db.consent.create({
        data: {
          id: newId(),
          userId: user.id,
          type: 'MEDICAL_DATA_PROCESSING',
          version: config.PRIVACY_POLICY_VERSION,
          granted: true,
        },
      });
    }
  }
  const pets = new Map<string, { id: string; ownerId: string; plan: PetPlan }>();
  for (const p of PETS) {
    const owner = owners.get(p.owner)!;
    const pet = await db.pet.upsert({
      where: { microchipNumber: p.chip },
      update: {},
      create: {
        id: newId(),
        ownerId: owner.id,
        name: p.name,
        species: p.species,
        breed: p.breed,
        sex: p.sex,
        neutered: p.neutered,
        dateOfBirth: new Date(p.dob),
        microchipNumber: p.chip,
      },
    });
    pets.set(p.chip, { id: pet.id, ownerId: owner.id, plan: p });
    const grant = await db.petAccessGrant.findFirst({
      where: {
        petId: pet.id,
        clinicId: clinic.id,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
    });
    if (!grant) {
      await db.petAccessGrant.create({
        data: { id: newId(), petId: pet.id, clinicId: clinic.id, grantedById: owner.id, canWrite: true },
      });
    }
  }

  // Price items the visits bill.
  await ensureBillingSettings(db, clinic.id);
  for (const item of EXTRA_PRICE_ITEMS) {
    await db.clinicPriceItem.upsert({
      where: { clinicId_code: { clinicId: clinic.id, code: item.code } },
      update: {},
      create: {
        id: newId(),
        clinicId: clinic.id,
        code: item.code,
        name: item.name,
        unitPriceAgorot: item.ils * 100,
        sortOrder: item.sortOrder,
      },
    });
  }

  const petIds = [...pets.values()].map((p) => p.id);
  const alreadySeeded = (await db.visit.count({ where: { petId: { in: petIds } } })) > 0;
  const created = { visits: 0, vaccinations: 0, invoices: 0, notes: 0, tasks: 0, triageNotes: 0, appointments: 0 };

  if (!alreadySeeded) {
    // Online booking with 20-minute slots, set once: what the manager changes later stays.
    await db.clinic.update({ where: { id: clinic.id }, data: { onlineBooking: true, slotMinutes: 20 } });
    const priceItems = await db.clinicPriceItem.findMany({ where: { clinicId: clinic.id } });
    const byCode = new Map(priceItems.map((i) => [i.code, i]));
    const linesFor = (codes: string[]) =>
      codes.map((code, i) => {
        const item = byCode.get(code);
        if (!item) throw new Error(`demo seed: no price item ${code}`);
        return {
          id: newId(),
          priceItemId: item.id,
          description: (item.name as LocalizedText).he,
          quantity: 1,
          unitPriceAgorot: item.unitPriceAgorot,
          vatRateBps: item.vatRateBps,
          totalAgorot: item.unitPriceAgorot,
          sortOrder: i,
        };
      });

    // Visits (encrypted like the records service does), vaccinations and weights.
    const earlierToday = new Date(
      Math.max(at(0, '00:05').getTime(), Math.min(at(0, '08:20').getTime(), now.getTime() - 30 * MIN_MS)),
    );
    const visits: { id: string; petId: string; ownerId: string; visitedAt: Date; plan: VisitPlan; chip: string }[] = [];
    for (const { id: petId, ownerId, plan } of pets.values()) {
      for (const v of plan.visits) {
        const visitedAt = v.daysAgo === 0 ? earlierToday : at(-v.daysAgo, v.time);
        const id = newId();
        const slot = (field: string) => ({ petId, field: `Visit.${field}`, recordId: id });
        const [reasonEnc, diagnosisEnc, treatmentEnc] = await Promise.all([
          cipher.encrypt(slot('reason'), v.reason),
          cipher.encrypt(slot('diagnosis'), v.diagnosis),
          cipher.encrypt(slot('treatment'), v.treatment),
        ]);
        await db.visit.create({
          data: {
            id,
            petId,
            clinicId: clinic.id,
            vetId: people.vet.id,
            visitedAt,
            reasonEnc,
            diagnosisEnc,
            treatmentEnc,
            weightGrams: v.weightGrams,
            createdAt: visitedAt,
            vaccinations: {
              createMany: {
                data: (v.vaccines ?? []).map((vac) => ({
                  id: newId(),
                  petId,
                  vaccineCode: vac.code,
                  productName: vac.product ?? null,
                  batchNumber: `DEMO-${vac.code.slice(0, 3)}-${String(v.daysAgo).padStart(3, '0')}`,
                  administeredAt: visitedAt,
                  nextDueAt:
                    vac.dueIn === undefined ? new Date(visitedAt.getTime() + 365 * DAY_MS) : at(vac.dueIn, v.time),
                })),
              },
            },
          },
        });
        await db.petWeight.create({
          data: { id: newId(), petId, grams: v.weightGrams, measuredAt: dateColumn(shiftDate(today, -v.daysAgo)) },
        });
        created.visits++;
        created.vaccinations += v.vaccines?.length ?? 0;
        visits.push({ id, petId, ownerId, visitedAt, plan: v, chip: plan.chip });
      }
    }

    // Invoices: one per visit, numbered in the order they were issued.
    const issued = visits
      .filter((v) => v.plan.invoice.status !== 'DRAFT')
      .sort((a, b) => a.visitedAt.getTime() - b.visitedAt.getTime());
    const drafts = visits.filter((v) => v.plan.invoice.status === 'DRAFT');
    const methods: PaymentMethod[] = ['CARD_DESK', 'CASH', 'BANK_TRANSFER', 'CARD_ONLINE', 'OTHER'];
    let paidIndex = 0;
    for (const v of [...issued, ...drafts]) {
      const inv = v.plan.invoice;
      const lines = linesFor(inv.codes);
      let number: number | null = null;
      if (inv.status !== 'DRAFT') {
        const { nextNumber } = await db.clinicBilling.update({
          where: { clinicId: clinic.id },
          data: { nextNumber: { increment: 1 } },
          select: { nextNumber: true },
        });
        number = nextNumber - 1;
      }
      const issuedAt = inv.status === 'DRAFT' ? null : addMinutes(v.visitedAt, 25);
      const dueDate = inv.dueIn !== undefined ? shiftDate(today, inv.dueIn) : shiftDate(today, -v.plan.daysAgo + 14);
      const paidAt =
        inv.status === 'PAID' && issuedAt
          ? new Date(Math.min(issuedAt.getTime() + (paidIndex % 4) * DAY_MS + 2 * 3_600_000, now.getTime() - MIN_MS))
          : null;
      if (inv.status === 'PAID') paidIndex++;
      await db.invoice.create({
        data: {
          id: newId(),
          clinicId: clinic.id,
          petId: v.petId,
          ownerId: v.ownerId,
          visitId: v.id,
          createdById: people.vet.id,
          number,
          status: inv.status,
          notes: inv.notes ?? null,
          issuedAt,
          dueAt: issuedAt ? dateColumn(dueDate) : null,
          paidAt,
          paymentMethod: inv.status === 'PAID' ? (inv.method ?? methods[paidIndex % methods.length]!) : null,
          remindedAt: inv.remindedDaysAgo !== undefined ? new Date(now.getTime() - inv.remindedDaysAgo * DAY_MS) : null,
          createdAt: v.visitedAt,
          ...computeTotals(lines),
          lines: { createMany: { data: lines } },
        },
      });
      created.invoices++;
    }

    // Clinic notes (encrypted under the pet's key) and tasks.
    for (const n of NOTES) {
      const pet = pets.get(n.pet)!;
      const id = newId();
      await db.clinicNote.create({
        data: {
          id,
          clinicId: clinic.id,
          petId: pet.id,
          authorId: n.author === 'vet' ? people.vet.id : people.manager.id,
          pinned: n.pinned,
          bodyEnc: await cipher.encrypt({ petId: pet.id, field: 'ClinicNote.body', recordId: id }, n.body),
        },
      });
      created.notes++;
    }
    await db.clinicTask.createMany({
      data: TASKS.map((t) => ({
        id: newId(),
        clinicId: clinic.id,
        petId: t.pet ? pets.get(t.pet)!.id : null,
        createdById: t.assignee === 'vet' ? people.manager.id : people.vet.id,
        assigneeId: t.assignee === 'vet' ? people.vet.id : people.manager.id,
        kind: t.kind,
        title: t.title,
        details: t.details ?? null,
        dueAt: t.dueIn === null ? null : dateColumn(shiftDate(today, t.dueIn)),
        status: t.doneDaysAgo !== undefined ? ('DONE' as const) : ('OPEN' as const),
        doneAt: t.doneDaysAgo !== undefined ? new Date(now.getTime() - t.doneDaysAgo * DAY_MS) : null,
      })),
    });
    created.tasks += TASKS.length;

    // One AI triage note on מקס, labelled as seed output.
    {
      const pet = pets.get('376098100000106')!;
      const id = newId();
      const slot = (field: 'description' | 'result') => ({ petId: pet.id, field: `TriageNote.${field}`, recordId: id });
      const [descriptionEnc, resultEnc] = await Promise.all([
        cipher.encrypt(slot('description'), TRIAGE_DESCRIPTION),
        cipher.encrypt(slot('result'), JSON.stringify(TRIAGE_RESULT)),
      ]);
      await db.triageNote.create({
        data: {
          id,
          petId: pet.id,
          clinicId: clinic.id,
          vetId: people.vet.id,
          descriptionEnc,
          resultEnc,
          imageKeys: [],
          urgency: TRIAGE_RESULT.urgency,
          model: 'seed',
          createdAt: new Date(now.getTime() - 120 * DAY_MS + 3_600_000),
        },
      });
      created.triageNotes++;
    }

    // Appointments around today, in the clinic's time zone.
    const slotLen = 20; // the slot length set above
    const byChip = (chip: string) => pets.get(chip)!;
    type ApptStatus = 'REQUESTED' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';
    const appointments: {
      chip: string;
      startsAt: Date;
      status: ApptStatus;
      reason: string;
      byOwner?: boolean;
      visitId?: string;
      cancelReason?: string;
    }[] = [];

    // Today: the completed one is the visit recorded earlier today.
    const todayVisit = visits.find((v) => v.plan.daysAgo === 0)!;
    appointments.push({
      chip: todayVisit.chip,
      startsAt: todayVisit.visitedAt,
      status: 'COMPLETED',
      reason: 'ביקורת ירכיים',
      visitId: todayVisit.id,
    });
    const noShowAt = new Date(
      Math.max(at(0, '00:25').getTime(), Math.min(at(0, '09:20').getTime(), now.getTime() - 10 * MIN_MS)),
    );
    appointments.push({
      chip: '376098100000107',
      startsAt: noShowAt,
      status: 'NO_SHOW',
      reason: 'חיסון משולש (FVRCP)',
      byOwner: true,
    });
    // The next hours: round "now" up to the next slot and keep the rest of today.
    const dayStart = at(0, '08:00').getTime();
    const dayEnd = at(0, '19:00').getTime();
    let base = Math.max(now.getTime(), dayStart);
    base = Math.ceil(base / (slotLen * MIN_MS)) * slotLen * MIN_MS;
    const nextSlots = [60, 140, 200].map((m) => base + m * MIN_MS);
    if (nextSlots[2]! > dayEnd) {
      // Late in the day: fit them into the last slots of the day.
      for (let i = 0; i < 3; i++) nextSlots[i] = dayEnd - (3 - i) * 2 * slotLen * MIN_MS;
    }
    appointments.push({
      chip: '376098100000102',
      startsAt: new Date(nextSlots[0]!),
      status: 'CONFIRMED',
      reason: 'חיסון כלבת שנתי',
    });
    appointments.push({
      chip: '376098100000108',
      startsAt: new Date(nextSlots[1]!),
      status: 'CONFIRMED',
      reason: 'מעקב נשימה',
      byOwner: true,
    });
    appointments.push({
      chip: '376098100000103',
      startsAt: new Date(nextSlots[2]!),
      status: 'REQUESTED',
      reason: 'ביקורת אחרי דלקת בדרכי השתן',
      byOwner: true,
    });

    // The coming week (Saturdays skipped).
    const week: [number, string, string, ApptStatus, string, boolean][] = [
      [1, '10:00', '376098100000101', 'CONFIRMED', 'חיסון כלבת (באיחור)', false],
      [2, '11:20', '376098100000104', 'REQUESTED', 'חיסון RHDV', true],
      [3, '09:40', '376098100000105', 'CONFIRMED', 'גזירת ציפורניים ומקור', true],
      [4, '16:00', '376098100000109', 'CONFIRMED', 'ביקורת פצע', false],
      [5, '12:20', '376098100000110', 'REQUESTED', 'בדיקת דם חוזרת', true],
      [6, '10:40', '376098100000107', 'CONFIRMED', 'חיסון משולש – תור חדש', false],
    ];
    for (const [days, time, chip, status, reason, byOwner] of week) {
      let d = days;
      if (localTimeIn(at(d, time), tz).dayOfWeek === 6) d += 1;
      appointments.push({ chip, startsAt: at(d, time), status, reason, byOwner });
    }
    // One cancelled yesterday.
    appointments.push({
      chip: '376098100000110',
      startsAt: at(-1, '15:00'),
      status: 'CANCELLED',
      reason: 'בדיקת דם חוזרת',
      byOwner: true,
      cancelReason: 'הבעלים ביקשה לדחות בשבוע',
    });
    // Ten past visits that were booked appointments.
    const pastVisits = visits
      .filter((v) => v.plan.daysAgo >= 3 && v.plan.daysAgo <= 250)
      .sort((a, b) => b.visitedAt.getTime() - a.visitedAt.getTime())
      .slice(0, 10);
    for (const v of pastVisits) {
      appointments.push({
        chip: v.chip,
        startsAt: v.visitedAt,
        status: 'COMPLETED',
        reason: v.plan.reason.split(' – ')[0]!.slice(0, 60),
        visitId: v.id,
      });
    }

    await db.appointment.createMany({
      data: appointments.map((a) => {
        const pet = byChip(a.chip);
        return {
          id: newId(),
          clinicId: clinic.id,
          petId: pet.id,
          ownerId: pet.ownerId,
          vetId: a.status === 'REQUESTED' ? null : people.vet.id,
          bookedById: a.byOwner ? pet.ownerId : people.manager.id,
          bookedByStaff: !a.byOwner,
          startsAt: a.startsAt,
          endsAt: addMinutes(a.startsAt, slotLen),
          reason: a.reason,
          status: a.status,
          cancelReason: a.cancelReason ?? null,
          visitId: a.visitId ?? null,
          remindedAt: a.startsAt.getTime() < now.getTime() ? new Date(a.startsAt.getTime() - DAY_MS) : null,
          createdAt: new Date(Math.min(a.startsAt.getTime() - 3 * DAY_MS, now.getTime())),
        };
      }),
    });
    created.appointments += appointments.length;
  }

  // Clinic-wide totals, for the demo script.
  const [patients, visitsTotal, invoicesByStatus, tasksTotal, appointmentsByStatus] = await Promise.all([
    db.petAccessGrant.count({
      where: {
        clinicId: clinic.id,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        pet: { deletedAt: null },
      },
    }),
    db.visit.count({ where: { clinicId: clinic.id, status: 'FINAL' } }),
    db.invoice.groupBy({ by: ['status'], where: { clinicId: clinic.id }, _count: { _all: true } }),
    db.clinicTask.count({ where: { clinicId: clinic.id } }),
    db.appointment.groupBy({ by: ['status'], where: { clinicId: clinic.id }, _count: { _all: true } }),
  ]);
  const tally = (rows: { status: string; _count: { _all: number } }[]) =>
    Object.fromEntries(rows.sort((a, b) => a.status.localeCompare(b.status)).map((r) => [r.status, r._count._all]));
  return {
    created: alreadySeeded ? 'nothing (already seeded)' : created,
    clinic: {
      timeZone: tz,
      today,
      patients,
      visits: visitsTotal,
      invoices: tally(invoicesByStatus),
      tasks: tasksTotal,
      appointments: tally(appointmentsByStatus),
    },
  };
}

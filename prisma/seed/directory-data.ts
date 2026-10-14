// Seed data for the clinic directory. ALL CLINICS ARE FICTIONAL: the brand
// names are invented and the phone numbers are placeholders. Coordinates are
// real neighbourhood centres so "near me" behaves realistically.
import type { LocalizedText } from '../../src/lib/i18n/index.js';

export const SERVICES: { code: string; category: string; name: LocalizedText }[] = [
  {
    code: 'GENERAL_CHECKUP',
    category: 'PREVENTIVE',
    name: { he: 'בדיקה כללית', en: 'General check-up', ar: 'فحص عام' },
  },
  { code: 'VACCINATION', category: 'PREVENTIVE', name: { he: 'חיסונים', en: 'Vaccinations', ar: 'تطعيمات' } },
  { code: 'MICROCHIPPING', category: 'PREVENTIVE', name: { he: 'השתלת שבב', en: 'Microchipping', ar: 'زرع شريحة' } },
  { code: 'SPAY_NEUTER', category: 'SURGERY', name: { he: 'עיקור וסירוס', en: 'Spay / neuter', ar: 'تعقيم وإخصاء' } },
  { code: 'SURGERY', category: 'SURGERY', name: { he: 'ניתוחים', en: 'Surgery', ar: 'جراحة' } },
  { code: 'DENTAL', category: 'DENTAL', name: { he: 'רפואת שיניים', en: 'Dental care', ar: 'طب الأسنان' } },
  {
    code: 'IMAGING',
    category: 'DIAGNOSTICS',
    name: { he: 'צילום רנטגן ואולטרסאונד', en: 'X-ray & ultrasound', ar: 'أشعة سينية وموجات فوق صوتية' },
  },
  { code: 'LAB', category: 'DIAGNOSTICS', name: { he: 'בדיקות מעבדה', en: 'Lab tests', ar: 'فحوصات مخبرية' } },
  { code: 'EMERGENCY', category: 'EMERGENCY', name: { he: 'חירום 24/7', en: '24/7 emergency', ar: 'طوارئ 24/7' } },
  { code: 'EXOTICS', category: 'SPECIALTY', name: { he: 'חיות אקזוטיות', en: 'Exotic animals', ar: 'حيوانات غريبة' } },
  { code: 'BEHAVIOR', category: 'SPECIALTY', name: { he: 'התנהגות', en: 'Behaviour', ar: 'السلوك' } },
  { code: 'HOME_VISIT', category: 'SPECIALTY', name: { he: 'ביקור בית', en: 'Home visits', ar: 'زيارات منزلية' } },
];

const CITIES = {
  jerusalem: { he: 'ירושלים', en: 'Jerusalem', ar: 'القدس' },
  'tel-aviv-yafo': { he: 'תל אביב-יפו', en: 'Tel Aviv-Yafo', ar: 'تل أبيب - يافا' },
  haifa: { he: 'חיפה', en: 'Haifa', ar: 'حيفا' },
} satisfies Record<string, LocalizedText>;

type Hours = { dayOfWeek: number; opensAt: string; closesAt: string }[];

// Typical Israeli split shift: Sun-Thu 09-13 & 16-20, Fri 09-13, Sat closed.
const SPLIT: Hours = [
  ...[0, 1, 2, 3, 4].flatMap((d) => [
    { dayOfWeek: d, opensAt: '09:00', closesAt: '13:00' },
    { dayOfWeek: d, opensAt: '16:00', closesAt: '20:00' },
  ]),
  { dayOfWeek: 5, opensAt: '09:00', closesAt: '13:00' },
];
// Continuous day, open Saturday evening after Shabbat.
const CONTINUOUS: Hours = [
  ...[0, 1, 2, 3, 4].map((d) => ({ dayOfWeek: d, opensAt: '08:00', closesAt: '19:00' })),
  { dayOfWeek: 5, opensAt: '08:00', closesAt: '14:00' },
  { dayOfWeek: 6, opensAt: '19:00', closesAt: '22:00' },
];
// Includes Friday afternoon, closed Sunday (common in mixed/Arab neighbourhoods).
const MON_SAT: Hours = [1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, opensAt: '09:00', closesAt: '18:00' }));

const BASIC = ['GENERAL_CHECKUP', 'VACCINATION', 'MICROCHIPPING'];
const FULL = [...BASIC, 'SPAY_NEUTER', 'SURGERY', 'DENTAL', 'IMAGING', 'LAB'];
const ER = [...FULL, 'EMERGENCY'];

export interface SeedClinic {
  name: LocalizedText;
  address: LocalizedText;
  citySlug: keyof typeof CITIES;
  phone: string;
  location: { lat: number; lng: number };
  is24h?: boolean;
  hours: Hours;
  services: string[];
}

export const CLINICS: SeedClinic[] = [
  // ── Jerusalem ──
  {
    name: {
      he: 'מרפאה וטרינרית אלון – רחביה',
      en: 'Alon Veterinary Clinic – Rehavia',
      ar: 'عيادة ألون البيطرية – رحافيا',
    },
    address: { he: 'רחוב רמב"ן 12, ירושלים', en: '12 Ramban St, Jerusalem', ar: 'شارع رامبان 12، القدس' },
    citySlug: 'jerusalem',
    phone: '02-500-0101',
    location: { lat: 31.7735, lng: 35.2125 },
    hours: SPLIT,
    services: [...BASIC, 'DENTAL'],
  },
  {
    name: { he: 'רימון – בית חולים וטרינרי', en: 'Rimon Veterinary Hospital', ar: 'مستشفى ريمون البيطري' },
    address: {
      he: 'דרך חברון 101, תלפיות, ירושלים',
      en: '101 Hebron Rd, Talpiot, Jerusalem',
      ar: 'طريق الخليل 101، تلبيوت، القدس',
    },
    citySlug: 'jerusalem',
    phone: '02-500-0102',
    location: { lat: 31.75, lng: 35.221 },
    is24h: true,
    hours: [],
    services: ER,
  },
  {
    name: {
      he: 'מרפאת תאנה – המושבה הגרמנית',
      en: "Te'ena Clinic – German Colony",
      ar: 'عيادة تئينا – الكولونية الألمانية',
    },
    address: { he: 'עמק רפאים 40, ירושלים', en: '40 Emek Refaim St, Jerusalem', ar: 'شارع عيمق رفائيم 40، القدس' },
    citySlug: 'jerusalem',
    phone: '02-500-0103',
    location: { lat: 31.7604, lng: 35.2199 },
    hours: CONTINUOUS,
    services: [...BASIC, 'EXOTICS'],
  },
  {
    name: { he: 'מרפאה וטרינרית זית – רמות', en: 'Zayit Veterinary Clinic – Ramot', ar: 'عيادة زيت البيطرية – راموت' },
    address: {
      he: 'שדרות גולדה מאיר 200, ירושלים',
      en: '200 Golda Meir Blvd, Jerusalem',
      ar: 'جادة غولدا مئير 200، القدس',
    },
    citySlug: 'jerusalem',
    phone: '02-500-0104',
    location: { lat: 31.8167, lng: 35.198 },
    hours: SPLIT,
    services: [...BASIC, 'SPAY_NEUTER'],
  },
  {
    name: { he: 'מרפאת ארז – פסגת זאב', en: 'Erez Clinic – Pisgat Zeev', ar: 'عيادة إيرز – بسغات زئيف' },
    address: {
      he: 'שדרות משה דיין 60, ירושלים',
      en: '60 Moshe Dayan Blvd, Jerusalem',
      ar: 'جادة موشيه ديان 60، القدس',
    },
    citySlug: 'jerusalem',
    phone: '02-500-0105',
    location: { lat: 31.827, lng: 35.243 },
    hours: SPLIT,
    services: [...BASIC, 'HOME_VISIT'],
  },
  {
    name: {
      he: 'עיאדת אל-זייתון – בית חנינא',
      en: 'Al-Zaytoun Clinic – Beit Hanina',
      ar: 'عيادة الزيتون البيطرية – بيت حنينا',
    },
    address: {
      he: 'הכביש הראשי 15, בית חנינא, ירושלים',
      en: '15 Main Rd, Beit Hanina, Jerusalem',
      ar: 'الشارع الرئيسي 15، بيت حنينا، القدس',
    },
    citySlug: 'jerusalem',
    phone: '02-500-0106',
    location: { lat: 31.827, lng: 35.214 },
    hours: MON_SAT,
    services: [...BASIC, 'SURGERY'],
  },
  // ── Tel Aviv-Yafo ──
  {
    name: {
      he: 'דקל – מרכז רפואי לחיות 24/7',
      en: 'Dekel 24/7 Animal Medical Center',
      ar: 'مركز ديكل الطبي للحيوانات 24/7',
    },
    address: {
      he: 'רחוב דיזנגוף 250, תל אביב-יפו',
      en: '250 Dizengoff St, Tel Aviv-Yafo',
      ar: 'شارع ديزنغوف 250، تل أبيب - يافا',
    },
    citySlug: 'tel-aviv-yafo',
    phone: '03-500-0201',
    location: { lat: 32.09, lng: 34.779 },
    is24h: true,
    hours: [],
    services: ER,
  },
  {
    name: { he: 'מרפאת שקד – פלורנטין', en: 'Shaked Clinic – Florentin', ar: 'عيادة شاكيد – فلورنتين' },
    address: {
      he: 'רחוב פלורנטין 30, תל אביב-יפו',
      en: '30 Florentin St, Tel Aviv-Yafo',
      ar: 'شارع فلورنتين 30، تل أبيب - يافا',
    },
    citySlug: 'tel-aviv-yafo',
    phone: '03-500-0202',
    location: { lat: 32.056, lng: 34.77 },
    hours: CONTINUOUS,
    services: [...BASIC, 'BEHAVIOR'],
  },
  {
    name: {
      he: 'מרפאה וטרינרית אורן – רמת אביב',
      en: 'Oren Veterinary Clinic – Ramat Aviv',
      ar: 'عيادة أورن البيطرية – رمات أفيف',
    },
    address: {
      he: 'רחוב איינשטיין 40, תל אביב-יפו',
      en: '40 Einstein St, Tel Aviv-Yafo',
      ar: 'شارع آينشتاين 40، تل أبيب - يافا',
    },
    citySlug: 'tel-aviv-yafo',
    phone: '03-500-0203',
    location: { lat: 32.113, lng: 34.798 },
    hours: SPLIT,
    services: FULL,
  },
  {
    name: { he: 'מרפאת הדס – נווה צדק', en: 'Hadas Clinic – Neve Tzedek', ar: 'عيادة هداس – نفيه تسيدك' },
    address: {
      he: 'רחוב שבזי 20, תל אביב-יפו',
      en: '20 Shabazi St, Tel Aviv-Yafo',
      ar: 'شارع شبازي 20، تل أبيب - يافا',
    },
    citySlug: 'tel-aviv-yafo',
    phone: '03-500-0204',
    location: { lat: 32.061, lng: 34.765 },
    hours: SPLIT,
    services: [...BASIC, 'EXOTICS', 'DENTAL'],
  },
  {
    name: {
      he: 'עיאדת אל-בחר – עג׳מי, יפו',
      en: 'Al-Bahr Clinic – Ajami, Jaffa',
      ar: 'عيادة البحر البيطرية – العجمي، يافا',
    },
    address: { he: 'שדרות ירושלים 5, יפו', en: '5 Yerushalayim Blvd, Jaffa', ar: 'جادة القدس 5، يافا' },
    citySlug: 'tel-aviv-yafo',
    phone: '03-500-0205',
    location: { lat: 32.049, lng: 34.755 },
    hours: MON_SAT,
    services: [...BASIC, 'SPAY_NEUTER'],
  },
  // ── Haifa ──
  {
    name: { he: 'מרפאת גפן – מרכז הכרמל', en: 'Gefen Clinic – Carmel Center', ar: 'عيادة غيفن – مركز الكرمل' },
    address: { he: 'שדרות הנשיא 120, חיפה', en: '120 HaNassi Blvd, Haifa', ar: 'جادة هناسي 120، حيفا' },
    citySlug: 'haifa',
    phone: '04-500-0301',
    location: { lat: 32.8, lng: 34.987 },
    hours: SPLIT,
    services: FULL,
  },
  {
    name: {
      he: 'מרפאה וטרינרית ברוש – הדר',
      en: 'Brosh Veterinary Clinic – Hadar',
      ar: 'عيادة بروش البيطرية – الهدار',
    },
    address: { he: 'רחוב הרצל 50, חיפה', en: '50 Herzl St, Haifa', ar: 'شارع هرتسل 50، حيفا' },
    citySlug: 'haifa',
    phone: '04-500-0302',
    location: { lat: 32.811, lng: 34.998 },
    hours: CONTINUOUS,
    services: BASIC,
  },
  {
    name: {
      he: 'עיאדת אל-כרמל – ואדי ניסנאס',
      en: 'Al-Karmel Clinic – Wadi Nisnas',
      ar: 'عيادة الكرمل البيطرية – وادي النسناس',
    },
    address: { he: 'רחוב ואדי ניסנאס 10, חיפה', en: '10 Wadi Nisnas St, Haifa', ar: 'شارع وادي النسناس 10، حيفا' },
    citySlug: 'haifa',
    phone: '04-500-0303',
    location: { lat: 32.815, lng: 34.996 },
    hours: MON_SAT,
    services: [...BASIC, 'DENTAL'],
  },
  {
    name: { he: 'אלה – בית חולים וטרינרי 24/7', en: 'Ela 24/7 Veterinary Hospital', ar: 'مستشفى إيلا البيطري 24/7' },
    address: {
      he: 'רחוב טשרניחובסקי 30, נווה שאנן, חיפה',
      en: '30 Tchernichovsky St, Neve Shaanan, Haifa',
      ar: 'شارع تشرنيحوفسكي 30، نفيه شأنان، حيفا',
    },
    citySlug: 'haifa',
    phone: '04-500-0304',
    location: { lat: 32.786, lng: 35.02 },
    is24h: true,
    hours: [],
    services: ER,
  },
  {
    name: { he: 'מרפאת תמר – קריית חיים', en: 'Tamar Clinic – Kiryat Haim', ar: 'عيادة تمار – كريات حاييم' },
    address: { he: 'שדרות דגניה 20, חיפה', en: '20 Degania Blvd, Haifa', ar: 'جادة دغانيا 20، حيفا' },
    citySlug: 'haifa',
    phone: '04-500-0305',
    location: { lat: 32.827, lng: 35.057 },
    hours: SPLIT,
    services: [...BASIC, 'HOME_VISIT'],
  },
];

export const cityName = (slug: keyof typeof CITIES): LocalizedText => CITIES[slug];

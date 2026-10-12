import type { LocalizedText } from '../../lib/i18n/index.js';

/** Vaccine catalog (codes are stored; names are for display). */
export const VACCINES = {
  RABIES: { he: 'כלבת', en: 'Rabies', ar: 'داء الكلب' },
  DHPP: { he: 'משושה (DHPP)', en: 'DHPP (distemper, hepatitis, parvo, parainfluenza)', ar: 'اللقاح السداسي (DHPP)' },
  LEPTO: { he: 'לפטוספירוזיס', en: 'Leptospirosis', ar: 'داء البريميات' },
  BORDETELLA: { he: 'שעלת המכלאות', en: 'Bordetella (kennel cough)', ar: 'السعال الديكي للكلاب' },
  FVRCP: { he: 'משולש חתולים (FVRCP)', en: 'FVRCP (feline)', ar: 'اللقاح الثلاثي للقطط (FVRCP)' },
  FELV: { he: 'לוקמיה של חתולים', en: 'Feline leukemia (FeLV)', ar: 'لوكيميا القطط' },
  RHDV: { he: 'מחלת ארנבים המורגית', en: 'Rabbit haemorrhagic disease', ar: 'مرض الأرانب النزفي' },
  MYXOMATOSIS: { he: 'מיקסומטוזיס', en: 'Myxomatosis', ar: 'الورام المخاطي' },
  OTHER: { he: 'אחר', en: 'Other', ar: 'أخرى' },
} as const satisfies Record<string, LocalizedText>;

export type VaccineCode = keyof typeof VACCINES;
export const VACCINE_CODES = Object.keys(VACCINES) as [VaccineCode, ...VaccineCode[]];

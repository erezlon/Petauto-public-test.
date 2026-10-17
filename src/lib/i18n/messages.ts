import type { Locale } from './index.js';

// Problem titles shown to end users. Keys are stable error codes.
const messages = {
  validation_failed: {
    he: 'הנתונים שנשלחו אינם תקינים',
    en: 'The submitted data is invalid',
    ar: 'البيانات المرسلة غير صالحة',
  },
  unauthenticated: {
    he: 'נדרשת התחברות',
    en: 'Authentication required',
    ar: 'يلزم تسجيل الدخول',
  },
  invalid_credentials: {
    he: 'האימייל או הסיסמה שגויים',
    en: 'Incorrect email or password',
    ar: 'البريد الإلكتروني أو كلمة المرور غير صحيحة',
  },
  invalid_token: {
    he: 'הקישור או האסימון אינם תקפים',
    en: 'The link or token is invalid or expired',
    ar: 'الرابط أو الرمز غير صالح أو منتهي الصلاحية',
  },
  account_suspended: {
    he: 'החשבון מושעה',
    en: 'This account is suspended',
    ar: 'هذا الحساب موقوف',
  },
  forbidden: {
    he: 'אין לך הרשאה לפעולה זו',
    en: 'You are not allowed to do this',
    ar: 'ليس لديك إذن للقيام بذلك',
  },
  not_found: { he: 'המשאב לא נמצא', en: 'Not found', ar: 'غير موجود' },
  email_taken: {
    he: 'כתובת האימייל כבר רשומה',
    en: 'This email is already registered',
    ar: 'هذا البريد الإلكتروني مسجل بالفعل',
  },
  phone_taken: {
    he: 'מספר הטלפון כבר רשום',
    en: 'This phone number is already registered',
    ar: 'رقم الهاتف هذا مسجل بالفعل',
  },
  microchip_taken: {
    he: 'מספר השבב כבר רשום לחיה אחרת',
    en: 'This microchip is already registered to another pet',
    ar: 'هذه الشريحة مسجلة بالفعل لحيوان آخر',
  },
  conflict: {
    he: 'הפעולה מתנגשת במצב הנוכחי',
    en: 'This conflicts with the current state',
    ar: 'يتعارض هذا مع الحالة الحالية',
  },
  too_many_requests: {
    he: 'יותר מדי ניסיונות, נסו שוב מאוחר יותר',
    en: 'Too many attempts, try again later',
    ar: 'محاولات كثيرة جدًا، حاول مرة أخرى لاحقًا',
  },
  upload_not_found: {
    he: 'הקובץ לא הועלה או אינו תואם',
    en: 'The upload is missing or does not match',
    ar: 'الملف غير موجود أو غير مطابق',
  },
  consent_required: {
    he: 'נדרשת הסכמה לעיבוד מידע רפואי',
    en: 'Consent to medical data processing is required',
    ar: 'مطلوب الموافقة على معالجة البيانات الطبية',
  },
  upstream_unavailable: {
    he: 'שירות חיצוני אינו זמין כרגע',
    en: 'An external service is unavailable',
    ar: 'خدمة خارجية غير متاحة حاليًا',
  },
  ai_unavailable: {
    he: 'העוזר החכם עדיין לא הופעל בשרת הזה',
    en: 'The AI assistant is not switched on for this server yet',
    ar: 'المساعد الذكي غير مفعّل على هذا الخادم بعد',
  },
  ai_consent_required: {
    he: 'כדי להשתמש בעוזר החכם יש לאשר שליחת פרטי החיה והתיק הרפואי לספק הבינה המלאכותית',
    en: "To use the assistant, allow sending your pet's profile and medical record to the AI provider",
    ar: 'لاستخدام المساعد، اسمح بإرسال ملف حيوانك وسجله الطبي إلى مزوّد الذكاء الاصطناعي',
  },
  ai_declined: {
    he: 'העוזר לא יכול לעזור בבקשה הזו. במקרה של ספק, פנו לווטרינר.',
    en: "The assistant can't help with that request. If in doubt, contact a vet.",
    ar: 'لا يستطيع المساعد المساعدة في هذا الطلب. عند الشك، تواصل مع طبيب بيطري.',
  },
  out_of_stock: {
    he: 'אחד המוצרים אזל מהמלאי',
    en: 'One of the products is out of stock',
    ar: 'أحد المنتجات نفد من المخزون',
  },
  internal_error: {
    he: 'אירעה שגיאה פנימית',
    en: 'Something went wrong',
    ar: 'حدث خطأ ما',
  },
} as const satisfies Record<string, Record<Locale, string>>;

export type MessageKey = keyof typeof messages;

export const t = (key: MessageKey, locale: Locale): string => messages[key][locale];

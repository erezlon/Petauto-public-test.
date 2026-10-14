import { textDirection, type Locale } from '../i18n/index.js';
import type { MailMessage } from './mailer.js';

export interface RenderedMail {
  subject: string;
  text: string;
  html: string;
}

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

type Copy = { subject: string; lines: string[]; cta?: string };
type Catalog = Record<MailMessage['template'], (d: Record<string, string>) => Record<Locale, Copy>>;

// Copy never includes medical content or anything beyond what the template names.
const CATALOG: Catalog = {
  'verify-email': () => ({
    he: {
      subject: 'אימות כתובת האימייל שלך ב-PetAuto',
      lines: ['ברוכים הבאים ל-PetAuto!', 'כדי לאמת את כתובת האימייל, לחצו על הקישור (בתוקף 48 שעות).'],
      cta: 'אימות האימייל',
    },
    en: {
      subject: 'Verify your PetAuto e-mail address',
      lines: ['Welcome to PetAuto!', 'Please confirm your e-mail address (the link is valid for 48 hours).'],
      cta: 'Verify e-mail',
    },
    ar: {
      subject: 'تأكيد بريدك الإلكتروني في PetAuto',
      lines: ['مرحبًا بك في PetAuto!', 'يرجى تأكيد بريدك الإلكتروني (الرابط صالح لمدة 48 ساعة).'],
      cta: 'تأكيد البريد الإلكتروني',
    },
  }),
  'reset-password': () => ({
    he: {
      subject: 'איפוס סיסמה ב-PetAuto',
      lines: ['קיבלנו בקשה לאיפוס הסיסמה שלך. הקישור בתוקף 30 דקות.', 'אם לא ביקשת זאת, אפשר להתעלם מהודעה זו.'],
      cta: 'איפוס סיסמה',
    },
    en: {
      subject: 'Reset your PetAuto password',
      lines: [
        'We received a request to reset your password. The link is valid for 30 minutes.',
        "If you didn't ask for this, you can ignore this e-mail.",
      ],
      cta: 'Reset password',
    },
    ar: {
      subject: 'إعادة تعيين كلمة المرور في PetAuto',
      lines: [
        'تلقينا طلبًا لإعادة تعيين كلمة المرور. الرابط صالح لمدة 30 دقيقة.',
        'إذا لم تطلب ذلك، يمكنك تجاهل هذه الرسالة.',
      ],
      cta: 'إعادة تعيين كلمة المرور',
    },
  }),
  'erasure-scheduled': (d) => ({
    he: {
      subject: 'מחיקת החשבון שלך נקבעה',
      lines: [`החשבון והנתונים שלך יימחקו ב-${d.date}.`, 'ניתן לבטל עד אז מתוך הגדרות החשבון.'],
      cta: 'ניהול החשבון',
    },
    en: {
      subject: 'Your account is scheduled for deletion',
      lines: [
        `Your account and data will be deleted on ${d.date}.`,
        'You can cancel until then from your account settings.',
      ],
      cta: 'Manage account',
    },
    ar: {
      subject: 'تمت جدولة حذف حسابك',
      lines: [`سيتم حذف حسابك وبياناتك في ${d.date}.`, 'يمكنك الإلغاء حتى ذلك الحين من إعدادات الحساب.'],
      cta: 'إدارة الحساب',
    },
  }),
  'export-ready': () => ({
    he: {
      subject: 'העותק של הנתונים שלך מוכן',
      lines: ['ביקשת עותק של כל הנתונים שלך, והוא מוכן להורדה למשך 7 ימים.'],
      cta: 'להורדה',
    },
    en: {
      subject: 'Your data export is ready',
      lines: ['The copy of your data you asked for is ready to download for 7 days.'],
      cta: 'Download',
    },
    ar: { subject: 'نسخة بياناتك جاهزة', lines: ['نسخة بياناتك التي طلبتها جاهزة للتنزيل لمدة 7 أيام.'], cta: 'تنزيل' },
  }),
  notification: () => ({
    he: {
      subject: 'יש לך התראה חדשה ב-PetAuto',
      lines: ['יש עדכון חשוב בחשבון שלך. היכנסו לאפליקציה לפרטים.'],
      cta: 'לצפייה',
    },
    en: {
      subject: 'You have a new PetAuto notification',
      lines: ['There is an important update on your account. Open the app for details.'],
      cta: 'View',
    },
    ar: {
      subject: 'لديك إشعار جديد في PetAuto',
      lines: ['هناك تحديث مهم في حسابك. افتح التطبيق للتفاصيل.'],
      cta: 'عرض',
    },
  }),
};

/** Renders a mail in the recipient's language; HTML is RTL for Hebrew and Arabic. */
export function renderMail(message: Pick<MailMessage, 'template' | 'locale' | 'data'>): RenderedMail {
  const copy = CATALOG[message.template](message.data)[message.locale];
  const dir = textDirection(message.locale);
  const link = message.data.link;
  const text = [...copy.lines, ...(link ? ['', link] : []), '', 'PetAuto'].join('\n');
  const html =
    `<!doctype html><html lang="${message.locale}" dir="${dir}"><body style="font-family:Arial,sans-serif;text-align:${dir === 'rtl' ? 'right' : 'left'}">` +
    copy.lines.map((l) => `<p>${escape(l)}</p>`).join('') +
    (link && copy.cta ? `<p><a href="${escape(link)}">${escape(copy.cta)}</a></p>` : '') +
    `<p style="color:#666">PetAuto</p></body></html>`;
  return { subject: copy.subject, text, html };
}

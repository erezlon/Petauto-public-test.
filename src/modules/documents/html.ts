import { pickText, textDirection, type Locale, type LocalizedText } from '../../lib/i18n/index.js';
import { localTimeIn } from '../../lib/time.js';
import { escapeHtml } from '../billing/html.js';

export interface CertificateVaccination {
  vaccineName: LocalizedText;
  productName: string | null;
  batchNumber: string | null;
  administeredAt: Date;
  nextDueAt: Date | null;
  clinicName: LocalizedText;
  vetName: string;
}

export interface CertificateData {
  pet: {
    name: string;
    species: string;
    breed: string | null;
    sex: string;
    dateOfBirth: Date | null;
    dobIsEstimate: boolean;
    microchipNumber: string | null;
    memberNo: string;
  };
  ownerName: string | null;
  vaccinations: CertificateVaccination[];
  /** The latest rabies dose (validUntil as the vet recorded it); null when the pet has no rabies record. */
  rabies: { givenOn: Date; validUntil: Date | null } | null;
  /** The issuing clinic, when staff print the certificate. */
  clinic: { name: LocalizedText; address: LocalizedText; phone: string; vetName: string } | null;
  issuedAt: Date;
  /** The clinic's zone (or the business zone) for calendar dates. */
  timeZone: string;
}

const LABELS = {
  title: { he: 'תעודת חיסונים', en: 'Vaccination certificate', ar: 'شهادة التطعيم' },
  pet: { he: 'חיית המחמד', en: 'Pet', ar: 'الحيوان الأليف' },
  name: { he: 'שם', en: 'Name', ar: 'الاسم' },
  species: { he: 'סוג', en: 'Species', ar: 'النوع' },
  breed: { he: 'גזע', en: 'Breed', ar: 'السلالة' },
  sex: { he: 'מין', en: 'Sex', ar: 'الجنس' },
  dateOfBirth: { he: 'תאריך לידה', en: 'Date of birth', ar: 'تاريخ الميلاد' },
  estimate: { he: 'משוער', en: 'estimated', ar: 'تقديري' },
  microchip: { he: 'מספר שבב', en: 'Microchip number', ar: 'رقم الشريحة' },
  noMicrochip: { he: 'לא רשום', en: 'not recorded', ar: 'غير مسجل' },
  memberNo: { he: 'מספר חבר', en: 'Member no.', ar: 'رقم العضوية' },
  owner: { he: 'בעלים', en: 'Owner', ar: 'المالك' },
  vaccinations: { he: 'חיסונים', en: 'Vaccinations', ar: 'التطعيمات' },
  vaccine: { he: 'חיסון', en: 'Vaccine', ar: 'اللقاح' },
  product: { he: 'תכשיר', en: 'Product', ar: 'المستحضر' },
  batch: { he: 'אצווה', en: 'Batch', ar: 'الدفعة' },
  givenOn: { he: 'ניתן בתאריך', en: 'Given on', ar: 'أُعطي في' },
  nextDue: { he: 'חיסון הבא', en: 'Next due', ar: 'الجرعة التالية' },
  clinic: { he: 'מרפאה', en: 'Clinic', ar: 'العيادة' },
  vet: { he: 'וטרינר/ית', en: 'Veterinarian', ar: 'الطبيب البيطري' },
  noVaccinations: { he: 'לא נרשמו חיסונים', en: 'No vaccinations recorded', ar: 'لم تُسجَّل تطعيمات' },
  rabies: { he: 'חיסון כלבת', en: 'Rabies vaccination', ar: 'تطعيم داء الكلب' },
  validUntil: { he: 'בתוקף עד', en: 'valid until', ar: 'ساري حتى' },
  expiredOn: { he: 'פג תוקף בתאריך', en: 'expired on', ar: 'انتهى في' },
  noRabies: { he: 'לא נרשם חיסון כלבת', en: 'no rabies vaccination recorded', ar: 'لم يُسجَّل تطعيم ضد داء الكلب' },
  issuedBy: { he: 'הונפק על ידי', en: 'Issued by', ar: 'صادرة عن' },
  issuedOn: { he: 'תאריך הנפקה', en: 'Issued on', ar: 'تاريخ الإصدار' },
  phone: { he: 'טלפון', en: 'Phone', ar: 'هاتف' },
  signature: { he: 'חתימה וחותמת', en: 'Signature and stamp', ar: 'التوقيع والختم' },
  disclaimer: {
    he: 'הופק באמצעות PetAuto; אינו תחליף לרישום הרשמי.',
    en: 'Issued through PetAuto, not a substitute for the official registry.',
    ar: 'صدر عبر PetAuto؛ ليس بديلاً عن السجل الرسمي.',
  },
} as const;

const SPECIES: Record<string, LocalizedText> = {
  DOG: { he: 'כלב', en: 'Dog', ar: 'كلب' },
  CAT: { he: 'חתול', en: 'Cat', ar: 'قط' },
  RABBIT: { he: 'ארנב', en: 'Rabbit', ar: 'أرنب' },
  BIRD: { he: 'ציפור', en: 'Bird', ar: 'طائر' },
  REPTILE: { he: 'זוחל', en: 'Reptile', ar: 'زاحف' },
  RODENT: { he: 'מכרסם', en: 'Rodent', ar: 'قارض' },
  OTHER: { he: 'אחר', en: 'Other', ar: 'أخرى' },
};

const SEX: Record<string, LocalizedText> = {
  MALE: { he: 'זכר', en: 'Male', ar: 'ذكر' },
  FEMALE: { he: 'נקבה', en: 'Female', ar: 'أنثى' },
  UNKNOWN: { he: 'לא ידוע', en: 'Unknown', ar: 'غير معروف' },
};

/** Calendar date of an instant in the clinic's zone, written for the reader's locale. */
export function certificateDate(d: Date, locale: Locale, timeZone: string): string {
  const day = localTimeIn(d, timeZone).date;
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : `${locale}-IL`, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));
}

/**
 * A self-contained, printable (A4) vaccination certificate. Every piece of
 * user-entered text is escaped; direction follows the reader's locale.
 */
export function renderCertificateHtml(c: CertificateData, locale: Locale): string {
  const t = (k: keyof typeof LABELS) => LABELS[k][locale];
  const dir = textDirection(locale);
  const e = escapeHtml;
  const date = (d: Date | null) => (d ? e(certificateDate(d, locale, c.timeZone)) : '—');
  const pickOf = (text: LocalizedText | undefined) => (text ? e(pickText(text, locale).value) : '');
  const rows = c.vaccinations
    .map(
      (v) => `<tr>
        <td>${pickOf(v.vaccineName)}</td>
        <td>${e(v.productName ?? '—')}</td>
        <td dir="ltr">${e(v.batchNumber ?? '—')}</td>
        <td class="n">${date(v.administeredAt)}</td>
        <td class="n">${date(v.nextDueAt)}</td>
        <td>${pickOf(v.clinicName)}</td>
        <td>${e(v.vetName)}</td>
      </tr>`,
    )
    .join('');
  // Calendar days in the clinic's zone: a dose due today is still valid today.
  const day = (d: Date) => localTimeIn(d, c.timeZone).date;
  const rabies = !c.rabies
    ? `<span class="stamp none">${t('rabies')}: ${t('noRabies')}</span>`
    : !c.rabies.validUntil
      ? `<span class="stamp">${t('rabies')}: ${t('givenOn').toLocaleLowerCase()} ${date(c.rabies.givenOn)}</span>`
      : day(c.rabies.validUntil) >= day(c.issuedAt)
        ? `<span class="stamp">${t('rabies')}: ${t('validUntil')} ${date(c.rabies.validUntil)}</span>`
        : `<span class="stamp expired">${t('rabies')}: ${t('expiredOn')} ${date(c.rabies.validUntil)}</span>`;
  const dob = c.pet.dateOfBirth ? `${date(c.pet.dateOfBirth)}${c.pet.dobIsEstimate ? ` (${t('estimate')})` : ''}` : '—';
  const clinic = c.clinic
    ? `<section class="issuer">
    <p class="meta muted">${t('issuedBy')}</p>
    <p class="meta"><b>${pickOf(c.clinic.name)}</b></p>
    <p class="meta muted">${pickOf(c.clinic.address)}</p>
    <p class="meta muted"><b>${t('phone')}:</b> <span dir="ltr">${e(c.clinic.phone)}</span></p>
    <p class="meta"><b>${t('vet')}:</b> ${e(c.clinic.vetName)}</p>
    <div class="sign"><span>${t('signature')}</span></div>
  </section>`
    : '';

  return `<!doctype html>
<html lang="${locale}" dir="${dir}">
<head>
<meta charset="utf-8">
<title>${t('title')} – ${e(c.pet.name)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  @page { size: A4; margin: 18mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, "Segoe UI", Roboto, Arial, "Noto Sans Hebrew", "Noto Sans Arabic", sans-serif; color: #1a1a1a; margin: 0; padding: 24px; background: #fff; font-size: 14px; line-height: 1.5; }
  .sheet { max-width: 800px; margin: 0 auto; }
  header { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; border-bottom: 2px solid #1a1a1a; padding-bottom: 16px; margin-bottom: 20px; }
  h1 { font-size: 24px; margin: 0 0 4px; }
  h2 { font-size: 16px; margin: 20px 0 6px; }
  .muted { color: #555; }
  .meta { margin: 2px 0; }
  .brand { font-weight: 700; letter-spacing: .02em; }
  .chip { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: .06em; border: 2px solid #1a1a1a; border-radius: 8px; padding: 6px 12px; display: inline-block; margin-top: 4px; }
  .member { font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: .08em; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 0; }
  dt { color: #555; }
  dd { margin: 0; }
  .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 13px; }
  th, td { padding: 7px 8px; border-bottom: 1px solid #ddd; text-align: start; vertical-align: top; }
  th { background: #f3f3f3; font-weight: 600; }
  td.n, th.n { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .stamp { display: inline-block; border: 2px solid #1a7f37; color: #1a7f37; padding: 4px 12px; border-radius: 6px; font-weight: 700; margin: 8px 0; }
  .stamp.expired { border-color: #b42318; color: #b42318; }
  .stamp.none { border-color: #777; color: #555; }
  .issuer { margin-top: 28px; padding-top: 12px; border-top: 1px solid #ddd; }
  .sign { margin-top: 36px; width: 260px; border-top: 1px solid #1a1a1a; padding-top: 4px; color: #555; font-size: 12px; }
  footer { margin-top: 36px; border-top: 1px solid #ddd; padding-top: 12px; color: #555; font-size: 12px; }
  @media print { body { padding: 0; } }
</style>
</head>
<body>
<div class="sheet">
  <header>
    <div>
      <h1>${t('title')}</h1>
      <p class="meta muted"><b>${t('issuedOn')}:</b> ${date(c.issuedAt)}</p>
    </div>
    <div>
      <p class="meta brand">PetAuto</p>
      <p class="meta muted">${t('memberNo')}</p>
      <p class="meta member" dir="ltr">${e(c.pet.memberNo)}</p>
    </div>
  </header>

  <section class="parties">
    <div>
      <h2>${t('pet')}</h2>
      <dl>
        <dt>${t('name')}</dt><dd><b>${e(c.pet.name)}</b></dd>
        <dt>${t('species')}</dt><dd>${pickOf(SPECIES[c.pet.species] ?? SPECIES.OTHER)}</dd>
        <dt>${t('breed')}</dt><dd>${e(c.pet.breed ?? '—')}</dd>
        <dt>${t('sex')}</dt><dd>${pickOf(SEX[c.pet.sex] ?? SEX.UNKNOWN)}</dd>
        <dt>${t('dateOfBirth')}</dt><dd>${dob}</dd>
      </dl>
      <p class="meta muted" style="margin-top:10px">${t('microchip')}</p>
      <span class="chip" dir="ltr">${c.pet.microchipNumber ? e(c.pet.microchipNumber) : `<span class="muted">${t('noMicrochip')}</span>`}</span>
    </div>
    <div>
      <h2>${t('owner')}</h2>
      <p class="meta"><b>${e(c.ownerName ?? '—')}</b></p>
    </div>
  </section>

  <h2>${t('vaccinations')}</h2>
  ${
    c.vaccinations.length
      ? `<table>
    <thead><tr>
      <th>${t('vaccine')}</th><th>${t('product')}</th><th>${t('batch')}</th><th class="n">${t('givenOn')}</th><th class="n">${t('nextDue')}</th><th>${t('clinic')}</th><th>${t('vet')}</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>`
      : `<p class="muted">${t('noVaccinations')}</p>`
  }
  <p>${rabies}</p>
  ${clinic}

  <footer>
    <p>${t('disclaimer')}</p>
  </footer>
</div>
</body>
</html>`;
}

// ───────────────────────────── CSV ─────────────────────────────────────────

export type CsvCell = string | number | null | undefined;

/** A cell that a spreadsheet would run as a formula gets a leading apostrophe (phone numbers keep their +). */
const csvCell = (v: CsvCell) => {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'number' ? String(v) : v;
  if (/^[=@]/.test(s) || (/^[+-]/.test(s) && !/^[+-][\d\s()-]+$/.test(s))) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const BOM = '\uFEFF';

/** UTF-8 CSV with a BOM, so Excel opens Hebrew and Arabic text correctly. */
export const toCsv = (rows: CsvCell[][]) => `${BOM}${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;

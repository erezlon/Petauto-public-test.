import { pickText, textDirection, type Locale } from '../../lib/i18n/index.js';
import type { InvoiceDto } from './service.js';

/** Escapes user text for HTML text and attribute positions. */
export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const LABELS = {
  taxInvoice: { he: 'חשבונית מס', en: 'Tax invoice', ar: 'فاتورة ضريبية' },
  receipt: { he: 'קבלה', en: 'Receipt', ar: 'إيصال' },
  draft: { he: 'טיוטה', en: 'Draft', ar: 'مسودة' },
  void: { he: 'מבוטלת', en: 'Void', ar: 'ملغاة' },
  number: { he: 'מספר', en: 'Number', ar: 'رقم' },
  issuedAt: { he: 'תאריך הנפקה', en: 'Issued', ar: 'تاريخ الإصدار' },
  dueAt: { he: 'לתשלום עד', en: 'Due', ar: 'الاستحقاق' },
  paidAt: { he: 'שולם בתאריך', en: 'Paid on', ar: 'تم الدفع في' },
  taxId: { he: 'ח.פ. / עוסק מורשה', en: 'Tax ID', ar: 'الرقم الضريبي' },
  phone: { he: 'טלפון', en: 'Phone', ar: 'هاتف' },
  billTo: { he: 'לכבוד', en: 'Bill to', ar: 'إلى' },
  pet: { he: 'חיית המחמד', en: 'Pet', ar: 'الحيوان الأليف' },
  description: { he: 'פירוט', en: 'Description', ar: 'الوصف' },
  quantity: { he: 'כמות', en: 'Qty', ar: 'الكمية' },
  unitPrice: { he: 'מחיר ליחידה', en: 'Unit price', ar: 'سعر الوحدة' },
  lineTotal: { he: 'סה״כ', en: 'Total', ar: 'المجموع' },
  subtotal: { he: 'לפני מע״מ', en: 'Subtotal (before VAT)', ar: 'المجموع قبل الضريبة' },
  vat: { he: 'מע״מ', en: 'VAT', ar: 'ضريبة القيمة المضافة' },
  total: { he: 'סה״כ לתשלום', en: 'Total', ar: 'الإجمالي' },
  paymentMethod: { he: 'אמצעי תשלום', en: 'Payment method', ar: 'طريقة الدفع' },
  notes: { he: 'הערות', en: 'Notes', ar: 'ملاحظات' },
  pricesIncludeVat: { he: 'המחירים כוללים מע״מ', en: 'Prices include VAT', ar: 'الأسعار تشمل الضريبة' },
  issuedThrough: { he: 'הופק באמצעות PetAuto', en: 'Issued through PetAuto', ar: 'صدر عبر PetAuto' },
} as const;

const METHODS = {
  CARD_ONLINE: { he: 'כרטיס אשראי (באפליקציה)', en: 'Card (online)', ar: 'بطاقة (عبر الإنترنت)' },
  CARD_DESK: { he: 'כרטיס אשראי', en: 'Card', ar: 'بطاقة' },
  CASH: { he: 'מזומן', en: 'Cash', ar: 'نقداً' },
  BANK_TRANSFER: { he: 'העברה בנקאית', en: 'Bank transfer', ar: 'تحويل بنكي' },
  OTHER: { he: 'אחר', en: 'Other', ar: 'أخرى' },
} as const;

const money = (agorot: number, locale: Locale) =>
  new Intl.NumberFormat(locale === 'he' ? 'he-IL' : locale === 'ar' ? 'ar-IL' : 'en-IL', {
    style: 'currency',
    currency: 'ILS',
    minimumFractionDigits: 2,
  }).format(agorot / 100);

const dateFmt = (iso: string | null, locale: Locale) =>
  iso
    ? new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : `${locale}-IL`, { dateStyle: 'medium' }).format(new Date(iso))
    : '';

const pct = (bps: number) => `${(bps / 100).toLocaleString('en', { maximumFractionDigits: 2 })}%`;

/**
 * A self-contained, printable (A4) invoice. All user-entered text is escaped.
 * Direction follows the reader's locale; the document is the clinic's.
 */
export function renderInvoiceHtml(inv: InvoiceDto, locale: Locale): string {
  const t = (k: keyof typeof LABELS) => LABELS[k][locale];
  const dir = textDirection(locale);
  const e = escapeHtml;
  const clinicName = pickText(inv.clinic.name, locale).value;
  const address = pickText(inv.clinic.address, locale).value;
  const title =
    inv.status === 'DRAFT'
      ? `${t('taxInvoice')} (${t('draft')})`
      : inv.status === 'VOID'
        ? `${t('taxInvoice')} (${t('void')})`
        : inv.status === 'PAID'
          ? `${t('taxInvoice')} / ${t('receipt')}`
          : t('taxInvoice');
  const rows = inv.lines
    .map(
      (l) => `<tr>
        <td>${e(l.description)}</td>
        <td class="n">${l.quantity}</td>
        <td class="n">${e(money(l.unitPriceAgorot, locale))}</td>
        <td class="n">${e(money(l.totalAgorot, locale))}</td>
      </tr>`,
    )
    .join('');
  const vatRates = [...new Set(inv.lines.map((l) => l.vatRateBps))];
  const vatLabel = vatRates.length === 1 && vatRates[0] !== undefined ? `${t('vat')} ${pct(vatRates[0])}` : t('vat');
  const paymentRow = inv.paymentMethod
    ? `<p class="meta"><b>${t('paymentMethod')}:</b> ${METHODS[inv.paymentMethod][locale]}</p>`
    : '';
  const notes = inv.notes ? `<section class="notes"><b>${t('notes')}</b><p>${e(inv.notes)}</p></section>` : '';
  const footer = inv.clinic.footerNote ? `<p>${e(inv.clinic.footerNote)}</p>` : '';
  const label = inv.numberLabel ?? `(${t('draft')})`;

  return `<!doctype html>
<html lang="${locale}" dir="${dir}">
<head>
<meta charset="utf-8">
<title>${e(title)} ${e(label)} – ${e(clinicName)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  @page { size: A4; margin: 18mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, "Segoe UI", Roboto, Arial, "Noto Sans Hebrew", "Noto Sans Arabic", sans-serif; color: #1a1a1a; margin: 0; padding: 24px; background: #fff; font-size: 14px; line-height: 1.5; }
  .sheet { max-width: 800px; margin: 0 auto; }
  header { display: flex; justify-content: space-between; gap: 24px; border-bottom: 2px solid #1a1a1a; padding-bottom: 16px; margin-bottom: 20px; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  h2 { font-size: 16px; margin: 0 0 4px; }
  .muted { color: #555; }
  .meta { margin: 2px 0; }
  .parties { display: flex; justify-content: space-between; gap: 24px; margin-bottom: 20px; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; }
  th, td { padding: 8px 10px; border-bottom: 1px solid #ddd; text-align: start; vertical-align: top; }
  th { background: #f3f3f3; font-weight: 600; }
  td.n, th.n { text-align: end; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .totals { margin-inline-start: auto; width: 320px; }
  .totals td { border: 0; padding: 4px 10px; }
  .totals tr.grand td { border-top: 2px solid #1a1a1a; font-weight: 700; font-size: 16px; }
  .stamp { display: inline-block; border: 2px solid #1a7f37; color: #1a7f37; padding: 2px 10px; border-radius: 6px; font-weight: 700; margin-top: 6px; }
  .stamp.void { border-color: #b42318; color: #b42318; }
  .notes { margin-top: 16px; white-space: pre-wrap; }
  footer { margin-top: 36px; border-top: 1px solid #ddd; padding-top: 12px; color: #555; font-size: 12px; }
  @media print { body { padding: 0; } }
</style>
</head>
<body>
<div class="sheet">
  <header>
    <div>
      <h1>${e(clinicName)}</h1>
      ${inv.clinic.legalName ? `<p class="meta">${e(inv.clinic.legalName)}</p>` : ''}
      ${inv.clinic.taxId ? `<p class="meta"><b>${t('taxId')}:</b> ${e(inv.clinic.taxId)}</p>` : ''}
      <p class="meta muted">${e(address)}</p>
      <p class="meta muted"><b>${t('phone')}:</b> <span dir="ltr">${e(inv.clinic.phone)}</span></p>
    </div>
    <div>
      <h2>${e(title)}</h2>
      <p class="meta"><b>${t('number')}:</b> ${e(label)}</p>
      ${inv.issuedAt ? `<p class="meta"><b>${t('issuedAt')}:</b> ${e(dateFmt(inv.issuedAt, locale))}</p>` : ''}
      ${inv.dueAt && inv.status === 'ISSUED' ? `<p class="meta"><b>${t('dueAt')}:</b> ${e(dateFmt(inv.dueAt, locale))}</p>` : ''}
      ${inv.paidAt ? `<p class="meta"><b>${t('paidAt')}:</b> ${e(dateFmt(inv.paidAt, locale))}</p>` : ''}
      ${inv.status === 'PAID' ? `<span class="stamp">${t('receipt')}</span>` : ''}
      ${inv.status === 'VOID' ? `<span class="stamp void">${t('void')}</span>` : ''}
    </div>
  </header>

  <section class="parties">
    <div>
      <p class="meta muted">${t('billTo')}</p>
      <p class="meta"><b>${e(inv.owner?.displayName ?? '—')}</b></p>
    </div>
    ${inv.pet ? `<div><p class="meta muted">${t('pet')}</p><p class="meta"><b>${e(inv.pet.name)}</b></p></div>` : ''}
  </section>

  <table>
    <thead><tr>
      <th>${t('description')}</th><th class="n">${t('quantity')}</th><th class="n">${t('unitPrice')}</th><th class="n">${t('lineTotal')}</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p class="muted" style="font-size:12px">${t('pricesIncludeVat')}</p>

  <table class="totals">
    <tr><td>${t('subtotal')}</td><td class="n">${e(money(inv.subtotalAgorot, locale))}</td></tr>
    <tr><td>${e(vatLabel)}</td><td class="n">${e(money(inv.vatAgorot, locale))}</td></tr>
    <tr class="grand"><td>${t('total')}</td><td class="n">${e(money(inv.totalAgorot, locale))}</td></tr>
  </table>
  ${paymentRow}
  ${notes}

  <footer>
    ${footer}
    <p>${t('issuedThrough')}</p>
  </footer>
</div>
</body>
</html>`;
}

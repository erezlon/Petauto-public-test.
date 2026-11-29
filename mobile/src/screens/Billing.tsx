import { useState, type FormEvent } from 'react';
import {
  api,
  type BillingSettings,
  type Invoice,
  type InvoiceStatus,
  type InvoiceSummary,
  type MyClinic,
  type NewInvoiceLine,
  type Patient,
  type PaymentMethod,
  type PriceItem,
} from '../api';
import { useApp } from '../ctx';
import { pick } from '../i18n';
import { Icon } from '../icons';
import { fmt } from '../i18nExtra';
import { Disclaimer } from './Legal';
import { ClinicPicker, startClinic } from './Dashboard';
import {
  Empty,
  ErrorBox,
  errorText,
  Field,
  formatDate,
  Loading,
  money,
  Notice,
  Segmented,
  SectionTitle,
  Sheet,
  useAction,
  useLoad,
  useOpenDocument,
} from '../ui';

const ils = (agorot: number) => ({ amountAgorot: agorot, currency: 'ILS' as const });
const statusTone: Record<InvoiceStatus, string> = { DRAFT: '', ISSUED: 'warn', PAID: 'ok', VOID: 'danger' };

/** VAT share of a VAT-inclusive amount at `rateBps` (1800 = 18%). */
const vatOf = (gross: number, rateBps: number) => Math.round((gross * rateBps) / (10000 + rateBps));

/** The Billing tab: invoices, the price list and (for clinic admins) the settings. */
export function BillingTab({ clinics }: { clinics: MyClinic[] }) {
  const { t, me } = useApp();
  const [clinicId, setClinicId] = useState(() => startClinic(clinics));
  const [section, setSection] = useState<'invoices' | 'prices' | 'settings'>('invoices');
  const isAdmin =
    clinics.some((c) => c.clinicId === clinicId && c.roles.includes('CLINIC_ADMIN')) ||
    me?.platformRole === 'PLATFORM_ADMIN';
  return (
    <div className="pad">
      <ClinicPicker clinics={clinics} value={clinicId} onChange={setClinicId} />
      <Segmented
        value={section}
        onChange={setSection}
        options={[
          { value: 'invoices', label: t.invoices },
          { value: 'prices', label: t.priceList },
          ...(isAdmin ? [{ value: 'settings' as const, label: t.billingSettings }] : []),
        ]}
      />
      {section === 'invoices' && <InvoiceList clinicId={clinicId} />}
      {section === 'prices' && <PriceList clinicId={clinicId} canEdit={isAdmin} />}
      {section === 'settings' && isAdmin && <BillingSettingsForm clinicId={clinicId} />}
    </div>
  );
}

/** Invoices of a clinic, newest first; optionally only one patient's. */
export function InvoiceList({ clinicId, petId }: { clinicId: string; petId?: string }) {
  const { t, locale, push } = useApp();
  const [status, setStatus] = useState<InvoiceStatus | ''>('');
  const list = useLoad(
    () => api.invoices(clinicId, { ...(status ? { status } : {}), ...(petId ? { petId } : {}) }),
    [clinicId, petId, status],
  );
  const open = (inv: InvoiceSummary) =>
    push({
      title: inv.numberLabel ?? t.invoice,
      render: () => <InvoiceDetail clinicId={clinicId} id={inv.id} onChanged={list.reload} />,
    });
  return (
    <>
      <button
        className="btn primary block"
        onClick={() =>
          push({
            title: t.newInvoice,
            render: () => (
              <InvoiceForm
                clinicId={clinicId}
                {...(petId ? { petId } : {})}
                onSaved={(inv) => {
                  list.reload();
                  open(inv);
                }}
              />
            ),
          })
        }
      >
        <Icon name="plus" size={18} /> {t.newInvoice}
      </button>
      <div className="chips scroll-x">
        <button className={status === '' ? 'chip active' : 'chip'} onClick={() => setStatus('')}>
          {t.allInvoices}
        </button>
        {(['DRAFT', 'ISSUED', 'PAID', 'VOID'] as InvoiceStatus[]).map((s) => (
          <button key={s} className={status === s ? 'chip active' : 'chip'} onClick={() => setStatus(s)}>
            {t.invoiceStatus[s]}
          </button>
        ))}
        <button
          className="chip"
          onClick={() =>
            void api.exportInvoicesCsv(clinicId, status ? { status } : {}).catch((e) => alert(errorText(e, t)))
          }
        >
          <Icon name="download" size={16} /> {t.exportCsv}
        </button>
      </div>
      {list.loading && !list.data && <Loading />}
      <ErrorBox error={list.error} onRetry={list.reload} />
      {list.data?.length === 0 && <Empty icon="receipt" text={t.noInvoices} />}
      {!!list.data?.length && (
        <div className="card list-card">
          {list.data.map((inv) => (
            <button key={inv.id} className="row" onClick={() => open(inv)}>
              <span className="row-icon">
                <Icon name="receipt" />
              </span>
              <span className="row-text">
                <span className="row-title">
                  {inv.numberLabel ?? t.invoiceStatus.DRAFT}
                  {inv.petName ? ` · ${inv.petName}` : ''}
                  {inv.ownerName ? ` · ${inv.ownerName}` : ''}
                </span>
                <span className="row-sub">
                  {formatDate(inv.issuedAt ?? inv.createdAt, locale)}
                  {inv.status === 'ISSUED' && inv.dueAt ? ` · ${t.dueBy} ${formatDate(inv.dueAt, locale)}` : ''}
                </span>
              </span>
              <span className="invoice-amount">
                <strong className="num">{money(ils(inv.totalAgorot), locale)}</strong>
                <span className={`pill ${statusTone[inv.status]}`}>{t.invoiceStatus[inv.status]}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Line items being edited: a price-list item or a free line. */
interface DraftLine extends NewInvoiceLine {
  key: number;
  label: string;
}
let lineKey = 0;

/** Create or edit (while still a draft) an invoice from the price list and free lines. */
export function InvoiceForm({
  clinicId,
  petId,
  invoice,
  onSaved,
}: {
  clinicId: string;
  petId?: string;
  invoice?: Invoice;
  onSaved: (inv: Invoice) => void;
}) {
  const { t, locale, pop } = useApp();
  const prices = useLoad(() => api.priceItems(clinicId), [clinicId]);
  const patients = useLoad(() => api.patients(clinicId), [clinicId]);
  const [pet, setPet] = useState(invoice?.petId ?? petId ?? '');
  const [lines, setLines] = useState<DraftLine[]>(
    () =>
      invoice?.lines.map((l) => ({
        key: lineKey++,
        label: l.description,
        ...(l.priceItemId ? { priceItemId: l.priceItemId } : { description: l.description }),
        quantity: l.quantity,
        unitPriceAgorot: l.unitPriceAgorot,
        vatRateBps: l.vatRateBps,
      })) ?? [],
  );
  const [notes, setNotes] = useState(invoice?.notes ?? '');
  const [free, setFree] = useState({ description: '', price: '' });
  const action = useAction();

  const addItem = (it: PriceItem) =>
    setLines((cur) => {
      const same = cur.find((l) => l.priceItemId === it.id);
      if (same) return cur.map((l) => (l === same ? { ...l, quantity: l.quantity + 1 } : l));
      return [
        ...cur,
        {
          key: lineKey++,
          label: it.displayName,
          priceItemId: it.id,
          quantity: 1,
          unitPriceAgorot: it.unitPriceAgorot,
          vatRateBps: it.vatRateBps,
        },
      ];
    });
  const addFree = () => {
    const price = Math.round(Number(free.price.replace(',', '.')) * 100);
    if (!free.description.trim() || !(price > 0)) return;
    setLines([
      ...lines,
      {
        key: lineKey++,
        label: free.description.trim(),
        description: free.description.trim(),
        quantity: 1,
        unitPriceAgorot: price,
        vatRateBps: 1800,
      },
    ]);
    setFree({ description: '', price: '' });
  };
  const setQty = (key: number, q: number) =>
    setLines(
      lines
        .map((l) => (l.key === key ? { ...l, quantity: Math.max(1, Math.min(99, q)) } : l))
        .filter((l) => l.quantity > 0),
    );

  const total = lines.reduce((s, l) => s + l.quantity * (l.unitPriceAgorot ?? 0), 0);
  const vat = lines.reduce((s, l) => s + vatOf(l.quantity * (l.unitPriceAgorot ?? 0), l.vatRateBps ?? 1800), 0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = {
      lines: lines.map(({ key: _k, label: _l, ...rest }) => rest),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    };
    const saved = await action.run(() =>
      invoice
        ? api.updateInvoice(clinicId, invoice.id, body)
        : api.createInvoice(clinicId, { ...body, ...(pet ? { petId: pet } : {}) }),
    );
    if (saved) {
      pop();
      onSaved(saved);
    }
  }

  return (
    <form className="pad form" onSubmit={submit}>
      <div className="wide-grid">
        <div className="form">
          {!invoice && (
            <Field label={t.patient}>
              <select value={pet} onChange={(e) => setPet(e.target.value)} disabled={!!petId}>
                <option value="">{t.noPatientSelected}</option>
                {patients.data?.map((p: Patient) => (
                  <option key={p.petId} value={p.petId}>
                    {p.name}
                    {p.owner ? ` · ${p.owner.firstName} ${p.owner.lastName}` : ''}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <SectionTitle>{t.priceList}</SectionTitle>
          {prices.loading && !prices.data && <Loading />}
          {prices.data?.length === 0 && <p className="muted small">{t.noPriceItems}</p>}
          <div className="chips">
            {prices.data?.map((it) => (
              <button type="button" key={it.id} className="chip" onClick={() => addItem(it)}>
                <Icon name="plus" size={14} /> {it.displayName} · {money(ils(it.unitPriceAgorot), locale)}
              </button>
            ))}
          </div>
          <SectionTitle>{t.freeLine}</SectionTitle>
          <div className="free-line">
            <input
              dir="auto"
              placeholder={t.description}
              maxLength={200}
              value={free.description}
              onChange={(e) => setFree({ ...free, description: e.target.value })}
            />
            <input
              inputMode="decimal"
              dir="ltr"
              placeholder="₪"
              value={free.price}
              onChange={(e) => setFree({ ...free, price: e.target.value.replace(/[^\d.,]/g, '') })}
            />
            <button type="button" className="btn ghost small" onClick={addFree}>
              <Icon name="plus" size={14} /> {t.addLine}
            </button>
          </div>
        </div>
        <div className="form">
          <SectionTitle>{t.lines}</SectionTitle>
          <div className="card invoice-lines">
            {lines.length === 0 && <p className="muted small center">{t.addLine}</p>}
            {lines.map((l) => (
              <div key={l.key} className="invoice-line">
                <span className="row-text">
                  <span dir="auto">{l.label}</span>
                  <span className="muted tiny num">{money(ils(l.unitPriceAgorot ?? 0), locale)}</span>
                </span>
                <span className="stepper">
                  <button type="button" onClick={() => setQty(l.key, l.quantity - 1)} aria-label="−">
                    <Icon name="minus" size={14} />
                  </button>
                  <span>{l.quantity}</span>
                  <button type="button" onClick={() => setQty(l.key, l.quantity + 1)} aria-label="+">
                    <Icon name="plus" size={14} />
                  </button>
                </span>
                <strong className="num">{money(ils(l.quantity * (l.unitPriceAgorot ?? 0)), locale)}</strong>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t.delete}
                  onClick={() => setLines(lines.filter((x) => x.key !== l.key))}
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
            ))}
            <div className="totals">
              <div>
                <span>{t.beforeVat}</span>
                <span className="num">{money(ils(total - vat), locale)}</span>
              </div>
              <div>
                <span>{t.vat}</span>
                <span className="num">{money(ils(vat), locale)}</span>
              </div>
              <div className="grand">
                <span>{t.total}</span>
                <span className="num">{money(ils(total), locale)}</span>
              </div>
            </div>
          </div>
          <Field label={t.notes}>
            <textarea dir="auto" rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <ErrorBox error={action.error} />
          <button className="btn primary block" disabled={action.busy || lines.length === 0}>
            {t.saveDraft}
          </button>
        </div>
      </div>
    </form>
  );
}

/** One invoice: lines, totals, and the actions its status allows. */
export function InvoiceDetail({ clinicId, id, onChanged }: { clinicId: string; id: string; onChanged: () => void }) {
  const { t, locale, push, pop } = useApp();
  const openDocument = useOpenDocument();
  const inv = useLoad(() => api.invoice(clinicId, id), [clinicId, id]);
  const action = useAction();
  const [paySheet, setPaySheet] = useState(false);
  // The reason is asked for in the page (window.prompt does not exist in the desktop app).
  const [voidReason, setVoidReason] = useState<string | null>(null);
  const refresh = (updated: Invoice | undefined) => {
    if (updated) {
      inv.setData(updated);
      onChanged();
    }
  };
  const x = inv.data;
  if (inv.loading && !x) return <Loading />;
  if (!x) return <ErrorBox error={inv.error} onRetry={inv.reload} />;
  const voidIt = async () => {
    const reason = voidReason?.trim();
    if (!reason) return;
    const updated = await action.run(() => api.voidInvoice(clinicId, id, reason));
    if (updated) setVoidReason(null);
    refresh(updated);
  };
  return (
    <div className="pad">
      <InvoiceSheet inv={x} />
      <div className="file-actions no-print">
        {x.status === 'DRAFT' && (
          <>
            <button
              className="btn ghost"
              onClick={() =>
                push({
                  title: t.invoice,
                  render: () => <InvoiceForm clinicId={clinicId} invoice={x} onSaved={refresh} />,
                })
              }
            >
              <Icon name="edit" size={16} /> {t.editInvoice}
            </button>
            <button
              className="btn primary"
              disabled={action.busy || x.lines.length === 0}
              onClick={() => void action.run(() => api.issueInvoice(clinicId, id)).then(refresh)}
            >
              <Icon name="check" size={16} /> {t.issue}
            </button>
          </>
        )}
        {x.status === 'ISSUED' && (
          <button className="btn primary" disabled={action.busy} onClick={() => setPaySheet(true)}>
            <Icon name="money" size={16} /> {t.markPaid}
          </button>
        )}
        {x.status !== 'VOID' && x.status !== 'DRAFT' && (
          <button
            className="btn ghost"
            onClick={() =>
              void openDocument(`/v1/clinics/${clinicId}/invoices/${id}/html`, t.invoice, 'invoice.html').catch((e) =>
                alert(errorText(e, t)),
              )
            }
          >
            <Icon name="printer" size={16} /> {t.printInvoice}
          </button>
        )}
        {(x.status === 'DRAFT' || x.status === 'ISSUED') && voidReason === null && (
          <button className="btn ghost danger-text" disabled={action.busy} onClick={() => setVoidReason('')}>
            <Icon name="x" size={16} /> {t.voidInvoice}
          </button>
        )}
      </div>
      {voidReason !== null && (
        <form
          className="card form no-print"
          onSubmit={(e) => {
            e.preventDefault();
            void voidIt();
          }}
        >
          <Field label={t.voidReason}>
            <input
              autoFocus
              dir="auto"
              maxLength={500}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
            />
          </Field>
          <div className="row-actions">
            <button type="submit" className="btn ghost danger-text" disabled={action.busy || !voidReason.trim()}>
              <Icon name="x" size={16} /> {t.voidInvoice}
            </button>
            <button type="button" className="btn ghost" onClick={() => setVoidReason(null)}>
              {t.close}
            </button>
          </div>
        </form>
      )}
      <ErrorBox error={action.error} />
      {paySheet && (
        <Sheet
          title={t.markPaid}
          options={(['CARD_DESK', 'CASH', 'BANK_TRANSFER', 'OTHER'] as const).map((m) => ({
            value: m,
            label: t.paymentMethods[m],
          }))}
          onClose={() => setPaySheet(false)}
          onPick={(m) => {
            setPaySheet(false);
            void action
              .run(() => api.payInvoiceAtDesk(clinicId, id, m as Exclude<PaymentMethod, 'CARD_ONLINE'>))
              .then(refresh);
          }}
        />
      )}
      {x.status === 'VOID' && (
        <button className="link" onClick={pop}>
          {t.back}
        </button>
      )}
    </div>
  );
}

/** The invoice as a document: header, lines, totals. Shared by clinic and owner views. */
function InvoiceSheet({ inv: x }: { inv: Invoice }) {
  const { t, locale } = useApp();
  return (
    <div className="card invoice-doc">
      <div className="invoice-head">
        <div>
          <strong>{x.clinic.legalName ?? pick(x.clinic.name, locale)}</strong>
          <p className="muted small" dir="auto">
            {pick(x.clinic.address, locale)} · <span dir="ltr">{x.clinic.phone}</span>
          </p>
          {x.clinic.taxId && (
            <p className="muted small">
              {t.taxId}: <span dir="ltr">{x.clinic.taxId}</span>
            </p>
          )}
        </div>
        <div className="invoice-no">
          <span className={`pill ${statusTone[x.status]}`}>{t.invoiceStatus[x.status]}</span>
          <strong dir="ltr">{x.numberLabel ?? '—'}</strong>
          <span className="muted small">{formatDate(x.issuedAt ?? x.createdAt, locale)}</span>
        </div>
      </div>
      {(x.pet || x.owner) && (
        <p className="small">
          {x.owner && (
            <>
              {t.owner}: <span dir="auto">{x.owner.displayName}</span>
            </>
          )}
          {x.pet && (
            <>
              {x.owner ? ' · ' : ''}
              {t.patient}: <span dir="auto">{x.pet.name}</span>
            </>
          )}
        </p>
      )}
      <table className="invoice-table">
        <thead>
          <tr>
            <th>{t.description}</th>
            <th className="num">{t.quantity}</th>
            <th className="num">{t.unitPrice}</th>
            <th className="num">{t.total}</th>
          </tr>
        </thead>
        <tbody>
          {x.lines.map((l) => (
            <tr key={l.id}>
              <td dir="auto">{l.description}</td>
              <td className="num">{l.quantity}</td>
              <td className="num">{money(ils(l.unitPriceAgorot), locale)}</td>
              <td className="num">{money(ils(l.totalAgorot), locale)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="totals">
        <div>
          <span>{t.beforeVat}</span>
          <span className="num">{money(ils(x.subtotalAgorot), locale)}</span>
        </div>
        <div>
          <span>{t.vat}</span>
          <span className="num">{money(ils(x.vatAgorot), locale)}</span>
        </div>
        <div className="grand">
          <span>{t.total}</span>
          <span className="num">{money(ils(x.totalAgorot), locale)}</span>
        </div>
      </div>
      {x.status === 'ISSUED' && x.dueAt && (
        <p className="small">
          {t.dueBy}: {formatDate(x.dueAt, locale)}
        </p>
      )}
      {x.status === 'PAID' && x.paidAt && (
        <p className="small ok-text">
          {t.paidOn} {formatDate(x.paidAt, locale)}
          {x.paymentMethod ? ` · ${t.paymentMethods[x.paymentMethod]}` : ''}
        </p>
      )}
      {x.notes && (
        <p className="muted small" dir="auto" style={{ whiteSpace: 'pre-wrap' }}>
          {x.notes}
        </p>
      )}
      {x.clinic.footerNote && (
        <p className="muted tiny" dir="auto">
          {x.clinic.footerNote}
        </p>
      )}
    </div>
  );
}

/** The clinic's services and prices. */
function PriceList({ clinicId, canEdit }: { clinicId: string; canEdit: boolean }) {
  const { t, locale } = useApp();
  const items = useLoad(() => api.priceItems(clinicId, canEdit), [clinicId, canEdit]);
  const [form, setForm] = useState({ code: '', nameHe: '', nameEn: '', price: '', exempt: false });
  const action = useAction();
  async function add(e: FormEvent) {
    e.preventDefault();
    const price = Math.round(Number(form.price.replace(',', '.')) * 100);
    const ok = await action.run(() =>
      api.addPriceItem(clinicId, {
        code: form.code.trim().toUpperCase(),
        name: {
          he: form.nameHe.trim() || form.nameEn.trim(),
          ...(form.nameEn.trim() ? { en: form.nameEn.trim() } : {}),
        },
        unitPriceAgorot: price,
        vatRateBps: form.exempt ? 0 : 1800,
      }),
    );
    if (ok) {
      setForm({ code: '', nameHe: '', nameEn: '', price: '', exempt: false });
      items.reload();
    }
  }
  const toggle = async (it: PriceItem) => {
    if (await action.run(() => api.updatePriceItem(clinicId, it.id, { active: !it.active }))) items.reload();
  };
  return (
    <div className="wide-grid">
      <div>
        {items.loading && !items.data && <Loading />}
        <ErrorBox error={items.error} onRetry={items.reload} />
        {items.data?.length === 0 && <Empty icon="tag" text={t.noPriceItems} />}
        {!!items.data?.length && (
          <div className="card list-card">
            {items.data.map((it) => (
              <div key={it.id} className={`row${it.active ? '' : ' muted'}`}>
                <span className="row-text">
                  <span className="row-title" dir="auto">
                    {it.displayName}
                    {!it.active && <span className="pill"> {t.inactive}</span>}
                  </span>
                  <span className="row-sub" dir="ltr">
                    {it.code}
                    {it.vatRateBps === 0 ? ` · ${t.vatExempt}` : ''}
                  </span>
                </span>
                <strong className="num">{money(ils(it.unitPriceAgorot), locale)}</strong>
                {canEdit && (
                  <button
                    className="icon-btn"
                    aria-label={it.active ? t.delete : t.reopen}
                    onClick={() => void toggle(it)}
                  >
                    <Icon name={it.active ? 'trash' : 'plus'} size={16} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      {canEdit && (
        <form className="card form" onSubmit={add}>
          <h3>{t.addItem}</h3>
          <div className="row2">
            <Field label={t.itemCode}>
              <input
                dir="ltr"
                required
                minLength={2}
                maxLength={24}
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })}
              />
            </Field>
            <Field label={t.priceIls}>
              <input
                inputMode="decimal"
                dir="ltr"
                required
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value.replace(/[^\d.,]/g, '') })}
              />
            </Field>
          </div>
          <Field label={t.itemName}>
            <input
              dir="auto"
              required={!form.nameEn}
              maxLength={120}
              value={form.nameHe}
              onChange={(e) => setForm({ ...form, nameHe: e.target.value })}
            />
          </Field>
          <Field label={t.itemNameEn}>
            <input
              dir="ltr"
              maxLength={120}
              value={form.nameEn}
              onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
            />
          </Field>
          <label className="check">
            <input
              type="checkbox"
              checked={form.exempt}
              onChange={(e) => setForm({ ...form, exempt: e.target.checked })}
            />
            <span>{t.vatExempt}</span>
          </label>
          <ErrorBox error={action.error} />
          <button className="btn primary block" disabled={action.busy}>
            <Icon name="plus" size={16} /> {t.addItem}
          </button>
        </form>
      )}
    </div>
  );
}

function BillingSettingsForm({ clinicId }: { clinicId: string }) {
  const { t } = useApp();
  const current = useLoad(() => api.billingSettings(clinicId), [clinicId]);
  const [form, setForm] = useState<Partial<BillingSettings> | null>(null);
  const action = useAction();
  const [saved, setSaved] = useState(false);
  // The VAT rate as typed ("17.5"), so a decimal point or an empty field survives; converted on save.
  const [vatText, setVatText] = useState<string | null>(null);
  const f = form ?? current.data;
  if (!f) return current.error ? <ErrorBox error={current.error} onRetry={current.reload} /> : <Loading />;
  const set = <K extends keyof BillingSettings>(k: K, v: BillingSettings[K]) => setForm({ ...f, [k]: v });
  async function submit(e: FormEvent) {
    e.preventDefault();
    const vat = vatText === null ? NaN : Number(vatText.trim().replace(',', '.') || NaN);
    const ok = await action.run(() =>
      api.updateBillingSettings(clinicId, {
        legalName: f!.legalName ?? null,
        taxId: f!.taxId ?? null,
        invoicePrefix: f!.invoicePrefix ?? 'INV',
        vatRateBps: Number.isFinite(vat) ? Math.round(vat * 100) : (f!.vatRateBps ?? 1800),
        autoDraftOnVisit: f!.autoDraftOnVisit ?? true,
        onlinePayments: f!.onlinePayments ?? true,
        footerNote: f!.footerNote ?? null,
      }),
    );
    if (ok) {
      current.setData(ok);
      setForm(null);
      setVatText(null);
      setSaved(true);
    }
  }
  return (
    <form className="card form" onSubmit={submit}>
      <Disclaimer doc="clinic" tone="neutral" icon="lock">
        {t.clinicTerms}
      </Disclaimer>
      <Field label={t.legalName}>
        <input
          dir="auto"
          maxLength={200}
          value={f.legalName ?? ''}
          onChange={(e) => set('legalName', e.target.value)}
        />
      </Field>
      <div className="row2">
        <Field label={t.taxId}>
          <input dir="ltr" maxLength={20} value={f.taxId ?? ''} onChange={(e) => set('taxId', e.target.value)} />
        </Field>
        <Field label={t.invoicePrefix}>
          <input
            dir="ltr"
            maxLength={8}
            value={f.invoicePrefix ?? 'INV'}
            onChange={(e) => set('invoicePrefix', e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
          />
        </Field>
      </div>
      <Field label={t.vatRate}>
        <input
          inputMode="decimal"
          dir="ltr"
          value={vatText ?? ((f.vatRateBps ?? 1800) / 100).toString()}
          onChange={(e) => setVatText(e.target.value)}
        />
      </Field>
      <label className="check">
        <input
          type="checkbox"
          checked={f.autoDraftOnVisit ?? true}
          onChange={(e) => set('autoDraftOnVisit', e.target.checked)}
        />
        <span>{t.autoDraft}</span>
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={f.onlinePayments ?? true}
          onChange={(e) => set('onlinePayments', e.target.checked)}
        />
        <span>{t.onlinePaymentsLabel}</span>
      </label>
      <Field label={t.footerNote}>
        <textarea
          dir="auto"
          rows={3}
          maxLength={1000}
          value={f.footerNote ?? ''}
          onChange={(e) => set('footerNote', e.target.value)}
        />
      </Field>
      <ErrorBox error={action.error} />
      {saved && <p className="ok-text small">{t.done}</p>}
      <button className="btn primary block" disabled={action.busy}>
        {t.save}
      </button>
    </form>
  );
}

/** Owner side: invoices from clinics, with online payment where the clinic allows it. */
export function MyInvoices() {
  const { t, locale, push } = useApp();
  const list = useLoad(() => api.myInvoices());
  return (
    <div className="pad">
      {list.loading && !list.data && <Loading />}
      <ErrorBox error={list.error} onRetry={list.reload} />
      {list.data?.length === 0 && <Empty icon="receipt" text={t.noInvoices} />}
      {!!list.data?.length && (
        <div className="card list-card">
          {list.data.map((inv) => (
            <button
              key={inv.id}
              className="row"
              onClick={() =>
                push({
                  title: inv.numberLabel ?? t.invoice,
                  render: () => <MyInvoice id={inv.id} onChanged={list.reload} />,
                })
              }
            >
              <span className="row-icon">
                <Icon name="receipt" />
              </span>
              <span className="row-text">
                <span className="row-title">
                  {pick(inv.clinicName, locale)}
                  {inv.petName ? ` · ${inv.petName}` : ''}
                </span>
                <span className="row-sub">
                  {inv.numberLabel} · {formatDate(inv.issuedAt ?? inv.createdAt, locale)}
                </span>
              </span>
              <span className="invoice-amount">
                <strong className="num">{money(ils(inv.totalAgorot), locale)}</strong>
                <span className={`pill ${statusTone[inv.status]}`}>{t.invoiceStatus[inv.status]}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function MyInvoice({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { t, locale, config } = useApp();
  const openDocument = useOpenDocument();
  const inv = useLoad(() => api.myInvoice(id), [id]);
  const action = useAction();
  const [paid, setPaid] = useState(false);
  // The server has a real payment provider but the app has no card sheet yet.
  const [unavailable, setUnavailable] = useState(false);
  const x = inv.data;
  if (inv.loading && !x) return <Loading />;
  if (!x) return <ErrorBox error={inv.error} onRetry={inv.reload} />;
  const payable = x.status === 'ISSUED' && x.canPayOnline;
  // Only the demo server's simulated payment can be completed in the app (absent = older demo server).
  const canPayInApp = payable && (config.demo ?? true) && !unavailable;
  async function pay() {
    const p = await action.run(() => api.payInvoice(id));
    if (!p) return;
    // The demo server's fake provider completes the payment on request; a real
    // Stripe flow would open the payment sheet with p.clientSecret here.
    if (p.testMode) {
      const ok = await action.run(() => api.testPayInvoice(id).then(() => true));
      if (ok) {
        setPaid(true);
        inv.reload();
        onChanged();
      }
    } else {
      setUnavailable(true);
    }
  }
  return (
    <div className="pad">
      <InvoiceSheet inv={x} />
      {paid && (
        <Notice tone="info" icon="check">
          {t.invoicePaidThanks}
        </Notice>
      )}
      {payable && !canPayInApp && (
        <Notice tone="warn" icon="info">
          {t.payOnlineUnavailableInvoice}
        </Notice>
      )}
      <div className="file-actions no-print">
        {canPayInApp && (
          <button className="btn primary" disabled={action.busy} onClick={() => void pay()}>
            <Icon name="card" size={16} /> {fmt(t.payNow, { amount: money(ils(x.totalAgorot), locale) })}
          </button>
        )}
        <button
          className="btn ghost"
          onClick={() =>
            void openDocument(`/v1/me/invoices/${id}/html`, t.invoice, 'invoice.html').catch((e) =>
              alert(errorText(e, t)),
            )
          }
        >
          <Icon name="printer" size={16} /> {t.printInvoice}
        </button>
      </div>
      {canPayInApp && <p className="muted tiny">{t.payInvoiceHint}</p>}
      <ErrorBox error={action.error} />
    </div>
  );
}

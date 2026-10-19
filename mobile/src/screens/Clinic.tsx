import { useState, type FormEvent } from 'react';
import { api, ApiError, type ChipLookup, type MyClinic, type NewVisit, type Patient, type VaccineCode } from '../api';
import { useApp } from '../ctx';
import { pick } from '../i18n';
import { Icon } from '../icons';
import { Empty, ErrorBox, Field, Loading, PetAvatar, SectionTitle, useAction, useLoad } from '../ui';
import { VisitCard } from './Medical';

const VACCINE_CODES: VaccineCode[] = [
  'RABIES',
  'DHPP',
  'LEPTO',
  'BORDETELLA',
  'FVRCP',
  'FELV',
  'RHDV',
  'MYXOMATOSIS',
  'OTHER',
];
// Remembered while the app runs, for staff who work at more than one clinic.
let lastClinicId: string | null = null;

const digits = (s: string) => s.replace(/\D/g, '');
const localNow = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16); // value for <input type="datetime-local">
};
const inOneYear = () => new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);

/** The clinic tab: the clinic's patients, a microchip lookup, and each patient's file. */
export function ClinicHome({ clinics }: { clinics: MyClinic[] }) {
  const { t, locale, push } = useApp();
  const [clinicId, setClinicId] = useState(
    clinics.find((c) => c.clinicId === lastClinicId)?.clinicId ?? clinics[0]!.clinicId,
  );
  const [q, setQ] = useState('');
  const patients = useLoad(() => api.patients(clinicId), [clinicId]);
  const pickClinic = (id: string) => {
    lastClinicId = id;
    setClinicId(id);
  };

  const needle = q.trim().toLocaleLowerCase();
  const num = digits(q);
  const shown = patients.data?.filter(
    (p) =>
      !needle ||
      p.name.toLocaleLowerCase().includes(needle) ||
      (num.length >= 3 && (p.microchipNumber?.includes(num) || digits(p.owner?.phone ?? '').includes(num))) ||
      `${p.owner?.firstName ?? ''} ${p.owner?.lastName ?? ''}`.toLocaleLowerCase().includes(needle),
  );
  const open = (p: Patient) =>
    push({ title: p.name, render: () => <PatientFile clinicId={clinicId} patient={p} onChanged={patients.reload} /> });

  return (
    <div className="pad">
      {clinics.length > 1 ? (
        <div className="chips scroll-x">
          {clinics.map((c) => (
            <button
              key={c.clinicId}
              className={c.clinicId === clinicId ? 'chip active' : 'chip'}
              onClick={() => pickClinic(c.clinicId)}
            >
              <Icon name="hospital" size={16} /> {pick(c.name, locale)}
            </button>
          ))}
        </div>
      ) : (
        <p className="clinic-name">
          <Icon name="hospital" size={18} /> {pick(clinics[0]!.name, locale)}
        </p>
      )}

      <ChipSearch clinicId={clinicId} patients={patients.data ?? []} onOpen={open} />

      <SectionTitle>
        {t.clinicPatients}
        {patients.data ? ` (${patients.data.length})` : ''}
      </SectionTitle>
      <input
        className="search-input"
        type="search"
        dir="auto"
        placeholder={t.searchPatients}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {patients.loading && !patients.data && <Loading />}
      <ErrorBox error={patients.error} onRetry={patients.reload} />
      {patients.data?.length === 0 && <Empty icon="paw" text={t.noPatients} />}
      {!!shown?.length && (
        <div className="card list-card">
          {shown.map((p) => (
            <button key={p.petId} className="chat-row" onClick={() => open(p)}>
              <PetAvatar species={p.species} size="sm" />
              <span className="row-text">
                <span className="chat-row-top">
                  <strong dir="auto">{p.name}</strong>
                  {!p.grant.canWrite && <span className="pill">{t.readOnly}</span>}
                </span>
                <span className="muted small" dir="auto">
                  {t[p.species]}
                  {p.breed ? ` · ${p.breed}` : ''}
                  {p.owner ? ` · ${p.owner.firstName} ${p.owner.lastName}` : ''}
                  {p.organization ? ` · ${pick(p.organization.name, locale)}` : ''}
                </span>
              </span>
              <Icon name="chevron" size={18} className="chev flip-rtl" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ChipSearch({
  clinicId,
  patients,
  onOpen,
}: {
  clinicId: string;
  patients: Patient[];
  onOpen: (p: Patient) => void;
}) {
  const { t } = useApp();
  const [chip, setChip] = useState('');
  const [found, setFound] = useState<ChipLookup | null>(null);
  const action = useAction();
  async function lookUp(e: FormEvent) {
    e.preventDefault();
    setFound(null);
    const r = await action.run(() => api.lookupChip(chip, clinicId));
    if (!r) return;
    const patient = patients.find((p) => p.petId === r.petId);
    if (patient) onOpen(patient);
    else setFound(r);
  }
  return (
    <div className="card chip-search">
      <span className="field-label">{t.chipLookup}</span>
      <form className="inline-form" onSubmit={lookUp}>
        <input
          inputMode="numeric"
          dir="ltr"
          maxLength={15}
          placeholder={t.chipDigits}
          value={chip}
          onChange={(e) => setChip(digits(e.target.value))}
        />
        <button className="btn primary small" disabled={action.busy || chip.length !== 15}>
          <Icon name="search" size={16} /> {t.lookUp}
        </button>
      </form>
      {action.error instanceof ApiError && action.error.status === 404 ? (
        <p className="notice small">{t.chipNotFound}</p>
      ) : (
        <ErrorBox error={action.error} />
      )}
      {found && (
        <div className="lookup-result">
          <PetAvatar species={found.species} size="sm" />
          <div className="row-text">
            <strong dir="auto">{found.name}</strong>
            <span className="muted small">
              {t[found.species]}
              {found.breed ? ` · ${found.breed}` : ''}
            </span>
            <p className="notice small">{t.noAccessYet}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function PatientFile({
  clinicId,
  patient: p,
  onChanged,
}: {
  clinicId: string;
  patient: Patient;
  onChanged: () => void;
}) {
  const { t, locale, push, clinics } = useApp();
  // Only vets record visits; clinic admins see the file.
  const isVet = clinics.some((c) => c.clinicId === clinicId && c.roles.includes('VET'));
  const visits = useLoad(() => api.clinicVisits(p.petId, clinicId), [p.petId, clinicId]);
  const contact = p.owner
    ? { name: `${p.owner.firstName} ${p.owner.lastName}`, phone: p.owner.phone }
    : p.organization
      ? { name: pick(p.organization.name, locale), phone: p.organization.phone }
      : null;
  return (
    <div className="pad">
      <div className="card patient-head">
        <PetAvatar species={p.species} size="lg" />
        <div className="row-text">
          <strong dir="auto">{p.name}</strong>
          <span className="muted small" dir="auto">
            {t[p.species]}
            {p.breed ? ` · ${p.breed}` : ''}
          </span>
          {p.microchipNumber && (
            <span className="muted small" dir="ltr">
              {t.microchipShort} {p.microchipNumber}
            </span>
          )}
          {contact && (
            <span className="small">
              {t.owner}: <span dir="auto">{contact.name}</span>
            </span>
          )}
        </div>
        {contact?.phone && (
          <a className="btn small ghost" href={`tel:${contact.phone}`} aria-label={t.call}>
            <Icon name="phone" size={16} />
          </a>
        )}
      </div>
      {p.grant.canWrite && isVet ? (
        <button
          className="btn primary block"
          onClick={() =>
            push({
              title: `${t.recordVisit} · ${p.name}`,
              render: () => (
                <RecordVisit
                  clinicId={clinicId}
                  patient={p}
                  onSaved={() => {
                    visits.reload();
                    onChanged();
                  }}
                />
              ),
            })
          }
        >
          <Icon name="plus" size={18} /> {t.recordVisit}
        </button>
      ) : (
        !p.grant.canWrite && <p className="notice small">{t.readOnly}</p>
      )}
      <SectionTitle>{t.visits}</SectionTitle>
      {visits.loading && !visits.data && <Loading />}
      <ErrorBox error={visits.error} onRetry={visits.reload} />
      {visits.data?.length === 0 && <Empty icon="file" text={t.noVisits} />}
      <ol className="timeline">
        {visits.data?.map((v) => (
          <li key={v.id}>
            <VisitCard visit={v} />
          </li>
        ))}
      </ol>
    </div>
  );
}

interface VaccineRow {
  code: VaccineCode;
  nextDue: string;
  product: string;
  batch: string;
}

function RecordVisit({ clinicId, patient: p, onSaved }: { clinicId: string; patient: Patient; onSaved: () => void }) {
  const { t, pop } = useApp();
  const [when, setWhen] = useState(localNow());
  const [form, setForm] = useState({ reason: '', diagnosis: '', treatment: '', notes: '', kg: '' });
  const [vaccines, setVaccines] = useState<VaccineRow[]>([]);
  const action = useAction();
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const setVaccine = (i: number, patch: Partial<VaccineRow>) =>
    setVaccines(vaccines.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  const defaultCode: VaccineCode = p.species === 'CAT' ? 'FVRCP' : p.species === 'RABBIT' ? 'RHDV' : 'RABIES';

  async function submit(e: FormEvent) {
    e.preventDefault();
    // A visit "now" must not be in the future by the time it reaches the server.
    const visitedAt = new Date(Math.min(new Date(when).getTime(), Date.now() - 60_000)).toISOString();
    const kg = Number(form.kg.replace(',', '.'));
    const opt = (s: string) => (s.trim() ? s.trim() : undefined);
    const body: NewVisit = {
      clinicId,
      visitedAt,
      vaccinations: vaccines.map((v) => ({
        vaccineCode: v.code,
        administeredAt: visitedAt,
        ...(v.nextDue ? { nextDueAt: `${v.nextDue}T09:00:00.000Z` } : {}),
        ...(opt(v.product) ? { productName: opt(v.product) } : {}),
        ...(opt(v.batch) ? { batchNumber: opt(v.batch) } : {}),
      })),
      ...(opt(form.reason) ? { reason: opt(form.reason) } : {}),
      ...(opt(form.diagnosis) ? { diagnosis: opt(form.diagnosis) } : {}),
      ...(opt(form.treatment) ? { treatment: opt(form.treatment) } : {}),
      ...(opt(form.notes) ? { notes: opt(form.notes) } : {}),
      ...(kg > 0 && kg <= 200 ? { weightGrams: Math.round(kg * 1000) } : {}),
    };
    if (await action.run(() => api.recordVisit(p.petId, body))) {
      onSaved();
      alert(t.visitSaved);
      pop();
    }
  }

  const forbidden = action.error instanceof ApiError && action.error.status === 403;
  return (
    <form className="pad form" onSubmit={submit}>
      <Field label={t.visitDate}>
        <input type="datetime-local" required value={when} max={localNow()} onChange={(e) => setWhen(e.target.value)} />
      </Field>
      <Field label={t.reason}>
        <input dir="auto" maxLength={500} value={form.reason} onChange={set('reason')} />
      </Field>
      <Field label={t.diagnosis}>
        <textarea dir="auto" rows={2} maxLength={5000} value={form.diagnosis} onChange={set('diagnosis')} />
      </Field>
      <Field label={t.treatment}>
        <textarea dir="auto" rows={2} maxLength={5000} value={form.treatment} onChange={set('treatment')} />
      </Field>
      <Field label={t.notes}>
        <textarea dir="auto" rows={2} maxLength={10000} value={form.notes} onChange={set('notes')} />
      </Field>
      <Field label={t.weightKg}>
        <input
          inputMode="decimal"
          dir="ltr"
          value={form.kg}
          onChange={(e) => setForm({ ...form, kg: e.target.value.replace(/[^\d.,]/g, '') })}
        />
      </Field>

      <SectionTitle>{t.vaccinations}</SectionTitle>
      {vaccines.map((v, i) => (
        <div key={i} className="card vaccine-input">
          <div className="vaccine-input-top">
            <select value={v.code} onChange={(e) => setVaccine(i, { code: e.target.value as VaccineCode })}>
              {VACCINE_CODES.map((c) => (
                <option key={c} value={c}>
                  {t.vaccineCodes[c]}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setVaccines(vaccines.filter((_, j) => j !== i))}
              aria-label={t.delete}
            >
              <Icon name="trash" size={18} />
            </button>
          </div>
          <Field label={t.nextDue}>
            <input type="date" value={v.nextDue} onChange={(e) => setVaccine(i, { nextDue: e.target.value })} />
          </Field>
          <div className="row2">
            <Field label={t.productName}>
              <input
                dir="auto"
                maxLength={120}
                value={v.product}
                onChange={(e) => setVaccine(i, { product: e.target.value })}
              />
            </Field>
            <Field label={t.batch}>
              <input
                dir="ltr"
                maxLength={60}
                value={v.batch}
                onChange={(e) => setVaccine(i, { batch: e.target.value })}
              />
            </Field>
          </div>
        </div>
      ))}
      <button
        type="button"
        className="btn ghost block"
        onClick={() => setVaccines([...vaccines, { code: defaultCode, nextDue: inOneYear(), product: '', batch: '' }])}
      >
        <Icon name="syringe" size={18} /> {t.addVaccine}
      </button>

      {forbidden && <p className="notice small">{t.vetNotVerified}</p>}
      <ErrorBox error={action.error} />
      <button className="btn primary block" disabled={action.busy}>
        {action.busy ? t.loading : t.save}
      </button>
    </form>
  );
}

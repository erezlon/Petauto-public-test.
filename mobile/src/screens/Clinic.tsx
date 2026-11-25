import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  api,
  ApiError,
  type Appointment,
  type ChipLookup,
  type ClinicNote,
  type MyClinic,
  type NewVisit,
  type Patient,
  type VaccineCode,
  type Visit,
} from '../api';
import { useApp } from '../ctx';
import { intlLocale, pick } from '../i18n';
import { Icon } from '../icons';
import { fmt } from '../i18nExtra';
import { mergeTemplateText, missingVaccines, templatesFor, type TemplateText } from '../visitTemplates';
import {
  Empty,
  ErrorBox,
  errorText,
  Field,
  formatDate,
  formatDateTime,
  Loading,
  memberNo,
  money,
  Notice,
  PetAvatar,
  SectionTitle,
  Segmented,
  useAction,
  useLoad,
  useOpenDocument,
  useWide,
} from '../ui';
import { VisitCard } from './Medical';
import { ChatScreen } from './Community';
import { ClinicPicker, NewTaskForm, startClinic, TaskList } from './Dashboard';
import { TriageForm, TriageList, TriageView } from './Triage';
import { InvoiceList } from './Billing';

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
/** The usual vaccines per species, offered as one-tap chips when recording a visit. */
const QUICK_VACCINES: Partial<Record<Patient['species'], VaccineCode[]>> = {
  DOG: ['RABIES', 'DHPP', 'LEPTO', 'BORDETELLA'],
  CAT: ['FVRCP', 'FELV', 'RABIES'],
  RABBIT: ['RHDV', 'MYXOMATOSIS'],
};

const digits = (s: string) => s.replace(/\D/g, '');
const localNow = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16); // value for <input type="datetime-local">
};
const inOneYear = () => new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
const today = () => new Date().toISOString().slice(0, 10);
const ils = (agorot: number) => ({ amountAgorot: agorot, currency: 'ILS' as const });

/** The 8-character member number from the owner's card ("AB12 CD34", or "PETAUTO:AB12CD34" from its QR code), or null. */
const memberQuery = (s: string) => {
  const m = s
    .replace(/^\s*PETAUTO:/i, '')
    .replace(/\s/g, '')
    .toUpperCase();
  return /^[0-9A-F]{8}$/.test(m) ? m : null;
};
const sameMember = (petId: string, member: string) => memberNo(petId).replace(/\s/g, '') === member;

type Sort = 'name' | 'lastVisit' | 'due';
let lastSelectedPatient: string | null = null;

/** The Patients tab: search, a microchip lookup, and each patient's file (beside the list on wide screens). */
export function ClinicHome({ clinics }: { clinics: MyClinic[] }) {
  const { t, locale, push } = useApp();
  const wide = useWide();
  const [clinicId, setClinicId] = useState(() => startClinic(clinics));
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('name');
  // Remembered while the app runs: coming back from a pushed page (a recorded visit) keeps the file open.
  const [selected, setSelectedState] = useState<string | null>(() => lastSelectedPatient);
  const setSelected = (id: string | null) => {
    lastSelectedPatient = id;
    setSelectedState(id);
  };
  const patients = useLoad(() => api.patients(clinicId), [clinicId]);
  const searchRef = useRef<HTMLInputElement>(null);

  // On a desktop the search box is the first thing a receptionist needs.
  useEffect(() => {
    if (wide) searchRef.current?.focus();
  }, [wide, clinicId]);

  const needle = q.trim().toLocaleLowerCase();
  const num = digits(q);
  const member = memberQuery(q);
  const shown = (patients.data ?? [])
    .filter(
      (p) =>
        !needle ||
        p.name.toLocaleLowerCase().includes(needle) ||
        (member !== null && sameMember(p.petId, member)) ||
        (num.length >= 3 && (p.microchipNumber?.includes(num) || digits(p.owner?.phone ?? '').includes(num))) ||
        `${p.owner?.firstName ?? ''} ${p.owner?.lastName ?? ''}`.toLocaleLowerCase().includes(needle),
    )
    .sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name, locale)
        : sort === 'lastVisit'
          ? (b.lastVisitAt ?? '').localeCompare(a.lastVisitAt ?? '')
          : (a.nextVaccineDueAt ?? '9999').localeCompare(b.nextVaccineDueAt ?? '9999'),
    );
  const open = (p: Patient) => {
    if (wide) setSelected(p.petId);
    else
      push({
        title: p.name,
        render: () => <PatientFile clinicId={clinicId} patient={p} onChanged={patients.reload} />,
      });
  };
  const current = shown.find((p) => p.petId === selected) ?? patients.data?.find((p) => p.petId === selected);
  const now = today();
  // A member number that no patient here matches: ask the server (the owner may not have shared the file yet).
  const memberMiss = member !== null && !!patients.data && shown.length === 0;
  const lookup = useLoad(
    () => (memberMiss && member ? api.lookupMember(member, clinicId) : Promise.resolve(null)),
    [memberMiss, member, clinicId],
  );

  const list = (
    <div className="split-side">
      <ClinicPicker
        clinics={clinics}
        value={clinicId}
        onChange={(id) => {
          setClinicId(id);
          setSelected(null);
        }}
      />
      <ChipSearch clinicId={clinicId} patients={patients.data ?? []} onOpen={open} />
      <SectionTitle
        action={
          <span className="title-actions">
            <button
              className="link small"
              disabled={!patients.data?.length}
              onClick={() => void api.exportPatientsCsv(clinicId).catch((e) => alert(errorText(e, t)))}
            >
              {t.exportCsv}
            </button>
            <select
              className="sort-select"
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              aria-label={t.sortBy}
            >
              {(['name', 'lastVisit', 'due'] as Sort[]).map((s) => (
                <option key={s} value={s}>
                  {t.sortOptions[s]}
                </option>
              ))}
            </select>
          </span>
        }
      >
        {t.clinicPatients}
        {patients.data ? ` (${patients.data.length})` : ''}
      </SectionTitle>
      <input
        ref={searchRef}
        className="search-input"
        type="search"
        dir="auto"
        placeholder={t.searchPatientsMember}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && shown[0]) open(shown[0]);
        }}
      />
      {memberMiss && <MemberLookup lookup={lookup} />}
      {patients.loading && !patients.data && <Loading />}
      <ErrorBox error={patients.error} onRetry={patients.reload} />
      {patients.data?.length === 0 && <Empty icon="paw" text={t.noPatients} />}
      {!!shown.length && (
        <div className="card list-card">
          {shown.map((p) => {
            const due = p.nextVaccineDueAt?.slice(0, 10);
            return (
              <button
                key={p.petId}
                className={`chat-row${p.petId === selected && wide ? ' selected' : ''}`}
                onClick={() => open(p)}
              >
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
                  <span className="patient-meta">
                    {p.lastVisitAt && (
                      <span>
                        {t.lastVisit}: {formatDate(p.lastVisitAt, locale)}
                      </span>
                    )}
                    {due && (
                      <span className={due < now ? 'late' : 'due'}>
                        {t.nextDueShort}: {formatDate(due, locale)}
                      </span>
                    )}
                    {!!p.openTasks && (
                      <span>
                        {t.openTasks}: {p.openTasks}
                      </span>
                    )}
                    {!!p.balanceDueAgorot && (
                      <span className="balance">
                        {t.balanceDue}: {money(ils(p.balanceDueAgorot), locale)}
                      </span>
                    )}
                  </span>
                </span>
                <Icon name="chevron" size={18} className="chev flip-rtl" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  if (!wide) return <div className="pad">{list}</div>;
  return (
    <div className="pad">
      <div className="split">
        {list}
        <div className="split-main">
          {current ? (
            <PatientFile key={current.petId} clinicId={clinicId} patient={current} onChanged={patients.reload} />
          ) : (
            <div className="split-empty">
              <span>
                <Icon name="paw" size={32} />
                <p>{t.openInNewPane}</p>
              </span>
            </div>
          )}
        </div>
      </div>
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
      {found && <LookupCard found={found} />}
    </div>
  );
}

/** A pet found by microchip or member number that the clinic cannot open yet. */
function LookupCard({ found }: { found: ChipLookup }) {
  const { t } = useApp();
  return (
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
  );
}

/** The server's answer for a member number that matched none of the clinic's patients. */
function MemberLookup({
  lookup,
}: {
  lookup: { loading: boolean; error: unknown; data: ChipLookup | null | undefined };
}) {
  const { t } = useApp();
  if (lookup.loading) return <Loading />;
  if (lookup.error instanceof ApiError && lookup.error.status === 404)
    return <p className="notice small">{t.memberNotFound}</p>;
  if (lookup.error) return <ErrorBox error={lookup.error} />;
  if (!lookup.data) return null;
  return (
    <div className="card chip-search">
      <LookupCard found={lookup.data} />
    </div>
  );
}

type FileSection = 'visits' | 'notes' | 'tasks' | 'triage' | 'billing';

/** One patient: owner contact, the actions a vet needs, and the file's sections. */
export function PatientFile({
  clinicId,
  patient: p,
  onChanged,
}: {
  clinicId: string;
  patient: Patient;
  onChanged: () => void;
}) {
  const { t, locale, push, clinics, config } = useApp();
  const [section, setSection] = useState<FileSection>('visits');
  // Only vets record visits and run triage; clinic admins see the file.
  const isVet = clinics.some((c) => c.clinicId === clinicId && c.roles.includes('VET'));
  const canRecord = p.grant.canWrite && isVet;
  // Medical records are for the clinic's vets; the desk sees the file's other sections.
  const visits = useLoad(
    () => (isVet ? api.clinicVisits(p.petId, clinicId) : Promise.resolve([] as Visit[])),
    [p.petId, clinicId, isVet],
  );
  const docs = useAction();
  const openDocument = useOpenDocument();
  const contact = p.owner
    ? { name: `${p.owner.firstName} ${p.owner.lastName}`, phone: p.owner.phone, email: p.owner.email }
    : p.organization
      ? { name: pick(p.organization.name, locale), phone: p.organization.phone, email: undefined }
      : null;
  const openVisitForm = () =>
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
    });
  const messageOwner = async () => {
    const r = await docs.run(() => api.contactOwner(clinicId, p.petId));
    if (r) push({ title: contact?.name ?? t.messageOwner, render: () => <ChatScreen id={r.conversationId} /> });
  };
  const openTriage = () =>
    push({
      title: `${t.triageTitle} · ${p.name}`,
      render: () => (
        <TriageForm
          clinicId={clinicId}
          patient={p}
          onDone={(note) => {
            setSection('triage');
            push({ title: t.triageTitle, render: () => <TriageView note={note} /> });
          }}
        />
      ),
    });

  return (
    <div className="pad patient-file">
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
              {contact.phone && (
                <>
                  {' · '}
                  <a href={`tel:${contact.phone}`} dir="ltr">
                    {contact.phone}
                  </a>
                </>
              )}
              {contact.email && (
                <>
                  {' · '}
                  <a href={`mailto:${contact.email}`} dir="ltr">
                    {contact.email}
                  </a>
                </>
              )}
            </span>
          )}
        </div>
        {contact?.phone && (
          <a className="btn small ghost no-print" href={`tel:${contact.phone}`} aria-label={t.call}>
            <Icon name="phone" size={16} />
          </a>
        )}
      </div>

      <div className="file-actions no-print">
        {canRecord && (
          <button className="btn primary" onClick={openVisitForm}>
            <Icon name="plus" size={18} /> {t.recordVisit}
          </button>
        )}
        {canRecord && config.features.ai && (
          <button className="btn ghost" onClick={openTriage}>
            <Icon name="sparkle" size={18} /> {t.triageTitle}
          </button>
        )}
        <button className="btn ghost" onClick={() => window.print()}>
          <Icon name="printer" size={18} /> {t.print}
        </button>
        {isVet && (
          <button
            className="btn ghost"
            disabled={docs.busy}
            onClick={() =>
              void docs.run(() =>
                openDocument(api.certificateUrl(p.petId, clinicId), t.certificate, 'certificate.html'),
              )
            }
          >
            <Icon name="file" size={18} /> {t.certificate}
          </button>
        )}
        {p.owner && (
          <button className="btn ghost" disabled={docs.busy} onClick={() => void messageOwner()}>
            <Icon name="chat" size={18} /> {t.messageOwner}
          </button>
        )}
      </div>
      <ErrorBox error={docs.error} />
      {!p.grant.canWrite && <p className="notice small">{t.readOnly}</p>}

      <Segmented
        value={section}
        onChange={setSection}
        options={[
          { value: 'visits', label: t.visits },
          { value: 'notes', label: t.clinicNotes },
          { value: 'tasks', label: t.tasks },
          ...(config.features.ai ? [{ value: 'triage' as const, label: t.triageTitle }] : []),
          { value: 'billing', label: t.invoices },
        ]}
      />
      {section === 'visits' && !isVet && <Notice tone="neutral">{t.recordsVetsOnly}</Notice>}
      {section === 'visits' && isVet && (
        <>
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
        </>
      )}
      {section === 'notes' && <PatientNotes clinicId={clinicId} petId={p.petId} />}
      {section === 'tasks' && <PatientTasks clinicId={clinicId} petId={p.petId} />}
      {section === 'triage' && <TriageList petId={p.petId} clinicId={clinicId} />}
      {section === 'billing' && <InvoiceList clinicId={clinicId} petId={p.petId} />}
    </div>
  );
}

/** The clinic's own notes about a patient: pinned first, with a quick add. */
function PatientNotes({ clinicId, petId }: { clinicId: string; petId: string }) {
  const { t, locale } = useApp();
  const notes = useLoad(() => api.clinicNotes(clinicId, petId), [clinicId, petId]);
  const [body, setBody] = useState('');
  const action = useAction();
  async function add(e: FormEvent) {
    e.preventDefault();
    if (await action.run(() => api.addClinicNote(clinicId, petId, body.trim()))) {
      setBody('');
      notes.reload();
    }
  }
  const pin = async (n: ClinicNote) => {
    if (await action.run(() => api.pinClinicNote(clinicId, petId, n.id, !n.pinned))) notes.reload();
  };
  const remove = async (n: ClinicNote) => {
    if (!confirm(`${t.delete}?`)) return;
    if (await action.run(() => api.deleteClinicNote(clinicId, petId, n.id).then(() => true))) notes.reload();
  };
  return (
    <>
      <p className="muted small">{t.clinicNotesHint}</p>
      <form className="card form" onSubmit={add}>
        <textarea
          dir="auto"
          rows={2}
          maxLength={4000}
          placeholder={t.addNote}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') e.currentTarget.form?.requestSubmit();
          }}
        />
        <ErrorBox error={action.error} />
        <button className="btn primary small" disabled={action.busy || !body.trim()}>
          <Icon name="plus" size={16} /> {t.addNote}
        </button>
      </form>
      {notes.loading && !notes.data && <Loading />}
      <ErrorBox error={notes.error} onRetry={notes.reload} />
      {notes.data?.length === 0 && <Empty icon="edit" text={t.noNotes} />}
      {!!notes.data?.length && (
        <div className="card list-card">
          {notes.data.map((n) => (
            <div key={n.id} className={`note${n.pinned ? ' pinned' : ''}`}>
              <div className="note-head">
                <span>
                  {n.author.firstName} {n.author.lastName} · {formatDateTime(n.createdAt, locale)}
                </span>
                <span>
                  <button className="link tiny" onClick={() => void pin(n)}>
                    {n.pinned ? t.unpin : t.pin}
                  </button>{' '}
                  <button className="link tiny danger-text" onClick={() => void remove(n)}>
                    {t.delete}
                  </button>
                </span>
              </div>
              <p dir="auto">{n.body}</p>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function PatientTasks({ clinicId, petId }: { clinicId: string; petId: string }) {
  const tasks = useLoad(() => api.clinicTasks(clinicId, { status: 'OPEN', petId }), [clinicId, petId]);
  return (
    <>
      {tasks.loading && !tasks.data && <Loading />}
      <ErrorBox error={tasks.error} onRetry={tasks.reload} />
      {tasks.data && <TaskList clinicId={clinicId} tasks={tasks.data} onChanged={tasks.reload} />}
      <NewTaskForm clinicId={clinicId} petId={petId} onAdded={tasks.reload} />
    </>
  );
}

interface VaccineRow {
  code: VaccineCode;
  nextDue: string;
  product: string;
  batch: string;
}

function RecordVisit({
  clinicId,
  patient: p,
  onSaved,
  appointmentId,
}: {
  clinicId: string;
  patient: Patient;
  onSaved: () => void;
  /** When the visit is for a booked appointment: the saved visit completes it. */
  appointmentId?: string;
}) {
  const { t, locale, pop } = useApp();
  const [when, setWhen] = useState(localNow());
  const [form, setForm] = useState({ reason: '', diagnosis: '', treatment: '', notes: '', kg: '' });
  const [vaccines, setVaccines] = useState<VaccineRow[]>([]);
  const action = useAction();
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const setVaccine = (i: number, patch: Partial<VaccineRow>) =>
    setVaccines(vaccines.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  const defaultCode: VaccineCode = p.species === 'CAT' ? 'FVRCP' : p.species === 'RABBIT' ? 'RHDV' : 'RABIES';
  const addVaccine = (code: VaccineCode = defaultCode) =>
    setVaccines((cur) => [...cur, { code, nextDue: inOneYear(), product: '', batch: '' }]);
  // Templates and "repeat last visit" fill empty fields and add the vaccine rows still missing (next dose
  // in a year); text the vet already typed is replaced only after a confirm().
  const visits = useLoad(() => api.clinicVisits(p.petId, clinicId), [p.petId, clinicId]);
  const lastVisit = (visits.data ?? [])
    .filter((v) => v.contentAvailable && v.status !== 'ENTERED_IN_ERROR')
    .sort((a, b) => b.visitedAt.localeCompare(a.visitedAt))[0];
  const applyTemplate = (text: TemplateText, codes: VaccineCode[]) => {
    const { clashes } = mergeTemplateText(form, text, false);
    const fields = new Intl.ListFormat(intlLocale(locale), { type: 'conjunction' }).format(clashes.map((k) => t[k]));
    const replace = clashes.length > 0 && confirm(fmt(t.templateOverwrite, { fields }));
    setForm({ ...form, ...mergeTemplateText(form, text, replace).next });
    const add = missingVaccines(
      vaccines.map((v) => v.code),
      codes,
    );
    if (add.length)
      setVaccines([...vaccines, ...add.map((code) => ({ code, nextDue: inOneYear(), product: '', batch: '' }))]);
  };

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (action.busy) return;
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
    const visit = await action.run(() => api.recordVisit(p.petId, body));
    if (visit) {
      // The appointment is a convenience; the visit stands even if linking it fails.
      if (appointmentId) await api.completeAppointment(clinicId, appointmentId, visit.id).catch(() => {});
      onSaved();
      alert(t.visitSaved);
      pop();
    }
  }

  const forbidden = action.error instanceof ApiError && action.error.status === 403;
  return (
    <form
      className="pad form"
      onSubmit={submit}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') void submit();
      }}
    >
      <div className="visit-templates">
        <span className="field-label">{t.visitTemplates}</span>
        <div className="chips">
          {lastVisit && (
            <button
              type="button"
              className="chip"
              onClick={() =>
                applyTemplate(
                  lastVisit,
                  lastVisit.vaccinations.flatMap((x) => (x.vaccineCode ? [x.vaccineCode] : [])),
                )
              }
            >
              <Icon name="clock" size={14} /> {t.repeatLastVisit}
            </button>
          )}
          {templatesFor(p.species).map((tpl) => (
            <button
              type="button"
              key={tpl.id}
              className="chip"
              onClick={() => applyTemplate(t.visitTemplate[tpl.id], tpl.vaccines)}
            >
              <Icon name="clipboard" size={14} /> {t.visitTemplate[tpl.id].name}
            </button>
          ))}
        </div>
      </div>
      <div className="wide-grid">
        <div className="form">
          <Field label={t.visitDate}>
            <input
              type="datetime-local"
              required
              value={when}
              max={localNow()}
              onChange={(e) => setWhen(e.target.value)}
            />
          </Field>
          <Field label={t.reason}>
            <input dir="auto" maxLength={500} autoFocus value={form.reason} onChange={set('reason')} />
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
        </div>
        <div className="form">
          <SectionTitle>{t.vaccinations}</SectionTitle>
          <div className="chips">
            {(QUICK_VACCINES[p.species] ?? ['RABIES']).map((c) => (
              <button type="button" key={c} className="chip" onClick={() => addVaccine(c)}>
                <Icon name="plus" size={14} /> {t.vaccineCodes[c]}
              </button>
            ))}
          </div>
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
          <button type="button" className="btn ghost block" onClick={() => addVaccine()}>
            <Icon name="syringe" size={18} /> {t.addVaccine}
          </button>
        </div>
      </div>

      {forbidden && <p className="notice small">{t.vetNotVerified}</p>}
      <ErrorBox error={action.error} />
      <button className="btn primary block" disabled={action.busy}>
        {action.busy ? t.loading : t.save}
      </button>
      <p className="muted tiny center">{t.ctrlEnterHint}</p>
    </form>
  );
}

/** The visit form for a booked appointment's patient; the saved visit completes the appointment. */
function RecordVisitForAppointment({
  clinicId,
  appointment: a,
  onSaved,
}: {
  clinicId: string;
  appointment: Appointment;
  onSaved: () => void;
}) {
  const { t } = useApp();
  const patients = useLoad(() => api.patients(clinicId), [clinicId]);
  if (patients.loading && !patients.data) return <Loading />;
  if (!patients.data) return <ErrorBox error={patients.error} onRetry={patients.reload} />;
  const patient = patients.data.find((p) => p.petId === a.petId);
  if (!patient) return <Empty icon="paw" text={t.apptNotPatient} />;
  // A view-only share: nothing can be recorded, so say so instead of failing at save time.
  if (!patient.grant.canWrite) return <Notice tone="warn">{t.readOnly}</Notice>;
  return <RecordVisit clinicId={clinicId} patient={patient} appointmentId={a.id} onSaved={onSaved} />;
}

/** Opens the visit form for an appointment from the agenda (clinic dashboard). */
export function openRecordVisitForAppointment(
  app: { push: (p: { title: string; render: () => ReactNode }) => void; t: { recordVisit: string } },
  clinicId: string,
  a: Appointment,
  onSaved: () => void,
) {
  app.push({
    title: `${app.t.recordVisit} · ${a.pet.name}`,
    render: () => <RecordVisitForAppointment clinicId={clinicId} appointment={a} onSaved={onSaved} />,
  });
}

import { useState, type ReactNode } from 'react';
import { api, ApiError, type Pet, type Vaccination, type Visit } from '../api';
import { useApp } from '../ctx';
import { pick } from '../i18n';
import { fmt } from '../i18nExtra';
import { Icon } from '../icons';
import { Disclaimer } from './Legal';
import { TriageList } from './Triage';
import {
  ageText,
  Empty,
  ErrorBox,
  formatDate,
  formatDateTime,
  Loading,
  PetAvatar,
  PhotoButton,
  SectionTitle,
  Segmented,
  useAction,
  useLoad,
  useOpenDocument,
} from '../ui';
import { Assistant } from './Assistant';
import { Care } from './Care';
import { AddPet, EditPet } from './More';
import { BookAppointment } from './Appointments';

type Section = 'visits' | 'vaccines' | 'sharing';
const SOON_DAYS = 30;

/** Latest dose per vaccine, with its next due date when that is overdue or within 30 days. */
export function dueVaccines(list: Vaccination[]) {
  const latest = new Map<string, Vaccination>();
  for (const v of list) {
    const key = v.vaccineName.he;
    const cur = latest.get(key);
    if (!cur || cur.administeredAt < v.administeredAt) latest.set(key, v);
  }
  const now = Date.now();
  return [...latest.values()]
    .filter((v): v is Vaccination & { nextDueAt: string } => !!v.nextDueAt)
    .map((v) => {
      const days = (new Date(v.nextDueAt).getTime() - now) / 86_400_000;
      return {
        name: v.vaccineName.he,
        nextDueAt: v.nextDueAt,
        state: days < 0 ? 'overdue' : days <= SOON_DAYS ? 'soon' : 'ok',
      };
    })
    .filter((v) => v.state !== 'ok');
}

export function Medical() {
  const { t, pets, pet, selectPet, push, config } = useApp();
  const [section, setSection] = useState<Section>('visits');

  if (!pet)
    return (
      <div className="pad">
        <Empty icon="paw" text={t.noPets} />
        <button className="primary" onClick={() => push({ title: t.addPet, render: () => <AddPet /> })}>
          {t.addPet}
        </button>
      </div>
    );

  return (
    <div className="pad">
      {pets.length > 1 && (
        <div className="chips scroll-x">
          {pets.map((p) => (
            <button key={p.id} className={p.id === pet.id ? 'chip active' : 'chip'} onClick={() => selectPet(p.id)}>
              <span dir="auto">{p.name}</span>
            </button>
          ))}
        </div>
      )}
      <PetSummary pet={pet} />
      <div className={config.features.ai ? 'quick-pair' : ''}>
        {config.features.ai && (
          <button
            className="card quick"
            onClick={() => push({ title: `${t.assistant} · ${pet.name}`, render: () => <Assistant pet={pet} /> })}
          >
            <Icon name="sparkle" size={20} /> {t.assistantShort}
          </button>
        )}
        <button
          className="card quick"
          onClick={() => push({ title: `${t.care} · ${pet.name}`, render: () => <Care pet={pet} /> })}
        >
          <Icon name="scale" size={20} /> {t.care}
        </button>
      </div>
      <Disclaimer doc="medical" tone="neutral" icon="alert">
        {t.healthFileNotice}
      </Disclaimer>
      <Segmented
        value={section}
        onChange={setSection}
        options={[
          { value: 'visits', label: t.visits },
          { value: 'vaccines', label: t.vaccinations },
          { value: 'sharing', label: t.sharing },
        ]}
      />
      {section === 'visits' && <VisitsPanel pet={pet} />}
      {section === 'vaccines' && <VaccinesPanel pet={pet} />}
      {section === 'sharing' && <SharingPanel pet={pet} />}
    </div>
  );
}

function PetSummary({ pet }: { pet: Pet }) {
  const { t, reloadPets, push } = useApp();
  const action = useAction();
  const facts = [t[pet.species], t[pet.sex], pet.breed, ageText(pet, t)].filter(Boolean).join(' · ');
  const upload = (photo: Blob) =>
    void action.run(async () => {
      await api.setPetPhoto(pet.id, photo);
      await reloadPets();
    });
  return (
    <div className="card pet-summary">
      <div className="avatar-edit">
        <PetAvatar species={pet.species} photoUrl={pet.photoUrl} size="xl" />
        <PhotoButton onPicked={upload} className="avatar-cam">
          <Icon name="camera" size={16} />
          <span className="sr-only">{pet.photoUrl ? t.changePhoto : t.addPhoto}</span>
        </PhotoButton>
      </div>
      <div className="row-text">
        <div className="title-row">
          <h2 dir="auto">{pet.name}</h2>
          <button
            className="icon-btn outline small"
            aria-label={t.editPet}
            onClick={() => push({ title: `${t.editPet} · ${pet.name}`, render: () => <EditPet pet={pet} /> })}
          >
            <Icon name="edit" size={18} />
          </button>
        </div>
        <p className="muted">{facts}</p>
        {pet.microchipNumber && (
          <p className="muted small">
            {t.microchip}: <span dir="ltr">{pet.microchipNumber}</span>
          </p>
        )}
        {action.busy ? (
          <span className="small muted">{t.uploading}</span>
        ) : pet.photoUrl ? (
          <button
            className="link small danger-text"
            onClick={() =>
              void action.run(async () => {
                await api.removePetPhoto(pet.id);
                await reloadPets();
              })
            }
          >
            {t.removePhoto}
          </button>
        ) : (
          <PhotoButton onPicked={upload} className="link small">
            <Icon name="camera" size={14} /> {t.addPhoto}
          </PhotoButton>
        )}
        <ErrorBox error={action.error} />
      </div>
    </div>
  );
}

function VisitsPanel({ pet }: { pet: Pet }) {
  const { t, config, push } = useApp();
  const visits = useLoad(() => api.visits(pet.id), [pet.id]);
  const more = useAction();
  const next = visits.data?.nextCursor;
  /** Appends the next page of older visits. */
  async function loadMore(cursor: string) {
    const page = await more.run(() => api.visits(pet.id, cursor));
    if (page)
      visits.setData((cur) => (cur ? { items: [...cur.items, ...page.items], nextCursor: page.nextCursor } : page));
  }
  if (visits.loading) return <Loading />;
  return (
    <>
      <button
        className="btn ghost block"
        onClick={() =>
          push({ title: `${t.apptBookVisit} · ${pet.name}`, render: () => <BookAppointment petId={pet.id} /> })
        }
      >
        <Icon name="calendar" size={18} /> {t.apptBookVisit}
      </button>
      <ErrorBox error={visits.error} onRetry={visits.reload} />
      {visits.data?.items.length === 0 && <Empty icon="file" text={t.noVisits} />}
      {config.features.ai && <TriageList petId={pet.id} forOwner />}
      <ol className="timeline">
        {visits.data?.items.map((v) => (
          <li key={v.id}>
            <VisitCard visit={v} />
          </li>
        ))}
      </ol>
      <ErrorBox error={more.error} />
      {next && (
        <button className="btn ghost block" disabled={more.busy} onClick={() => void loadMore(next)}>
          {t.loadMore}
        </button>
      )}
    </>
  );
}

/** "1.2 MB" / "340 KB" for an attachment. */
const fileSize = (bytes: number, locale: string) =>
  bytes >= 1_048_576
    ? `${(bytes / 1_048_576).toLocaleString(locale, { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/**
 * One visit in a timeline. A corrected version (FINAL, superseding another) says so and why; the version it
 * replaced and a visit entered in error stay, faded, with their state and reason. Attachments open as files.
 */
export function VisitCard({
  visit: v,
  clinicId,
  actions,
}: {
  visit: Visit;
  /** Staff pass the clinic they act for; the server checks the file's access that way. */
  clinicId?: string;
  /** What the viewer may still do with the visit (the authoring clinic's corrections). */
  actions?: ReactNode;
}) {
  const { t, locale } = useApp();
  const open = useAction();
  const files = (v.attachments ?? []).filter((a) => a.status === 'READY');
  const rows: [string, string | null][] = [
    [t.reason, v.reason],
    [t.diagnosis, v.diagnosis],
    [t.treatment, v.treatment],
    [t.notes, v.notes],
    [t.weight, v.weightGrams ? `${(v.weightGrams / 1000).toLocaleString(locale)} ${t.kg}` : null],
    [t.changeReason, v.supersedesId ? v.changeReason : null],
  ];
  return (
    <article className={v.status === 'FINAL' ? 'card visit' : 'card visit superseded'}>
      <header className="visit-head">
        <strong>{formatDate(v.visitedAt, locale)}</strong>
        {v.status === 'FINAL' && v.supersedesId && <span className="pill brand-soft">{t.correctedVersion}</span>}
        {v.status === 'AMENDED' && <span className="pill">{t.amended}</span>}
        {v.status === 'ENTERED_IN_ERROR' && <span className="pill warn">{t.enteredInError}</span>}
      </header>
      <p className="muted small">
        <Icon name="hospital" size={14} /> {pick(v.clinic.name, locale)} · {t.vet}: {v.vet.firstName} {v.vet.lastName}
      </p>
      {v.status === 'AMENDED' && <p className="muted small">{t.amendedHint}</p>}
      {v.status === 'ENTERED_IN_ERROR' && v.statusReason && (
        <p className="muted small" dir="auto">
          {t.retractReason}: {v.statusReason}
        </p>
      )}
      {!v.contentAvailable ? (
        <p className="muted">{t.recordUnavailable}</p>
      ) : (
        <dl className="facts">
          {rows
            .filter(([, val]) => val)
            .map(([k, val]) => (
              <div key={k} className="fact">
                <dt>{k}</dt>
                <dd dir="auto">{val}</dd>
              </div>
            ))}
        </dl>
      )}
      {v.vaccinations.length > 0 && (
        <div className="vaccines">
          {v.vaccinations.map((x) => (
            <span key={x.id} className="pill ok">
              <Icon name="syringe" size={14} /> {pick(x.vaccineName, locale)}
            </span>
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="attachments">
          <span className="muted small">{fmt(t.attachmentsCount, { n: files.length })}</span>
          {files.map((a) => (
            <button
              key={a.id}
              type="button"
              className="link"
              disabled={open.busy}
              onClick={() => void open.run(() => api.openAttachment(v.id, a.id, a.fileName, clinicId))}
            >
              <Icon name={a.contentType.startsWith('image/') ? 'image' : 'file'} size={16} />
              <span dir="auto">{a.fileName}</span>
              <span className="muted tiny" dir="ltr">
                {fileSize(a.sizeBytes, locale)}
              </span>
            </button>
          ))}
          <ErrorBox error={open.error} />
        </div>
      )}
      {actions}
    </article>
  );
}

export function VaccinesPanel({ pet }: { pet: Pet }) {
  const { t, locale } = useApp();
  const list = useLoad(() => api.vaccinations(pet.id), [pet.id]);
  const print = useAction();
  const openDocument = useOpenDocument();
  if (list.loading) return <Loading />;
  const due = new Map(dueVaccines(list.data ?? []).map((d) => [d.name, d.state]));
  return (
    <>
      <ErrorBox error={list.error} onRetry={list.reload} />
      <div className="doc-actions no-print">
        <button
          className="btn ghost"
          disabled={print.busy}
          onClick={() =>
            void print.run(() => openDocument(api.certificateUrl(pet.id), t.vaccinationCertificate, 'certificate.html'))
          }
        >
          <Icon name="printer" size={18} /> {t.vaccinationCertificate}
        </button>
      </div>
      <ErrorBox error={print.error} />
      {list.data?.length === 0 && <Empty icon="syringe" text={t.noVaccines} />}
      <div className="card list-card">
        {list.data?.map((v) => {
          const state = v.nextDueAt ? (due.get(v.vaccineName.he) ?? 'ok') : null;
          return (
            <div key={v.id} className="vaccine-row">
              <span className="row-icon">
                <Icon name="syringe" />
              </span>
              <span className="row-text">
                <span className="row-title">{pick(v.vaccineName, locale)}</span>
                <span className="row-sub">
                  {t.givenOn}: {formatDate(v.administeredAt, locale)}
                  {v.nextDueAt && ` · ${t.nextDue}: ${formatDate(v.nextDueAt, locale)}`}
                </span>
              </span>
              {state && (
                <span className={`pill ${state === 'overdue' ? 'danger' : state === 'soon' ? 'warn' : 'ok'}`}>
                  {state === 'overdue' ? t.overdue : state === 'soon' ? t.dueSoon : t.upToDate}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

type ClinicRef = { id: string; name: string };
/** A translated label for a server code, or the code itself when it is newer than the app. */
const label = (map: Record<string, string>, key: string) => map[key] ?? key;

function SharingPanel({ pet }: { pet: Pet }) {
  const { t, locale, reloadPets } = useApp();
  const grants = useLoad(() => api.grants(pet.id), [pet.id]);
  const log = useLoad(() => api.accessLog(pet.id), [pet.id]);
  // Sharing needs the medical-data consent, which sign-up does not ask for.
  const consent = useLoad(() =>
    api.consents().then((c) => c.find((x) => x.type === 'MEDICAL_DATA_PROCESSING')?.granted === true),
  );
  const action = useAction();
  const sharing = useAction();
  const [query, setQuery] = useState('');
  // The clinic waiting for the owner's consent before access is given.
  const [pending, setPending] = useState<ClinicRef | null>(null);
  const results = useLoad(
    () => (query.trim().length >= 2 ? api.searchClinics(query.trim()) : Promise.resolve([])),
    [query],
  );

  const active = grants.data?.filter((g) => g.status === 'ACTIVE') ?? [];
  const grantedIds = new Set(active.map((g) => g.clinic.id));

  /** Gives the clinic access, recording the consent first when the owner has just agreed. */
  async function share(clinic: ClinicRef, agreed = false) {
    const ok = await sharing.run(async () => {
      if (agreed) {
        await api.setConsent('MEDICAL_DATA_PROCESSING', true);
        consent.setData(true);
      }
      try {
        await api.grant(pet.id, clinic.id);
      } catch (e) {
        // The server insists on the consent: show the step instead of its raw message.
        if (e instanceof ApiError && e.status === 409 && e.code === 'consent_required') {
          setPending(clinic);
          return false;
        }
        throw e;
      }
      return true;
    });
    if (!ok) return;
    setPending(null);
    setQuery('');
    grants.reload();
    log.reload();
  }

  return (
    <>
      <div className="card toggle-card">
        <div>
          <strong>{t.emergencyAccessLabel}</strong>
          <p className="muted small">{t.emergencyAccessHint}</p>
        </div>
        <label className="switch">
          <input
            type="checkbox"
            checked={pet.emergencyAccessAllowed}
            disabled={action.busy}
            onChange={(e) =>
              void action.run(async () => {
                await api.updatePet(pet.id, { emergencyAccessAllowed: e.target.checked });
                await reloadPets();
              })
            }
          />
          <span />
        </label>
      </div>
      <ErrorBox error={action.error} />

      <SectionTitle>{t.sharedWith}</SectionTitle>
      {grants.loading && <Loading />}
      <ErrorBox error={grants.error} onRetry={grants.reload} />
      {!grants.loading && active.length === 0 && <p className="muted pad-y">{t.noShares}</p>}
      <div className="card list-card">
        {active.map((g) => (
          <div key={g.id} className="vaccine-row">
            <span className="row-icon">
              <Icon name={g.kind === 'EMERGENCY' ? 'alert' : 'hospital'} />
            </span>
            <span className="row-text">
              <span className="row-title">{pick(g.clinic.name, locale)}</span>
              <span className="row-sub">
                {g.kind === 'EMERGENCY' ? t.emergencyGrant : formatDate(g.createdAt, locale)}
              </span>
            </span>
            {g.kind === 'OWNER' && (
              <button
                className="pill danger"
                disabled={action.busy}
                onClick={() =>
                  void action.run(async () => {
                    await api.revokeGrant(pet.id, g.id);
                    grants.reload();
                    log.reload();
                  })
                }
              >
                {t.revoke}
              </button>
            )}
          </div>
        ))}
      </div>

      <SectionTitle>{t.shareWithClinic}</SectionTitle>
      <div className="search-box">
        <Icon name="search" size={18} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.searchClinic} dir="auto" />
      </div>
      {pending ? (
        <div className="card consent-card">
          <h3>
            <Icon name="lock" size={18} /> {t.medicalConsentTitle}
          </h3>
          <p className="small" dir="auto">
            {fmt(t.medicalConsentText, { pet: pet.name, clinic: pending.name })}
          </p>
          <Disclaimer doc="medical" tone="neutral" icon="eye">
            {t.medicalConsentHint}
          </Disclaimer>
          <ErrorBox error={sharing.error} />
          <div className="file-actions">
            <button className="btn ghost" disabled={sharing.busy} onClick={() => setPending(null)}>
              {t.cancel}
            </button>
            <button className="btn primary" disabled={sharing.busy} onClick={() => void share(pending, true)}>
              {t.medicalConsentAgree}
            </button>
          </div>
        </div>
      ) : (
        <>
          {query.trim().length >= 2 && (
            <div className="card list-card">
              {results.loading && <Loading />}
              {results.data?.map((c) => {
                const clinic: ClinicRef = { id: c.id, name: c.display.name.value };
                return (
                  <div key={c.id} className="vaccine-row">
                    <span className="row-text">
                      <span className="row-title" dir={c.display.name.dir}>
                        {c.display.name.value}
                      </span>
                      <span className="row-sub">{c.display.city.value}</span>
                    </span>
                    {grantedIds.has(c.id) ? (
                      <span className="pill ok">
                        <Icon name="check" size={14} />
                      </span>
                    ) : (
                      <button
                        className="pill brand"
                        disabled={sharing.busy}
                        onClick={() => {
                          if (consent.data) void share(clinic);
                          else setPending(clinic);
                        }}
                      >
                        {t.grantAccess}
                      </button>
                    )}
                  </div>
                );
              })}
              {results.data?.length === 0 && <p className="muted pad">{t.noClinics}</p>}
            </div>
          )}
          <ErrorBox error={sharing.error} />
        </>
      )}

      <SectionTitle>
        <Icon name="eye" size={18} /> {t.accessLog}
      </SectionTitle>
      {log.loading && <Loading />}
      {log.data?.length === 0 && <p className="muted pad-y">{t.noAccessLog}</p>}
      <div className="card list-card">
        {log.data?.slice(0, 20).map((e, i) => (
          <div key={i} className="log-row">
            <span className="row-text">
              <span className="row-title">
                {e.actor?.role === 'OWNER' ? t.you : (e.actor?.name ?? label(t.auditRoles, e.actor?.role ?? 'SYSTEM'))}
                {e.clinic && <span className="muted"> · {pick(e.clinic.name, locale)}</span>}
              </span>
              <span className="row-sub">
                {label(t.auditActions, e.action)} · {formatDateTime(e.at, locale)}
              </span>
            </span>
            {e.outcome === 'DENIED' && <span className="pill danger">{t.denied}</span>}
          </div>
        ))}
      </div>
    </>
  );
}

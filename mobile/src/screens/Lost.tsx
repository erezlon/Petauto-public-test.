import { useEffect, useState, type FormEvent } from 'react';
import { api, type LostReport } from '../api';
import { useApp } from '../ctx';
import { Icon } from '../icons';
import { Disclaimer } from './Legal';
import {
  Empty,
  ErrorBox,
  Field,
  Loading,
  PetAvatar,
  relTime,
  Segmented,
  useAction,
  useLoad,
  formatDateTime,
} from '../ui';
import { myLocation, PlacePicker, startPlace, type Place } from './Clinics';
import { openChat } from './Community';

type Section = 'nearby' | 'mine' | 'report';

/** Lost pets. Inside Community it sits under the section tabs, so it uses chips instead of a second tab row. */
export function Lost({ embedded = false }: { embedded?: boolean }) {
  const { t } = useApp();
  const [section, setSection] = useState<Section>('nearby');
  const options: { value: Section; label: string }[] = [
    { value: 'nearby', label: t.nearby },
    { value: 'mine', label: t.myReports },
    { value: 'report', label: t.reportLost },
  ];
  return (
    <div className={embedded ? '' : 'pad'}>
      <Disclaimer doc="medical" tone="neutral" icon="eye">
        {t.lostPublicNotice}
      </Disclaimer>
      {embedded ? (
        <div className="chips">
          {options.map((o) => (
            <button
              key={o.value}
              className={section === o.value ? 'chip active' : 'chip'}
              onClick={() => setSection(o.value)}
            >
              {o.value === 'report' && <Icon name="plus" size={16} />} {o.label}
            </button>
          ))}
        </div>
      ) : (
        <Segmented value={section} onChange={setSection} options={options} />
      )}
      {section === 'nearby' && <Nearby />}
      {section === 'mine' && <MyReports />}
      {section === 'report' && <ReportForm onDone={() => setSection('mine')} />}
    </div>
  );
}

function Nearby() {
  const { t, me } = useApp();
  const [place, setPlace] = useState<Place | null>(null);
  const mine = useLoad(() => api.myLostReports());
  const reports = useLoad(
    () => (place ? api.lostNear(place.lat, place.lng) : Promise.resolve(null)),
    [place?.lat, place?.lng],
  );
  // Start near the user if location is allowed, otherwise at the last place chosen
  // (Tel Aviv for users in Israel). Undefined until the location answer arrives.
  const [located, setLocated] = useState(false);
  useEffect(
    () =>
      void myLocation().then((p) => {
        setPlace(p ?? startPlace(me?.country));
        setLocated(true);
      }),
    [],
  );
  const myIds = new Set(mine.data?.map((r) => r.id));

  return (
    <>
      <PlacePicker value={place?.key ?? null} onPick={setPlace} />
      {(reports.loading || !located) && <Loading />}
      {located && !place && <p className="muted small">{t.choosePlace}</p>}
      <ErrorBox error={reports.error} onRetry={reports.reload} />
      {reports.data?.length === 0 && <Empty icon="search" text={t.noLostNearby} />}
      <ul className="list">
        {reports.data?.map((r) => (
          <li key={r.id}>
            <LostCard report={r} own={myIds.has(r.id)} />
          </li>
        ))}
      </ul>
    </>
  );
}

function LostCard({ report: r, own }: { report: LostReport; own: boolean }) {
  const app = useApp();
  const { t, locale, push } = app;
  return (
    <article className="card lost-card">
      <header className="lost-head">
        <PetAvatar species={r.pet.species} photoUrl={r.pet.photoUrl} size="lg" />
        <div className="row-text">
          <strong className="lost-name" dir="auto">
            {r.pet.name}
          </strong>
          <span className="muted small">{[t[r.pet.species], r.pet.breed].filter(Boolean).join(' · ')}</span>
          <span className="small">
            <Icon name="clock" size={14} /> {t.lastSeen} {relTime(r.lastSeenAt, locale)}
            {r.distanceMeters !== undefined && (
              <>
                {' · '}
                <Icon name="pin" size={14} />{' '}
                {(r.distanceMeters / 1000).toLocaleString(locale, { maximumFractionDigits: 1 })} {t.km}
              </>
            )}
          </span>
        </div>
        <span className={`pill ${r.status === 'OPEN' ? 'danger' : 'ok'}`}>{t[r.status]}</span>
      </header>
      {r.description && (
        <p className="lost-desc" dir="auto">
          {r.description}
        </p>
      )}
      {!own && r.status === 'OPEN' && (
        <footer className="lost-actions">
          <button
            className="primary small"
            onClick={() => push({ title: t.foundIt, render: () => <ClaimForm report={r} /> })}
          >
            <Icon name="check" size={16} /> {t.foundIt}
          </button>
          <button className="secondary small" onClick={() => void openChat(app, { lostReportId: r.id })}>
            <Icon name="chat" size={16} /> {t.messageOwner}
          </button>
        </footer>
      )}
    </article>
  );
}

function ClaimForm({ report }: { report: LostReport }) {
  const { t, pop } = useApp();
  const [message, setMessage] = useState('');
  const [phone, setPhone] = useState('');
  const action = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => api.claimFound(report.id, message.trim(), phone.trim() || undefined));
    if (ok) {
      alert(t.claimSent);
      pop();
    }
  }

  return (
    <div className="pad">
      <div className="card lost-head">
        <PetAvatar species={report.pet.species} photoUrl={report.pet.photoUrl} />
        <strong dir="auto">{report.pet.name}</strong>
      </div>
      <form className="card form" onSubmit={submit}>
        <Field label={t.claimMessage}>
          <textarea
            required
            rows={4}
            maxLength={1000}
            dir="auto"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </Field>
        <Field label={t.contactPhone}>
          <input
            type="tel"
            dir="ltr"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="050-123-4567"
          />
        </Field>
        <ErrorBox error={action.error} />
        <button className="primary" disabled={action.busy}>
          {t.send}
        </button>
      </form>
    </div>
  );
}

function MyReports() {
  const { t, locale, push } = useApp();
  const reports = useLoad(() => api.myLostReports());
  const action = useAction();
  if (reports.loading) return <Loading />;
  return (
    <>
      <ErrorBox error={reports.error ?? action.error} onRetry={reports.reload} />
      {reports.data?.length === 0 && <Empty icon="search" text={t.noMyReports} />}
      <ul className="list">
        {reports.data?.map((r) => (
          <li key={r.id} className="card lost-card">
            <header className="lost-head">
              <PetAvatar species={r.pet.species} photoUrl={r.pet.photoUrl} size="lg" />
              <div className="row-text">
                <strong className="lost-name" dir="auto">
                  {r.pet.name}
                </strong>
                <span className="small">
                  {t.lastSeen}: {formatDateTime(r.lastSeenAt, locale)}
                </span>
              </div>
              <span className={`pill ${r.status === 'OPEN' ? 'danger' : 'ok'}`}>{t[r.status]}</span>
            </header>
            <footer className="lost-actions">
              <button
                className="secondary small"
                onClick={() => push({ title: `${t.claims} · ${r.pet.name}`, render: () => <Claims report={r} /> })}
              >
                {t.claims} ({r.claimsCount ?? 0})
              </button>
              {r.status === 'OPEN' && (
                <button
                  className="secondary small"
                  disabled={action.busy}
                  onClick={() =>
                    confirm(t.confirm) &&
                    void action.run(async () => {
                      await api.closeLostReport(r.id);
                      reports.reload();
                    })
                  }
                >
                  <Icon name="home" size={16} /> {t.closeReport}
                </button>
              )}
            </footer>
          </li>
        ))}
      </ul>
    </>
  );
}

function Claims({ report }: { report: LostReport }) {
  const { t, locale } = useApp();
  const claims = useLoad(() => api.claims(report.id), [report.id]);
  const action = useAction();
  const decide = (claimId: string, accept: boolean) =>
    void action.run(async () => {
      await (accept ? api.acceptClaim(report.id, claimId) : api.rejectClaim(report.id, claimId));
      claims.reload();
    });

  return (
    <div className="pad">
      {claims.loading && <Loading />}
      <ErrorBox error={claims.error ?? action.error} onRetry={claims.reload} />
      {claims.data?.length === 0 && <Empty icon="users" text={t.noClaims} />}
      <ul className="list">
        {claims.data?.map((c) => (
          <li key={c.id} className="card claim">
            <header className="post-head">
              <strong>{c.finder.firstName}</strong>
              <span className="muted small">{relTime(c.createdAt, locale)}</span>
              <span className="pill">{t[c.status]}</span>
            </header>
            {c.message && <p dir="auto">{c.message}</p>}
            {c.finder.contactPhone && (
              <a className="pill brand" href={`tel:${c.finder.contactPhone}`} dir="ltr">
                <Icon name="phone" size={14} /> {c.finder.contactPhone}
              </a>
            )}
            {c.status === 'SUBMITTED' && (
              <footer className="lost-actions">
                <button className="primary small" disabled={action.busy} onClick={() => decide(c.id, true)}>
                  {t.accept}
                </button>
                <button className="secondary small" disabled={action.busy} onClick={() => decide(c.id, false)}>
                  {t.reject}
                </button>
              </footer>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Local "YYYY-MM-DDTHH:mm" for <input type="datetime-local">. */
const localNow = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

function ReportForm({ onDone }: { onDone: () => void }) {
  const { t, pets, pet } = useApp();
  const [petId, setPetId] = useState(pet?.id ?? '');
  const [when, setWhen] = useState(localNow());
  const [place, setPlace] = useState<Place | null>(null);
  const [description, setDescription] = useState('');
  const action = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!place) return;
    const ok = await action.run(() =>
      api.reportLost({
        petId,
        lastSeenAt: new Date(when).toISOString(),
        location: { lat: place.lat, lng: place.lng },
        ...(description.trim() ? { description: description.trim() } : {}),
      }),
    );
    if (ok) {
      alert(t.reportPublished);
      onDone();
    }
  }

  if (pets.length === 0) return <Empty icon="paw" text={t.noPets} />;
  return (
    <form className="card form" onSubmit={submit}>
      <Field label={t.choosePet}>
        <select required value={petId} onChange={(e) => setPetId(e.target.value)}>
          {pets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t.whenLastSeen}>
        <input type="datetime-local" required max={localNow()} value={when} onChange={(e) => setWhen(e.target.value)} />
      </Field>
      <Field label={t.whereLastSeen}>
        <PlacePicker value={place?.key ?? null} onPick={setPlace} />
        {place && (
          <span className="small ok-text">
            <Icon name="check" size={14} /> {t.locationSet}
          </span>
        )}
      </Field>
      <Field label={`${t.description} (${t.optional})`}>
        <textarea
          rows={3}
          maxLength={1000}
          dir="auto"
          value={description}
          placeholder={t.descriptionHint}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <ErrorBox error={action.error} />
      <button className="primary danger-bg" disabled={action.busy || !place || !petId}>
        <Icon name="alert" size={18} /> {t.submitReport}
      </button>
    </form>
  );
}

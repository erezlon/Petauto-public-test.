// Screens that only the clinic app (PetAuto Clinic) shows: the team of a
// clinic, PetAuto's admin area, and a short More page.
import { useEffect, useState, type FormEvent } from 'react';
import { api, settings, type AdminVet, type ClinicHit, type StaffMember } from '../api';
import { useApp } from '../ctx';
import { LOCALES, pick } from '../i18n';
import { Icon } from '../icons';
import { fmt } from '../i18nExtra';
import { CITIES, myLocation } from './Clinics';
import { VetApply } from './More';
import {
  Empty,
  ErrorBox,
  Field,
  formatDate,
  Initials,
  Loading,
  Row,
  Segmented,
  SectionTitle,
  useAction,
  useLoad,
} from '../ui';

/** For someone with no clinic role yet: what this app is, and the vet licence step. */
export function StaffWelcome() {
  const { t, me } = useApp();
  const vet = me?.vetProfile;
  return (
    <div className="pad">
      <div className="card intro-card">
        <Icon name="hospital" size={28} />
        <div>
          <strong>{t.staffOnlyTitle}</strong>
          <p className="small">{t.staffOnlyText}</p>
        </div>
      </div>
      {vet ? (
        <div className="card toggle-card">
          <div>
            <strong>{t.licenceNumber}</strong>
            <p className="muted small" dir="ltr">
              {vet.licenseNumber}
            </p>
          </div>
          <span className={`pill ${vet.status === 'VERIFIED' ? 'ok' : vet.status === 'PENDING' ? 'warn' : 'danger'}`}>
            {t.vetStatus[vet.status]}
          </span>
        </div>
      ) : (
        <>
          <SectionTitle>{t.imAVet}</SectionTitle>
          <VetApply embedded />
        </>
      )}
    </div>
  );
}

/** A clinic's team: list, add by e-mail, remove. For clinic admins and PetAuto admins. */
export function StaffManager({ clinicId }: { clinicId: string }) {
  const { t } = useApp();
  const staff = useLoad(() => api.clinicStaff(clinicId), [clinicId]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'VET' | 'CLINIC_ADMIN'>('VET');
  const action = useAction();

  async function add(e: FormEvent) {
    e.preventDefault();
    if (await action.run(() => api.addStaff(clinicId, email.trim(), role))) {
      setEmail('');
      staff.reload();
    }
  }
  async function remove(m: StaffMember) {
    if (!confirm(fmt(t.removeStaffConfirm, { name: `${m.firstName} ${m.lastName}`, role: t.roles[m.role] }))) return;
    if (await action.run(() => api.removeStaff(clinicId, m.userId, m.role).then(() => true))) staff.reload();
  }

  return (
    <>
      {staff.loading && !staff.data && <Loading />}
      <ErrorBox error={staff.error} onRetry={staff.reload} />
      {!!staff.data?.length && (
        <div className="card list-card">
          {staff.data.map((m) => (
            <div key={`${m.userId}-${m.role}`} className="chat-row">
              <Initials name={`${m.firstName} ${m.lastName}`} />
              <span className="row-text">
                <span className="chat-row-top">
                  <strong dir="auto">
                    {m.firstName} {m.lastName}
                  </strong>
                  <span className="pill">{t.roles[m.role]}</span>
                </span>
                <span className="muted small" dir="ltr">
                  {m.email}
                  {m.vetLicenseNumber ? ` · ${m.vetLicenseNumber}` : ''}
                </span>
              </span>
              <button className="icon-btn" onClick={() => void remove(m)} aria-label={t.delete}>
                <Icon name="trash" size={18} />
              </button>
            </div>
          ))}
        </div>
      )}
      <SectionTitle>{t.addStaff}</SectionTitle>
      <form className="card form" onSubmit={add}>
        <Field label={t.staffEmail} hint={t.staffEmailHint}>
          <input type="email" dir="ltr" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <div className="chips">
          {(['VET', 'CLINIC_ADMIN'] as const).map((r) => (
            <button type="button" key={r} className={role === r ? 'chip active' : 'chip'} onClick={() => setRole(r)}>
              {t.roles[r]}
            </button>
          ))}
        </div>
        <ErrorBox error={action.error} />
        <button className="btn primary block" disabled={action.busy || !email.trim()}>
          <Icon name="plus" size={18} /> {t.addStaff}
        </button>
      </form>
    </>
  );
}

/** The Team tab: the clinics where the user is a clinic admin. */
export function TeamTab() {
  const { clinics, locale } = useApp();
  const mine = clinics.filter((c) => c.roles.includes('CLINIC_ADMIN'));
  const [clinicId, setClinicId] = useState(mine[0]?.clinicId ?? '');
  if (!mine.length) return null;
  return (
    <div className="pad">
      {mine.length > 1 ? (
        <div className="chips scroll-x">
          {mine.map((c) => (
            <button
              key={c.clinicId}
              className={c.clinicId === clinicId ? 'chip active' : 'chip'}
              onClick={() => setClinicId(c.clinicId)}
            >
              {pick(c.name, locale)}
            </button>
          ))}
        </div>
      ) : (
        <p className="clinic-name">
          <Icon name="hospital" size={18} /> {pick(mine[0]!.name, locale)}
        </p>
      )}
      <StaffManager clinicId={clinicId} />
    </div>
  );
}

type AdminSection = 'vets' | 'clinics' | 'reports';
// Kept while the app runs, so coming back from a clinic's team returns to Clinics.
let lastAdminSection: AdminSection = 'vets';

/** PetAuto's own admin area: vet licences, clinics and their teams, reported posts. */
export function AdminTab() {
  const { t } = useApp();
  const [section, setSectionState] = useState<AdminSection>(lastAdminSection);
  const setSection = (s: AdminSection) => {
    lastAdminSection = s;
    setSectionState(s);
  };
  return (
    <div className="pad">
      <Segmented
        value={section}
        onChange={setSection}
        options={[
          { value: 'vets', label: t.vetApplications },
          { value: 'clinics', label: t.clinicsAdmin },
          { value: 'reports', label: t.reports },
        ]}
      />
      {section === 'vets' && <VetReview />}
      {section === 'clinics' && <ClinicAdmin />}
      {section === 'reports' && <Reports />}
    </div>
  );
}

function VetReview() {
  const { t, locale } = useApp();
  const [status, setStatus] = useState<'PENDING' | 'VERIFIED'>('PENDING');
  const list = useLoad(() => api.adminVets(status), [status]);
  const action = useAction();
  const review = async (v: AdminVet, decision: 'VERIFIED' | 'REJECTED') => {
    if (await action.run(() => api.reviewVet(v.userId, decision).then(() => true))) list.reload();
  };
  return (
    <>
      <div className="chips">
        {(['PENDING', 'VERIFIED'] as const).map((s) => (
          <button key={s} className={status === s ? 'chip active' : 'chip'} onClick={() => setStatus(s)}>
            {s === 'PENDING' ? t.pendingVets : t.verifiedVets}
          </button>
        ))}
      </div>
      {status === 'PENDING' && <p className="muted small">{t.vetVerifyHint}</p>}
      {list.loading && !list.data && <Loading />}
      <ErrorBox error={list.error ?? action.error} onRetry={list.reload} />
      {list.data?.length === 0 && <Empty icon="check" text={t.noPendingVets} />}
      {list.data?.map((v) => (
        <div key={v.userId} className="card vet-card">
          <div className="trainer-top">
            <Initials name={`${v.firstName} ${v.lastName}`} />
            <div className="row-text">
              <strong dir="auto">
                {v.firstName} {v.lastName}
              </strong>
              <span className="muted small" dir="ltr">
                {v.email}
              </span>
            </div>
          </div>
          <p className="small">
            <span className="muted">{t.licenceNumber}: </span>
            <strong dir="ltr">{v.licenseNumber}</strong> · {formatDate(v.submittedAt, locale)}
          </p>
          {v.status === 'PENDING' && (
            <div className="row-actions">
              <button className="btn small primary" disabled={action.busy} onClick={() => void review(v, 'VERIFIED')}>
                <Icon name="check" size={16} /> {t.verifyVet}
              </button>
              <button className="btn small ghost" disabled={action.busy} onClick={() => void review(v, 'REJECTED')}>
                {t.rejectVet}
              </button>
            </div>
          )}
        </div>
      ))}
    </>
  );
}

function ClinicAdmin() {
  const { t, push } = useApp();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setQuery(q.trim()), 350);
    return () => clearTimeout(id);
  }, [q]);
  const hits = useLoad(() => (query.length >= 2 ? api.searchClinics(query) : Promise.resolve([])), [query]);
  const open = (c: { id: string; name: string }) =>
    push({
      title: c.name,
      render: () => (
        <div className="pad">
          <StaffManager clinicId={c.id} />
        </div>
      ),
    });
  return (
    <>
      <button
        className="btn primary block"
        onClick={() => push({ title: t.newClinic, render: () => <NewClinic onCreated={open} /> })}
      >
        <Icon name="plus" size={18} /> {t.newClinic}
      </button>
      <input
        className="search-input"
        type="search"
        dir="auto"
        placeholder={t.searchClinicsAdmin}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {hits.loading && query.length >= 2 && <Loading />}
      <ErrorBox error={hits.error} onRetry={hits.reload} />
      {!!hits.data?.length && (
        <div className="card list-card">
          {hits.data.map((c: ClinicHit) => (
            <Row
              key={c.id}
              icon="hospital"
              title={<span dir={c.display.name.dir}>{c.display.name.value}</span>}
              subtitle={<span dir={c.display.address.dir}>{c.display.address.value}</span>}
              onClick={() => open({ id: c.id, name: c.display.name.value })}
            />
          ))}
        </div>
      )}
    </>
  );
}

const CITY_NAMES: Record<string, { slug: string; he: string; en: string; ar: string }> = {
  jerusalem: { slug: 'jerusalem', he: 'ירושלים', en: 'Jerusalem', ar: 'القدس' },
  telAviv: { slug: 'tel-aviv-yafo', he: 'תל אביב-יפו', en: 'Tel Aviv-Yafo', ar: 'تل أبيب - يافا' },
  haifa: { slug: 'haifa', he: 'חיפה', en: 'Haifa', ar: 'حيفا' },
};

function NewClinic({ onCreated }: { onCreated: (c: { id: string; name: string }) => void }) {
  const { t, pop } = useApp();
  const [form, setForm] = useState({ nameHe: '', nameEn: '', address: '', phone: '', city: 'telAviv', is24h: false });
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const action = useAction();
  const set = (k: 'nameHe' | 'nameEn' | 'address' | 'phone') => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const city = CITY_NAMES[form.city]!;
    const centre = CITIES.find((c) => c.key === form.city)!;
    const created = await action.run(() =>
      api.createClinic({
        name: { he: form.nameHe.trim(), ...(form.nameEn.trim() ? { en: form.nameEn.trim() } : {}) },
        address: { he: form.address.trim() },
        citySlug: city.slug,
        cityName: { he: city.he, en: city.en, ar: city.ar },
        phone: form.phone.trim(),
        location: here ?? { lat: centre.lat, lng: centre.lng },
        is24h: form.is24h,
      }),
    );
    if (created) {
      alert(t.clinicCreated);
      pop();
      onCreated({ id: created.id, name: form.nameHe.trim() });
    }
  }

  return (
    <form className="pad form" onSubmit={submit}>
      <Field label={t.clinicNameHe}>
        <input dir="rtl" required minLength={2} maxLength={200} value={form.nameHe} onChange={set('nameHe')} />
      </Field>
      <Field label={t.clinicNameEn}>
        <input dir="ltr" maxLength={200} value={form.nameEn} onChange={set('nameEn')} />
      </Field>
      <Field label={t.clinicAddressHe}>
        <input dir="rtl" required minLength={2} maxLength={300} value={form.address} onChange={set('address')} />
      </Field>
      <Field label={t.clinicPhone}>
        <input type="tel" dir="ltr" required value={form.phone} onChange={set('phone')} />
      </Field>
      <div className="field">
        <span className="field-label">{t.cityLabel}</span>
        <div className="chips">
          {Object.keys(CITY_NAMES).map((k) => (
            <button
              type="button"
              key={k}
              className={form.city === k ? 'chip active' : 'chip'}
              onClick={() => setForm({ ...form, city: k })}
            >
              {t[k as 'jerusalem' | 'telAviv' | 'haifa']}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="muted small">{t.clinicLocationHint}</span>
        <button
          type="button"
          className={here ? 'chip active' : 'chip'}
          onClick={() => void myLocation().then((p) => setHere(p ? { lat: p.lat, lng: p.lng } : null))}
        >
          <Icon name="pin" size={16} /> {t.useMyLocation}
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={form.is24h} onChange={(e) => setForm({ ...form, is24h: e.target.checked })} />
        <span>{t.clinic24h}</span>
      </label>
      <ErrorBox error={action.error} />
      <button className="btn primary block" disabled={action.busy}>
        {t.save}
      </button>
    </form>
  );
}

function Reports() {
  const { t, locale } = useApp();
  const list = useLoad(() => api.moderation());
  const action = useAction();
  const resolve = async (targetType: 'POST' | 'COMMENT', targetId: string, a: 'HIDE' | 'DISMISS') => {
    if (await action.run(() => api.resolveModeration(targetType, targetId, a).then(() => true))) list.reload();
  };
  return (
    <>
      {list.loading && !list.data && <Loading />}
      <ErrorBox error={list.error ?? action.error} onRetry={list.reload} />
      {list.data?.length === 0 && <Empty icon="flag" text={t.noReports} />}
      {list.data?.map((r) => (
        <div key={r.targetId} className="card vet-card">
          <p className="muted small">
            {fmt(t.reportsCount, { n: r.reportCount })} · {r.reasons.map((x) => t[x as 'SPAM'] ?? x).join(', ')} ·{' '}
            {formatDate(r.firstReportedAt, locale)}
          </p>
          <p dir="auto" className="clamp-2">
            {r.body}
          </p>
          <div className="row-actions">
            <button
              className="btn small primary"
              disabled={action.busy}
              onClick={() => void resolve(r.targetType, r.targetId, 'HIDE')}
            >
              {t.hide}
            </button>
            <button
              className="btn small ghost"
              disabled={action.busy}
              onClick={() => void resolve(r.targetType, r.targetId, 'DISMISS')}
            >
              {t.dismiss}
            </button>
          </div>
        </div>
      ))}
    </>
  );
}

/** More, for the clinic app: who you are, language, log out. */
export function ClinicMore() {
  const { t, me, logout, locale, setLocale } = useApp();
  const [server, setServer] = useState('');
  useEffect(() => {
    void settings.server().then(setServer);
  }, []);
  return (
    <div className="pad">
      {me && (
        <div className="card profile-card">
          <Initials name={`${me.firstName} ${me.lastName}`} />
          <span className="row-text">
            <strong>
              {me.firstName} {me.lastName}
            </strong>
            <span className="muted small" dir="ltr">
              {me.email}
            </span>
          </span>
          {me.vetProfile && (
            <span className={`pill ${me.vetProfile.status === 'VERIFIED' ? 'ok' : 'warn'}`}>
              {t.vetStatus[me.vetProfile.status]}
            </span>
          )}
        </div>
      )}
      <div className="card list-card menu">
        <div className="row">
          <span className="row-icon">
            <Icon name="globe" />
          </span>
          <span className="row-text">
            <span className="row-title">{t.language}</span>
          </span>
        </div>
        <div className="chips pad-x">
          {LOCALES.map((l) => (
            <button
              key={l.code}
              className={l.code === locale ? 'chip active' : 'chip'}
              onClick={() => setLocale(l.code)}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>
      <div className="card list-card menu">
        <Row icon="logout" title={t.logout} tone="danger" onClick={logout} />
      </div>
      <p className="muted tiny center">
        {t.server}: <span dir="ltr">{server}</span> · {t.version} {__APP_VERSION__}
      </p>
      <p className="muted tiny center">{t.ownerAppNote}</p>
    </div>
  );
}

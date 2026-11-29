// Screens that only the clinic app (PetAuto Clinic) shows: the team of a
// clinic, PetAuto's admin area, and a short More page.
import { useEffect, useState, type FormEvent } from 'react';
import {
  api,
  settings,
  type AdminVet,
  type ClinicFull,
  type ClinicHit,
  type StaffMember,
  type WeeklyHours,
} from '../api';
import { useApp } from '../ctx';
import { intlLocale, languageInfo, pick } from '../i18n';
import { Icon } from '../icons';
import { fmt } from '../i18nExtra';
import { CitySearch, countryName, myLocation, type Place } from './Clinics';
import { CountryCurrency } from './Country';
import { Help } from './Help';
import { Notifications, Profile } from './More';
import { startClinic } from './Dashboard';
import { LanguagePicker, TranslationNote } from './Language';
import { VetApply } from './More';
import { AdminDashboard } from './Dashboard';
import { About, LegalRows } from './Legal';
import {
  Empty,
  ErrorBox,
  Field,
  formatDate,
  Initials,
  PersonAvatar,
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
        <>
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
          {/* The server takes a new application once one was rejected (a mistyped number, usually). */}
          {vet.status === 'REJECTED' && (
            <>
              <SectionTitle>{t.vetReapply}</SectionTitle>
              <p className="muted small">{t.vetReapplyHint}</p>
              <VetApply embedded />
            </>
          )}
        </>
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
      <ClinicManage key={clinicId} clinicId={clinicId} />
    </div>
  );
}

type AdminSection = 'overview' | 'vets' | 'clinics' | 'reports';
// Kept while the app runs, so coming back from a clinic's team returns to Clinics.
let lastAdminSection: AdminSection = 'overview';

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
          { value: 'overview', label: t.platformOverview },
          { value: 'vets', label: t.vetApplications },
          { value: 'clinics', label: t.clinicsAdmin },
          { value: 'reports', label: t.reports },
        ]}
      />
      {section === 'overview' && <AdminDashboard />}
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
          <ClinicManage clinicId={c.id} />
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

/** URL-safe city slug from a city name ("Tel Aviv-Yafo" -> "tel-aviv-yafo"). */
const slugify = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'city';

function NewClinic({ onCreated }: { onCreated: (c: { id: string; name: string }) => void }) {
  const { t, pop, locale } = useApp();
  const [form, setForm] = useState({ nameHe: '', nameEn: '', address: '', phone: '', is24h: false });
  const [city, setCity] = useState<Place | null>(null);
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const action = useAction();
  const set = (k: 'nameHe' | 'nameEn' | 'address' | 'phone') => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!city) return;
    const name = city.label ?? '';
    const created = await action.run(() =>
      api.createClinic({
        // Hebrew is the required language of the directory; abroad, the local name stands in.
        name: {
          he: form.nameHe.trim() || form.nameEn.trim(),
          ...(form.nameEn.trim() ? { en: form.nameEn.trim() } : {}),
        },
        address: { he: form.address.trim() },
        citySlug: slugify(name),
        cityName: { he: name, en: name },
        phone: form.phone.trim(),
        location: here ?? { lat: city.lat, lng: city.lng },
        is24h: form.is24h,
        countryCode: city.countryCode ?? 'IL',
        timeZone: city.timeZone ?? 'Asia/Jerusalem',
      }),
    );
    if (created) {
      alert(t.clinicCreated);
      pop();
      onCreated({ id: created.id, name: form.nameHe.trim() || form.nameEn.trim() });
    }
  }

  return (
    <form className="pad form" onSubmit={submit}>
      <Field label={t.clinicNameHe}>
        <input dir="rtl" minLength={2} maxLength={200} value={form.nameHe} onChange={set('nameHe')} />
      </Field>
      <Field label={t.clinicNameEn}>
        <input dir="ltr" maxLength={200} value={form.nameEn} onChange={set('nameEn')} />
      </Field>
      <Field label={t.clinicAddressHe}>
        <input dir="auto" required minLength={2} maxLength={300} value={form.address} onChange={set('address')} />
      </Field>
      <Field label={t.clinicPhone} hint={t.phoneIntlHint}>
        <input type="tel" dir="ltr" required value={form.phone} onChange={set('phone')} />
      </Field>
      <div className="field">
        <span className="field-label">{t.cityLabel}</span>
        {city ? (
          <button type="button" className="chip active" onClick={() => setCity(null)}>
            <Icon name="pin" size={16} /> {city.label}, {countryName(city.countryCode ?? 'IL', locale)}
            <Icon name="x" size={14} />
          </button>
        ) : (
          <CitySearch locale={locale} onPick={setCity} />
        )}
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
      <button
        className="btn primary block"
        disabled={action.busy || !city || !(form.nameHe.trim() || form.nameEn.trim())}
      >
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
  const { t, me, logout, locale, push, clinics, setTab, unread } = useApp();
  const manages = me?.platformRole === 'PLATFORM_ADMIN' || clinics.some((c) => c.roles.includes('CLINIC_ADMIN'));
  const clinicId = startClinic(clinics);
  const [server, setServer] = useState('');
  useEffect(() => {
    void settings.server().then(setServer);
  }, []);
  return (
    <div className="pad">
      {me && (
        <button className="card profile-card" onClick={() => push({ title: t.profile, render: () => <Profile /> })}>
          <PersonAvatar name={`${me.firstName} ${me.lastName}`} photoUrl={me.photoUrl} />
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
        </button>
      )}
      {manages && clinicId && (
        <>
          <SectionTitle>{t.sectionClinicSettings}</SectionTitle>
          <div className="card list-card menu">
            <Row
              icon="hospital"
              title={t.clinicDetails}
              subtitle={t.clinicHours}
              onClick={() =>
                push({ title: t.clinicDetails, render: () => <ClinicManage clinicId={clinicId} initial="details" /> })
              }
            />
            <Row icon="users" title={t.tabStaff} onClick={() => setTab('team')} />
            <Row icon="receipt" title={t.priceList} subtitle={t.billingSettings} onClick={() => setTab('billing')} />
          </div>
        </>
      )}
      <SectionTitle>{t.sectionAccount}</SectionTitle>
      <div className="card list-card menu">
        <Row
          icon="bell"
          title={t.notifications}
          onClick={() => push({ title: t.notifications, render: () => <Notifications /> })}
          end={unread.notifications > 0 ? <span className="count-badge">{unread.notifications}</span> : undefined}
        />
        {me?.vetProfile?.status === 'REJECTED' && (
          <Row
            icon="edit"
            title={t.vetReapply}
            subtitle={t.vetStatus.REJECTED}
            onClick={() =>
              push({
                title: t.vetReapply,
                render: () => (
                  <div className="pad">
                    <p className="muted small">{t.vetReapplyHint}</p>
                    <VetApply embedded />
                  </div>
                ),
              })
            }
          />
        )}
        <Row
          icon="globe"
          title={t.language}
          subtitle={languageInfo(locale)?.[1]}
          onClick={() => push({ title: t.language, render: () => <LanguagePicker /> })}
        />
        <Row
          icon="globe"
          title={t.countryAndCurrency}
          subtitle={me?.country ? countryName(me.country, locale) : undefined}
          onClick={() => push({ title: t.countryAndCurrency, render: () => <CountryCurrency /> })}
        />
      </div>
      <SectionTitle>{t.sectionHelpLegal}</SectionTitle>
      <div className="card list-card menu">
        <Row
          icon="info"
          title={t.helpTitle}
          onClick={() => push({ title: t.helpTitle, render: () => <Help clinic /> })}
        />
        <LegalRows only={['clinic', 'ai', 'privacy', 'terms']} />
        <Row icon="server" title={t.about} onClick={() => push({ title: t.about, render: () => <About /> })} />
      </div>
      <div className="card list-card menu">
        <Row icon="logout" title={t.logout} tone="danger" onClick={logout} />
      </div>
      <p className="muted tiny center">
        PetAuto Clinic {__APP_VERSION__} · <span dir="ltr">{server.replace(/^https?:\/\//, '')}</span>
      </p>
      <p className="muted tiny center">{t.ownerAppNote}</p>
      <TranslationNote />
    </div>
  );
}

type ManageSection = 'team' | 'details' | 'hours';

/** One clinic, for its admins and PetAuto admins: team, details, weekly hours. */
export function ClinicManage({ clinicId, initial = 'team' }: { clinicId: string; initial?: ManageSection }) {
  const { t } = useApp();
  const [section, setSection] = useState<ManageSection>(initial);
  const clinic = useLoad(() => api.clinic(clinicId), [clinicId]);
  return (
    <>
      <Segmented
        value={section}
        onChange={setSection}
        options={[
          { value: 'team', label: t.tabStaff },
          { value: 'details', label: t.clinicDetails },
          { value: 'hours', label: t.clinicHours },
        ]}
      />
      {section === 'team' && <StaffManager clinicId={clinicId} />}
      {section !== 'team' && clinic.loading && !clinic.data && <Loading />}
      {section !== 'team' && <ErrorBox error={clinic.error} onRetry={clinic.reload} />}
      {section === 'details' && clinic.data && <ClinicDetailsForm clinic={clinic.data} onSaved={clinic.setData} />}
      {section === 'hours' && clinic.data && <ClinicHoursForm clinic={clinic.data} onSaved={clinic.setData} />}
    </>
  );
}

function ClinicDetailsForm({ clinic: c, onSaved }: { clinic: ClinicFull; onSaved: (c: ClinicFull) => void }) {
  const { t, me, locale } = useApp();
  const plural = new Intl.PluralRules(intlLocale(locale));
  const isAdmin = me?.platformRole === 'PLATFORM_ADMIN';
  const [f, setF] = useState({
    nameHe: c.name.he,
    nameEn: c.name.en ?? '',
    nameAr: c.name.ar ?? '',
    addressHe: c.address.he,
    addressEn: c.address.en ?? '',
    addressAr: c.address.ar ?? '',
    phone: c.phone,
    email: c.email ?? '',
    website: c.website ?? '',
    is24h: c.is24h,
    active: c.status === 'ACTIVE',
    onlineBooking: c.onlineBooking ?? true,
    slotMinutes: c.slotMinutes ?? 20,
  });
  const [saved, setSaved] = useState(false);
  const action = useAction();
  const text = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setSaved(false);
    setF({ ...f, [k]: e.target.value });
  };
  const localized = (he: string, en: string, ar: string) => ({
    he: he.trim(),
    ...(en.trim() ? { en: en.trim() } : {}),
    ...(ar.trim() ? { ar: ar.trim() } : {}),
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const updated = await action.run(() =>
      api.updateClinic(c.id, {
        name: localized(f.nameHe, f.nameEn, f.nameAr),
        address: localized(f.addressHe, f.addressEn, f.addressAr),
        phone: f.phone.trim(),
        email: f.email.trim() || null,
        website: f.website.trim() || null,
        is24h: f.is24h,
        // Only servers that know online booking (the clinic then carries the fields) accept them.
        ...(c.onlineBooking !== undefined ? { onlineBooking: f.onlineBooking, slotMinutes: f.slotMinutes } : {}),
        // Only PetAuto admins may list or unlist a clinic.
        ...(isAdmin ? { status: f.active ? ('ACTIVE' as const) : ('INACTIVE' as const) } : {}),
      }),
    );
    if (updated) {
      onSaved(updated);
      setSaved(true);
    }
  }

  return (
    <form className="form clinic-form" onSubmit={submit}>
      <Field label={t.nameHe}>
        <input dir="rtl" required minLength={2} maxLength={200} value={f.nameHe} onChange={text('nameHe')} />
      </Field>
      <Field label={t.nameEn}>
        <input dir="ltr" maxLength={200} value={f.nameEn} onChange={text('nameEn')} />
      </Field>
      <Field label={t.nameAr}>
        <input dir="rtl" maxLength={200} value={f.nameAr} onChange={text('nameAr')} />
      </Field>
      <Field label={t.addressHe}>
        <input dir="rtl" required minLength={2} maxLength={300} value={f.addressHe} onChange={text('addressHe')} />
      </Field>
      <Field label={t.addressEn}>
        <input dir="ltr" maxLength={300} value={f.addressEn} onChange={text('addressEn')} />
      </Field>
      <Field label={t.addressAr}>
        <input dir="rtl" maxLength={300} value={f.addressAr} onChange={text('addressAr')} />
      </Field>
      <Field label={t.clinicPhone}>
        <input type="tel" dir="ltr" required value={f.phone} onChange={text('phone')} />
      </Field>
      <Field label={t.emailOptional}>
        <input type="email" dir="ltr" value={f.email} onChange={text('email')} />
      </Field>
      <Field label={t.websiteOptional}>
        <input type="url" dir="ltr" pattern="https://.*" value={f.website} onChange={text('website')} />
      </Field>
      <label className="check">
        <input type="checkbox" checked={f.is24h} onChange={(e) => setF({ ...f, is24h: e.target.checked })} />
        <span>{t.clinic24h}</span>
      </label>
      <div className="card toggle-card">
        <div>
          <strong>{t.apptOnlineBooking}</strong>
          <p className="muted small">{t.apptOnlineBookingHint}</p>
        </div>
        <label className="switch">
          <input
            type="checkbox"
            checked={f.onlineBooking}
            onChange={(e) => {
              setSaved(false);
              setF({ ...f, onlineBooking: e.target.checked });
            }}
          />
          <span />
        </label>
      </div>
      <Field label={t.apptSlotMinutes}>
        <select
          value={f.slotMinutes}
          onChange={(e) => {
            setSaved(false);
            setF({ ...f, slotMinutes: Number(e.target.value) });
          }}
        >
          {[10, 15, 20, 30, 45, 60].map((n) => (
            <option key={n} value={n}>
              {fmt(plural.select(n) === 'few' ? t.apptMinutesFew : t.apptMinutes, { n })}
            </option>
          ))}
        </select>
      </Field>
      {isAdmin && (
        <div className="card toggle-card">
          <div>
            <strong>{t.clinicActive}</strong>
            <p className="muted small">{t.clinicActiveHint}</p>
          </div>
          <label className="switch">
            <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
            <span />
          </label>
        </div>
      )}
      <ErrorBox error={action.error} />
      {saved && <p className="ok-text small">{t.clinicSaved}</p>}
      <button className="btn primary block" disabled={action.busy}>
        {t.save}
      </button>
    </form>
  );
}

function ClinicHoursForm({ clinic: c, onSaved }: { clinic: ClinicFull; onSaved: (c: ClinicFull) => void }) {
  const { t } = useApp();
  // One list of intervals per day, Sunday first.
  const [days, setDays] = useState<{ opensAt: string; closesAt: string }[][]>(() =>
    Array.from({ length: 7 }, (_, d) =>
      c.hours.filter((h) => h.dayOfWeek === d).map((h) => ({ opensAt: h.opensAt, closesAt: h.closesAt })),
    ),
  );
  const [saved, setSaved] = useState(false);
  const action = useAction();
  const change = (next: typeof days) => {
    setSaved(false);
    setDays(next);
  };
  const setSlot = (d: number, i: number, patch: Partial<{ opensAt: string; closesAt: string }>) =>
    change(days.map((list, dd) => (dd === d ? list.map((s, ii) => (ii === i ? { ...s, ...patch } : s)) : list)));
  const addSlot = (d: number) =>
    change(days.map((list, dd) => (dd === d ? [...list, { opensAt: '09:00', closesAt: '18:00' }] : list)));
  const removeSlot = (d: number, i: number) =>
    change(days.map((list, dd) => (dd === d ? list.filter((_, ii) => ii !== i) : list)));
  const copySunday = () => change(days.map((list, d) => (d >= 1 && d <= 4 ? days[0]!.map((s) => ({ ...s })) : list)));

  // The server refuses these too; checking here gives a message in the user's language.
  const badDay = days.findIndex((list) => {
    const sorted = [...list].sort((a, b) => a.opensAt.localeCompare(b.opensAt));
    return sorted.some(
      (x, i) => !x.opensAt || !x.closesAt || x.closesAt <= x.opensAt || (i > 0 && x.opensAt < sorted[i - 1]!.closesAt),
    );
  });

  async function save() {
    if (badDay >= 0) return;
    const hours: WeeklyHours[] = days.flatMap((list, dayOfWeek) => list.map((s) => ({ dayOfWeek, ...s })));
    const updated = await action.run(() => api.setClinicHours(c.id, hours));
    if (updated) {
      onSaved(updated);
      setSaved(true);
    }
  }

  return (
    <div className="form">
      <p className="muted small">{t.hoursHint}</p>
      {c.is24h && <p className="notice small">{t.clinic24h}</p>}
      <div className="card list-card">
        {days.map((list, d) => (
          <div key={d} className="hours-day">
            <div className="hours-day-head">
              <strong>{t.days[d]}</strong>
              {list.length === 0 && <span className="muted small">{t.closedDay}</span>}
              <button type="button" className="link small" onClick={() => addSlot(d)}>
                <Icon name="plus" size={14} /> {t.addHours}
              </button>
            </div>
            {list.map((s, i) => (
              <div key={i} className="hours-slot" dir="ltr">
                <input
                  type="time"
                  value={s.opensAt}
                  onChange={(e) => setSlot(d, i, { opensAt: e.target.value })}
                  aria-label={`${t.days[d]} ${i + 1} (1)`}
                />
                <span>–</span>
                <input
                  type="time"
                  value={s.closesAt === '24:00' ? '23:59' : s.closesAt}
                  onChange={(e) => setSlot(d, i, { closesAt: e.target.value === '23:59' ? '24:00' : e.target.value })}
                  aria-label={`${t.days[d]} ${i + 1} (2)`}
                />
                <button type="button" className="icon-btn" onClick={() => removeSlot(d, i)} aria-label={t.delete}>
                  <Icon name="trash" size={16} />
                </button>
              </div>
            ))}
          </div>
        ))}
      </div>
      <button type="button" className="btn ghost block" onClick={copySunday} disabled={days[0]!.length === 0}>
        {t.copyToWeekdays}
      </button>
      {badDay >= 0 && <p className="notice small">{fmt(t.hoursInvalid, { day: t.days[badDay]! })}</p>}
      <ErrorBox error={action.error} />
      {saved && <p className="ok-text small">{t.clinicSaved}</p>}
      <button className="btn primary block" disabled={action.busy || badDay >= 0} onClick={() => void save()}>
        {t.save}
      </button>
    </div>
  );
}

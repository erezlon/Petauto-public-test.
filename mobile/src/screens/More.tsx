import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError, settings, type Pet, type Plan, type Sex, type Species } from '../api';
import { useApp } from '../ctx';
import { languageInfo, pick, type Strings, type TextKey } from '../i18n';
import { Icon } from '../icons';
import {
  ageText,
  Empty,
  ErrorBox,
  Field,
  formatDate,
  Initials,
  PersonAvatar,
  Loading,
  money,
  Notice,
  PetAvatar,
  PhotoButton,
  relTime,
  Row,
  SectionTitle,
  useAction,
  useLoad,
  useObjectUrl,
} from '../ui';
import { PetArt } from '../petArt';
import { fmt } from '../i18nExtra';
import { Clinics, countryName, Emergency } from './Clinics';
import { CountryCurrency } from './Country';
import { remindersChanged, remindersEnabled, remindersSupported, setRemindersEnabled } from '../reminders';
import { LocalNotifications } from '@capacitor/local-notifications';
import { LanguagePicker, TranslationNote } from './Language';
import { About, LegalRows } from './Legal';
import { MyInvoices } from './Billing';
import { MyAppointments } from './Appointments';
import { Orders } from './Store';
import { Trainers } from './Trainers';
import { Help } from './Help';

export function More() {
  const { t, me, push, unread, logout, locale, config, clinics } = useApp();
  const on = config.features;
  const [server, setServer] = useState('');
  useEffect(() => void settings.server().then(setServer), []);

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
          <span className={`pill ${me.emailVerified ? 'ok' : 'warn'}`}>
            {me.emailVerified ? t.emailVerified : t.emailNotVerified}
          </span>
        </button>
      )}

      <SectionTitle>{t.sectionMyPets}</SectionTitle>
      <div className="card list-card menu">
        <Row icon="paw" title={t.managePets} onClick={() => push({ title: t.managePets, render: () => <MyPets /> })} />
        <Row
          icon="calendar"
          title={t.apptMine}
          onClick={() => push({ title: t.apptMine, render: () => <MyAppointments /> })}
        />
        <Row
          icon="whistle"
          title={t.trainers}
          onClick={() => push({ title: t.trainers, render: () => <Trainers /> })}
        />
      </div>

      <SectionTitle>{t.sectionMoney}</SectionTitle>
      <div className="card list-card menu">
        <Row
          icon="receipt"
          title={t.myInvoices}
          onClick={() => push({ title: t.myInvoices, render: () => <MyInvoices /> })}
        />
        {on.plans && (
          <>
            <Row icon="shield" title={t.plans} onClick={() => push({ title: t.plans, render: () => <Plans /> })} />
            <Row
              icon="heart"
              title={t.sponsorTitle}
              onClick={() => push({ title: t.sponsorTitle, render: () => <Sponsor /> })}
            />
          </>
        )}
        {on.store && (
          <Row icon="bag" title={t.myOrders} onClick={() => push({ title: t.myOrders, render: () => <Orders /> })} />
        )}
      </div>

      <SectionTitle>{t.sectionFindHelp}</SectionTitle>
      <div className="card list-card menu">
        <Row icon="hospital" title={t.clinics} onClick={() => push({ title: t.clinics, render: () => <Clinics /> })} />
        <Row
          icon="alert"
          title={t.emergencyTitle}
          onClick={() => push({ title: t.emergencyTitle, render: () => <Emergency /> })}
        />
      </div>

      <SectionTitle>{t.sectionAccount}</SectionTitle>
      {remindersSupported() && <ReminderToggle />}
      <div className="card list-card menu">
        <Row
          icon="bell"
          title={t.notifications}
          onClick={() => push({ title: t.notifications, render: () => <Notifications /> })}
          end={unread.notifications > 0 ? <span className="count-badge">{unread.notifications}</span> : undefined}
        />
        {me && !me.emailVerified && (
          <Row
            icon="mail"
            title={t.verifyEmail}
            onClick={() => push({ title: t.verifyEmail, render: () => <Profile /> })}
          />
        )}
        {config.pilot && clinics.length === 0 && (
          <Row icon="hospital" title={t.imAVet} onClick={() => push({ title: t.imAVet, render: () => <VetApply /> })} />
        )}
        <Row
          icon="globe"
          title={t.countryAndCurrency}
          subtitle={me?.country ? `${countryName(me.country, locale)} · ${me.currency ?? 'ILS'}` : undefined}
          onClick={() => push({ title: t.countryAndCurrency, render: () => <CountryCurrency /> })}
        />
        <Row icon="lock" title={t.privacy} onClick={() => push({ title: t.privacy, render: () => <Privacy /> })} />
        <Row
          icon="globe"
          title={t.language}
          subtitle={languageInfo(locale)?.[1]}
          onClick={() => push({ title: t.language, render: () => <LanguagePicker /> })}
        />
      </div>

      <SectionTitle>{t.sectionHelpLegal}</SectionTitle>
      <div className="card list-card menu">
        <Row icon="info" title={t.helpTitle} onClick={() => push({ title: t.helpTitle, render: () => <Help /> })} />
        <LegalRows only={['terms', 'privacy', 'medical', 'community', 'ai']} />
        <Row icon="server" title={t.about} onClick={() => push({ title: t.about, render: () => <About /> })} />
      </div>

      <div className="card list-card menu">
        <Row icon="logout" title={t.logout} tone="danger" onClick={logout} />
      </div>
      <p className="muted tiny center">
        {config.pilot && <span className="pill brand-soft">{t.pilotBadge}</span>} PetAuto {__APP_VERSION__} ·{' '}
        <span dir="ltr">{server.replace(/^https?:\/\//, '')}</span>
      </p>
      <TranslationNote />
    </div>
  );
}

// ---- Profile and e-mail verification ----
export function Profile() {
  const { t, me, reloadMe, config } = useApp();
  const [form, setForm] = useState({
    firstName: me?.firstName ?? '',
    lastName: me?.lastName ?? '',
    phone: me?.phone ?? '',
  });
  const [code, setCode] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const save = useAction();
  const verify = useAction();
  const photo = useAction();
  const setMyPhoto = (blob: Blob) =>
    void photo.run(async () => {
      await api.setMyPhoto(blob);
      await reloadMe();
    });
  const removeMyPhoto = () =>
    void photo.run(async () => {
      await api.removeMyPhoto();
      await reloadMe();
    });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await save.run(() =>
      api.updateMe({
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        phone: form.phone.trim() || null,
      }),
    );
    if (ok) {
      reloadMe();
      setNote(t.done);
    }
  }

  return (
    <div className="pad">
      <form className="card form" onSubmit={submit}>
        <div className="profile-photo">
          <PhotoButton
            onPicked={setMyPhoto}
            onError={() => photo.setError?.(new Error(t.photoFailed))}
            className="photo-pick"
          >
            <PersonAvatar name={`${me?.firstName ?? ''} ${me?.lastName ?? ''}`} photoUrl={me?.photoUrl} size="lg" />
            <span className="link small">
              <Icon name="camera" size={14} /> {photo.busy ? t.uploading : me?.photoUrl ? t.changePhoto : t.myPhoto}
            </span>
            <span className="muted tiny center">{t.myPhotoHint}</span>
          </PhotoButton>
          {me?.photoUrl && (
            <button type="button" className="link small danger-text center-self" onClick={removeMyPhoto}>
              <Icon name="trash" size={14} /> {t.removePhoto}
            </button>
          )}
          <ErrorBox error={photo.error} />
        </div>
        <div className="row2">
          <Field label={t.firstName}>
            <input required value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
          </Field>
          <Field label={t.lastName}>
            <input required value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
          </Field>
        </div>
        <Field label={t.phone} hint={t.phoneIntlHint}>
          <input
            type="tel"
            dir="ltr"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
        </Field>
        <ErrorBox error={save.error} />
        {note && <p className="ok-text small">{note}</p>}
        <button className="primary" disabled={save.busy}>
          {t.save}
        </button>
      </form>

      {me && !me.emailVerified && (
        <>
          <SectionTitle>{t.verifyEmail}</SectionTitle>
          <form
            className="card form"
            onSubmit={(e) => {
              e.preventDefault();
              setResent(false);
              // The e-mail carries a link; a pasted link's token is what the server wants.
              let token = code.trim();
              try {
                token = new URL(token).searchParams.get('token') ?? token;
              } catch {
                // a bare code
              }
              void verify.run(async () => {
                await api.verifyEmail(token);
                reloadMe();
              });
            }}
          >
            <p className="muted small">{(config.demo ?? true) ? t.verifyHint : t.verifyHintLive}</p>
            <Field label={t.verifyCode}>
              <input required dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} />
            </Field>
            <ErrorBox error={verify.error} />
            {resent && <p className="ok-text small">{t.resent}</p>}
            <button className="primary" disabled={verify.busy}>
              {t.verify}
            </button>
            <button
              type="button"
              className="link small"
              disabled={verify.busy}
              onClick={() => {
                setResent(false);
                void verify.run(() => api.resendVerification().then(() => true)).then((ok) => ok && setResent(true));
              }}
            >
              {t.resend}
            </button>
          </form>
        </>
      )}
    </div>
  );
}

// ---- Pets ----
function MyPets() {
  const { t, pets, push } = useApp();
  return (
    <div className="pad">
      <div className="card list-card">
        {pets.map((p) => (
          <Row
            key={p.id}
            lead={<PetAvatar species={p.species} photoUrl={p.photoUrl} size="sm" />}
            title={<span dir="auto">{p.name}</span>}
            subtitle={[t[p.species], p.breed, ageText(p, t)].filter(Boolean).join(' · ')}
            onClick={() => push({ title: `${t.editPet} · ${p.name}`, render: () => <EditPet pet={p} /> })}
          />
        ))}
      </div>
      {pets.length === 0 && <Empty icon="paw" text={t.noPets} />}
      <button className="primary" onClick={() => push({ title: t.addPet, render: () => <AddPet /> })}>
        <Icon name="plus" size={18} /> {t.addPet}
      </button>
    </div>
  );
}

const SPECIES: Species[] = ['DOG', 'CAT', 'RABBIT', 'BIRD', 'REPTILE', 'RODENT', 'OTHER'];
const SEXES: Sex[] = ['MALE', 'FEMALE', 'UNKNOWN'];

export const AddPet = () => <PetForm />;
export const EditPet = ({ pet }: { pet: Pet }) => <PetForm pet={pet} />;

/** Add a pet (photo required), or edit an existing one (photo optional, can be removed). */
export function PetForm({ pet }: { pet?: Pet }) {
  const { t, pets, reloadPets, selectPet, pop } = useApp();
  // A pet this form created whose photo then failed to upload: the next Save edits it instead.
  const [createdId, setCreatedId] = useState<string | null>(null);
  const petId = pet?.id ?? createdId;
  // The `pet` prop is a snapshot from when the page was pushed; the context has the live record.
  const live = petId ? (pets.find((p) => p.id === petId) ?? pet) : undefined;
  const [form, setForm] = useState({
    name: pet?.name ?? '',
    species: (pet?.species ?? 'DOG') as Species,
    sex: (pet?.sex ?? 'UNKNOWN') as Sex,
    breed: pet?.breed ?? '',
    dateOfBirth: pet?.dateOfBirth?.slice(0, 10) ?? '',
    microchipNumber: pet?.microchipNumber ?? '',
    neutered: pet?.neutered ?? false,
  });
  const [photo, setPhoto] = useState<Blob | null>(null);
  const preview = useObjectUrl(photo);
  const action = useAction();

  const [photoError, setPhotoError] = useState<unknown>();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const fields = {
      name: form.name.trim(),
      species: form.species,
      sex: form.sex,
      neutered: form.neutered,
      breed: form.breed.trim() || null,
      dateOfBirth: form.dateOfBirth || null,
      microchipNumber: form.microchipNumber.trim() || null,
    };
    if (petId) {
      const saved = await action.run(async () => {
        await api.updatePet(petId, fields);
        if (photo) await api.setPetPhoto(petId, photo);
        return true;
      });
      if (saved) {
        await reloadPets();
        pop();
      }
      return;
    }
    const created = await action.run(() => api.createPet(fields));
    if (created) {
      // The pet exists now; a failed upload keeps the form open with the error and the picked photo.
      const photoOk = photo ? await action.run(() => api.setPetPhoto(created.id, photo).then(() => true)) : true;
      await reloadPets();
      selectPet(created.id);
      if (photoOk) pop();
      else setCreatedId(created.id);
    }
  }

  async function removePhoto() {
    if (petId && (await action.run(() => api.removePetPhoto(petId).then(() => true)))) await reloadPets();
  }

  async function remove() {
    if (!pet || !confirm(fmt(t.removePetConfirm, { name: pet.name }))) return;
    if (await action.run(() => api.deletePet(pet.id).then(() => true))) {
      await reloadPets();
      pop();
    }
  }
  const shown = preview ?? live?.photoUrl ?? null;

  return (
    <div className="pad">
      <form className="card form" onSubmit={submit}>
        <PhotoButton
          onPicked={(p) => {
            setPhoto(p);
            setPhotoError(undefined);
          }}
          onError={() => setPhotoError(new Error(t.photoFailed))}
          className="photo-pick"
        >
          <span className="pet-avatar xl">
            {shown ? <img src={shown} alt="" /> : <PetArt species={form.species} />}
          </span>
          <span className="link small">
            <Icon name="camera" size={14} /> {shown ? t.changePhoto : t.addPhoto}
          </span>
          <span className="muted tiny center">{t.photoHint}</span>
        </PhotoButton>
        <ErrorBox error={photoError} />
        {live?.photoUrl && !photo && (
          <button type="button" className="link small danger-text center-self" onClick={() => void removePhoto()}>
            <Icon name="trash" size={14} /> {t.removePhoto}
          </button>
        )}
        <Field label={t.petName}>
          <input
            required
            dir="auto"
            maxLength={50}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <div className="row2">
          <Field label={t.species}>
            <select value={form.species} onChange={(e) => setForm({ ...form, species: e.target.value as Species })}>
              {SPECIES.map((s) => (
                <option key={s} value={s}>
                  {t[s]}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t.sex}>
            <select value={form.sex} onChange={(e) => setForm({ ...form, sex: e.target.value as Sex })}>
              {SEXES.map((s) => (
                <option key={s} value={s}>
                  {t[s]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label={`${t.breed} (${t.optional})`}>
          <input
            dir="auto"
            maxLength={80}
            value={form.breed}
            onChange={(e) => setForm({ ...form, breed: e.target.value })}
          />
        </Field>
        <Field label={`${t.dob} (${t.optional})`}>
          <input
            type="date"
            max={new Date().toISOString().slice(0, 10)}
            value={form.dateOfBirth}
            onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
          />
        </Field>
        <Field label={`${t.microchip} (${t.optional})`} hint={t.microchipHint}>
          <input
            dir="ltr"
            inputMode="numeric"
            pattern="[0-9]{15}"
            maxLength={15}
            value={form.microchipNumber}
            onChange={(e) => setForm({ ...form, microchipNumber: e.target.value.replace(/\D/g, '') })}
          />
        </Field>
        <label className="check">
          <input
            type="checkbox"
            checked={form.neutered}
            onChange={(e) => setForm({ ...form, neutered: e.target.checked })}
          />
          <span>{t.neutered}</span>
        </label>
        {createdId && <p className="muted small">{t.petSavedPhotoFailed}</p>}
        <ErrorBox error={action.error} />
        <button className="primary" disabled={action.busy}>
          {t.save}
        </button>
      </form>
      {pet && (
        <button className="btn ghost block danger-text remove-pet" disabled={action.busy} onClick={() => void remove()}>
          <Icon name="trash" size={18} /> {t.removePet}
        </button>
      )}
    </div>
  );
}

// ---- Plans and memberships ----
function PlanCard({ plan, children }: { plan: Plan; children?: ReactNode }) {
  const { t, locale } = useApp();
  return (
    <article className="card plan">
      <header className="plan-head">
        <div>
          <h3>{pick(plan.name, locale)}</h3>
          <p className="muted small">{pick(plan.description, locale)}</p>
        </div>
        <div className="plan-price">
          <strong>{money(plan.price, locale)}</strong>
          <span className="muted tiny">{plan.interval === 'MONTH' ? t.perMonth : t.perYear}</span>
        </div>
      </header>
      <div className="chips">
        {plan.species.map((s) => (
          <span key={s} className="pill">
            {t[s]}
          </span>
        ))}
        {plan.insured && <span className="pill brand-soft">{t.insuredBadge}</span>}
      </div>
      <ul className="coverage">
        {plan.coverage.map((c) => (
          <li key={c.serviceCategory}>
            <span className="cov-pct">{c.coveragePercent}%</span>
            <span className="row-text">
              <span>{t[c.serviceCategory as TextKey] ?? c.serviceCategory}</span>
              <span className="muted tiny">
                {[
                  c.perVisitDeductible.amountAgorot > 0 && `${t.deductible} ${money(c.perVisitDeductible, locale)}`,
                  c.annualCap && `${t.annualCap} ${money(c.annualCap, locale)}`,
                  c.waitingPeriodDays > 0 && `${c.waitingPeriodDays} ${t.waitingDays}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {plan.multiPetDiscounts.length > 0 && (
        <p className="muted tiny">
          {t.multiPet}:{' '}
          {plan.multiPetDiscounts.map((d) => `${t.fromPets} ${d.fromCount}: ${d.discountPercent}%`).join(' · ')}
        </p>
      )}
      {children}
    </article>
  );
}

export function Plans() {
  const { t, locale, pets } = useApp();
  const plans = useLoad(() => api.plans());
  const mine = useLoad(() => api.myMemberships());
  const action = useAction();
  const [choice, setChoice] = useState<Record<string, string>>({}); // planId -> petId
  const [quotes, setQuotes] = useState<Record<string, string>>({}); // planId -> formatted price / reason

  async function quote(plan: Plan, petId: string) {
    setChoice((c) => ({ ...c, [plan.id]: petId }));
    if (!petId) return;
    const q = await action.run(() => api.quote(plan.id, [petId]));
    const line = q?.lines[0];
    if (line)
      setQuotes((cur) => ({
        ...cur,
        [plan.id]: line.eligible
          ? `${money(line.price, locale)}${line.discountPercent ? ` (−${line.discountPercent}%)` : ''}`
          : `${t.notEligible}${line.reason ? `: ${line.reason}` : ''}`,
      }));
  }

  async function enroll(planId: string) {
    const petId = choice[planId];
    if (!petId) return;
    const ok = await action.run(() => api.enroll(petId, planId));
    if (ok) {
      alert(t.enrolledNote);
      mine.reload();
    }
  }

  const petName = (id: string) => pets.find((p) => p.id === id)?.name ?? '';

  return (
    <div className="pad">
      <SectionTitle>{t.myMemberships}</SectionTitle>
      {mine.loading && <Loading />}
      <ErrorBox error={mine.error} onRetry={mine.reload} />
      {mine.data?.length === 0 && <p className="muted pad-y">{t.noMemberships}</p>}
      <div className="card list-card">
        {mine.data?.map((m) => (
          <div key={m.id} className="vaccine-row">
            <span className="row-icon">
              <Icon name="shield" />
            </span>
            <span className="row-text">
              <span className="row-title">
                {pick(m.plan.name, locale)} · <span dir="auto">{petName(m.petId)}</span>
              </span>
              <span className="row-sub">
                {money(m.price, locale)} {m.interval === 'MONTH' ? t.perMonth : t.perYear}
                {m.endsAt && ` · ${formatDate(m.endsAt, locale)}`}
              </span>
            </span>
            <span className={`pill ${m.status === 'ACTIVE' ? 'ok' : m.status === 'PENDING' ? 'warn' : ''}`}>
              {t[m.status]}
            </span>
            {(m.status === 'PENDING' || m.status === 'ACTIVE') && !m.sponsored && (
              <button
                className="icon-btn"
                aria-label={t.cancelMembership}
                onClick={() =>
                  confirm(`${t.cancelMembership}?`) &&
                  void action.run(async () => {
                    await api.cancelMembership(m.id);
                    mine.reload();
                  })
                }
              >
                <Icon name="x" size={18} />
              </button>
            )}
          </div>
        ))}
      </div>

      <SectionTitle>{t.plans}</SectionTitle>
      {plans.loading && <Loading />}
      <ErrorBox error={plans.error ?? action.error} onRetry={plans.reload} />
      <ul className="list">
        {plans.data?.map((plan) => {
          const eligiblePets = pets.filter((p) => plan.species.includes(p.species));
          return (
            <li key={plan.id}>
              <PlanCard plan={plan}>
                {eligiblePets.length > 0 && (
                  <div className="plan-enroll">
                    <select value={choice[plan.id] ?? ''} onChange={(e) => void quote(plan, e.target.value)}>
                      <option value="">{t.choosePlanFor}</option>
                      {eligiblePets.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    {choice[plan.id] && quotes[plan.id] && <span className="small">{quotes[plan.id]}</span>}
                    <button
                      className="primary small"
                      disabled={!choice[plan.id] || action.busy}
                      onClick={() => void enroll(plan.id)}
                    >
                      {t.enroll}
                    </button>
                  </div>
                )}
              </PlanCard>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ---- Sponsorship ----
export function Sponsor() {
  const { t, locale } = useApp();
  const available = useLoad(() => api.sponsorable());
  const plans = useLoad(() => api.plans());
  const mine = useLoad(() => api.mySponsorships());
  const action = useAction();

  // The plan a sponsorship buys for this species; none until the plans have loaded.
  const planFor = (species: Species) => plans.data?.find((p) => p.species.includes(species));

  async function sponsor(petId: string, species: Species) {
    const plan = planFor(species);
    if (!plan) return;
    if (!confirm(`${t.sponsor}: ${pick(plan.name, locale)} · ${money(plan.price, locale)}?`)) return;
    const ok = await action.run(() => api.sponsor(petId, plan.id));
    if (ok) {
      alert(t.sponsored);
      available.reload();
      mine.reload();
    }
  }

  return (
    <div className="pad">
      <div className="card intro-card">
        <Icon name="heart" size={28} />
        <p>{t.sponsorIntro}</p>
      </div>
      {!!mine.data?.length && (
        <>
          <SectionTitle>{t.sponsoring}</SectionTitle>
          <div className="card list-card">
            {mine.data.map((s) => (
              <Row
                key={s.id}
                icon="heart"
                title={<span dir="auto">{s.petName}</span>}
                subtitle={`${pick(s.organization.name, locale)} · ${pick(s.membership.plan.name, locale)}`}
                end={
                  <span className={`pill ${s.status === 'ACTIVE' ? 'ok' : ''}`}>
                    {t[s.status as TextKey] ?? s.status}
                  </span>
                }
              />
            ))}
          </div>
        </>
      )}
      <SectionTitle>{t.sponsorTitle}</SectionTitle>
      {available.loading && <Loading />}
      <ErrorBox
        error={available.error ?? plans.error ?? action.error}
        onRetry={() => {
          available.reload();
          plans.reload();
        }}
      />
      {available.data?.length === 0 && <Empty icon="heart" text={t.noSponsorable} />}
      <ul className="list">
        {available.data?.map((p) => (
          <li key={p.petId} className="card sponsor-card">
            <PetAvatar species={p.species} size="lg" />
            <span className="row-text">
              <strong dir="auto">{p.name}</strong>
              <span className="muted small">
                {[t[p.species], p.breed, ageText({ dateOfBirth: p.dateOfBirth, dobIsEstimate: true }, t)]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <span className="small">{pick(p.organization.name, locale)}</span>
            </span>
            <button
              className="primary small"
              disabled={action.busy || !planFor(p.species)}
              onClick={() => void sponsor(p.petId, p.species)}
            >
              <Icon name="heart" size={16} /> {t.sponsor}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---- Notifications ----
export function Notifications() {
  const { t, locale, refreshUnread } = useApp();
  const list = useLoad(() => api.notifications());
  useEffect(() => {
    if (list.data?.unreadCount) void api.readAllNotifications().then(refreshUnread, () => {});
  }, [list.data]);

  return (
    <div className="pad">
      {list.loading && <Loading />}
      <ErrorBox error={list.error} onRetry={list.reload} />
      {list.data?.items.length === 0 && <Empty icon="bell" text={t.noNotifications} />}
      <div className="card list-card">
        {list.data?.items.map((n) => (
          <div key={n.id} className={n.read ? 'notif' : 'notif unread'}>
            <span className="row-icon">
              <Icon name={n.type.startsWith('REWARD') ? 'gift' : n.type === 'EMERGENCY_ACCESS' ? 'alert' : 'bell'} />
            </span>
            <span className="row-text">
              <span className="row-title">{t[`n_${n.type}` as TextKey] ?? n.type}</span>
              <span className="row-sub">{relTime(n.createdAt, locale)}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---- Privacy ----
function Privacy() {
  const { t, locale, config, reloadMe } = useApp();
  const requests = useLoad(() => api.dataRequests());
  const aiConsent = useLoad(() =>
    api.consents().then((c) => c.find((x) => x.type === 'AI_ASSISTANT')?.granted === true),
  );
  const action = useAction();
  // Account deletion: a scheduled erasure can be cancelled until its grace period ends.
  const erase = useAction();
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const pendingErasure = requests.data?.find((r) => r.type === 'ERASURE' && r.status === 'PENDING');

  async function requestErasure(e: FormEvent) {
    e.preventDefault();
    if (!confirm(t.deleteAccountConfirm)) return;
    const ok = await erase.run(() => api.requestErasure(password).then(() => true));
    if (ok) {
      setPassword('');
      setDeleting(false);
      requests.reload();
      reloadMe();
    }
  }

  async function cancelErasure() {
    if (await erase.run(() => api.cancelErasure().then(() => true))) {
      requests.reload();
      reloadMe();
    }
  }

  return (
    <div className="pad">
      <div className="card intro-card">
        <Icon name="lock" size={28} />
        <p>{t.privacyIntro}</p>
      </div>
      <button
        className="primary"
        disabled={action.busy}
        onClick={() =>
          void action.run(async () => {
            await api.requestExport();
            alert(t.exportRequested);
            requests.reload();
          })
        }
      >
        <Icon name="download" size={18} /> {t.exportData}
      </button>
      <ErrorBox error={action.error} />
      {config.features.ai && (
        <div className="card list-card">
          <Row
            icon="sparkle"
            title={aiConsent.data ? t.aiConsentOn : t.aiConsentOff}
            subtitle={t.assistantDisclaimer}
            end={
              aiConsent.data !== undefined && (
                <button
                  className={aiConsent.data ? 'btn small ghost' : 'btn small primary'}
                  disabled={action.busy}
                  onClick={() =>
                    void action.run(async () => {
                      await api.setAiConsent(!aiConsent.data);
                      aiConsent.reload();
                    })
                  }
                >
                  {aiConsent.data ? t.withdraw : t.allow}
                </button>
              )
            }
          />
        </div>
      )}
      <ErrorBox error={requests.error} onRetry={requests.reload} />
      <div className="card list-card">
        {requests.data?.map((r) => (
          <Row
            key={r.id}
            icon={r.type === 'ERASURE' ? 'trash' : 'file'}
            title={formatDate(r.createdAt, locale)}
            subtitle={`${r.type === 'ERASURE' ? t.dataReqErasure : t.dataReqExport} · ${
              t[`dataReq_${r.status}` as TextKey] ?? r.status
            }`}
            {...(r.downloadUrl ? { onClick: () => window.open(r.downloadUrl!, '_blank') } : {})}
            end={r.downloadUrl ? <span className="pill brand">{t.downloadExport}</span> : undefined}
          />
        ))}
      </div>

      <SectionTitle>{t.deleteAccount}</SectionTitle>
      {pendingErasure ? (
        <Notice
          tone="danger"
          icon="alert"
          action={
            <button className="link" disabled={erase.busy} onClick={() => void cancelErasure()}>
              {t.cancelDeletion}
            </button>
          }
        >
          {fmt(t.deletionScheduled, { date: formatDate(pendingErasure.executeAfter, locale) })}
        </Notice>
      ) : deleting ? (
        <form className="card form" onSubmit={requestErasure}>
          <p className="muted small">{t.deleteAccountHint}</p>
          <Field label={t.currentPassword}>
            <input
              required
              type="password"
              dir="ltr"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <button className="primary danger-bg" disabled={erase.busy || !password}>
            <Icon name="trash" size={18} /> {t.deleteAccount}
          </button>
          <button
            type="button"
            className="link"
            disabled={erase.busy}
            onClick={() => {
              setDeleting(false);
              setPassword('');
              erase.setError(undefined);
            }}
          >
            {t.cancel}
          </button>
        </form>
      ) : (
        <>
          <p className="muted small">{t.deleteAccountHint}</p>
          <div className="card list-card menu">
            <Row icon="trash" title={t.deleteAccount} tone="danger" onClick={() => setDeleting(true)} />
          </div>
        </>
      )}
      <ErrorBox error={erase.error} />
    </div>
  );
}

export function VetApply({ embedded = false }: { embedded?: boolean }) {
  const { t, reloadMe } = useApp();
  const [licence, setLicence] = useState('');
  const [done, setDone] = useState(false);
  const action = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await action.run(() =>
      api.applyAsVet(licence.trim()).then(
        () => true,
        // 409: an application already exists, which is just as good.
        (e: unknown) => {
          if (e instanceof ApiError && e.status === 409) return true;
          throw e;
        },
      ),
    );
    if (ok) {
      setDone(true);
      reloadMe();
    }
  }
  if (done) return <Empty icon="check" text={t.vetApplied} />;
  return (
    <form className={embedded ? 'card form' : 'pad form'} onSubmit={submit}>
      <p className="muted small">{t.vetApplyIntro}</p>
      <Field label={t.licenceNumber}>
        <input
          dir="ltr"
          required
          pattern="[0-9A-Za-z-]{2,20}"
          value={licence}
          onChange={(e) => setLicence(e.target.value)}
        />
      </Field>
      <ErrorBox error={action.error} />
      <button className="btn primary block" disabled={action.busy || licence.trim().length < 2}>
        {t.send}
      </button>
    </form>
  );
}

function ReminderToggle() {
  const { t } = useApp();
  const [on, setOn] = useState<boolean | null>(null);
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    void remindersEnabled().then(setOn);
    void LocalNotifications.checkPermissions().then((p) => setDenied(p.display === 'denied'));
  }, []);
  async function toggle(next: boolean) {
    if (next) {
      const p = await LocalNotifications.requestPermissions();
      setDenied(p.display !== 'granted');
      if (p.display !== 'granted') return;
    }
    await setRemindersEnabled(next);
    setOn(next);
    remindersChanged();
  }
  return (
    <div className="card toggle-card">
      <div>
        <strong>{t.reminderNotifications}</strong>
        <p className="muted small">{denied ? t.notificationsDenied : t.reminderNotificationsHint}</p>
      </div>
      <label className="switch">
        <input
          type="checkbox"
          checked={!!on && !denied}
          disabled={on === null}
          onChange={(e) => void toggle(e.target.checked)}
        />
        <span />
      </label>
    </div>
  );
}

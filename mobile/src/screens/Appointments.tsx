// Appointments: owners book a slot at a clinic and follow their appointments;
// the clinic app shows the day's agenda and books at the desk.
import { useEffect, useState } from 'react';
import {
  api,
  saveFile,
  type Appointment,
  type AppointmentStatus,
  type ClinicHit,
  type Patient,
  type Species,
} from '../api';
import { useApp } from '../ctx';
import { intlLocale, pick, type Locale } from '../i18n';
import { Icon } from '../icons';
import { fmt } from '../i18nExtra';
import {
  Empty,
  ErrorBox,
  Field,
  formatDate,
  Loading,
  Notice,
  patientMatcher,
  PetAvatar,
  SectionTitle,
  useAction,
  useLoad,
} from '../ui';
import { AddPet } from './More';

const DAY_MS = 86_400_000;
const DAYS_AHEAD = 14;
const OPEN: AppointmentStatus[] = ['REQUESTED', 'CONFIRMED', 'ARRIVED'];
const STATUS_TONE: Record<AppointmentStatus, string> = {
  REQUESTED: 'warn',
  CONFIRMED: 'ok',
  ARRIVED: 'brand',
  CANCELLED: '',
  COMPLETED: 'brand-soft',
  NO_SHOW: 'danger',
};

/** YYYY-MM-DD of a local date. */
const dateKey = (d: Date) => {
  const x = new Date(d);
  x.setMinutes(x.getMinutes() - x.getTimezoneOffset());
  return x.toISOString().slice(0, 10);
};
/** Today's date: in the clinic's time zone when known (the server counts days there), else the device's. */
const todayKey = (timeZone?: string) => {
  if (timeZone) {
    try {
      // en-CA writes dates as YYYY-MM-DD.
      return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
        new Date(),
      );
    } catch {
      /* unknown zone on this device: fall through */
    }
  }
  return dateKey(new Date());
};
const shiftDay = (key: string, days: number) =>
  dateKey(new Date(new Date(`${key}T12:00:00`).getTime() + days * DAY_MS));

/** "09:20" in the clinic's time zone. */
const clock = (iso: string, locale: Locale, timeZone?: string) =>
  new Date(iso).toLocaleTimeString(intlLocale(locale), {
    hour: '2-digit',
    minute: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  });
/** "Tue 14 Oct, 09:20" in the clinic's time zone. */
const when = (iso: string, locale: Locale, timeZone?: string) =>
  new Date(iso).toLocaleString(intlLocale(locale), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  });

const icsStamp = (iso: string) =>
  new Date(iso)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

/** A one-event calendar file (.ics) for the phone's or desktop's calendar. */
export function calendarFile(a: Appointment, title: string, description: string): Blob {
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PetAuto//Appointments//EN',
    'BEGIN:VEVENT',
    `UID:${a.id}@petauto`,
    `DTSTAMP:${icsStamp(new Date().toISOString())}`,
    `DTSTART:${icsStamp(a.startsAt)}`,
    `DTEND:${icsStamp(a.endsAt)}`,
    `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(description)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  return new Blob([ics], { type: 'text/calendar;charset=utf-8' });
}

interface PetChoice {
  id: string;
  name: string;
  species: Species;
  photoUrl?: string | null;
  /** The owner's name, shown at the desk to tell two patients of the same name apart. */
  owner?: string;
}
const patientChoice = (p: Patient): PetChoice => ({
  id: p.petId,
  name: p.name,
  species: p.species,
  owner: p.owner ? `${p.owner.firstName} ${p.owner.lastName}` : undefined,
});
interface ClinicChoice {
  id: string;
  name: string;
  onlineBooking?: boolean;
  timeZone?: string;
}

/** Two weeks of day chips, counted from today at the clinic. */
function DateStrip({
  value,
  onChange,
  timeZone,
}: {
  value: string;
  onChange: (key: string) => void;
  timeZone?: string;
}) {
  const { locale, t } = useApp();
  const today = todayKey(timeZone);
  const days = Array.from({ length: DAYS_AHEAD + 1 }, (_, i) => shiftDay(today, i));
  const fmtDay = new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'short' });
  const fmtNum = new Intl.DateTimeFormat(intlLocale(locale), { day: 'numeric' });
  return (
    <div className="chips scroll-x date-strip">
      {days.map((key) => {
        const d = new Date(`${key}T12:00:00`);
        return (
          <button
            key={key}
            className={key === value ? 'chip day-chip active' : 'chip day-chip'}
            onClick={() => onChange(key)}
          >
            <span className="day-chip-wd">{key === today ? t.todayLabel : fmtDay.format(d)}</span>
            <span className="day-chip-num">{fmtNum.format(d)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Free slots of a day as chips. */
function SlotGrid({
  clinicId,
  date,
  value,
  onChange,
  onLoaded,
}: {
  clinicId: string;
  date: string;
  value: string | null;
  onChange: (startsAt: string) => void;
  onLoaded?: (onlineBooking: boolean, timeZone: string) => void;
}) {
  const { t, locale } = useApp();
  const av = useLoad(() => api.availability(clinicId, date), [clinicId, date]);
  useEffect(() => {
    if (av.data && onLoaded) onLoaded(av.data.onlineBooking, av.data.timeZone);
  }, [av.data]);
  if (av.loading && !av.data) return <Loading />;
  if (!av.data) return <ErrorBox error={av.error} onRetry={av.reload} />;
  const free = av.data.slots.filter((s) => s.available);
  if (av.data.slots.length === 0) return <p className="muted small">{t.apptClosedDay}</p>;
  if (free.length === 0) return <p className="muted small">{t.apptNoFreeSlots}</p>;
  return (
    <div className="chips wrap slot-grid" dir="ltr">
      {free.map((s) => (
        <button
          key={s.startsAt}
          className={s.startsAt === value ? 'chip slot active' : 'chip slot'}
          onClick={() => onChange(s.startsAt)}
        >
          {clock(s.startsAt, locale, av.data!.timeZone)}
        </button>
      ))}
    </div>
  );
}

/** Finds a clinic by name for owners booking somewhere new. */
function ClinicSearch({ onPick }: { onPick: (c: ClinicChoice) => void }) {
  const { t } = useApp();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<ClinicHit[] | null>(null);
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setHits(null);
      return;
    }
    let live = true;
    const id = setTimeout(() => {
      api.searchClinics(query).then(
        (r) => live && setHits(r),
        (e) => live && setError(e),
      );
    }, 300);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [q]);
  return (
    <div className="clinic-search">
      <input
        className="search-input"
        type="search"
        dir="auto"
        placeholder={t.searchClinic}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <ErrorBox error={error} />
      {hits?.length === 0 && <p className="muted small">{t.noClinics}</p>}
      {!!hits?.length && (
        <div className="card list-card">
          {hits.map((c) => (
            <button
              key={c.id}
              className="row"
              onClick={() => onPick({ id: c.id, name: c.display.name.value, onlineBooking: c.onlineBooking })}
            >
              <span className="row-icon">
                <Icon name="hospital" />
              </span>
              <span className="row-text">
                <span className="row-title" dir={c.display.name.dir}>
                  {c.display.name.value}
                </span>
                <span className="row-sub" dir={c.display.address.dir}>
                  {c.display.address.value}, {c.display.city.value}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The booking page. Owners pick a pet and a clinic (the ones the pet is shared
 * with first, then a search); staff (`staffClinicId`) pick one of the clinic's
 * patients. Then a day, a free time and an optional reason.
 */
export function BookAppointment({
  clinicId,
  petId,
  staffClinicId,
  onBooked,
}: {
  clinicId?: string;
  petId?: string;
  /** Clinic app: book for a patient of this clinic (confirmed at once). */
  staffClinicId?: string;
  onBooked?: (a: Appointment) => void;
}) {
  const app = useApp();
  const { t, locale, pop, push } = app;
  const staff = !!staffClinicId;
  const fixedClinicId = staffClinicId ?? clinicId;

  // At the desk nothing is preselected: the receptionist's own pet is not one of the clinic's patients.
  const [pet, setPet] = useState<string | null>(petId ?? (staffClinicId ? null : (app.pet?.id ?? null)));
  const [find, setFind] = useState('');
  const [clinic, setClinic] = useState<ClinicChoice | null>(null);
  const [date, setDate] = useState(todayKey());
  const [slot, setSlot] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [onlineBooking, setOnlineBooking] = useState(true);
  const [tz, setTz] = useState<string | undefined>(undefined);
  const [booked, setBooked] = useState<Appointment | null>(null);
  const action = useAction();
  const calendar = useAction();
  // The clinic's zone: given with the clinic, else looked up once it is chosen (null when unknown),
  // else learnt from its first availability answer. Days are counted at the clinic, not on the device.
  const picked = useLoad(
    () =>
      !clinic
        ? Promise.resolve(undefined)
        : clinic.timeZone
          ? Promise.resolve(clinic.timeZone)
          : api
              .clinic(clinic.id)
              .then((c) => c.timeZone ?? null)
              .catch(() => null),
    [clinic?.id],
  );
  const clinicTz = clinic?.timeZone ?? picked.data ?? tz;
  const tzResolved = !!clinic && !picked.loading && picked.data !== undefined;
  // Days are counted at the clinic: a day outside its window is read as its today (and stored so).
  const clinicToday = todayKey(clinicTz);
  const day = date < clinicToday || date > shiftDay(clinicToday, DAYS_AHEAD) ? clinicToday : date;
  useEffect(() => {
    if (day !== date) {
      setDate(day);
      setSlot(null);
    }
  }, [day]);

  // Pets to choose from: my pets, or the clinic's patients.
  const patients = useLoad(() => (staffClinicId ? api.patients(staffClinicId) : Promise.resolve([])), [staffClinicId]);
  const pets: PetChoice[] = staff
    ? (patients.data ?? []).map(patientChoice)
    : app.pets.map((p) => ({ id: p.id, name: p.name, species: p.species, photoUrl: p.photoUrl }));
  const chosenPet = pets.find((p) => p.id === pet) ?? null;
  // The desk types to narrow a long patient list; the chosen patient stays chosen while hidden.
  const shownPets = staff && find.trim() ? (patients.data ?? []).filter(patientMatcher(find)).map(patientChoice) : pets;
  const choosePet = (id: string) => {
    setPet(id);
    if (!fixedClinicId) {
      setClinic(null);
      setSlot(null);
    }
  };

  // The clinic: given, or chosen among the pet's clinics / a search.
  const fixed = useLoad(() => (fixedClinicId ? api.clinic(fixedClinicId) : Promise.resolve(null)), [fixedClinicId]);
  useEffect(() => {
    if (fixed.data)
      setClinic({
        id: fixed.data.id,
        name: pick(fixed.data.name, locale),
        onlineBooking: fixed.data.onlineBooking,
        timeZone: fixed.data.timeZone,
      });
  }, [fixed.data, locale]);
  const known = useLoad(
    () => (!fixedClinicId && pet ? api.grants(pet).catch(() => []) : Promise.resolve([])),
    [fixedClinicId, pet],
  );
  const knownClinics: ClinicChoice[] = (known.data ?? [])
    .filter((g) => g.status === 'ACTIVE')
    .map((g) => ({ id: g.clinic.id, name: pick(g.clinic.name, locale) }))
    .filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i);
  const [searching, setSearching] = useState(false);

  const pickClinic = (c: ClinicChoice) => {
    setClinic(c);
    setSlot(null);
    setSearching(false);
  };
  const pickDate = (key: string) => {
    setDate(key);
    setSlot(null);
  };

  async function submit() {
    if (!pet || !clinic || !slot) return;
    const note = reason.trim();
    const body = { petId: pet, startsAt: slot, ...(note ? { reason: note } : {}) };
    const a = await action.run(() =>
      staffClinicId ? api.bookForPatient(staffClinicId, body) : api.book({ clinicId: clinic.id, ...body }),
    );
    if (a) {
      setBooked(a);
      onBooked?.(a);
    }
  }

  if (booked) {
    const a = booked;
    const requested = a.status === 'REQUESTED';
    const title = fmt(t.apptCalendarTitle, { pet: a.pet.name, clinic: pick(a.clinicName, locale) });
    return (
      <div className="pad">
        <div className="card booked-card">
          <span className={`booked-icon ${requested ? 'warn' : 'ok'}`}>
            <Icon name={requested ? 'clock' : 'check'} size={28} />
          </span>
          <h2>{requested ? t.apptRequestedTitle : t.apptConfirmedTitle}</h2>
          <p className="booked-when">{when(a.startsAt, locale, a.timeZone)}</p>
          <p className="muted">
            <span dir="auto">{pick(a.clinicName, locale)}</span> · <span dir="auto">{a.pet.name}</span>
          </p>
          <p className="muted small">{requested ? t.apptRequestedText : t.apptConfirmedText}</p>
          <button
            className="btn ghost block"
            disabled={calendar.busy}
            onClick={() =>
              void calendar.run(() => saveFile(calendarFile(a, title, a.reason ?? ''), 'petauto-appointment.ics'))
            }
          >
            <Icon name="calendar" size={18} /> {t.apptAddToCalendar}
          </button>
          <ErrorBox error={calendar.error} />
          <button className="btn primary block" onClick={pop}>
            {t.apptDone}
          </button>
        </div>
      </div>
    );
  }

  const canBook = !!pet && !!clinic && !!slot && (staff || onlineBooking) && !action.busy;
  return (
    <div className="pad form booking">
      <SectionTitle>{staff ? t.patient : t.apptForWhom}</SectionTitle>
      {staff && patients.loading && !patients.data && <Loading />}
      <ErrorBox error={patients.error} onRetry={patients.reload} />
      {staff && patients.data?.length === 0 && <Empty icon="paw" text={t.noPatients} />}
      {!staff && pets.length === 0 && (
        <Empty
          icon="paw"
          text={t.noPets}
          action={
            <button className="btn primary" onClick={() => push({ title: t.addPet, render: () => <AddPet /> })}>
              <Icon name="plus" size={16} /> {t.addPet}
            </button>
          }
        />
      )}
      {staff && !!pets.length && (
        <input
          className="search-input"
          type="search"
          dir="auto"
          placeholder={t.searchPatientsMember}
          value={find}
          onChange={(e) => setFind(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && shownPets[0]) choosePet(shownPets[0].id);
          }}
        />
      )}
      {staff && !!pets.length && shownPets.length === 0 && <Empty icon="search" text={t.paletteNoResults} />}
      <div className="chips scroll-x">
        {shownPets.map((p) => (
          <button key={p.id} className={p.id === pet ? 'pet-chip active' : 'pet-chip'} onClick={() => choosePet(p.id)}>
            <PetAvatar species={p.species} photoUrl={p.photoUrl} size="sm" />
            <span dir="auto">{p.name}</span>
            {p.owner && (
              <span className="pet-chip-owner" dir="auto">
                {p.owner}
              </span>
            )}
          </button>
        ))}
      </div>

      <SectionTitle>{t.apptClinic}</SectionTitle>
      {fixedClinicId ? (
        <>
          {fixed.loading && !fixed.data && <Loading />}
          <ErrorBox error={fixed.error} onRetry={fixed.reload} />
          {clinic && (
            <p className="clinic-name">
              <Icon name="hospital" size={18} /> {clinic.name}
            </p>
          )}
        </>
      ) : (
        <>
          {!!knownClinics.length && <p className="muted small">{t.apptKnownClinics}</p>}
          <div className="chips wrap">
            {knownClinics.map((c) => (
              <button key={c.id} className={clinic?.id === c.id ? 'chip active' : 'chip'} onClick={() => pickClinic(c)}>
                <Icon name="hospital" size={16} /> {c.name}
              </button>
            ))}
            {clinic && !knownClinics.some((c) => c.id === clinic.id) && (
              <button className="chip active" onClick={() => setSearching(true)}>
                <Icon name="hospital" size={16} /> {clinic.name}
              </button>
            )}
            <button className={searching ? 'chip active' : 'chip'} onClick={() => setSearching(!searching)}>
              <Icon name="search" size={16} /> {t.apptSearchClinic}
            </button>
          </div>
          {searching && <ClinicSearch onPick={pickClinic} />}
        </>
      )}

      {clinic && !tzResolved && <Loading />}
      {clinic && tzResolved && (
        <>
          <SectionTitle>{t.apptDate}</SectionTitle>
          <DateStrip value={day} onChange={pickDate} timeZone={clinicTz} />
          <SectionTitle>{t.apptTime}</SectionTitle>
          {!staff && !onlineBooking && (
            <Notice tone="warn" icon="phone">
              {t.apptOnlineOff}
            </Notice>
          )}
          <SlotGrid
            clinicId={clinic.id}
            date={day}
            value={slot}
            onChange={setSlot}
            onLoaded={(on, zone) => {
              setOnlineBooking(on);
              setTz(zone);
            }}
          />
          <Field label={t.apptReason} hint={t.apptReasonHint}>
            <input dir="auto" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <ErrorBox error={action.error} />
          {slot && chosenPet && (
            <p className="muted small center">
              <span dir="auto">{chosenPet.name}</span> · {when(slot, locale, clinicTz)}
            </p>
          )}
          <button className="btn primary block" disabled={!canBook} onClick={() => void submit()}>
            <Icon name="calendar" size={18} /> {action.busy ? t.loading : t.apptConfirm}
          </button>
        </>
      )}
      {!clinic && !fixedClinicId && <p className="muted small center">{t.apptNoClinicYet}</p>}
    </div>
  );
}

function StatusPill({ status }: { status: AppointmentStatus }) {
  const { t } = useApp();
  return <span className={`pill ${STATUS_TONE[status]}`.trim()}>{t.apptStatus[status]}</span>;
}

/** The owner's appointments: upcoming first, then past ones; open ones can be cancelled. */
export function MyAppointments() {
  const { t, locale, push } = useApp();
  const list = useLoad(() => api.myAppointments({ from: shiftDay(todayKey(), -60), to: shiftDay(todayKey(), 90) }));
  const action = useAction();
  const now = Date.now();
  const items = list.data ?? [];
  const upcoming = items.filter((a) => new Date(a.startsAt).getTime() >= now && OPEN.includes(a.status));
  const past = items.filter((a) => !upcoming.includes(a)).reverse();

  const cancel = async (a: Appointment) => {
    if (!confirm(fmt(t.apptCancelConfirm, { date: when(a.startsAt, locale, a.timeZone) }))) return;
    if (await action.run(() => api.cancelMyAppointment(a.id))) list.reload();
  };

  const row = (a: Appointment, cancellable: boolean) => (
    <div key={a.id} className="row appt-row">
      <PetAvatar species={a.pet.species} size="sm" />
      <span className="row-text">
        <span className="row-title">
          {when(a.startsAt, locale, a.timeZone)} · <span dir="auto">{pick(a.clinicName, locale)}</span>
        </span>
        <span className="row-sub" dir="auto">
          {a.pet.name}
          {a.reason ? ` · ${a.reason}` : ''}
          {a.cancelReason ? ` · ${a.cancelReason}` : ''}
        </span>
      </span>
      <span className="appt-end">
        <StatusPill status={a.status} />
        {cancellable && (
          <button className="link small danger-text" disabled={action.busy} onClick={() => void cancel(a)}>
            {t.apptCancel}
          </button>
        )}
      </span>
    </div>
  );

  return (
    <div className="pad">
      <button
        className="btn primary block"
        onClick={() => push({ title: t.apptBook, render: () => <BookAppointment /> })}
      >
        <Icon name="calendar" size={18} /> {t.apptBook}
      </button>
      {list.loading && !list.data && <Loading />}
      <ErrorBox error={list.error} onRetry={list.reload} />
      <ErrorBox error={action.error} />
      {list.data?.length === 0 && <Empty icon="calendar" text={t.apptNone} />}
      {!!upcoming.length && (
        <>
          <SectionTitle>{t.apptUpcoming}</SectionTitle>
          <div className="card list-card">{upcoming.map((a) => row(a, true))}</div>
        </>
      )}
      {!!past.length && (
        <>
          <SectionTitle>{t.apptPast}</SectionTitle>
          <div className="card list-card">{past.map((a) => row(a, false))}</div>
        </>
      )}
    </div>
  );
}

/** The next upcoming appointment of any of my pets (null when there is none). */
export function useNextAppointment() {
  return useLoad(async () => {
    const items = await api.myAppointments().catch(() => [] as Appointment[]);
    const now = Date.now();
    return items.find((a) => OPEN.includes(a.status) && new Date(a.startsAt).getTime() >= now) ?? null;
  }, []);
}

/** Loads the next appointment itself, for screens that do not already have it. */
export function OwnNextAppointmentCard({ compact = false }: { compact?: boolean }) {
  const own = useNextAppointment();
  return <NextAppointmentCard compact={compact} appointment={own.data} />;
}

/** The next appointment as a reminder row for the Home screen; renders nothing when there is none. */
export function NextAppointmentCard({
  compact = false,
  appointment,
}: {
  compact?: boolean;
  appointment: Appointment | null | undefined;
}) {
  const { t, locale, push } = useApp();
  const a = appointment;
  if (!a) return null;
  return (
    <button className="reminder" onClick={() => push({ title: t.apptMine, render: () => <MyAppointments /> })}>
      <span className={`reminder-dot ${a.status === 'CONFIRMED' ? 'ok' : 'soon'}`} />
      <span className="reminder-text">
        <strong>{t.apptNext}</strong> · <span dir="auto">{a.pet.name}</span>
        <span className="muted small">
          {' '}
          {when(a.startsAt, locale, a.timeZone)} · <span dir="auto">{pick(a.clinicName, locale)}</span>
          {!compact && a.reason ? ` · ${a.reason}` : ''}
        </span>
      </span>
      <StatusPill status={a.status} />
    </button>
  );
}

/** Clinic app: the day's appointments with the actions the desk needs. */
export function TodayAgenda({
  clinicId,
  timeZone,
  canRecord = true,
  onOpenPatient,
}: {
  clinicId: string;
  /** The clinic's zone: its "today" may differ from the device's. */
  timeZone?: string;
  /** The user may record visits here (a vet); otherwise the button is not offered. */
  canRecord?: boolean;
  /** Opens the visit form for the appointment's patient (the saved visit completes the appointment). */
  onOpenPatient: (a: Appointment) => void;
}) {
  const { t, locale, push } = useApp();
  const today = todayKey(timeZone);
  const [date, setDate] = useState(today);
  const list = useLoad(() => api.clinicAppointments(clinicId, { date }), [clinicId, date]);
  const action = useAction();
  const now = Date.now();
  // The appointment being cancelled, with the reason typed so far (asked in the page: no window.prompt).
  const [cancelling, setCancelling] = useState<{ id: string; reason: string } | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    if (await action.run(fn)) list.reload();
  };
  const cancel = async (a: Appointment) => {
    const reason = cancelling?.reason.trim();
    if (await action.run(() => api.cancelAppointment(clinicId, a.id, reason || undefined))) {
      setCancelling(null);
      list.reload();
    }
  };

  return (
    <div className="agenda">
      <SectionTitle
        action={
          <button
            className="link small"
            onClick={() =>
              push({
                title: t.apptBookForPatient,
                render: () => <BookAppointment staffClinicId={clinicId} onBooked={list.reload} />,
              })
            }
          >
            <Icon name="plus" size={14} /> {t.apptBookForPatient}
          </button>
        }
      >
        {t.apptAgenda}
      </SectionTitle>
      <div className="agenda-nav" dir="ltr">
        <button
          className="icon-btn outline small"
          aria-label={t.apptPrevDay}
          onClick={() => setDate(shiftDay(date, -1))}
        >
          <Icon name="back" size={18} />
        </button>
        <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        <button
          className="icon-btn outline small"
          aria-label={t.apptNextDay}
          onClick={() => setDate(shiftDay(date, 1))}
        >
          <Icon name="chevron" size={18} />
        </button>
        {date !== today && (
          <button className="chip" onClick={() => setDate(today)}>
            {t.todayLabel}
          </button>
        )}
      </div>
      {list.loading && !list.data && <Loading />}
      <ErrorBox error={list.error} onRetry={list.reload} />
      <ErrorBox error={action.error} />
      {list.data?.length === 0 && <Empty icon="calendar" text={t.apptNoneOnDay} />}
      {!!list.data?.length && (
        <div className="card list-card">
          {list.data.map((a) => {
            const open = OPEN.includes(a.status);
            const started = new Date(a.startsAt).getTime() <= now;
            return (
              <div
                key={a.id}
                className={`row appt-row${open ? '' : ' muted'}${a.status === 'ARRIVED' ? ' arrived' : ''}`}
              >
                <span className="appt-time" dir="ltr">
                  {clock(a.startsAt, locale, a.timeZone)}
                </span>
                <PetAvatar species={a.pet.species} size="sm" />
                <span className="row-text">
                  <span className="row-title" dir="auto">
                    {a.pet.name}
                    {a.reason ? ` · ${a.reason}` : ''}
                  </span>
                  <span className="row-sub">
                    {a.owner && (
                      <>
                        {a.owner.firstName} {a.owner.lastName}
                        {a.owner.phone && (
                          <>
                            {' · '}
                            <a href={`tel:${a.owner.phone}`} dir="ltr">
                              {a.owner.phone}
                            </a>
                          </>
                        )}
                        {' · '}
                      </>
                    )}
                    {a.bookedByStaff ? t.apptBookedByClinic : t.apptBookedOnline}
                    {a.vet ? ` · ${a.vet.firstName} ${a.vet.lastName}` : ''}
                  </span>
                  {open && cancelling?.id === a.id && (
                    <form
                      className="inline-form appt-cancel-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void cancel(a);
                      }}
                    >
                      <input
                        autoFocus
                        dir="auto"
                        maxLength={500}
                        placeholder={t.apptStaffCancelReason}
                        value={cancelling.reason}
                        onChange={(e) => setCancelling({ id: a.id, reason: e.target.value })}
                      />
                      <button type="submit" className="btn small ghost danger-text" disabled={action.busy}>
                        <Icon name="x" size={14} /> {t.apptCancel}
                      </button>
                      <button type="button" className="btn small ghost" onClick={() => setCancelling(null)}>
                        {t.close}
                      </button>
                    </form>
                  )}
                  {open && cancelling?.id !== a.id && (
                    <span className="appt-actions">
                      {a.status === 'REQUESTED' && (
                        <button
                          className="btn small primary"
                          disabled={action.busy}
                          onClick={() => void run(() => api.confirmAppointment(clinicId, a.id))}
                        >
                          <Icon name="check" size={14} /> {t.apptConfirmAction}
                        </button>
                      )}
                      {a.status !== 'ARRIVED' && (
                        <button
                          className="btn small ghost"
                          disabled={action.busy}
                          onClick={() => void run(() => api.arrive(clinicId, a.id))}
                        >
                          <Icon name="check" size={14} /> {t.apptArrivedAction}
                        </button>
                      )}
                      {canRecord && (
                        <button className="btn small ghost" disabled={action.busy} onClick={() => onOpenPatient(a)}>
                          <Icon name="file" size={14} /> {t.apptRecordVisit}
                        </button>
                      )}
                      {started && a.status !== 'ARRIVED' && (
                        <button
                          className="btn small ghost"
                          disabled={action.busy}
                          onClick={() => void run(() => api.noShow(clinicId, a.id))}
                        >
                          <Icon name="ban" size={14} /> {t.apptNoShow}
                        </button>
                      )}
                      <button
                        className="btn small ghost danger-text"
                        disabled={action.busy}
                        onClick={() => setCancelling({ id: a.id, reason: '' })}
                      >
                        <Icon name="x" size={14} /> {t.apptCancelAction}
                      </button>
                    </span>
                  )}
                </span>
                <StatusPill status={a.status} />
              </div>
            );
          })}
        </div>
      )}
      {!!list.data?.length && (
        <p className="muted tiny">
          {formatDate(`${date}T12:00:00`, locale)} · {list.data.length}
        </p>
      )}
    </div>
  );
}

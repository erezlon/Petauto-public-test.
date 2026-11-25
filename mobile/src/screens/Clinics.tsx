import { Geolocation } from '@capacitor/geolocation';
import { useEffect, useRef, useState } from 'react';
import { api, type NearbyClinic, type WorldPlace } from '../api';
import { useApp } from '../ctx';
import type { Strings, TextKey } from '../i18n';
import { Icon } from '../icons';
import { Disclaimer } from './Legal';
import { BookAppointment } from './Appointments';
import { Empty, ErrorBox, Loading } from '../ui';

export interface Place {
  /** 'me', one of the Israeli city chips, or 'city:<name>:<country>' from a search. */
  key: string;
  lat: number;
  lng: number;
  label?: string;
  countryCode?: string;
  timeZone?: string;
}
// City centres of the three seeded test cities (chips for users in Israel).
export const CITIES: Place[] = [
  { key: 'jerusalem', lat: 31.7767, lng: 35.2345, countryCode: 'IL', timeZone: 'Asia/Jerusalem' },
  { key: 'telAviv', lat: 32.0853, lng: 34.7818, countryCode: 'IL', timeZone: 'Asia/Jerusalem' },
  { key: 'haifa', lat: 32.794, lng: 34.9896, countryCode: 'IL', timeZone: 'Asia/Jerusalem' },
];

// The last place chosen anywhere in the app; other screens start from it.
let lastPlace: Place | null = null;
/** Where a "near" screen starts: the last place chosen, else Tel Aviv for users in Israel. */
export const startPlace = (country: string | undefined): Place | null =>
  lastPlace ?? ((country ?? 'IL') === 'IL' ? CITIES[1]! : null);

/** Asks for the phone's location; null if denied or unavailable. */
export async function myLocation(): Promise<Place | null> {
  try {
    const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 15000 });
    return { key: 'me', lat: pos.coords.latitude, lng: pos.coords.longitude };
  } catch {
    return null;
  }
}

/** "Near me", the user's recent city, Israeli city chips (in Israel), and a worldwide city search. */
export function PlacePicker({ value, onPick }: { value: Place['key'] | null; onPick: (p: Place) => void }) {
  const { t, me, locale } = useApp();
  const [note, setNote] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const inIsrael = (me?.country ?? 'IL') === 'IL';
  const pick = (p: Place) => {
    lastPlace = p;
    setSearching(false);
    onPick(p);
  };
  const custom = lastPlace && lastPlace.key.startsWith('city:') ? lastPlace : null;
  return (
    <>
      <div className="chips scroll-x">
        <button
          className={value === 'me' ? 'chip active' : 'chip'}
          onClick={() =>
            void myLocation().then((p) => {
              setNote(p ? null : t.locationDenied);
              if (p) pick(p);
            })
          }
        >
          <Icon name="pin" size={16} /> {t.nearMe}
        </button>
        {custom && (
          <button className={value === custom.key ? 'chip active' : 'chip'} onClick={() => pick(custom)}>
            {custom.label}
          </button>
        )}
        {inIsrael &&
          CITIES.map((c) => (
            <button key={c.key} className={value === c.key ? 'chip active' : 'chip'} onClick={() => pick(c)}>
              {t[c.key as TextKey]}
            </button>
          ))}
        <button className={searching ? 'chip active' : 'chip'} onClick={() => setSearching(!searching)}>
          <Icon name="search" size={16} /> {t.otherCity}
        </button>
      </div>
      {searching && <CitySearch locale={locale} onPick={pick} />}
      {note && <p className="muted small">{note}</p>}
    </>
  );
}

const regionNames = new Map<string, Intl.DisplayNames>();
/** A country's name in the reader's language ("Germany", "גרמניה", "ألمانيا"…). */
export function countryName(code: string, locale: string): string {
  let names = regionNames.get(locale);
  if (!names) {
    try {
      names = new Intl.DisplayNames([locale, 'en'], { type: 'region' });
    } catch {
      names = new Intl.DisplayNames(['en'], { type: 'region' });
    }
    regionNames.set(locale, names);
  }
  return names.of(code) ?? code;
}

/** Search box for any city in the world. */
export function CitySearch({
  locale,
  onPick,
  country,
}: {
  locale: string;
  onPick: (p: Place) => void;
  country?: string;
}) {
  const { t } = useApp();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<WorldPlace[] | null>(null);
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setResults(null);
      return;
    }
    let live = true;
    const id = setTimeout(() => {
      api.searchPlaces(query, country).then(
        (r) => live && setResults(r),
        (e) => live && setError(e),
      );
    }, 300);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [q, country]);
  return (
    <div className="city-search">
      <input
        className="search-input"
        type="search"
        dir="auto"
        autoFocus
        placeholder={t.searchCity}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <ErrorBox error={error} />
      {results?.length === 0 && <p className="muted small">{t.noCityFound}</p>}
      {!!results?.length && (
        <div className="card list-card">
          {results.map((r) => (
            <button
              key={`${r.name}-${r.countryCode}-${r.lat}`}
              className="row"
              onClick={() =>
                onPick({
                  key: `city:${r.name}:${r.countryCode}`,
                  lat: r.lat,
                  lng: r.lng,
                  label: r.name,
                  countryCode: r.countryCode,
                  timeZone: r.timeZone,
                })
              }
            >
              <span className="row-icon">
                <Icon name="pin" />
              </span>
              <span className="row-text">
                <span className="row-title">{r.name}</span>
                <span className="row-sub">{countryName(r.countryCode, locale)}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {!!results?.length && <p className="muted tiny">GeoNames · CC BY 4.0</p>}
    </div>
  );
}

function ClinicList({ openNow }: { openNow: boolean }) {
  const { t, me } = useApp();
  const [place, setPlace] = useState<Place['key'] | null>(null);
  const [clinics, setClinics] = useState<NearbyClinic[] | null>(null);
  const [loading, setLoading] = useState(false);
  // An emergency also asks for the phone's location; until it answers the list may still be empty.
  const [locating, setLocating] = useState(openNow);
  const [error, setError] = useState<unknown>();
  const seq = useRef(0); // only the latest search may fill the list
  const picked = useRef(false); // the user chose a place: a late location answer must not override it

  async function search(p: Place) {
    const n = ++seq.current;
    setPlace(p.key);
    setLoading(true);
    setError(undefined);
    setClinics(null);
    try {
      const found = await api.clinicsNear(p.lat, p.lng, { openNow, radiusKm: openNow ? 30 : 15 });
      if (n === seq.current) setClinics(found);
    } catch (e) {
      if (n === seq.current) setError(e);
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }

  // Starts at the last place chosen (Tel Aviv for users in Israel) rather than an empty screen;
  // an emergency also tries the phone's location and moves there once it is known.
  useEffect(() => {
    const start = startPlace(me?.country);
    if (start) void search(start);
    if (!openNow) return;
    let live = true;
    void myLocation().then((near) => {
      if (!live) return;
      setLocating(false);
      if (near && !picked.current) void search(near);
    });
    return () => {
      live = false;
    };
  }, []);

  return (
    <>
      <PlacePicker
        value={place}
        onPick={(p) => {
          picked.current = true;
          void search(p);
        }}
      />
      {!place && !locating && <p className="muted small">{t.choosePlace}</p>}
      {(loading || (locating && !clinics)) && <Loading />}
      <ErrorBox error={error} />
      {clinics?.length === 0 && <Empty icon="hospital" text={t.noClinics} />}
      <ul className="list">
        {clinics?.map((c) => (
          <li key={c.id}>
            <ClinicCard clinic={c} />
          </li>
        ))}
      </ul>
    </>
  );
}

function ClinicCard({ clinic: c }: { clinic: NearbyClinic }) {
  const { t, locale, push } = useApp();
  const km = (c.distanceMeters / 1000).toLocaleString(locale, { maximumFractionDigits: 1 });
  return (
    <div className="card clinic">
      <div className="clinic-head">
        <span className="row-icon">
          <Icon name="hospital" />
        </span>
        <span className="row-text">
          <strong dir={c.display.name.dir}>{c.display.name.value}</strong>
          <span className="muted small" dir={c.display.address.dir}>
            {c.display.address.value}, {c.display.city.value}
          </span>
        </span>
        <span className="muted small nowrap">
          {km} {t.km}
        </span>
      </div>
      <div className="clinic-foot">
        {c.is24h ? (
          <span className="pill ok">{t.open24h}</span>
        ) : c.openNow ? (
          <span className="pill ok">{t.openNow}</span>
        ) : (
          <span className="pill">{t.closed}</span>
        )}
        <a className="pill brand" href={`tel:${c.phone}`}>
          <Icon name="phone" size={14} /> {t.call}
        </a>
        {c.onlineBooking === true && (
          <button
            className="pill brand-soft"
            onClick={() => push({ title: t.apptBook, render: () => <BookAppointment clinicId={c.id} /> })}
          >
            <Icon name="calendar" size={14} /> {t.apptBookShort}
          </button>
        )}
      </div>
    </div>
  );
}

export function Clinics() {
  return (
    <div className="pad">
      <ClinicList openNow={false} />
    </div>
  );
}

export function Emergency() {
  const { t } = useApp();
  return (
    <div className="pad">
      <div className="card emergency-banner">
        <Icon name="alert" size={28} />
        <p>{t.emergencyText}</p>
      </div>
      <Disclaimer doc="medical" tone="neutral">
        {t.emergencyNotice}
      </Disclaimer>
      <ClinicList openNow />
    </div>
  );
}

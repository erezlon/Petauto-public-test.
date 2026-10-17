import { Geolocation } from '@capacitor/geolocation';
import { useState } from 'react';
import { api, type NearbyClinic } from '../api';
import { useApp } from '../ctx';
import type { Strings, TextKey } from '../i18n';
import { Icon } from '../icons';
import { Empty, ErrorBox, Loading } from '../ui';

export interface Place {
  key: 'me' | 'jerusalem' | 'telAviv' | 'haifa';
  lat: number;
  lng: number;
}
// City centres of the three seeded test cities.
export const CITIES: Place[] = [
  { key: 'jerusalem', lat: 31.7767, lng: 35.2345 },
  { key: 'telAviv', lat: 32.0853, lng: 34.7818 },
  { key: 'haifa', lat: 32.794, lng: 34.9896 },
];

/** Asks for the phone's location; null if denied or unavailable. */
export async function myLocation(): Promise<Place | null> {
  try {
    const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 15000 });
    return { key: 'me', lat: pos.coords.latitude, lng: pos.coords.longitude };
  } catch {
    return null;
  }
}

/** "Near me" plus the seeded cities, as chips. */
export function PlacePicker({ value, onPick }: { value: Place['key'] | null; onPick: (p: Place) => void }) {
  const { t } = useApp();
  const [note, setNote] = useState<string | null>(null);
  return (
    <>
      <div className="chips scroll-x">
        <button
          className={value === 'me' ? 'chip active' : 'chip'}
          onClick={() =>
            void myLocation().then((p) => {
              setNote(p ? null : t.locationDenied);
              if (p) onPick(p);
            })
          }
        >
          <Icon name="pin" size={16} /> {t.nearMe}
        </button>
        {CITIES.map((c) => (
          <button key={c.key} className={value === c.key ? 'chip active' : 'chip'} onClick={() => onPick(c)}>
            {t[c.key as TextKey]}
          </button>
        ))}
      </div>
      {note && <p className="muted small">{note}</p>}
    </>
  );
}

function ClinicList({ openNow }: { openNow: boolean }) {
  const { t } = useApp();
  const [place, setPlace] = useState<Place['key'] | null>(null);
  const [clinics, setClinics] = useState<NearbyClinic[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>();

  async function search(p: Place) {
    setPlace(p.key);
    setLoading(true);
    setError(undefined);
    setClinics(null);
    try {
      setClinics(await api.clinicsNear(p.lat, p.lng, { openNow, radiusKm: openNow ? 30 : 15 }));
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <PlacePicker value={place} onPick={(p) => void search(p)} />
      {loading && <Loading />}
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
  const { t, locale } = useApp();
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
      <ClinicList openNow />
    </div>
  );
}

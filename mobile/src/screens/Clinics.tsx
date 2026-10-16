import { Geolocation } from '@capacitor/geolocation';
import { useState } from 'react';
import { api, type NearbyClinic } from '../api';
import { useI18n } from '../App';
import type { Strings } from '../i18n';
import { ErrorBox, Loading } from '../ui';

type Place = { key: keyof Strings | 'me'; lat: number; lng: number };
// City centres of the three seeded test cities.
const CITIES: Place[] = [
  { key: 'jerusalem', lat: 31.7767, lng: 35.2345 },
  { key: 'telAviv', lat: 32.0853, lng: 34.7818 },
  { key: 'haifa', lat: 32.794, lng: 34.9896 },
];

export function Clinics() {
  const { t, locale } = useI18n();
  const [place, setPlace] = useState<Place['key'] | null>(null);
  const [clinics, setClinics] = useState<NearbyClinic[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>();
  const [note, setNote] = useState<string | null>(null);

  async function search(p: Place) {
    setPlace(p.key);
    setLoading(true);
    setError(undefined);
    setClinics(null);
    try {
      setClinics(await api.clinicsNear(p.lat, p.lng));
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }

  async function nearMe() {
    setNote(null);
    try {
      const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 15000 });
      await search({ key: 'me', lat: pos.coords.latitude, lng: pos.coords.longitude });
    } catch {
      setNote(t.locationDenied);
    }
  }

  const km = (m: number) => (m / 1000).toLocaleString(locale, { maximumFractionDigits: 1 });

  return (
    <section>
      <h2>{t.tabClinics}</h2>
      <div className="chips">
        <button className={place === 'me' ? 'chip active' : 'chip'} onClick={() => void nearMe()}>
          📍 {t.nearMe}
        </button>
        {CITIES.map((c) => (
          <button key={c.key} className={place === c.key ? 'chip active' : 'chip'} onClick={() => void search(c)}>
            {t[c.key as keyof Strings]}
          </button>
        ))}
      </div>
      {note && <p className="muted">{note}</p>}
      {loading && <Loading />}
      <ErrorBox error={error} />
      {clinics?.length === 0 && <p className="empty">{t.noClinics}</p>}
      <ul className="list">
        {clinics?.map((c) => (
          <li key={c.id} className="card clinic">
            <div className="clinic-head">
              <strong dir={c.display.name.dir}>{c.display.name.value}</strong>
              <span className="muted nowrap">
                {km(c.distanceMeters)} {t.km}
              </span>
            </div>
            <p className="muted" dir={c.display.address.dir}>
              {c.display.address.value}, {c.display.city.value}
            </p>
            <div className="clinic-foot">
              {c.is24h ? (
                <span className="badge ok">{t.open24h}</span>
              ) : c.openNow ? (
                <span className="badge ok">{t.openNow}</span>
              ) : (
                <span className="badge">{t.closed}</span>
              )}
              <a className="call" href={`tel:${c.phone}`} dir="ltr">
                📞 {t.call}
              </a>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

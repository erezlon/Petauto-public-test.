import { useState } from 'react';
import { api } from '../api';
import { useApp } from '../ctx';
import { Icon } from '../icons';
import { Disclaimer } from './Legal';
import { fmt } from '../i18nExtra';
import { PlacePicker, startPlace, type Place } from './Clinics';
import { Empty, ErrorBox, Initials, Loading, money, useLoad } from '../ui';

const SPECIALTIES = ['PUPPY', 'OBEDIENCE', 'BEHAVIOR', 'AGILITY', 'REACTIVITY', 'CATS'] as const;

/** Trainers near a place, nearest first, with a call button. */
export function Trainers() {
  const { t, locale, me } = useApp();
  const [place, setPlace] = useState<Place | null>(() => startPlace(me?.country));
  const [specialty, setSpecialty] = useState<string | null>(null);
  const list = useLoad(
    () => (place ? api.trainersNear(place.lat, place.lng, specialty ?? undefined) : Promise.resolve(null)),
    [place, specialty],
  );

  return (
    <div className="pad">
      <PlacePicker value={place?.key ?? null} onPick={setPlace} />
      {!place && <p className="muted small">{t.choosePlace}</p>}
      <Disclaimer doc="terms" tone="neutral" icon="eye">
        {t.trainersNotice}
      </Disclaimer>
      <div className="chips scroll-x">
        <button className={specialty === null ? 'chip active' : 'chip'} onClick={() => setSpecialty(null)}>
          {t.anySpecialty}
        </button>
        {SPECIALTIES.map((s) => (
          <button key={s} className={specialty === s ? 'chip active' : 'chip'} onClick={() => setSpecialty(s)}>
            {t.specialties[s]}
          </button>
        ))}
      </div>
      {list.loading && !list.data && <Loading />}
      <ErrorBox error={list.error} onRetry={list.reload} />
      {list.data?.length === 0 && <Empty icon="whistle" text={t.noTrainers} />}
      {list.data?.map((tr) => (
        <div key={tr.id} className="card trainer">
          <div className="trainer-top">
            <Initials name={tr.name} />
            <div className="row-text">
              <strong dir="auto">{tr.name}</strong>
              <span className="muted small">
                {tr.distanceKm} {t.km}
                {tr.priceFrom && ` · ${fmt(t.priceFrom, { amount: money(tr.priceFrom, locale) })}`}
              </span>
            </div>
            <a className="btn small primary" href={`tel:${tr.phone}`}>
              <Icon name="phone" size={16} /> {t.call}
            </a>
          </div>
          {tr.bio && (
            <p className="small" dir="auto">
              {tr.bio}
            </p>
          )}
          <div className="tags">
            {tr.specialties.map((s) => (
              <span key={s} className="tag">
                {t.specialties[s as (typeof SPECIALTIES)[number]] ?? s}
              </span>
            ))}
            {tr.homeVisits && (
              <span className="tag ok">
                <Icon name="home" size={12} /> {t.homeVisits}
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

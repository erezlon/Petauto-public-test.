import { api, type Pet, type Visit } from '../api';
import { useI18n } from '../App';
import { pick } from '../i18n';
import { ErrorBox, formatDate, Loading, useLoad } from '../ui';
import { ageText, SPECIES_ICON } from './Pets';

export function PetDetail({ pet, onBack }: { pet: Pet; onBack: () => void }) {
  const { t } = useI18n();
  const visits = useLoad(() => api.visits(pet.id), [pet.id]);

  const facts: [string, string | null][] = [
    [t.species, t[pet.species]],
    [t.sex, t[pet.sex]],
    [t.breed.replace(/ \(.*\)$/, ''), pet.breed],
    [t.age, ageText(pet, t)],
    [t.neutered, pet.neutered === null ? null : pet.neutered ? '✓' : '✗'],
    [t.microchip.replace(/ \(.*\)$/, ''), pet.microchipNumber],
  ];

  return (
    <section>
      <div className="section-head">
        <button className="link" onClick={onBack}>
          ‹ {t.back}
        </button>
      </div>
      <div className="card pet-hero">
        <span className="pet-icon big">{SPECIES_ICON[pet.species]}</span>
        <h2 dir="auto">{pet.name}</h2>
      </div>

      <h3>{t.details}</h3>
      <dl className="card facts">
        {facts
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="fact">
              <dt>{k}</dt>
              <dd dir="auto">{v}</dd>
            </div>
          ))}
      </dl>

      <h3>{t.visits}</h3>
      {visits.loading && <Loading />}
      <ErrorBox error={visits.error} onRetry={visits.reload} />
      {visits.data?.length === 0 && <p className="empty">{t.noVisits}</p>}
      <ul className="list">
        {visits.data?.map((v) => (
          <li key={v.id}>
            <VisitCard visit={v} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function VisitCard({ visit: v }: { visit: Visit }) {
  const { t, locale } = useI18n();
  const rows: [string, string | null][] = [
    [t.reason, v.reason],
    [t.diagnosis, v.diagnosis],
    [t.treatment, v.treatment],
    [t.notes, v.notes],
    [t.weight, v.weightGrams ? `${(v.weightGrams / 1000).toLocaleString(locale)} ${t.kg}` : null],
  ];
  return (
    <article className={v.status === 'FINAL' ? 'card visit' : 'card visit superseded'}>
      <header className="visit-head">
        <strong>{formatDate(v.visitedAt, locale)}</strong>
        {v.status === 'AMENDED' && <span className="badge">{t.amended}</span>}
        {v.status === 'ENTERED_IN_ERROR' && <span className="badge warn">{t.enteredInError}</span>}
      </header>
      <p className="muted">
        {pick(v.clinic.name, locale)} · {t.vet}: {v.vet.firstName} {v.vet.lastName}
      </p>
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
          <strong>💉 {t.vaccinations}</strong>
          <ul>
            {v.vaccinations.map((x) => (
              <li key={x.id}>
                {pick(x.vaccineName, locale)}
                {x.nextDueAt && (
                  <span className="muted">
                    {' '}
                    · {t.nextDue}: {formatDate(x.nextDueAt, locale)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

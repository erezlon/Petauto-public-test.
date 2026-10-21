import { useEffect, useState, type FormEvent } from 'react';
import { api, type Patient, type TriageNote } from '../api';
import { useApp } from '../ctx';
import { Icon } from '../icons';
import { fmt } from '../i18nExtra';
import {
  blobToBase64,
  Empty,
  ErrorBox,
  Field,
  formatDateTime,
  Loading,
  Notice,
  PhotoButton,
  useAction,
  useLoad,
} from '../ui';
import { Disclaimer } from './Legal';

const MAX_PHOTOS = 4;
/** Photos go to the model at up to 1280 px: enough for skin, eyes and wounds, under 1.5 MB. */
const PHOTO_SIDE = 1280;

/** A vet describes a case with photos and gets structured decision support. */
export function TriageForm({
  clinicId,
  patient: p,
  onDone,
}: {
  clinicId: string;
  patient: Patient;
  onDone: (note: TriageNote) => void;
}) {
  const { t } = useApp();
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<{ blob: Blob; url: string }[]>([]);
  const action = useAction();

  useEffect(() => {
    return () => photos.forEach((ph) => URL.revokeObjectURL(ph.url));
  }, [photos]);

  const addPhoto = (blob: Blob) =>
    setPhotos((cur) => (cur.length >= MAX_PHOTOS ? cur : [...cur, { blob, url: URL.createObjectURL(blob) }]));

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (description.trim().length < 10) return;
    const note = await action.run(async () => {
      const images = await Promise.all(
        photos.map(async (ph) => ({ contentType: 'image/jpeg', dataBase64: await blobToBase64(ph.blob) })),
      );
      return api.triage(p.petId, { clinicId, description: description.trim(), images });
    });
    if (note) onDone(note);
  }

  return (
    <form
      className="pad form"
      onSubmit={submit}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') void submit();
      }}
    >
      <Notice tone="ai" icon="sparkle">
        {t.triageIntro}
      </Notice>
      <Field label={t.triageDescription} hint={t.triageDescriptionHint}>
        <textarea
          dir="auto"
          rows={6}
          required
          minLength={10}
          maxLength={4000}
          autoFocus
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <div className="field">
        <span className="field-label">{fmt(t.photosCount, { n: photos.length })}</span>
        <div className="photo-strip">
          {photos.map((ph, i) => (
            <span key={ph.url} className="photo-thumb">
              <img src={ph.url} alt="" />
              <button
                type="button"
                className="photo-remove"
                aria-label={t.delete}
                onClick={() => setPhotos(photos.filter((_, j) => j !== i))}
              >
                <Icon name="x" size={14} />
              </button>
            </span>
          ))}
          {photos.length < MAX_PHOTOS && (
            <PhotoButton onPicked={addPhoto} className="photo-add" maxSide={PHOTO_SIDE} multiple>
              <Icon name="camera" size={22} />
              <span className="tiny">{t.addPhotos}</span>
            </PhotoButton>
          )}
        </div>
      </div>
      <ErrorBox error={action.error} />
      <button className="btn primary block" disabled={action.busy || description.trim().length < 10}>
        {action.busy ? (
          <>
            <span className="spinner small" /> {t.loading}
          </>
        ) : (
          <>
            <Icon name="sparkle" size={18} /> {t.runTriage}
          </>
        )}
      </button>
      <p className="muted tiny center">{t.ctrlEnterHint}</p>
    </form>
  );
}

const urgencyTone: Record<TriageNote['urgency'], string> = {
  routine: 'ok',
  soon: 'warn',
  urgent: 'danger',
  emergency: 'danger',
};

/** One triage note, as the vet (or the owner) reads it. */
export function TriageView({ note, forOwner = false }: { note: TriageNote; forOwner?: boolean }) {
  const { t, locale } = useApp();
  const r = note.result;
  const list = (title: string, items: string[], icon: 'alert' | 'search' | 'chat' | 'image') =>
    items.length > 0 && (
      <section className="triage-section">
        <h4>
          <Icon name={icon} size={16} /> {title}
        </h4>
        <ul>
          {items.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </section>
    );
  return (
    <div className="pad triage">
      {forOwner && (
        <Notice tone="ai" icon="sparkle">
          {t.triageOwnerNote}
        </Notice>
      )}
      <div className="card triage-head">
        <span className={`pill ${urgencyTone[note.urgency]}`}>{t.triageUrgency[note.urgency]}</span>
        <span className="muted small">
          {formatDateTime(note.createdAt, locale)} ·{' '}
          {fmt(t.triageByVet, { name: `${note.vet.firstName} ${note.vet.lastName}` })}
        </span>
        <p className="triage-summary" dir="auto">
          {r.summary}
        </p>
        <p className="muted small" dir="auto">
          {r.urgencyReason}
        </p>
      </div>
      {!!note.images.length && (
        <div className="photo-strip">
          {note.images.map((img, i) => (
            <a key={i} className="photo-thumb" href={img.url} target="_blank" rel="noreferrer">
              <img src={img.url} alt="" />
            </a>
          ))}
        </div>
      )}
      <div className="card">
        <h4>
          <Icon name="clipboard" size={16} /> {t.differentials}
        </h4>
        <ol className="differentials">
          {r.differentials.map((d, i) => (
            <li key={i}>
              <span className="diff-top">
                <strong dir="auto">{d.name}</strong>
                <span className={`pill ${d.likelihood === 'high' ? 'brand-soft' : ''}`}>
                  {t.likelihood[d.likelihood]}
                </span>
              </span>
              <span className="muted small" dir="auto">
                {d.why}
              </span>
            </li>
          ))}
        </ol>
      </div>
      <div className="card triage-lists">
        {list(t.redFlags, r.redFlags, 'alert')}
        {list(t.suggestedWorkup, r.suggestedWorkup, 'search')}
        {list(t.questionsToAsk, r.questionsToAsk, 'chat')}
        {list(t.imageFindings, r.imageFindings, 'image')}
        {r.notes && (
          <section className="triage-section">
            <h4>{t.notes}</h4>
            <p dir="auto">{r.notes}</p>
          </section>
        )}
      </div>
      <details className="card">
        <summary>{t.triageDescription}</summary>
        <p dir="auto" className="small" style={{ whiteSpace: 'pre-wrap' }}>
          {note.description}
        </p>
      </details>
      <Disclaimer doc="ai" tone="ai" icon="sparkle">
        {note.disclaimer}
      </Disclaimer>
      <p className="muted tiny">{note.model}</p>
    </div>
  );
}

/** Previous triage notes on a file; vets pass their clinic, owners nothing. */
export function TriageList({
  petId,
  clinicId,
  forOwner = false,
}: {
  petId: string;
  clinicId?: string;
  forOwner?: boolean;
}) {
  const { t, locale, push } = useApp();
  const notes = useLoad(() => api.triageNotes(petId, clinicId), [petId, clinicId]);
  if (notes.loading && !notes.data) return <Loading />;
  if (notes.error) return <ErrorBox error={notes.error} onRetry={notes.reload} />;
  if (!notes.data?.length) return forOwner ? null : <Empty icon="sparkle" text={t.noTriage} />;
  return (
    <div className="card list-card">
      {notes.data.map((n) => (
        <button
          key={n.id}
          className="row"
          onClick={() => push({ title: t.triageTitle, render: () => <TriageView note={n} forOwner={forOwner} /> })}
        >
          <span className="row-icon" style={{ background: 'var(--ai-soft)', color: 'var(--ai)' }}>
            <Icon name="sparkle" />
          </span>
          <span className="row-text">
            <span className="row-title" dir="auto">
              {n.result.summary}
            </span>
            <span className="row-sub">
              {formatDateTime(n.createdAt, locale)} · {n.vet.firstName} {n.vet.lastName}
            </span>
          </span>
          <span className={`pill ${urgencyTone[n.urgency]}`}>{t.triageUrgency[n.urgency]}</span>
        </button>
      ))}
    </div>
  );
}

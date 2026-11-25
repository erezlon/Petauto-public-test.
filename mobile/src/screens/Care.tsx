import { useState, type FormEvent } from 'react';
import { api, type CareKind, type CareReminder, type Pet, type Weight } from '../api';
import { useApp } from '../ctx';
import { Icon, type IconName } from '../icons';
import { fmt } from '../i18nExtra';
import { remindersChanged } from '../reminders';
import { dayString, Empty, ErrorBox, Field, formatDate, Loading, SectionTitle, useAction, useLoad } from '../ui';

const KINDS: { id: CareKind; icon: IconName; every?: number }[] = [
  { id: 'FLEA_TICK', icon: 'shield', every: 30 },
  { id: 'DEWORMING', icon: 'pill', every: 90 },
  { id: 'MEDICATION', icon: 'pill' },
  { id: 'GROOMING', icon: 'scissors', every: 42 },
  { id: 'NAILS', icon: 'scissors', every: 30 },
  { id: 'DENTAL', icon: 'sparkle', every: 7 },
  { id: 'OTHER', icon: 'clock' },
];
const iconOf = (k: CareKind) => KINDS.find((x) => x.id === k)!.icon;

/** Care reminders and the weight log for one pet. */
export function Care({ pet }: { pet: Pet }) {
  const { t, locale, push } = useApp();
  const care = useLoad(() => api.care(pet.id), [pet.id]);
  const weights = useLoad(() => api.weights(pet.id), [pet.id]);
  const action = useAction();

  async function done(c: CareReminder) {
    if (await action.run(() => api.careDone(pet.id, c.id).then(() => true))) {
      care.reload();
      remindersChanged();
    }
  }
  async function remove(c: CareReminder) {
    if (!confirm(`${t.delete}: ${c.title}?`)) return;
    if (await action.run(() => api.deleteCare(pet.id, c.id).then(() => true))) {
      care.reload();
      remindersChanged();
    }
  }

  return (
    <div className="pad">
      <SectionTitle
        action={
          <button
            className="link small"
            onClick={() => push({ title: t.addReminder, render: () => <AddCare pet={pet} onAdded={care.reload} /> })}
          >
            <Icon name="plus" size={16} /> {t.addReminder}
          </button>
        }
      >
        {t.careReminders}
      </SectionTitle>
      {care.loading && !care.data && <Loading />}
      <ErrorBox error={care.error ?? action.error} onRetry={care.reload} />
      {care.data?.length === 0 && <Empty icon="clock" text={t.noCare} />}
      {!!care.data?.length && (
        <div className="card list-card">
          {care.data.map((c) => (
            <div key={c.id} className="care-row">
              <span className={c.overdue ? 'care-ico overdue' : 'care-ico'}>
                <Icon name={iconOf(c.kind)} size={20} />
              </span>
              <span className="row-text">
                <span className="row-title" dir="auto">
                  {c.title}
                </span>
                <span className={c.overdue ? 'row-sub danger-text' : 'row-sub'}>
                  {fmt(t.dueOn, { date: formatDate(c.nextDueAt, locale) })} ·{' '}
                  {c.everyDays ? fmt(t.everyNDays, { n: c.everyDays }) : t.oneOff}
                </span>
              </span>
              <button className="btn small primary" disabled={action.busy} onClick={() => void done(c)}>
                <Icon name="check" size={16} /> {t.markDone}
              </button>
              <button className="icon-btn" onClick={() => void remove(c)} aria-label={t.delete}>
                <Icon name="trash" size={18} />
              </button>
            </div>
          ))}
        </div>
      )}

      <WeightLog pet={pet} weights={weights.data} onChanged={weights.reload} />
      <ErrorBox error={weights.error} onRetry={weights.reload} />
    </div>
  );
}

function AddCare({ pet, onAdded }: { pet: Pet; onAdded: () => void }) {
  const { t, pop } = useApp();
  const [kind, setKind] = useState<CareKind>('FLEA_TICK');
  const [title, setTitle] = useState('');
  const [every, setEvery] = useState('30');
  const [due, setDue] = useState(dayString());
  const action = useAction();

  function pickKind(k: CareKind) {
    setKind(k);
    const def = KINDS.find((x) => x.id === k)!.every;
    setEvery(def ? String(def) : '');
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    const everyDays = every.trim() ? Math.max(1, Math.min(730, Math.round(Number(every)))) : undefined;
    const ok = await action.run(() =>
      api.addCare(pet.id, {
        kind,
        title: title.trim() || t.careKinds[kind],
        nextDueAt: due,
        ...(everyDays ? { everyDays } : {}),
      }),
    );
    if (ok) {
      onAdded();
      remindersChanged();
      pop();
    }
  }
  return (
    <form className="pad form" onSubmit={submit}>
      <div className="field">
        <span className="field-label">{t.careKind}</span>
        <div className="chips wrap">
          {KINDS.map((k) => (
            <button
              type="button"
              key={k.id}
              className={kind === k.id ? 'chip active' : 'chip'}
              onClick={() => pickKind(k.id)}
            >
              <Icon name={k.icon} size={16} /> {t.careKinds[k.id]}
            </button>
          ))}
        </div>
      </div>
      <Field label={t.title}>
        <input
          dir="auto"
          maxLength={80}
          placeholder={t.careKinds[kind]}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>
      <Field label={t.firstDue}>
        <input type="date" required value={due} onChange={(e) => setDue(e.target.value)} />
      </Field>
      <Field label={t.repeatEvery} hint={t.repeatHint}>
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={730}
          value={every}
          onChange={(e) => setEvery(e.target.value)}
        />
      </Field>
      <ErrorBox error={action.error} />
      <button className="btn primary block" disabled={action.busy || !due}>
        {t.save}
      </button>
    </form>
  );
}

function WeightLog({ pet, weights, onChanged }: { pet: Pet; weights: Weight[] | undefined; onChanged: () => void }) {
  const { t, locale } = useApp();
  const [kg, setKg] = useState('');
  const action = useAction();
  const latest = weights?.at(-1);
  const prev = weights && weights.length > 1 ? weights.at(-2) : undefined;
  const diff = latest && prev ? Math.round((latest.kg - prev.kg) * 10) / 10 : null;

  async function add(e: FormEvent) {
    e.preventDefault();
    const n = Number(kg.replace(',', '.'));
    if (!(n > 0 && n <= 200)) {
      action.setError(t.weightInvalid);
      return;
    }
    if (await action.run(() => api.addWeight(pet.id, n))) {
      setKg('');
      onChanged();
    }
  }
  async function remove(w: Weight) {
    if (!confirm(`${t.delete}?`)) return;
    if (await action.run(() => api.deleteWeight(pet.id, w.id).then(() => true))) onChanged();
  }

  return (
    <>
      <SectionTitle>{t.weightLog}</SectionTitle>
      <div className="card weight-card">
        {latest ? (
          <div className="weight-stats">
            <div>
              <span className="muted tiny">{t.latest}</span>
              <strong>
                {latest.kg} {t.kg}
              </strong>
            </div>
            {diff !== null && (
              <div>
                <span className="muted tiny">{t.change}</span>
                <strong className={diff > 0 ? 'warn-text' : diff < 0 ? 'ok-text' : ''} dir="ltr">
                  {diff > 0 ? '+' : ''}
                  {diff} {t.kg}
                </strong>
              </div>
            )}
          </div>
        ) : (
          <p className="muted small">{t.noWeights}</p>
        )}
        {weights && weights.length > 1 && <WeightChart weights={weights} />}
        <form className="inline-form" onSubmit={add}>
          <input
            type="text"
            inputMode="decimal"
            dir="ltr"
            placeholder={t.weightKg}
            value={kg}
            onChange={(e) => {
              action.setError(undefined);
              setKg(e.target.value.replace(/[^\d.,]/g, ''));
            }}
          />
          <button className="btn primary small" disabled={action.busy || !kg}>
            <Icon name="plus" size={16} /> {t.addWeight}
          </button>
        </form>
        <ErrorBox error={action.error} />
        {weights && weights.length > 0 && (
          <ul className="weight-list">
            {[...weights]
              .reverse()
              .slice(0, 6)
              .map((w) => (
                <li key={w.id}>
                  <span>{formatDate(w.measuredAt, locale)}</span>
                  <span dir="ltr">
                    {w.kg} {t.kg}
                  </span>
                  <button className="icon-btn" onClick={() => void remove(w)} aria-label={t.delete}>
                    <Icon name="trash" size={16} />
                  </button>
                </li>
              ))}
          </ul>
        )}
      </div>
    </>
  );
}

/** Small line chart, always drawn left to right (oldest to newest). */
function WeightChart({ weights }: { weights: Weight[] }) {
  const pts = weights.slice(-12);
  const W = 300;
  const H = 90;
  const min = Math.min(...pts.map((w) => w.kg));
  const max = Math.max(...pts.map((w) => w.kg));
  const span = max - min;
  const x = (i: number) => 10 + (i * (W - 20)) / Math.max(1, pts.length - 1);
  // A flat series sits in the middle rather than on the floor.
  const y = (kg: number) => (span ? 12 + (H - 24) * (1 - (kg - min) / span) : H / 2);
  const d = pts.map((w, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(w.kg).toFixed(1)}`).join(' ');
  return (
    <svg className="weight-chart" viewBox={`0 0 ${W} ${H}`} style={{ direction: 'ltr' }} aria-hidden="true">
      <path d={`${d} L${x(pts.length - 1)} ${H} L${x(0)} ${H} Z`} className="area" />
      <path d={d} className="line" />
      {pts.map((w, i) => (
        <circle key={w.id} cx={x(i)} cy={y(w.kg)} r={3} />
      ))}
    </svg>
  );
}

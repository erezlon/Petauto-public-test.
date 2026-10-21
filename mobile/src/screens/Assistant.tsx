import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, type AiMessage, type Insights, type Lifestyle, type Pet } from '../api';
import { useApp } from '../ctx';
import { Icon } from '../icons';
import { Disclaimer } from './Legal';
import { fmt } from '../i18nExtra';
import { Empty, ErrorBox, Field, Loading, PetAvatar, SectionTitle, useAction, useLoad } from '../ui';

/**
 * The AI assistant for one pet: consent, a "things to know" card generated
 * from breed, lifestyle and record, lifestyle questions, and a chat.
 */
export function Assistant({ pet }: { pet: Pet }) {
  const { t, push } = useApp();
  const state = useLoad(() => api.assistant(pet.id), [pet.id]);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [text, setText] = useState('');
  const [pending, setPending] = useState<'insights' | 'chat' | null>(null);
  const action = useAction();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.data) setMessages(state.data.messages);
  }, [state.data]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' }); // returns a Promise on newer WebViews
  }, [messages.length, pending]);

  const insights = [...messages].reverse().find((m) => m.kind === 'insights')?.insights ?? null;
  const chat = messages.filter((m) => m.kind === 'chat');

  async function consent() {
    if (await action.run(() => api.setAiConsent(true))) state.reload();
  }
  async function getInsights() {
    setPending('insights');
    const m = await action.run(() => api.insights(pet.id));
    setPending(null);
    if (m) setMessages((cur) => [...cur, m]);
  }
  async function ask(q: string) {
    const question = q.trim();
    if (!question) return;
    setText('');
    const temp: AiMessage = {
      id: `local-${Date.now()}`,
      role: 'USER',
      kind: 'chat',
      text: question,
      insights: null,
      createdAt: new Date().toISOString(),
    };
    setMessages((cur) => [...cur, temp]);
    setPending('chat');
    const res = await action.run(() => api.ask(pet.id, question));
    setPending(null);
    setMessages((cur) => {
      const rest = cur.filter((m) => m.id !== temp.id);
      return res ? [...rest, res.question, res.answer] : rest;
    });
    if (!res) setText(question);
  }
  async function clear() {
    if (!confirm(t.clearChatConfirm)) return;
    if (await action.run(() => api.clearAssistant(pet.id).then(() => true))) setMessages([]);
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void ask(text);
  };

  if (state.loading && !state.data) return <Loading />;
  if (!state.data) return <ErrorBox error={state.error} onRetry={state.reload} />;

  const intro = (
    <div className="ai-intro">
      <PetAvatar species={pet.species} photoUrl={pet.photoUrl} size="md" />
      <div>
        <p className="small">{fmt(t.assistantIntro, { name: pet.name })}</p>
      </div>
    </div>
  );

  if (!state.data.available)
    return (
      <div className="pad">
        {intro}
        <Empty icon="sparkle" text={t.aiUnavailable} />
      </div>
    );

  if (!state.data.consented)
    return (
      <div className="pad">
        {intro}
        <div className="card consent-card">
          <h3>
            <Icon name="lock" size={18} /> {t.aiConsentTitle}
          </h3>
          <p className="small">{t.aiConsentText}</p>
          <Disclaimer doc="ai" tone="ai" icon="sparkle">
            {t.assistantDisclaimer}
          </Disclaimer>
          <ErrorBox error={action.error} />
          <button className="btn primary block" disabled={action.busy} onClick={() => void consent()}>
            {t.aiConsentAgree}
          </button>
        </div>
      </div>
    );

  return (
    <div className="chat with-bottom-bar ai">
      <div className="pad ai-scroll">
        {intro}
        <Disclaimer doc="ai" tone="ai" icon="sparkle">
          {t.assistantDisclaimer}
        </Disclaimer>

        <SectionTitle
          action={
            <button
              className="link small"
              onClick={() => push({ title: `${t.lifestyle} · ${pet.name}`, render: () => <LifestyleForm pet={pet} /> })}
            >
              <Icon name="activity" size={16} /> {t.lifestyle}
            </button>
          }
        >
          {t.thingsToKnow}
        </SectionTitle>
        {insights ? (
          <InsightsCard insights={insights} />
        ) : (
          pending !== 'insights' && (
            <div className="card ai-cta">
              <Icon name="sparkle" size={28} />
              <p className="small muted">{t.lifestyleIntro}</p>
              <button className="btn primary" disabled={!!pending} onClick={() => void getInsights()}>
                {t.generateInsights}
              </button>
            </div>
          )
        )}
        {pending === 'insights' && <Thinking />}
        {insights && pending !== 'insights' && (
          <button className="link small" disabled={!!pending} onClick={() => void getInsights()}>
            <Icon name="sparkle" size={14} /> {t.refreshInsights}
          </button>
        )}

        <SectionTitle
          action={
            chat.length > 0 && (
              <button className="link small danger-text" onClick={() => void clear()}>
                {t.clearChat}
              </button>
            )
          }
        >
          {t.assistant}
        </SectionTitle>
        {chat.length === 0 && (
          <div className="suggestions">
            {t.suggestions.map((s) => (
              <button key={s} className="chip" disabled={!!pending} onClick={() => void ask(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        <div className="bubbles">
          {chat.map((m) => (
            <div key={m.id} className={m.role === 'USER' ? 'bubble mine' : 'bubble ai-answer'}>
              <FormattedText text={m.text} />
            </div>
          ))}
          {pending === 'chat' && <Thinking />}
          <div ref={endRef} />
        </div>
        <ErrorBox error={action.error} />
      </div>
      <form className="bottom-bar" onSubmit={submit}>
        <input
          dir="auto"
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={fmt(t.askPlaceholder, { name: pet.name })}
        />
        <button className="send-btn" disabled={!!pending || !text.trim()} aria-label={t.send}>
          <Icon name="send" className="flip-rtl" />
        </button>
      </form>
    </div>
  );
}

function Thinking() {
  const { t } = useApp();
  return (
    <div className="bubble ai-answer thinking">
      <span className="dots">
        <i />
        <i />
        <i />
      </span>
      <span className="muted tiny">{t.thinking}</span>
    </div>
  );
}

/** Plain text with paragraphs, "- " bullets and **bold**, without rendering HTML. */
function FormattedText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  const inline = (s: string) =>
    s
      .split(/(\*\*[^*]+\*\*)/g)
      .map((part, i) =>
        part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
      );
  return (
    <div className="formatted" dir="auto">
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l)))
          return (
            <ul key={i}>
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ''))}</li>
              ))}
            </ul>
          );
        return (
          <p key={i}>
            {lines.map((l, j) => (
              <span key={j}>
                {j > 0 && <br />}
                {inline(l.replace(/^#+\s*/, ''))}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}

function InsightsCard({ insights: x }: { insights: Insights }) {
  const { t } = useApp();
  return (
    <div className="card insights" dir="auto">
      <p className="insights-summary">{x.summary}</p>
      {x.healthWatch.length > 0 && (
        <section>
          <h4>
            <Icon name="heart" size={16} /> {t.healthWatch}
          </h4>
          {x.healthWatch.map((h, i) => (
            <div key={i} className="watch-item">
              <span className={`urgency ${h.urgency}`}>{t.urgency[h.urgency]}</span>
              <div>
                <strong>{h.title}</strong>
                <p className="small">{h.detail}</p>
              </div>
            </div>
          ))}
        </section>
      )}
      {x.breedNotes.length > 0 && (
        <section>
          <h4>
            <Icon name="paw" size={16} /> {t.breedNotes}
          </h4>
          <ul>
            {x.breedNotes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </section>
      )}
      {x.lifestyleTips.length > 0 && (
        <section>
          <h4>
            <Icon name="activity" size={16} /> {t.lifestyleTips}
          </h4>
          <ul>
            {x.lifestyleTips.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </section>
      )}
      {x.nextSteps.length > 0 && (
        <section>
          <h4>
            <Icon name="check" size={16} /> {t.nextSteps}
          </h4>
          {x.nextSteps.map((s, i) => (
            <div key={i} className="step">
              <span>{s.title}</span>
              <span className="muted small">{s.when}</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

/** Like Field, but not a <label>: a label would forward taps to its first button. */
function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      {children}
    </div>
  );
}

const ACTIVITY = ['LOW', 'MODERATE', 'HIGH'] as const;
const HOMES = ['APARTMENT', 'HOUSE', 'HOUSE_WITH_YARD', 'FARM'] as const;
const DIETS = ['DRY', 'WET', 'MIXED', 'RAW', 'HOMEMADE'] as const;
const COMPANIONS = ['CHILDREN', 'DOGS', 'CATS', 'OTHER_PETS'] as const;

export function LifestyleForm({ pet }: { pet: Pet }) {
  const { t, pop } = useApp();
  const loaded = useLoad(() => api.lifestyle(pet.id), [pet.id]);
  const [l, setL] = useState<Lifestyle | null>(null);
  const action = useAction();
  useEffect(() => {
    if (loaded.data) setL(loaded.data);
  }, [loaded.data]);

  if (!l) return loaded.error ? <ErrorBox error={loaded.error} onRetry={loaded.reload} /> : <Loading />;

  function choice<K extends 'activity' | 'home' | 'diet'>(
    key: K,
    values: readonly NonNullable<Lifestyle[K]>[],
    labels: Record<string, string>,
  ) {
    return (
      <div className="chips wrap">
        {values.map((v) => (
          <button
            type="button"
            key={v}
            className={l![key] === v ? 'chip active' : 'chip'}
            onClick={() => setL({ ...l!, [key]: v })}
          >
            {labels[v]}
          </button>
        ))}
      </div>
    );
  }
  const companions = l.livesWith ?? [];
  const number = (key: 'walksPerDay' | 'hoursAlonePerDay', max: number) => (
    <input
      type="number"
      inputMode="numeric"
      min={0}
      max={max}
      value={l[key] ?? ''}
      onChange={(e) => {
        const n = e.target.value === '' ? undefined : Math.max(0, Math.min(max, Math.round(Number(e.target.value))));
        setL({ ...l, [key]: n });
      }}
    />
  );

  async function save(e: FormEvent) {
    e.preventDefault();
    const body: Lifestyle = { ...l, ...(l!.notes?.trim() ? { notes: l!.notes.trim() } : { notes: undefined }) };
    if (await action.run(() => api.setLifestyle(pet.id, body))) pop();
  }

  return (
    <form className="pad form" onSubmit={save}>
      <p className="muted small">{t.lifestyleIntro}</p>
      <Group label={t.activityLevel}>{choice('activity', ACTIVITY, t.activity)}</Group>
      <Group label={t.homeType}>{choice('home', HOMES, t.home)}</Group>
      <Group label={t.dietType}>{choice('diet', DIETS, t.diet)}</Group>
      {pet.species === 'DOG' && <Field label={t.walksPerDay}>{number('walksPerDay', 10)}</Field>}
      <Field label={t.hoursAlone}>{number('hoursAlonePerDay', 24)}</Field>
      <Group label={t.livesWith}>
        <div className="chips wrap">
          {COMPANIONS.map((c) => (
            <button
              type="button"
              key={c}
              className={companions.includes(c) ? 'chip active' : 'chip'}
              onClick={() =>
                setL({
                  ...l,
                  livesWith: companions.includes(c) ? companions.filter((x) => x !== c) : [...companions, c],
                })
              }
            >
              {t.companions[c]}
            </button>
          ))}
        </div>
      </Group>
      <Field label={t.lifestyleNotes}>
        <textarea
          dir="auto"
          rows={3}
          maxLength={500}
          value={l.notes ?? ''}
          onChange={(e) => setL({ ...l, notes: e.target.value })}
        />
      </Field>
      <ErrorBox error={action.error} />
      <button className="btn primary block" disabled={action.busy}>
        {t.save}
      </button>
    </form>
  );
}

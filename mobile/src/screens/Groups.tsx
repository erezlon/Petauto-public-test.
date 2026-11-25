import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, type ChatGroup, type GroupMessage } from '../api';
import { useApp } from '../ctx';
import { Icon } from '../icons';
import { fmt } from '../i18nExtra';
import { PlacePicker, startPlace, type Place } from './Clinics';
import {
  Empty,
  ErrorBox,
  Field,
  formatDateTime,
  Initials,
  Loading,
  relTime,
  SectionTitle,
  useAction,
  useLoad,
} from '../ui';

const GROUP_POLL_MS = 6_000;

/** Groups tab inside Community: my groups, dog parks near a place, community groups. */
export function Groups() {
  const { t, push, me } = useApp();
  const [place, setPlace] = useState<Place | null>(() => startPlace(me?.country));
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setQuery(q.trim().length > 1 ? q.trim() : ''), 350);
    return () => clearTimeout(id);
  }, [q]);
  const mine = useLoad(() => api.myGroups());
  const parks = useLoad(
    () =>
      place ? api.groups({ kind: 'DOG_PARK', lat: place.lat, lng: place.lng, radiusKm: 20 }) : Promise.resolve(null),
    [place],
  );
  const communities = useLoad(() => api.groups({ kind: 'COMMUNITY', ...(query ? { q: query } : {}) }), [query]);

  const open = (g: ChatGroup) =>
    push({
      title: g.name,
      render: () => (
        <GroupChat
          id={g.id}
          onChanged={() => {
            mine.reload();
            parks.reload();
            communities.reload();
          }}
        />
      ),
    });

  return (
    <div>
      {!!mine.data?.items.length && (
        <>
          <SectionTitle>{t.myGroups}</SectionTitle>
          <div className="card list-card">
            {mine.data.items.map((g) => (
              <GroupRow key={g.id} g={g} onOpen={() => open(g)} />
            ))}
          </div>
        </>
      )}

      <SectionTitle>{t.dogParks}</SectionTitle>
      <PlacePicker value={place?.key ?? null} onPick={setPlace} />
      {!place && <p className="muted small">{t.choosePlace}</p>}
      {parks.loading && !parks.data && <Loading />}
      <ErrorBox error={parks.error} onRetry={parks.reload} />
      {parks.data?.length === 0 && <Empty icon="pin" text={t.noParksNearby} />}
      {!!parks.data?.length && (
        <div className="card list-card">
          {parks.data.map((g) => (
            <GroupRow key={g.id} g={g} onOpen={() => open(g)} />
          ))}
        </div>
      )}

      <SectionTitle
        action={
          <button
            className="link small"
            onClick={() => push({ title: t.newGroup, render: () => <NewGroup onCreated={(g) => open(g)} /> })}
          >
            <Icon name="plus" size={16} /> {t.newGroup}
          </button>
        }
      >
        {t.communities}
      </SectionTitle>
      <input
        className="search-input"
        type="search"
        dir="auto"
        placeholder={t.searchGroups}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <ErrorBox error={communities.error} onRetry={communities.reload} />
      {communities.data?.length === 0 && <Empty icon="users" text={t.noGroups} />}
      {!!communities.data?.length && (
        <div className="card list-card">
          {communities.data.map((g) => (
            <GroupRow key={g.id} g={g} onOpen={() => open(g)} />
          ))}
        </div>
      )}
    </div>
  );
}

function GroupRow({ g, onOpen }: { g: ChatGroup; onOpen: () => void }) {
  const { t, locale } = useApp();
  return (
    <button className="chat-row" onClick={onOpen}>
      <span className={g.kind === 'DOG_PARK' ? 'group-icon park' : 'group-icon'}>
        <Icon name={g.kind === 'DOG_PARK' ? 'paw' : 'users'} size={20} />
      </span>
      <span className="row-text">
        <span className="chat-row-top">
          <strong dir="auto">{g.name}</strong>
          {g.lastMessageAt && <span className="muted tiny">{relTime(g.lastMessageAt, locale)}</span>}
        </span>
        <span className="group-meta">
          {g.distanceKm !== null && (
            <span>
              {g.distanceKm} {t.km}
            </span>
          )}
          <span>{fmt(t.membersCount, { n: g.memberCount })}</span>
          {g.joined && <span className="ok-text">{t.joined}</span>}
        </span>
      </span>
      {g.unreadCount > 0 && <span className="count-badge">{g.unreadCount}</span>}
    </button>
  );
}

function NewGroup({ onCreated }: { onCreated: (g: ChatGroup) => void }) {
  const { t, pop, me } = useApp();
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const action = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const g = await action.run(() => api.createGroup(name.trim(), about.trim() || undefined));
    if (g) {
      pop();
      onCreated(g);
    }
  }
  return (
    <form className="pad form" onSubmit={submit}>
      {me && !me.emailVerified && <p className="notice">{t.verifyFirst}</p>}
      <Field label={t.groupName}>
        <input
          dir="auto"
          required
          minLength={3}
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field label={t.groupAbout}>
        <textarea dir="auto" rows={3} maxLength={500} value={about} onChange={(e) => setAbout(e.target.value)} />
      </Field>
      <p className="muted small">{t.groupRules}</p>
      <ErrorBox error={action.error} />
      <button className="btn primary block" disabled={action.busy || name.trim().length < 3}>
        {t.createGroup}
      </button>
    </form>
  );
}

function GroupChat({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { t, locale, pop } = useApp();
  const group = useLoad(() => api.group(id), [id]);
  const [messages, setMessages] = useState<GroupMessage[] | null>(null);
  const [error, setError] = useState<unknown>();
  const [body, setBody] = useState('');
  const action = useAction();
  const endRef = useRef<HTMLDivElement>(null);
  const lastId = useRef<string | undefined>(undefined);
  const joined = group.data?.joined ?? false;

  const merge = (items: GroupMessage[]) => {
    if (items.length) lastId.current = items.at(-1)!.id;
    setMessages((cur) => {
      const seen = new Set((cur ?? []).map((m) => m.id));
      return [...(cur ?? []), ...items.filter((m) => !seen.has(m.id))];
    });
  };

  // Members poll for new messages; others just see the description.
  useEffect(() => {
    if (!joined) return;
    let live = true;
    async function poll() {
      try {
        const page = await api.groupMessages(id, lastId.current);
        if (!live) return;
        merge(page.items);
        setError(undefined); // a poll that failed earlier (offline for a moment) is over
        if (page.items.some((m) => !m.mine)) await api.readGroup(id).catch(() => {});
      } catch (e) {
        if (live) setError(e);
      }
    }
    void poll();
    const timer = setInterval(() => void poll(), GROUP_POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [id, joined]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' }); // returns a Promise on newer WebViews
  }, [messages?.length]);

  async function joinGroup() {
    const g = await action.run(() => api.joinGroup(id));
    if (g) {
      group.setData(g);
      onChanged();
    }
  }
  async function leave() {
    if (!confirm(t.leaveConfirm)) return;
    const ok = await action.run(() => api.leaveGroup(id).then(() => true));
    if (ok) {
      onChanged();
      pop();
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    const m = await action.run(() => api.sendToGroup(id, body.trim()));
    if (m) {
      merge([m]);
      setBody('');
    }
  }
  async function remove(m: GroupMessage) {
    if (!confirm(`${t.delete}?`)) return;
    const ok = await action.run(() => api.deleteGroupMessage(id, m.id).then(() => true));
    if (ok) setMessages((cur) => cur?.map((x) => (x.id === m.id ? { ...x, deleted: true, body: '' } : x)) ?? null);
  }

  const g = group.data;
  if (group.loading && !g) return <Loading />;
  if (!g) return <ErrorBox error={group.error} onRetry={group.reload} />;

  return (
    <div className="chat with-bottom-bar">
      <div className="group-head">
        <span className={g.kind === 'DOG_PARK' ? 'group-icon park lg' : 'group-icon lg'}>
          <Icon name={g.kind === 'DOG_PARK' ? 'paw' : 'users'} size={24} />
        </span>
        <div className="row-text">
          {g.description && (
            <p className="small" dir="auto">
              {g.description}
            </p>
          )}
          <span className="muted tiny">{fmt(t.membersCount, { n: g.memberCount })}</span>
        </div>
        {joined && (
          <button className="link small danger-text" onClick={() => void leave()}>
            {t.leaveGroup}
          </button>
        )}
      </div>
      {!joined ? (
        <div className="pad center">
          <Empty icon="chat" text={t.joinToChat} />
          <p className="muted small">{t.groupRules}</p>
          <ErrorBox error={action.error} />
          <button className="btn primary" disabled={action.busy} onClick={() => void joinGroup()}>
            {t.join}
          </button>
        </div>
      ) : (
        <>
          {!messages && <Loading />}
          <ErrorBox error={error} />
          <div className="bubbles">
            {messages?.map((m) => (
              <div key={m.id} className={m.mine ? 'bubble mine' : 'bubble with-author'}>
                {!m.mine && (
                  <span className="bubble-author">
                    <Initials name={m.author.displayName} /> {m.author.displayName}
                  </span>
                )}
                <p dir={m.dir}>{m.deleted ? '—' : m.body}</p>
                <span className="tiny">
                  {formatDateTime(m.createdAt, locale)}
                  {m.mine && !m.deleted && (
                    <button className="link tiny bubble-del" onClick={() => void remove(m)} aria-label={t.delete}>
                      <Icon name="trash" size={12} />
                    </button>
                  )}
                </span>
              </div>
            ))}
            <div ref={endRef} />
          </div>
          <ErrorBox error={action.error} />
          <form className="bottom-bar" onSubmit={submit}>
            <input
              dir="auto"
              maxLength={2000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={t.typeMessage}
            />
            <button className="send-btn" disabled={action.busy || !body.trim()} aria-label={t.send}>
              <Icon name="send" className="flip-rtl" />
            </button>
          </form>
        </>
      )}
    </div>
  );
}

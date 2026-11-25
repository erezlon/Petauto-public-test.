import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, type ChatMessage, type Conversation, type Post, type ReportReason } from '../api';
import { useApp, type AppState } from '../ctx';
import { Icon } from '../icons';
import { Disclaimer } from './Legal';
import { Groups } from './Groups';
import { Lost } from './Lost';
import {
  Empty,
  ErrorBox,
  errorText,
  formatDateTime,
  Initials,
  Loading,
  relTime,
  Segmented,
  Sheet,
  PetAvatar,
  useAction,
  useLoad,
} from '../ui';

const CHAT_POLL_MS = 5_000;
const REPORT_REASONS: ReportReason[] = ['SPAM', 'ABUSE', 'ANIMAL_CRUELTY', 'MISINFORMATION', 'OTHER'];

/** Opens (or creates) a conversation and shows it. */
export async function openChat(app: AppState, target: { userId: string } | { lostReportId: string }) {
  try {
    const c = await api.openConversation(target);
    app.push({ title: c.other.displayName, render: () => <ChatScreen id={c.id} /> });
  } catch (e) {
    alert(errorText(e, app.t));
  }
}

export type CommunitySection = 'feed' | 'groups' | 'lost' | 'messages';
// Remembered while the app runs, so Home shortcuts can open a section.
let lastSection: CommunitySection = 'feed';
export const openCommunity = (app: AppState, section: CommunitySection) => {
  lastSection = section;
  app.setTab('community');
};

export function Community() {
  const { t, unread } = useApp();
  const [section, setSectionState] = useState<CommunitySection>(lastSection);
  const setSection = (s: CommunitySection) => {
    lastSection = s;
    setSectionState(s);
  };
  return (
    <div className="pad">
      <Segmented
        value={section}
        onChange={setSection}
        options={[
          { value: 'feed', label: t.feed },
          { value: 'groups', label: t.groups, badge: unread.groups },
          { value: 'lost', label: t.lost },
          { value: 'messages', label: t.messages, badge: unread.messages },
        ]}
      />
      {section === 'feed' && <Feed />}
      {section === 'groups' && <Groups />}
      {section === 'lost' && <Lost embedded />}
      {section === 'messages' && <ChatList embedded />}
    </div>
  );
}

function Feed() {
  const { t } = useApp();
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(false);

  async function load(next?: string) {
    setLoading(true);
    setError(undefined);
    try {
      const page = await api.feed(next);
      setPosts((cur) => (next && cur ? [...cur, ...page.items] : page.items));
      setCursor(page.nextCursor);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => void load(), []);

  return (
    <>
      <Composer onPosted={(p) => setPosts((cur) => [p, ...(cur ?? [])])} />
      <ErrorBox error={error} onRetry={() => void load()} />
      {posts?.length === 0 && <Empty icon="users" text={t.noPosts} />}
      <ul className="list">
        {posts?.map((p) => (
          <li key={p.id}>
            <PostCard post={p} onRemoved={() => setPosts((cur) => cur?.filter((x) => x.id !== p.id) ?? null)} />
          </li>
        ))}
      </ul>
      {loading && <Loading />}
      {cursor && !loading && (
        <button className="secondary" onClick={() => void load(cursor)}>
          {t.loadMore}
        </button>
      )}
    </>
  );
}

function Composer({ onPosted }: { onPosted: (p: Post) => void }) {
  const { t, pets, me } = useApp();
  const [body, setBody] = useState('');
  const [petId, setPetId] = useState('');
  const action = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const p = await action.run(() => api.createPost(body.trim(), petId || undefined));
    if (p) {
      onPosted(p);
      setBody('');
      setPetId('');
    }
  }

  return (
    <form className="card composer" onSubmit={submit}>
      <Disclaimer doc="community" tone="neutral" icon="users">
        {t.communityPostNotice}
      </Disclaimer>
      <div className="composer-top">
        <Initials name={me ? `${me.firstName} ${me.lastName}` : '?'} />
        <textarea
          rows={body ? 3 : 1}
          maxLength={2000}
          dir="auto"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t.whatsNew}
        />
      </div>
      {body && (
        <div className="composer-bar">
          {pets.length > 0 && (
            <select value={petId} onChange={(e) => setPetId(e.target.value)} aria-label={t.tagPet}>
              <option value="">
                {t.tagPet}: {t.noTag}
              </option>
              {pets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <button className="primary small" disabled={action.busy || !body.trim()}>
            {t.post}
          </button>
        </div>
      )}
      {me && !me.emailVerified && body && <p className="muted small">{t.verifyFirst}</p>}
      <ErrorBox error={action.error} />
    </form>
  );
}

function PostCard({ post: p, onRemoved }: { post: Post; onRemoved: () => void }) {
  const app = useApp();
  const { t, locale, push } = app;
  const [menu, setMenu] = useState<'main' | 'report' | null>(null);

  async function onPick(v: string) {
    setMenu(null);
    try {
      if (v === 'delete') {
        if (!confirm(t.confirm)) return;
        await api.deletePost(p.id);
        onRemoved();
      } else if (v === 'report') {
        setMenu('report');
      } else {
        await api.reportPost(p.id, v as ReportReason);
        alert(t.reported);
      }
    } catch (e) {
      alert(errorText(e, t));
    }
  }

  return (
    <article className="card post">
      <header className="post-head">
        <Initials name={p.author.displayName} />
        <span className="row-text">
          <strong>{p.author.displayName}</strong>
          <span className="muted small">{relTime(p.createdAt, locale)}</span>
        </span>
        <button className="icon-btn" aria-label="…" onClick={() => setMenu('main')}>
          ⋯
        </button>
      </header>
      {p.pet && (
        <span className="pet-tag">
          <PetAvatar species={p.pet.species} size="xs" />
          <span dir="auto">{p.pet.name}</span>
        </span>
      )}
      <p className="post-body" dir={p.dir}>
        {p.body}
      </p>
      <footer className="post-actions">
        <button
          className="link small"
          onClick={() => push({ title: t.comments, render: () => <CommentsPage post={p} /> })}
        >
          <Icon name="chat" size={16} /> {p.commentCount} {t.comments}
        </button>
        {!p.mine && (
          <button className="link small" onClick={() => void openChat(app, { userId: p.author.id })}>
            <Icon name="send" size={16} /> {t.sendMessage}
          </button>
        )}
      </footer>
      {menu === 'main' && (
        <Sheet
          title={p.author.displayName}
          options={
            p.mine ? [{ value: 'delete', label: t.delete, tone: 'danger' }] : [{ value: 'report', label: t.report }]
          }
          onPick={(v) => void onPick(v)}
          onClose={() => setMenu(null)}
        />
      )}
      {menu === 'report' && (
        <Sheet
          title={t.reportWhy}
          options={REPORT_REASONS.map((r) => ({ value: r, label: r === 'OTHER' ? t.OTHER : t[r] }))}
          onPick={(v) => void onPick(v)}
          onClose={() => setMenu(null)}
        />
      )}
    </article>
  );
}

function CommentsPage({ post }: { post: Post }) {
  const { t, locale } = useApp();
  const comments = useLoad(() => api.comments(post.id), [post.id]);
  const [body, setBody] = useState('');
  const action = useAction();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const c = await action.run(() => api.comment(post.id, body.trim()));
    if (c) {
      comments.setData([...(comments.data ?? []), c]);
      setBody('');
    }
  }

  return (
    <div className="pad with-bottom-bar">
      <article className="card post">
        <header className="post-head">
          <Initials name={post.author.displayName} />
          <span className="row-text">
            <strong>{post.author.displayName}</strong>
            <span className="muted small">{relTime(post.createdAt, locale)}</span>
          </span>
        </header>
        <p className="post-body" dir={post.dir}>
          {post.body}
        </p>
      </article>
      {comments.loading && <Loading />}
      <ErrorBox error={comments.error} onRetry={comments.reload} />
      {comments.data?.length === 0 && <p className="muted center pad">{t.noComments}</p>}
      <ul className="comments">
        {comments.data?.map((c) => (
          <li key={c.id} className="comment">
            <Initials name={c.author.displayName} />
            <div className="comment-bubble">
              <strong className="small">{c.author.displayName}</strong>
              <p dir={c.dir}>{c.body}</p>
              <span className="muted tiny">{relTime(c.createdAt, locale)}</span>
            </div>
          </li>
        ))}
      </ul>
      <ErrorBox error={action.error} />
      <form className="bottom-bar" onSubmit={submit}>
        <input
          dir="auto"
          maxLength={1000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t.writeComment}
        />
        <button className="send-btn" disabled={action.busy || !body.trim()} aria-label={t.send}>
          <Icon name="send" className="flip-rtl" />
        </button>
      </form>
    </div>
  );
}

export function ChatList({ embedded = false }: { embedded?: boolean }) {
  const { t, locale, push, refreshUnread } = useApp();
  const list = useLoad(() => api.conversations());
  useEffect(() => {
    const id = setInterval(list.reload, 15_000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (list.data) refreshUnread();
  }, [list.data]);

  const open = (c: Conversation) => push({ title: c.other.displayName, render: () => <ChatScreen id={c.id} /> });

  return (
    <div className={embedded ? '' : 'pad'}>
      {list.loading && !list.data && <Loading />}
      <ErrorBox error={list.error} onRetry={list.reload} />
      {list.data?.items.length === 0 && <Empty icon="chat" text={t.noChats} />}
      <div className="card list-card">
        {list.data?.items.map((c) => (
          <button key={c.id} className="chat-row" onClick={() => open(c)}>
            <Initials name={c.other.displayName} />
            <span className="row-text">
              <span className="chat-row-top">
                <strong>{c.other.displayName}</strong>
                {c.lastMessage && <span className="muted tiny">{relTime(c.lastMessage.createdAt, locale)}</span>}
              </span>
              {c.lostReport && (
                <span className="tiny lost-ctx">
                  <Icon name="search" size={12} /> {t.aboutLost}: <span dir="auto">{c.lostReport.petName}</span>
                </span>
              )}
              <span className={c.unreadCount ? 'chat-preview unread' : 'chat-preview'} dir="auto">
                {c.lastMessage?.mine ? `${t.you}: ` : ''}
                {c.lastMessage?.body}
              </span>
            </span>
            {c.unreadCount > 0 && <span className="count-badge">{c.unreadCount}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ChatScreen({ id }: { id: string }) {
  const { t, locale, refreshUnread } = useApp();
  const conv = useLoad(() => api.conversation(id), [id]);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [error, setError] = useState<unknown>();
  const [body, setBody] = useState('');
  const action = useAction();
  const endRef = useRef<HTMLDivElement>(null);
  const lastId = useRef<string | undefined>(undefined);

  // Appends new messages, skipping any we already have (a poll can race a send).
  const merge = (items: ChatMessage[]) => {
    if (items.length) lastId.current = items.at(-1)!.id;
    setMessages((cur) => {
      const seen = new Set((cur ?? []).map((m) => m.id));
      return [...(cur ?? []), ...items.filter((m) => !seen.has(m.id))];
    });
  };

  // Initial load, then poll for messages newer than the last one we have.
  useEffect(() => {
    let live = true;
    async function poll() {
      try {
        const page = await api.messages(id, lastId.current);
        if (!live) return;
        merge(page.items);
        setError(undefined); // a poll that failed earlier (offline for a moment) is over
        if (page.items.some((m) => !m.mine)) await api.markRead(id).then(refreshUnread, () => {});
      } catch (e) {
        if (live) setError(e);
      }
    }
    void poll();
    const timer = setInterval(() => void poll(), CHAT_POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' }); // returns a Promise on newer WebViews
  }, [messages?.length]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const m = await action.run(() => api.send(id, body.trim()));
    if (m) {
      merge([m]);
      setBody('');
    }
  }

  async function toggleBlock() {
    const c = conv.data;
    if (!c) return;
    if (!c.blockedByMe && !confirm(t.blockConfirm)) return;
    const updated = await action.run(() => api.setBlocked(id, !c.blockedByMe));
    if (updated) conv.setData(updated);
  }

  const c = conv.data;
  return (
    <div className="chat with-bottom-bar">
      {c && (
        <div className="chat-info">
          {c.lostReport ? (
            <span className="small">
              <Icon name="search" size={14} /> {t.aboutLost}: <strong dir="auto">{c.lostReport.petName}</strong>
            </span>
          ) : (
            <span />
          )}
          <button className="link small danger-text" onClick={() => void toggleBlock()}>
            <Icon name="ban" size={14} /> {c.blockedByMe ? t.unblock : t.block}
          </button>
        </div>
      )}
      {!messages && <Loading />}
      <ErrorBox error={error} />
      <div className="bubbles">
        {messages?.map((m) => (
          <div key={m.id} className={m.mine ? 'bubble mine' : 'bubble'}>
            <p dir={m.dir}>{m.deleted ? '—' : m.body}</p>
            <span className="tiny">{formatDateTime(m.createdAt, locale)}</span>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <ErrorBox error={action.error} />
      {c && !c.canSend ? (
        <p className="bottom-bar muted small center">{c.other.active ? t.cannotSend : t.userGone}</p>
      ) : (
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
      )}
    </div>
  );
}

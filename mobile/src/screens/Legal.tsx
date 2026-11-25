import { useEffect, useState, type ReactNode } from 'react';
import { api, settings } from '../api';
import { useApp, useI18n } from '../ctx';
import { Icon } from '../icons';
import { legalFor, type LegalDoc, type LegalTexts } from '../legal';
import { ErrorBox, Notice, Row } from '../ui';

export type LegalDocKey = Exclude<keyof LegalTexts, 'draftNotice' | 'dataSummary'>;

/** Title of each document in the UI language (the document itself is he/en/ar). */
export function useLegalTitles(): Record<LegalDocKey, string> {
  const { t } = useI18n();
  return {
    terms: t.termsOfUse,
    privacy: t.privacyPolicy,
    medical: t.healthFileGuidelines,
    community: t.communityGuidelines,
    ai: t.aiNotice,
    clinic: t.clinicTerms,
  };
}

/** One legal document, with the draft notice on top. */
export function LegalView({ doc }: { doc: LegalDocKey }) {
  const { t, locale } = useI18n();
  const texts = legalFor(locale);
  const d: LegalDoc = texts[doc];
  const dir = locale === 'he' || locale === 'ar' ? 'rtl' : 'ltr';
  return (
    <article className="pad legal" dir={dir} lang={locale === 'he' || locale === 'ar' ? locale : 'en'}>
      <Notice tone="warn" icon="alert">
        <strong>{t.draftBadge}</strong> · {texts.draftNotice}
      </Notice>
      <h2>{d.title}</h2>
      <p className="updated">{d.updated}</p>
      <p>{d.intro}</p>
      {d.sections.map((s, i) => (
        <section key={i}>
          <h3>{s.heading}</h3>
          {s.body.map((b, j) =>
            Array.isArray(b) ? (
              <ul key={j}>
                {b.map((li, k) => (
                  <li key={k}>{li}</li>
                ))}
              </ul>
            ) : (
              <p key={j}>{b}</p>
            ),
          )}
        </section>
      ))}
    </article>
  );
}

/** Full-screen document viewer that works before login (no page stack yet). */
export function LegalSheet({ doc, onClose }: { doc: LegalDocKey; onClose: () => void }) {
  const titles = useLegalTitles();
  const { t } = useI18n();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="legal-sheet" role="dialog" aria-modal="true" aria-label={titles[doc]}>
      <header className="appbar">
        <button className="icon-btn" onClick={onClose} aria-label={t.close}>
          <Icon name="x" />
        </button>
        <h1>{titles[doc]}</h1>
      </header>
      <main className="content">
        <LegalView doc={doc} />
      </main>
    </div>
  );
}

/** The sign-up summary: what we collect, why, who sees it. */
export function DataSummary() {
  const { locale } = useI18n();
  const { dataSummary } = legalFor(locale);
  return (
    <div className="card data-summary">
      <h3>{dataSummary.title}</h3>
      <dl>
        {dataSummary.items.map((it) => (
          <div key={it.heading}>
            <dt>{it.heading}</dt>
            <dd>{it.text}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Rows for the More screen: every document, opened as a page. */
export function LegalRows({ only }: { only?: LegalDocKey[] }) {
  const { push } = useApp();
  const titles = useLegalTitles();
  const keys = only ?? (Object.keys(titles) as LegalDocKey[]);
  const icon: Record<LegalDocKey, 'file' | 'lock' | 'alert' | 'users' | 'sparkle' | 'hospital'> = {
    terms: 'file',
    privacy: 'lock',
    medical: 'alert',
    community: 'users',
    ai: 'sparkle',
    clinic: 'hospital',
  };
  return (
    <>
      {keys.map((k) => (
        <Row
          key={k}
          icon={icon[k]}
          title={titles[k]}
          onClick={() => push({ title: titles[k], render: () => <LegalView doc={k} /> })}
        />
      ))}
    </>
  );
}

/** A short in-context disclaimer with a link to the full document. */
export function Disclaimer({
  doc,
  tone = 'info',
  icon = 'alert',
  children,
}: {
  doc: LegalDocKey;
  tone?: 'info' | 'warn' | 'danger' | 'neutral' | 'ai';
  icon?: 'alert' | 'lock' | 'sparkle' | 'users' | 'eye';
  children: ReactNode;
}) {
  const { t, push } = useApp();
  const titles = useLegalTitles();
  return (
    <Notice
      tone={tone}
      icon={icon}
      action={
        <button className="link" onClick={() => push({ title: titles[doc], render: () => <LegalView doc={doc} /> })}>
          {t.readMore}
        </button>
      }
    >
      {children}
    </Notice>
  );
}

/** Version, server, data sources and the documents. */
export function About() {
  const { t, config } = useApp();
  const [server, setServer] = useState('');
  useEffect(() => {
    void settings.server().then(setServer);
  }, []);
  return (
    <div className="pad">
      <div className="card">
        <p>{t.aboutIntro}</p>
      </div>
      <div className="card">
        <dl className="about-list">
          <dt>{t.version}</dt>
          <dd>{__APP_VERSION__}</dd>
          <dt>{t.server}</dt>
          <dd dir="ltr">{server}</dd>
          {config.pilot && (
            <>
              <dt>{t.pilotBadge}</dt>
              <dd>
                <span className="pill brand-soft">{t.pilotBadge}</span>
              </dd>
            </>
          )}
        </dl>
        {(config?.demo ?? true) && (
          <Notice tone="warn" icon="alert">
            {t.testServerNotice}
          </Notice>
        )}
      </div>
      <h3>{t.attributions}</h3>
      <div className="card">
        <ul className="legal" style={{ paddingInlineStart: 18 }}>
          <li>{t.attributionCities}</li>
          <li>{t.attributionFx}</li>
          <li>{t.attributionFonts}</li>
        </ul>
      </div>
      <h3>{t.legalAndPrivacy}</h3>
      <div className="card list-card menu">
        <LegalRows />
      </div>
    </div>
  );
}

/** Blocks the app until the user accepts a newer terms or privacy version. */
export function PolicyGate({
  need,
  onAccepted,
}: {
  need: ('TERMS_OF_SERVICE' | 'PRIVACY_POLICY')[];
  onAccepted: () => void;
}) {
  const { t } = useI18n();
  const { logout } = useApp();
  const [open, setOpen] = useState<LegalDocKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  async function accept() {
    setBusy(true);
    setError(undefined);
    try {
      for (const type of need) await api.setConsent(type, true);
      onAccepted();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="policy-gate">
      <span className="brand-ico">
        <Icon name="lock" size={28} />
      </span>
      <h2 className="center">{t.policyUpdatedTitle}</h2>
      <p className="muted center">{t.policyUpdatedText}</p>
      <div className="card list-card menu">
        <Row icon="file" title={t.termsOfUse} onClick={() => setOpen('terms')} />
        <Row icon="lock" title={t.privacyPolicy} onClick={() => setOpen('privacy')} />
      </div>
      <ErrorBox error={error} />
      <button className="primary" disabled={busy} onClick={() => void accept()}>
        {t.acceptAndContinue}
      </button>
      {/* Not accepting, or the wrong account: the way out is to log out. */}
      <button className="link" disabled={busy} onClick={logout}>
        {t.logout}
      </button>
      {open && <LegalSheet doc={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, settings } from '../api';
import { useApp, useI18n } from '../ctx';
import { Logo } from '../Logo';
import { LOCALES } from '../i18n';
import { LANGUAGES } from '../languages';
import { ErrorBox, Field, Notice } from '../ui';
import { DataSummary, LegalSheet, type LegalDocKey } from './Legal';

/** Puts React nodes into a "{terms} and {privacy}" template. */
function interpolate(template: string, parts: Record<string, ReactNode>): ReactNode[] {
  return template.split(/(\{\w+\})/).map((piece, i) => {
    const m = /^\{(\w+)\}$/.exec(piece);
    return m && m[1]! in parts ? <span key={i}>{parts[m[1]!]}</span> : <span key={i}>{piece}</span>;
  });
}

export function AuthScreen({ onLoggedIn }: { onLoggedIn: () => void }) {
  const { t, locale, setLocale } = useI18n();
  const { variant } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [form, setForm] = useState({ email: '', password: '', firstName: '', lastName: '', phone: '' });
  const [accept, setAccept] = useState(false);
  const [server, setServer] = useState('');
  const [editServer, setEditServer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [doc, setDoc] = useState<LegalDocKey | null>(null);
  const [showData, setShowData] = useState(false);

  useEffect(() => {
    void settings.server().then(setServer);
  }, []);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      if (mode === 'login') {
        await api.login(form.email.trim(), form.password);
      } else {
        await api.register({
          email: form.email.trim(),
          password: form.password,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
        });
        alert(t.registeredNote);
      }
      onLoggedIn();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const docLink = (key: LegalDocKey, label: string) => (
    <button type="button" className="link" onClick={() => setDoc(key)}>
      {label}
    </button>
  );

  return (
    <div className="auth">
      <div className="auth-hero">
        <div className="auth-hero-inner">
          <div className="lang-row">
            {LOCALES.map((l) => (
              <button
                key={l.code}
                type="button"
                className={l.code === locale ? 'chip active' : 'chip'}
                onClick={() => setLocale(l.code)}
              >
                {l.label}
              </button>
            ))}
            <select
              className={LOCALES.some((l) => l.code === locale) ? 'chip lang-select' : 'chip active lang-select'}
              value={LOCALES.some((l) => l.code === locale) ? '' : locale}
              onChange={(e) => e.target.value && setLocale(e.target.value)}
              aria-label={t.moreLanguages}
            >
              <option value="" hidden>
                {t.moreLanguages}
              </option>
              {LANGUAGES.map(([code, native]) => (
                <option key={code} value={code}>
                  {native}
                </option>
              ))}
            </select>
          </div>
          <div className="auth-brand">
            <Logo size={48} onDark />
            <p className="auth-tagline">{variant === 'clinic' ? `${t.tabClinic} · ${t.clinicTagline}` : t.tagline}</p>
          </div>
        </div>
      </div>

      <div className="auth-body">
        <form className="card" onSubmit={submit}>
          <h2>{mode === 'login' ? t.welcomeBack : t.createYourAccount}</h2>
          <Notice tone="warn" icon="alert">
            {t.testServerNotice}
          </Notice>
          {mode === 'register' && (
            <div className="row2">
              <Field label={t.firstName}>
                <input required value={form.firstName} onChange={set('firstName')} autoComplete="given-name" />
              </Field>
              <Field label={t.lastName}>
                <input required value={form.lastName} onChange={set('lastName')} autoComplete="family-name" />
              </Field>
            </div>
          )}
          <Field label={t.email}>
            <input
              required
              type="email"
              dir="ltr"
              value={form.email}
              onChange={set('email')}
              autoComplete="email"
              inputMode="email"
            />
          </Field>
          <Field label={t.password} {...(mode === 'register' ? { hint: t.passwordHint } : {})}>
            <input
              required
              type="password"
              dir="ltr"
              minLength={mode === 'register' ? 10 : 1}
              value={form.password}
              onChange={set('password')}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </Field>
          {mode === 'register' && (
            <>
              <Field label={t.phone} hint={t.phoneIntlHint}>
                <input type="tel" dir="ltr" value={form.phone} onChange={set('phone')} placeholder="050-123-4567" />
              </Field>
              <button type="button" className="link small" onClick={() => setShowData((v) => !v)}>
                {t.showDataSummary}
              </button>
              {showData && <DataSummary />}
              <label className="check">
                <input type="checkbox" required checked={accept} onChange={(e) => setAccept(e.target.checked)} />
                <span>
                  {interpolate(t.acceptTermsLabel, {
                    terms: docLink('terms', t.termsOfUse),
                    privacy: docLink('privacy', t.privacyPolicy),
                  })}
                </span>
              </label>
            </>
          )}
          <ErrorBox error={error} />
          <button className="primary" type="submit" disabled={busy}>
            {busy ? t.loading : mode === 'login' ? t.login : t.register}
          </button>
          {busy && <p className="muted small center">{t.wakingUp}</p>}
          <button
            type="button"
            className="link"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setError(undefined);
            }}
          >
            {mode === 'login' ? t.noAccount : t.haveAccount}
          </button>
        </form>

        {mode === 'login' && (
          <p className="muted tiny center">
            {docLink('terms', t.termsOfUse)} · {docLink('privacy', t.privacyPolicy)}
          </p>
        )}

        <div className="server">
          {editServer ? (
            <form
              className="card"
              onSubmit={(e) => {
                e.preventDefault();
                void settings.setServer(server).then(() => setEditServer(false));
              }}
            >
              <Field label={t.server} hint={t.serverHint}>
                <input type="url" dir="ltr" required value={server} onChange={(e) => setServer(e.target.value)} />
              </Field>
              <button className="primary" type="submit">
                {t.save}
              </button>
            </form>
          ) : (
            <button className="link small" onClick={() => setEditServer(true)}>
              {t.server}: <span dir="ltr">{server.replace(/^https?:\/\//, '')}</span>
            </button>
          )}
        </div>
      </div>
      {doc && <LegalSheet doc={doc} onClose={() => setDoc(null)} />}
    </div>
  );
}

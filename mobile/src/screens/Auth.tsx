import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, settings, type DemoAccount, type DemoRole } from '../api';
import { useApp, useI18n } from '../ctx';
import { Logo } from '../Logo';
import { LOCALES, pick } from '../i18n';
import { fmt } from '../i18nExtra';
import { type IconName, Icon } from '../icons';
import { LANGUAGES } from '../languages';
import { ErrorBox, Field, Notice, useDismiss } from '../ui';
import { DataSummary, LegalSheet, type LegalDocKey } from './Legal';

/** Puts React nodes into a "{terms} and {privacy}" template. */
function interpolate(template: string, parts: Record<string, ReactNode>): ReactNode[] {
  return template.split(/(\{\w+\})/).map((piece, i) => {
    const m = /^\{(\w+)\}$/.exec(piece);
    return m && m[1]! in parts ? <span key={i}>{parts[m[1]!]}</span> : <span key={i}>{piece}</span>;
  });
}

const DEMO_ROLE_ICON: Record<DemoRole, IconName> = {
  OWNER: 'paw',
  OWNER_INVOICES: 'receipt',
  VET: 'syringe',
  CLINIC_ADMIN: 'hospital',
  ADMIN: 'shield',
};

/**
 * Presentations only: the server lists seeded demo accounts (DEMO_LOGIN_ENABLED)
 * and one tap logs in as one of them, no password typed on stage.
 */
function DemoLoginCard({
  accounts,
  variant,
  onLoggedIn,
}: {
  accounts: DemoAccount[];
  variant: string;
  onLoggedIn: () => void;
}) {
  const { t, locale } = useI18n();
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [error, setError] = useState<unknown>();
  const roleLabel: Record<DemoRole, string> = {
    OWNER: t.demoRoleOwner,
    OWNER_INVOICES: t.demoRoleOwnerInvoices,
    VET: t.demoRoleVet,
    CLINIC_ADMIN: t.demoRoleClinicAdmin,
    ADMIN: t.demoRoleAdmin,
  };
  // The clinic app shows its own people first; the owner app the owners.
  const staffFirst = variant === 'clinic';
  const ordered = [...accounts].sort((a, b) => {
    const staff = (r: DemoRole) => (r === 'OWNER' || r === 'OWNER_INVOICES' ? 0 : 1);
    return staffFirst ? staff(b.role) - staff(a.role) : staff(a.role) - staff(b.role);
  });
  const busy = ordered.find((a) => a.email === busyEmail);

  async function enter(account: DemoAccount) {
    setBusyEmail(account.email);
    setError(undefined);
    try {
      await api.demoLogin(account.email);
      onLoggedIn();
    } catch (err) {
      setError(err);
      setBusyEmail(null);
    }
  }

  return (
    <section className="card demo-card" aria-label={t.demoTryAs}>
      <h3>
        <Icon name="sparkle" size={18} /> {t.demoTryAs}
      </h3>
      <p className="muted small">{t.demoTryAsHint}</p>
      <div className="chips demo-chips">
        {ordered.map((a) => (
          <button
            key={a.email}
            type="button"
            className={`chip demo-chip${a.email === busyEmail ? ' active' : ''}`}
            disabled={busyEmail !== null}
            onClick={() => void enter(a)}
            title={a.email}
          >
            <Icon name={DEMO_ROLE_ICON[a.role]} size={16} />
            <span className="demo-chip-text">
              <strong dir="auto">{pick(a.name, locale)}</strong>
              <span className="tiny">{roleLabel[a.role]}</span>
            </span>
          </button>
        ))}
      </div>
      {busy && <p className="muted small center">{fmt(t.demoLoggingIn, { name: pick(busy.name, locale) })}</p>}
      <ErrorBox error={error} />
    </section>
  );
}

/** A link from an e-mail: …/verify-email?token= or …/reset-password?token= (the web app). */
export interface EmailLink {
  kind: 'verify' | 'reset';
  token: string;
}
export function parseEmailLink(): EmailLink | null {
  const u = new URL(window.location.href);
  const token = u.searchParams.get('token');
  const kind = /\/reset-password\/?$/.test(u.pathname)
    ? 'reset'
    : /\/verify-email\/?$/.test(u.pathname)
      ? 'verify'
      : null;
  return token && kind ? { kind, token } : null;
}
/** The link's job is done (or failed): the address goes back to the app's own. */
export function clearEmailLink() {
  const u = new URL(window.location.href);
  u.pathname = u.pathname.replace(/\/(reset-password|verify-email)\/?$/, '') || '/';
  u.searchParams.delete('token');
  window.history.replaceState(null, '', u.toString());
}

export function AuthScreen({
  onLoggedIn,
  link: initialLink = null,
  notice: initialNotice = null,
}: {
  onLoggedIn: () => void;
  /** An e-mail link the app opened with, handed over by App (which handles it itself while logged in). */
  link?: EmailLink | null;
  /** Why the user is back here, e.g. the session expired. */
  notice?: string | null;
}) {
  const { t, locale, setLocale } = useI18n();
  const { variant, config } = useApp();
  const demoAccounts = config?.demoLogin ? (config.demoAccounts ?? []) : [];
  const [link] = useState(initialLink);
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset'>(
    link?.kind === 'reset' ? 'reset' : 'login',
  );
  const [notice, setNotice] = useState<string | null>(initialNotice);
  const [form, setForm] = useState({ email: '', password: '', firstName: '', lastName: '', phone: '' });
  const [accept, setAccept] = useState(false);
  const [server, setServer] = useState('');
  const [editServer, setEditServer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [doc, setDoc] = useState<LegalDocKey | null>(null);
  const [showData, setShowData] = useState(false);
  const backToLogin = () => {
    if (mode === 'reset') clearEmailLink();
    setMode('login');
    setError(undefined);
  };
  // The Android back button returns to the login form from 'create account', 'forgot' and 'reset'.
  useDismiss(backToLogin, { active: mode !== 'login', escape: false });

  useEffect(() => {
    void settings.server().then(setServer);
  }, []);
  useEffect(() => {
    if (link?.kind !== 'verify') return;
    api
      .verifyEmail(link.token)
      .then(() => setNotice(t.emailVerifiedNotice), setError)
      .finally(clearEmailLink);
  }, [link]);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    setNotice(null);
    try {
      if (mode === 'forgot') {
        await api.forgotPassword(form.email.trim());
        setNotice(t.resetLinkSent);
        setMode('login');
        return;
      }
      if (mode === 'reset' && link) {
        await api.resetPassword(link.token, form.password);
        clearEmailLink();
        setNotice(t.passwordResetDone);
        setForm((f) => ({ ...f, password: '' }));
        setMode('login');
        return;
      }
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
        // A live server mails the verification link; the test server only logs it.
        alert((config?.demo ?? true) ? t.registeredNote : t.registeredNoteLive);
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
        {demoAccounts.length > 0 && <DemoLoginCard accounts={demoAccounts} variant={variant} onLoggedIn={onLoggedIn} />}
        <form className="card" onSubmit={submit}>
          <h2>
            {mode === 'login'
              ? t.welcomeBack
              : mode === 'register'
                ? t.createYourAccount
                : mode === 'forgot'
                  ? t.forgotPassword
                  : t.chooseNewPassword}
          </h2>
          {(config?.demo ?? true) && (
            <Notice tone="warn" icon="alert">
              {t.testServerNotice}
            </Notice>
          )}
          {notice && (
            <Notice tone="info" icon="check">
              {notice}
            </Notice>
          )}
          {mode === 'forgot' && <p className="muted small">{t.forgotPasswordHint}</p>}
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
          {mode !== 'reset' && (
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
          )}
          {mode !== 'forgot' && (
            <Field
              label={mode === 'reset' ? t.newPassword : t.password}
              {...(mode !== 'login' ? { hint: t.passwordHint } : {})}
            >
              <input
                required
                type="password"
                dir="ltr"
                minLength={mode === 'login' ? 1 : 10}
                value={form.password}
                onChange={set('password')}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
            </Field>
          )}
          {mode === 'login' && (
            <button
              type="button"
              className="link small"
              onClick={() => {
                setMode('forgot');
                setError(undefined);
              }}
            >
              {t.forgotPassword}
            </button>
          )}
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
            {busy
              ? t.loading
              : mode === 'login'
                ? t.login
                : mode === 'register'
                  ? t.register
                  : mode === 'forgot'
                    ? t.sendResetLink
                    : t.save}
          </button>
          {busy && <p className="muted small center">{t.wakingUp}</p>}
          <button
            type="button"
            className="link"
            onClick={() => {
              if (mode !== 'login') return backToLogin();
              setMode('register');
              setError(undefined);
            }}
          >
            {mode === 'login' ? t.noAccount : mode === 'register' ? t.haveAccount : t.backToLogin}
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

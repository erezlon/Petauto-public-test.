import { useEffect, useState, type FormEvent } from 'react';
import { api, settings } from '../api';
import { useApp, useI18n } from '../ctx';
import { Logo } from '../Logo';
import { LOCALES } from '../i18n';
import { LANGUAGES } from '../languages';
import { ErrorBox, Field } from '../ui';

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

  return (
    <div className="auth">
      <div className="lang-row">
        {LOCALES.map((l) => (
          <button key={l.code} className={l.code === locale ? 'chip active' : 'chip'} onClick={() => setLocale(l.code)}>
            {l.label}
          </button>
        ))}
        <select
          className={LOCALES.some((l) => l.code === locale) ? 'chip lang-select' : 'chip active lang-select'}
          value={locale}
          onChange={(e) => setLocale(e.target.value)}
          aria-label={t.moreLanguages}
        >
          {LANGUAGES.map(([code, native]) => (
            <option key={code} value={code}>
              {native}
            </option>
          ))}
        </select>
      </div>
      <div className="auth-brand">
        <Logo size={44} />
        <p className="auth-tagline">{variant === 'clinic' ? `${t.tabClinic} · ${t.clinicTagline}` : t.tagline}</p>
      </div>
      <p className="muted center small">{t.demoNote}</p>

      <form className="card" onSubmit={submit}>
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
            <label className="check">
              <input type="checkbox" required checked={accept} onChange={(e) => setAccept(e.target.checked)} />
              <span>{t.acceptTerms}</span>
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
            {t.server}: <span dir="ltr">{server}</span>
          </button>
        )}
      </div>
    </div>
  );
}

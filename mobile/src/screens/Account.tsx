import { useEffect, useState } from 'react';
import { api, settings } from '../api';
import { useI18n } from '../App';
import { LOCALES } from '../i18n';
import { ErrorBox, Loading, useLoad } from '../ui';

export function Account({ onLoggedOut }: { onLoggedOut: () => void }) {
  const { t, locale, setLocale } = useI18n();
  const me = useLoad(() => api.me());
  const [server, setServer] = useState('');
  useEffect(() => {
    void settings.server().then(setServer);
  }, []);

  return (
    <section>
      <h2>{t.tabAccount}</h2>
      {me.loading && <Loading />}
      <ErrorBox error={me.error} onRetry={me.reload} />
      {me.data && (
        <div className="card">
          <strong dir="auto">
            {me.data.firstName} {me.data.lastName}
          </strong>
          <p className="muted" dir="ltr">
            {me.data.email}
          </p>
          {!me.data.emailVerified && <span className="badge warn">{t.emailNotVerified}</span>}
        </div>
      )}

      <h3>{t.language}</h3>
      <div className="chips">
        {LOCALES.map((l) => (
          <button key={l.code} className={l.code === locale ? 'chip active' : 'chip'} onClick={() => setLocale(l.code)}>
            {l.label}
          </button>
        ))}
      </div>

      <p className="muted small">
        {t.server}: <span dir="ltr">{server}</span>
      </p>
      <p className="muted small">{t.demoNote}</p>

      <button
        className="danger"
        onClick={() => {
          void api.logout().then(onLoggedOut);
        }}
      >
        {t.logout}
      </button>
    </section>
  );
}

import { createContext, useContext, useEffect, useState } from 'react';
import { api, loadSession, setRequestLocale, settings } from './api';
import { dirOf, STRINGS, type Locale, type Strings } from './i18n';
import { Account } from './screens/Account';
import { AuthScreen } from './screens/Auth';
import { Clinics } from './screens/Clinics';
import { Pets } from './screens/Pets';

interface Ctx {
  locale: Locale;
  t: Strings;
  setLocale: (l: Locale) => void;
}
const I18n = createContext<Ctx>({ locale: 'he', t: STRINGS.he, setLocale: () => {} });
export const useI18n = () => useContext(I18n);

type Tab = 'pets' | 'clinics' | 'account';

export function App() {
  const [ready, setReady] = useState(false);
  const [locale, setLocaleState] = useState<Locale>('he');
  const [loggedIn, setLoggedIn] = useState(false);
  const [tab, setTab] = useState<Tab>('pets');

  useEffect(() => {
    void (async () => {
      const l = await settings.locale();
      applyLocale(l);
      setLoggedIn(await loadSession(() => setLoggedIn(false)));
      setReady(true);
    })();
  }, []);

  function applyLocale(l: Locale) {
    setLocaleState(l);
    setRequestLocale(l);
    document.documentElement.lang = l;
    document.documentElement.dir = dirOf(l);
  }

  function setLocale(l: Locale) {
    applyLocale(l);
    void settings.setLocale(l);
    if (loggedIn) void api.updateLocale(l).catch(() => {}); // e-mails follow the app language
  }

  const t = STRINGS[locale];
  if (!ready) return null;

  return (
    <I18n.Provider value={{ locale, t, setLocale }}>
      {!loggedIn ? (
        <AuthScreen onLoggedIn={() => setLoggedIn(true)} />
      ) : (
        <div className="shell">
          <header className="topbar">
            <span className="brand">🐾 {t.appName}</span>
          </header>
          <main className="content">
            {tab === 'pets' && <Pets />}
            {tab === 'clinics' && <Clinics />}
            {tab === 'account' && <Account onLoggedOut={() => setLoggedIn(false)} />}
          </main>
          <nav className="tabbar">
            {(
              [
                ['pets', '🐶', t.tabPets],
                ['clinics', '🏥', t.tabClinics],
                ['account', '👤', t.tabAccount],
              ] as const
            ).map(([id, icon, label]) => (
              <button key={id} className={tab === id ? 'tab active' : 'tab'} onClick={() => setTab(id)}>
                <span className="tab-icon">{icon}</span>
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </div>
      )}
    </I18n.Provider>
  );
}

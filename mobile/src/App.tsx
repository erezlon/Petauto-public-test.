import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  loadSession,
  onServerWaking,
  setRequestLocale,
  settings,
  warmUp,
  type AppConfig,
  type LogoutReason,
  type Me,
  type MyClinic,
  type Pet,
} from './api';
import { AppCtx, type AppState, type Page, type Tab, type Variant } from './ctx';
import { dirOf, loadStrings, pick, stringsFor, toServerLocale, type Locale } from './i18n';
import { onRemindersChanged, syncReminders } from './reminders';
import { Icon, type IconName } from './icons';
import { closeTopSheet, ErrorBoundary, errorText, Notice, setDisplayCurrency } from './ui';
import { AuthScreen, clearEmailLink, parseEmailLink } from './screens/Auth';
import { Community } from './screens/Community';
import { Home } from './screens/Home';
import { Medical } from './screens/Medical';
import { More, Notifications } from './screens/More';
import { Store } from './screens/Store';
import { ClinicHome } from './screens/Clinic';
import { AdminTab, ClinicMore, StaffWelcome, TeamTab } from './screens/ClinicApp';
import { ClinicDashboard } from './screens/Dashboard';
import { BillingTab } from './screens/Billing';
import { PolicyGate } from './screens/Legal';
import { Logo } from './Logo';
import { CommandPalette, openPalette } from './screens/Palette';

const TABS: { id: Tab; icon: IconName }[] = [
  { id: 'home', icon: 'home' },
  { id: 'medical', icon: 'file' },
  { id: 'store', icon: 'bag' },
  { id: 'clinic', icon: 'hospital' },
  { id: 'community', icon: 'users' },
  { id: 'more', icon: 'menu' },
];
const CLINIC_TABS: { id: Tab; icon: IconName }[] = [
  { id: 'welcome', icon: 'hospital' },
  { id: 'dashboard', icon: 'grid' },
  { id: 'clinic', icon: 'paw' },
  { id: 'billing', icon: 'receipt' },
  { id: 'team', icon: 'users' },
  { id: 'admin', icon: 'shield' },
  { id: 'more', icon: 'menu' },
];

/** The clinic app is a separate Android package; in a browser, `?variant=clinic` shows it. */
async function detectVariant(): Promise<Variant> {
  const q = new URLSearchParams(window.location.search).get('variant');
  if (q === 'clinic' || q === 'owner') return q;
  if (/^\/clinic(\/|$)/.test(window.location.pathname)) return 'clinic'; // web app served by the API
  try {
    return (await CapApp.getInfo()).id.endsWith('.clinic') ? 'clinic' : 'owner';
  } catch {
    return 'owner'; // web: no native app info
  }
}
const ALL_ON: AppConfig = { pilot: false, features: { store: true, plans: true, ai: true } };
const UNREAD_POLL_MS = 30_000;
// On the web and in the desktop app the pages follow the browser history (see App); the native
// app has the hardware back button instead.
const WEB_HISTORY = !Capacitor.isNativePlatform();
/** A history call that must never break the app (a document that may not touch history). */
const hist = (fn: () => void) => {
  try {
    fn();
  } catch {
    /* ignored */
  }
};

export function App() {
  const [ready, setReady] = useState(false);
  const [locale, setLocaleState] = useState<Locale>('he');
  const [loggedIn, setLoggedIn] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [pets, setPets] = useState<Pet[]>([]);
  const [petId, setPetId] = useState<string | null>(null);
  const [unread, setUnread] = useState({ messages: 0, groups: 0, notifications: 0 });
  const [tab, setTabState] = useState<Tab>('home');
  const [stack, setStack] = useState<Page[]>([]);
  const [config, setConfig] = useState<AppConfig>(ALL_ON);
  const [clinics, setClinics] = useState<MyClinic[]>([]);
  const [waking, setWaking] = useState(false);
  const [variant, setVariant] = useState<Variant>('owner');
  const [resumed, setResumed] = useState(0);
  // Documents the user still has to accept (a newer terms or privacy version).
  const [policyNeed, setPolicyNeed] = useState<('TERMS_OF_SERVICE' | 'PRIVACY_POLICY')[]>([]);
  // Why the login screen is back without the user logging out (the session expired).
  const [authNotice, setAuthNotice] = useState<LogoutReason | null>(null);
  // A verify-email or reset-password link the web app opened with, until someone has used it.
  const [link, setLink] = useState(parseEmailLink);
  const linkHandled = useRef(false);
  const [linkResult, setLinkResult] = useState<{ ok: true } | { ok: false; error: unknown } | null>(null);
  const scrollRef = useRef<HTMLElement>(null);

  // Everything a session holds, cleared on logout and when the server rejects the session.
  const endSession = useCallback(() => {
    setLoggedIn(false);
    setMe(null);
    setPets([]);
    setClinics([]);
    setStack([]);
    setTabState('home');
  }, []);
  const logout = useCallback(() => void api.logout().then(endSession), [endSession]);

  // Loads the language's strings first (one small file for machine-translated ones).
  async function applyLocale(l: Locale) {
    await loadStrings(l);
    setLocaleState(l);
    setRequestLocale(l);
    document.documentElement.lang = l;
    document.documentElement.dir = dirOf(l);
  }

  useEffect(() => {
    void (async () => {
      setVariant(await detectVariant());
      await applyLocale(await settings.locale());
      setLoggedIn(
        await loadSession((reason) => {
          endSession();
          setAuthNotice(reason);
        }),
      );
      setPetId(await settings.selectedPet());
      setReady(true);
      void warmUp();
      // Older servers have no app-config: keep everything on.
      void api.appConfig().then(setConfig, () => {});
    })();
  }, []);

  const reloadPets = useCallback(async () => {
    const list = await api.pets();
    setPets(list);
    setPetId((cur) => (cur && list.some((p) => p.id === cur) ? cur : (list[0]?.id ?? null)));
  }, []);

  const refreshUnread = useCallback(() => {
    void Promise.allSettled([api.conversations(), api.notifications(), api.myGroups()]).then(([c, n, g]) =>
      setUnread({
        messages: c.status === 'fulfilled' ? c.value.unreadTotal : 0,
        groups: g.status === 'fulfilled' ? g.value.unreadTotal : 0,
        notifications: n.status === 'fulfilled' ? n.value.unreadCount : 0,
      }),
    );
  }, []);

  // After login: profile, pets and unread counts; counts refresh periodically.
  useEffect(() => {
    if (!loggedIn) return;
    void api.me().then(setMe, () => {});
    // Older servers don't report policy versions: nothing to re-accept there.
    void api.consents().then(
      (list) => {
        const p = config.policies;
        if (!p) return;
        const current = (type: string) => list.find((c) => c.type === type && c.granted)?.version;
        const need: ('TERMS_OF_SERVICE' | 'PRIVACY_POLICY')[] = [];
        if (current('TERMS_OF_SERVICE') !== p.terms) need.push('TERMS_OF_SERVICE');
        if (current('PRIVACY_POLICY') !== p.privacy) need.push('PRIVACY_POLICY');
        setPolicyNeed(need);
      },
      () => {},
    );
    void reloadPets().catch(() => {});
    void api.myClinics().then(setClinics, () => setClinics([]));
    refreshUnread();
    const id = setInterval(refreshUnread, UNREAD_POLL_MS);
    return () => clearInterval(id);
  }, [loggedIn, reloadPets, refreshUnread, config.policies]);

  // Prices get an estimate in the user's currency when it isn't shekels.
  const [, setFxVersion] = useState(0);
  useEffect(() => {
    const cur = me?.currency;
    if (!cur || cur === 'ILS') {
      setDisplayCurrency(null);
      setFxVersion((n) => n + 1);
      return;
    }
    let live = true;
    void api.fxRate(cur).then(
      (r) => {
        if (!live) return;
        setDisplayCurrency(r.rate ? { currency: cur, rate: r.rate } : null);
        setFxVersion((n) => n + 1);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [me?.currency]);

  // The free test server sleeps: show a banner while it wakes up.
  useEffect(() => {
    return onServerWaking(setWaking);
  }, []);

  // Back in the foreground: wake the server early, refresh counts and reminders.
  useEffect(() => {
    const h = CapApp.addListener('resume', () => {
      void warmUp();
      setResumed((n) => n + 1);
    });
    return () => void h.then((x) => x.remove());
  }, []);
  useEffect(() => {
    if (loggedIn && resumed) {
      refreshUnread();
      // The e-mail may have been verified in the browser meanwhile: the profile pill follows.
      void api.me().then(setMe, () => {});
    }
  }, [resumed]);

  // An e-mail link opened while a session is stored (the web app): a verification link is used
  // here, since the login screen never shows; a reset link needs the login screen, so log out first.
  useEffect(() => {
    if (!ready || !loggedIn || !link || linkHandled.current) return;
    linkHandled.current = true;
    if (link.kind === 'reset') {
      logout();
      return;
    }
    api
      .verifyEmail(link.token)
      .then(
        () => {
          setLinkResult({ ok: true });
          void api.me().then(setMe, () => {});
        },
        (error: unknown) => setLinkResult({ ok: false, error }),
      )
      .finally(() => {
        clearEmailLink();
        setLink(null);
      });
  }, [ready, loggedIn, link, logout]);
  // The login screen takes the link once (at mount); a later logout must not replay it.
  useEffect(() => {
    if (ready && !loggedIn && link) setLink(null);
  }, [ready, loggedIn, link]);
  useEffect(() => {
    return onRemindersChanged(() => setResumed((n) => n + 1));
  }, []);

  // Vaccine and care reminders as phone notifications; permission is asked once.
  useEffect(() => {
    if (!loggedIn || !pets.length || variant === 'clinic') return;
    void (async () => {
      const asked = (await settings.get('remindersAsked')) === 'yes';
      await syncReminders(pets, stringsFor(locale), (x) => pick(x, locale), { ask: !asked });
      if (!asked) await settings.set('remindersAsked', 'yes');
    })();
  }, [loggedIn, pets, locale, resumed, variant]);

  // Android back button (what it does is set below, once the first tab is known).
  const backRef = useRef<() => void>(() => {});
  useEffect(() => {
    const h = CapApp.addListener('backButton', () => backRef.current());
    return () => void h.then((x) => x.remove());
  }, []);

  // On the web and in the desktop app every pushed page is a browser history entry, so the
  // browser's back button (and the hardware back of an installed PWA, which is history back)
  // closes the page instead of leaving the site. The stack stays the source of truth: history
  // follows it (the second effect), and a popstate cuts the stack to that entry's depth.
  const stackRef = useRef(stack);
  stackRef.current = stack;
  const historyPages = useRef(0); // how many pages the current history entry stands for
  useEffect(() => {
    if (!WEB_HISTORY) return;
    hist(() => history.replaceState({ pages: 0 }, ''));
    const onPop = (e: PopStateEvent) => {
      const pages = Number((e.state as { pages?: unknown } | null)?.pages) || 0;
      const len = stackRef.current.length;
      // A forward entry, or one left from before a reload, has no page to show: back to the stack's depth.
      if (len < pages) return hist(() => history.go(len - pages));
      historyPages.current = pages;
      if (len > pages) setStack((s) => s.slice(0, pages));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    if (!WEB_HISTORY) return;
    const len = stack.length;
    const cur = historyPages.current;
    if (len > cur) for (let n = cur + 1; n <= len; n++) hist(() => history.pushState({ pages: n }, ''));
    else if (len < cur) hist(() => history.go(len - cur));
    historyPages.current = len;
  }, [stack.length]);

  // Block body on purpose: newer Android WebViews return a Promise from scrollTo,
  // and an effect must return nothing or a cleanup function.
  useEffect(() => {
    scrollRef.current?.scrollTo(0, 0);
  }, [tab, stack.length]);

  const state: AppState = {
    locale,
    t: stringsFor(locale),
    setLocale(l) {
      void applyLocale(l);
      void settings.setLocale(l);
      // E-mails follow the app language where the server writes it (he, en, ar), else English.
      if (loggedIn) void api.updateMe({ locale: toServerLocale(l) }).catch(() => {});
    },
    me,
    reloadMe: () => void api.me().then(setMe, () => {}),
    pets,
    pet: pets.find((p) => p.id === petId) ?? pets[0] ?? null,
    selectPet(id) {
      setPetId(id);
      void settings.setSelectedPet(id);
    },
    reloadPets,
    unread,
    refreshUnread,
    tab,
    setTab(t) {
      setStack([]);
      setTabState(t);
    },
    push: (p) => setStack((s) => [...s, p]),
    pop: () => setStack((s) => s.slice(0, -1)),
    config,
    clinics,
    variant,
    logout,
  };

  // Clinic staff get a Clinic tab in place of the shop (the shop stays on Home).
  const isAdmin = me?.platformRole === 'PLATFORM_ADMIN';
  const isClinicAdmin = clinics.some((c) => c.roles.includes('CLINIC_ADMIN'));
  const visibleTabs =
    variant === 'clinic'
      ? CLINIC_TABS.filter(({ id }) =>
          id === 'welcome'
            ? clinics.length === 0 && !isAdmin
            : id === 'clinic' || id === 'dashboard' || id === 'billing'
              ? clinics.length > 0
              : id === 'team'
                ? isClinicAdmin
                : id === 'admin'
                  ? isAdmin
                  : true,
        )
      : TABS.filter(({ id }) =>
          id === 'clinic' ? clinics.length > 0 : id === 'store' ? config.features.store && clinics.length === 0 : true,
        );
  const tabShown = visibleTabs.some((x) => x.id === tab);
  // A tab the server switched off (or a role that went away) falls back to Home.
  const firstTab = visibleTabs[0]!.id;
  // Back: close an open sheet, then the top page, then go to the first tab, then leave the app.
  backRef.current = () => {
    if (closeTopSheet()) return;
    if (stack.length) setStack((st) => st.slice(0, -1));
    else if (tab !== firstTab) setTabState(firstTab);
    else void CapApp.exitApp();
  };
  useEffect(() => {
    if (!tabShown) setTabState(firstTab);
  }, [tabShown, firstTab]);

  if (!ready) return null;
  const t = state.t;
  const page = stack.at(-1);
  const tabLabel: Record<Tab, string> = {
    home: t.tabHome,
    medical: t.tabMedical,
    store: t.tabStore,
    clinic: variant === 'clinic' ? t.tabPatients : t.tabClinic,
    dashboard: t.tabDashboard,
    billing: t.tabBilling,
    team: t.tabStaff,
    admin: t.tabAdmin,
    welcome: t.tabClinic,
    community: t.tabCommunity,
    more: t.tabMore,
  };
  // The outcome of a verification link used while logged in, until dismissed.
  const linkNotice = linkResult && (
    <div className="pad">
      <Notice
        tone={linkResult.ok ? 'info' : 'danger'}
        icon={linkResult.ok ? 'check' : 'alert'}
        action={
          <button className="link" onClick={() => setLinkResult(null)}>
            {t.close}
          </button>
        }
      >
        {linkResult.ok ? t.emailVerifiedNow : errorText(linkResult.error, t)}
      </Notice>
    </div>
  );

  return (
    <AppCtx.Provider value={state}>
      {waking && (
        <div className="waking-banner" role="status">
          <span className="spinner small" />
          <span>
            <strong>{t.wakingServer}</strong>
            <span className="small">{t.wakingServerHint}</span>
          </span>
        </div>
      )}
      {!loggedIn ? (
        <AuthScreen
          onLoggedIn={() => {
            setAuthNotice(null);
            setLoggedIn(true);
          }}
          link={link}
          notice={authNotice === 'expired' ? t.sessionExpired : null}
        />
      ) : policyNeed.length ? (
        <PolicyGate need={policyNeed} onAccepted={() => setPolicyNeed([])} />
      ) : (
        <div className={`shell${variant === 'clinic' ? ' wide' : ''}${page ? ' paged' : ''}`}>
          {page ? (
            <main className="content page" ref={scrollRef}>
              <header className="appbar">
                <button className="icon-btn" onClick={state.pop} aria-label={t.back}>
                  <Icon name="back" className="flip-rtl" />
                </button>
                <h1>{page.title}</h1>
              </header>
              {linkNotice}
              <ErrorBoundary resetKey={stack.length}>{page.render()}</ErrorBoundary>
            </main>
          ) : (
            <main className={tab === 'home' ? 'content home' : 'content'} ref={scrollRef}>
              {tab !== 'home' && (
                <header className="appbar plain">
                  <h1>{tabLabel[tab]}</h1>
                </header>
              )}
              {linkNotice}
              <ErrorBoundary resetKey={tab}>
                {tab === 'home' && <Home />}
                {tab === 'medical' && <Medical />}
                {tab === 'community' && <Community />}
                {tab === 'store' && <Store />}
                {tab === 'clinic' && clinics.length > 0 && <ClinicHome clinics={clinics} />}
                {tab === 'dashboard' && clinics.length > 0 && <ClinicDashboard clinics={clinics} />}
                {tab === 'billing' && clinics.length > 0 && <BillingTab clinics={clinics} />}
                {tab === 'more' && (variant === 'clinic' ? <ClinicMore /> : <More />)}
                {tab === 'team' && <TeamTab />}
                {tab === 'admin' && <AdminTab />}
                {tab === 'welcome' && <StaffWelcome />}
              </ErrorBoundary>
            </main>
          )}
          <nav className="tabbar">
            {variant === 'clinic' && (
              <div className="rail-brand">
                <Logo size={30} />
                <span className="rail-sub">{t.tabClinic}</span>
                <button
                  className="icon-btn rail-search"
                  onClick={openPalette}
                  aria-label={t.paletteTitle}
                  title="Ctrl+K"
                >
                  <Icon name="search" size={20} />
                </button>
                <button
                  className="icon-btn rail-bell"
                  onClick={() => state.push({ title: t.notifications, render: () => <Notifications /> })}
                  aria-label={t.notifications}
                >
                  <Icon name="bell" size={20} />
                  {unread.notifications > 0 && (
                    <span className="tab-badge">{unread.notifications > 9 ? '9+' : unread.notifications}</span>
                  )}
                </button>
              </div>
            )}
            {visibleTabs.map(({ id, icon }) => {
              const badge =
                id === 'community' ? unread.messages + unread.groups : id === 'more' ? unread.notifications : 0;
              return (
                <button key={id} className={tab === id ? 'tab active' : 'tab'} onClick={() => state.setTab(id)}>
                  <span className="tab-icon">
                    <Icon name={icon} size={24} />
                    {badge > 0 && <span className="tab-badge">{badge > 9 ? '9+' : badge}</span>}
                  </span>
                  <span className="tab-label">{tabLabel[id]}</span>
                </button>
              );
            })}
            {variant === 'clinic' && (
              <p className="rail-hints">
                <kbd>Ctrl+K</kbd> {t.hintSearch} · <kbd>/</kbd> {t.hintFindPatient} · <kbd>Ctrl+Enter</kbd> {t.hintSave}
              </p>
            )}
          </nav>
          {variant === 'clinic' && <CommandPalette clinics={clinics} />}
        </div>
      )}
    </AppCtx.Provider>
  );
}

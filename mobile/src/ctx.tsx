import { createContext, useContext, type ReactNode } from 'react';
import type { AppConfig, Me, MyClinic, Pet } from './api';
import { STRINGS, type Locale, type Strings } from './i18n';

export type Tab =
  | 'home'
  | 'medical'
  | 'store'
  | 'clinic'
  | 'dashboard'
  | 'billing'
  | 'team'
  | 'admin'
  | 'welcome'
  | 'community'
  | 'more';
/** Which app this is: the owner app (PetAuto) or the clinic app (PetAuto Clinic). */
export type Variant = 'owner' | 'clinic';

/** A full-screen page pushed over the tabs (with a back button). */
export interface Page {
  title: string;
  render: () => ReactNode;
}

export interface AppState {
  locale: Locale;
  t: Strings;
  setLocale: (l: Locale) => void;
  me: Me | null;
  reloadMe: () => void;
  pets: Pet[];
  pet: Pet | null; // the selected pet ("family member")
  selectPet: (id: string) => void;
  reloadPets: () => Promise<void>;
  unread: { messages: number; groups: number; notifications: number };
  refreshUnread: () => void;
  tab: Tab;
  setTab: (t: Tab) => void;
  push: (p: Page) => void;
  pop: () => void;
  logout: () => void;
  /** What this server offers; every feature on until the server says otherwise. */
  config: AppConfig;
  /** Clinics where the user works as a vet or clinic admin. */
  clinics: MyClinic[];
  variant: Variant;
}

export const AppCtx = createContext<AppState>({
  locale: 'he',
  t: STRINGS.he,
} as AppState);

export const useApp = () => useContext(AppCtx);
/** Language only; also works before login. */
export const useI18n = () => {
  const { locale, t, setLocale } = useContext(AppCtx);
  return { locale, t, setLocale };
};

import { Preferences } from '@capacitor/preferences';
import type { Locale } from './i18n';

export const DEFAULT_SERVER = 'https://petauto-demo-khpu.onrender.com';

// ---- API types (subset of openapi/openapi.json) ----
export type Species = 'DOG' | 'CAT' | 'RABBIT' | 'BIRD' | 'REPTILE' | 'RODENT' | 'OTHER';
export type Sex = 'MALE' | 'FEMALE' | 'UNKNOWN';
export interface LocalizedText {
  he: string;
  en?: string;
  ar?: string;
}
export interface DisplayText {
  value: string;
  dir: 'rtl' | 'ltr';
}
export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}
export interface Me {
  id: string;
  email: string;
  emailVerified: boolean;
  firstName: string;
  lastName: string;
  phone: string | null;
  locale: Locale;
}
export interface Pet {
  id: string;
  name: string;
  species: Species;
  breed: string | null;
  sex: Sex;
  neutered: boolean | null;
  dateOfBirth: string | null;
  dobIsEstimate: boolean;
  microchipNumber: string | null;
}
export interface NewPet {
  name: string;
  species: Species;
  sex: Sex;
  breed?: string | null;
  neutered?: boolean | null;
  dateOfBirth?: string | null;
  microchipNumber?: string | null;
}
export interface Vaccination {
  id: string;
  vaccineName: LocalizedText;
  administeredAt: string;
  nextDueAt: string | null;
}
export interface Visit {
  id: string;
  clinic: { name: LocalizedText };
  vet: { firstName: string; lastName: string };
  visitedAt: string;
  status: 'FINAL' | 'AMENDED' | 'ENTERED_IN_ERROR';
  reason: string | null;
  diagnosis: string | null;
  treatment: string | null;
  notes: string | null;
  weightGrams: number | null;
  contentAvailable: boolean;
  vaccinations: Vaccination[];
}
export interface NearbyClinic {
  id: string;
  display: { name: DisplayText; address: DisplayText; city: DisplayText };
  phone: string;
  is24h: boolean;
  openNow: boolean;
  distanceMeters: number;
}

/** RFC 9457 problem from the API, already localized by the server. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fieldErrors: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
}

// ---- Session (persisted on the device) ----
const KEYS = { server: 'server', tokens: 'tokens', locale: 'locale' };

async function get(key: string) {
  return (await Preferences.get({ key })).value;
}

export const settings = {
  server: async () => (await get(KEYS.server)) ?? DEFAULT_SERVER,
  setServer: (url: string) => Preferences.set({ key: KEYS.server, value: url.trim().replace(/\/+$/, '') }),
  locale: async () => ((await get(KEYS.locale)) as Locale | null) ?? 'he',
  setLocale: (l: Locale) => Preferences.set({ key: KEYS.locale, value: l }),
};

let tokens: TokenPair | null = null;
let onLoggedOut: () => void = () => {};

export async function loadSession(onLogout: () => void): Promise<boolean> {
  onLoggedOut = onLogout;
  const raw = await get(KEYS.tokens);
  tokens = raw ? (JSON.parse(raw) as TokenPair) : null;
  return tokens !== null;
}

async function saveTokens(t: TokenPair | null) {
  tokens = t;
  if (t) await Preferences.set({ key: KEYS.tokens, value: JSON.stringify(t) });
  else await Preferences.remove({ key: KEYS.tokens });
}

// ---- HTTP ----
let currentLocale: Locale = 'he';
export const setRequestLocale = (l: Locale) => (currentLocale = l);

async function request<T>(method: string, path: string, body?: unknown, auth = true, retried = false): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', 'Accept-Language': currentLocale };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && tokens) headers.Authorization = `Bearer ${tokens.accessToken}`;
  let res: Response;
  try {
    res = await fetch(`${await settings.server()}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  if (res.status === 401 && auth && tokens && !retried) {
    if (await refresh()) return request<T>(method, path, body, auth, true);
    await saveTokens(null);
    onLoggedOut();
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    const p = (data ?? {}) as { title?: string; detail?: string; errors?: { path: string; message: string }[] };
    throw new ApiError(res.status, p.detail ?? p.title ?? `HTTP ${res.status}`, p.errors ?? []);
  }
  return data as T;
}

let refreshing: Promise<boolean> | null = null;
function refresh(): Promise<boolean> {
  // One refresh at a time: the refresh token rotates, so parallel 401s share it.
  refreshing ??= (async () => {
    try {
      if (!tokens) return false;
      const t = await request<TokenPair>('POST', '/v1/auth/refresh', { refreshToken: tokens.refreshToken }, false);
      await saveTokens(t);
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

// ---- Endpoints ----
export const api = {
  async login(email: string, password: string) {
    await saveTokens(await request<TokenPair>('POST', '/v1/auth/login', { email, password }, false));
  },
  async register(input: { email: string; password: string; firstName: string; lastName: string; phone?: string }) {
    const res = await request<{ tokens: TokenPair }>(
      'POST',
      '/v1/auth/register',
      { ...input, locale: currentLocale, acceptTerms: true, acceptPrivacyPolicy: true },
      false,
    );
    await saveTokens(res.tokens);
  },
  async logout() {
    if (tokens)
      await request('POST', '/v1/auth/logout', { refreshToken: tokens.refreshToken }, true, true).catch(() => {});
    await saveTokens(null);
  },
  me: () => request<Me>('GET', '/v1/me'),
  updateLocale: (locale: Locale) => request<Me>('PATCH', '/v1/me', { locale }),
  pets: () => request<{ items: Pet[] }>('GET', '/v1/pets').then((r) => r.items),
  pet: (id: string) => request<Pet>('GET', `/v1/pets/${id}`),
  createPet: (p: NewPet) => request<Pet>('POST', '/v1/pets', p),
  visits: (petId: string) => request<{ items: Visit[] }>('GET', `/v1/pets/${petId}/visits`).then((r) => r.items),
  clinicsNear: (lat: number, lng: number, radiusKm = 15) =>
    request<{ items: NearbyClinic[] }>(
      'GET',
      `/v1/clinics/near?lat=${lat}&lng=${lng}&radiusKm=${radiusKm}`,
      undefined,
      false,
    ).then((r) => r.items),
};

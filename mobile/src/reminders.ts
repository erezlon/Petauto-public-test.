// Vaccine and care reminders as notifications scheduled on the phone, so they
// arrive with the app closed and without a push service. Re-synced from the
// server whenever the app starts or comes back to the foreground.
import { Capacitor } from '@capacitor/core';
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import { Preferences } from '@capacitor/preferences';
import { api, type Pet } from './api';
import type { Strings } from './i18n';
import { fmt } from './i18nExtra';

const KEY = 'reminderNotifications';
const CHANNEL = 'reminders';
const HOUR = 10; // local time the reminders arrive
const SOON_DAYS = 7;
const MAX = 60;

const changeListeners = new Set<() => void>();
/** Call after care tasks change in the app, so the phone's reminders follow. */
export const remindersChanged = () => changeListeners.forEach((fn) => fn());
export const onRemindersChanged = (fn: () => void) => {
  changeListeners.add(fn);
  return () => void changeListeners.delete(fn);
};

export const remindersSupported = () => Capacitor.isNativePlatform();
export const remindersEnabled = async () => (await Preferences.get({ key: KEY })).value !== 'off';
export const setRemindersEnabled = (on: boolean) => Preferences.set({ key: KEY, value: on ? 'on' : 'off' });

/** 10:00 local time on a YYYY-MM-DD day (or on the day of an ISO timestamp), minus `daysBefore`. */
function at(day: string, daysBefore = 0): Date {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  return new Date(y!, m! - 1, d! - daysBefore, HOUR, 0, 0);
}

/** Stable positive 31-bit id from a string, so a re-sync replaces rather than duplicates. */
function idOf(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h & 0x7fffffff || 1;
}

async function plan(pets: Pet[], t: Strings, pick: (x: { he: string; en?: string; ar?: string }) => string) {
  const now = Date.now();
  const out: LocalNotificationSchema[] = [];
  const add = (key: string, when: Date, title: string, body: string) => {
    if (when.getTime() > now + 60_000)
      out.push({
        id: idOf(key),
        title,
        body,
        schedule: { at: when, allowWhileIdle: true },
        channelId: CHANNEL,
        extra: { kind: 'reminder' },
      });
  };
  for (const pet of pets) {
    const [vaccinations, care] = await Promise.all([
      api.vaccinations(pet.id).catch(() => []),
      api.care(pet.id).catch(() => []),
    ]);
    // Latest dose of each vaccine decides when the next one is due.
    const latest = new Map<string, (typeof vaccinations)[number]>();
    for (const v of vaccinations) {
      const cur = latest.get(v.vaccineName.he);
      if (!cur || cur.administeredAt < v.administeredAt) latest.set(v.vaccineName.he, v);
    }
    for (const v of latest.values()) {
      if (!v.nextDueAt) continue;
      const name = pick(v.vaccineName);
      add(
        `vac-soon:${pet.id}:${v.id}`,
        at(v.nextDueAt, SOON_DAYS),
        fmt(t.notifyVaccineSoonTitle, { vaccine: name, name: pet.name }),
        t.notifyVaccineSoonBody,
      );
      add(
        `vac-due:${pet.id}:${v.id}`,
        at(v.nextDueAt),
        fmt(t.notifyVaccineDueTitle, { vaccine: name, name: pet.name }),
        t.notifyVaccineDueBody,
      );
    }
    for (const c of care) {
      add(
        `care:${c.id}:${c.nextDueAt}`,
        at(c.nextDueAt),
        fmt(t.careDue, { title: c.title, name: pet.name }),
        t.notifyCareBody,
      );
    }
  }
  return out.sort((a, b) => a.schedule!.at!.getTime() - b.schedule!.at!.getTime()).slice(0, MAX);
}

/** Replaces the scheduled reminders with the current ones. Never throws. */
export async function syncReminders(
  pets: Pet[],
  t: Strings,
  pick: (x: { he: string; en?: string; ar?: string }) => string,
  opts: { ask?: boolean } = {},
): Promise<'off' | 'denied' | 'ok' | 'unsupported'> {
  if (!remindersSupported()) return 'unsupported';
  try {
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length)
      await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    if (!(await remindersEnabled())) return 'off';
    let perm = await LocalNotifications.checkPermissions();
    // Ask once, with context (first sync after login, or the switch in More); never nag.
    if (perm.display !== 'granted' && opts.ask) perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') return 'denied';
    await LocalNotifications.createChannel({ id: CHANNEL, name: t.reminders, importance: 4, visibility: 1 });
    const notifications = await plan(pets, t, pick);
    if (notifications.length)
      await LocalNotifications.schedule({
        notifications: notifications.map((n) => ({ ...n, isExactNotification: false })),
      });
    return 'ok';
  } catch {
    return 'denied';
  }
}

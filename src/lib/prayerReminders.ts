import type { PrayerId } from './types';

export const PRAYER_NAMES: Record<PrayerId, string> = {
  fajr: 'الفجر',
  dhuhr: 'الظهر',
  asr: 'العصر',
  maghrib: 'المغرب',
  isha: 'العشاء',
};

export const PRAYER_ORDER: PrayerId[] = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

export function parseHHMM(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return h * 60 + m;
}

export function nextPrayer(times: Record<PrayerId, string>, now: Date): PrayerId | null {
  const current = minutesOfDay(now);
  for (const id of PRAYER_ORDER) {
    const at = parseHHMM(times[id]);
    if (at !== null && at > current) return id;
  }
  return PRAYER_ORDER[0];
}

/** A prayer is announced once, from its scheduled minute up to 15 minutes after. */
export function duePrayer(
  times: Record<PrayerId, string>,
  now: Date,
  reminded: Set<string>,
  day: string,
): { id: PrayerId; key: string; name: string } | null {
  const current = minutesOfDay(now);
  for (const id of PRAYER_ORDER) {
    const at = parseHHMM(times[id]);
    const key = `${day}-${id}`;
    if (at === null || reminded.has(key)) continue;
    if (current >= at && current - at <= 15) {
      return { id, key, name: PRAYER_NAMES[id] };
    }
  }
  return null;
}

export async function requestReminderPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function showPrayerNotification(title: string, body: string): boolean {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  try {
    new Notification(title, { body, tag: 'tadabbur-prayer' });
    return true;
  } catch {
    return false;
  }
}

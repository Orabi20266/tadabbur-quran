import type { PrayerId } from './types';

export const ALADHAN_API = 'https://api.aladhan.com/v1/timings';
const PRAYER_KEYS: { id: PrayerId; key: string }[] = [
  { id: 'fajr', key: 'Fajr' },
  { id: 'dhuhr', key: 'Dhuhr' },
  { id: 'asr', key: 'Asr' },
  { id: 'maghrib', key: 'Maghrib' },
  { id: 'isha', key: 'Isha' },
];

/** A sensible calculation method is picked from the coordinates, with no user options. */
export function methodForCoordinates(lat: number, lon: number): number {
  if (lat >= 16 && lat <= 33 && lon >= 34 && lon <= 56) return 4; // أم القرى (السعودية)
  if (lat >= 21 && lat <= 32 && lon >= 24 && lon <= 37) return 5; // الهيئة المصرية
  return 3; // رابطة العالم الإسلامي
}

/** Extract `HH:mm` values from the Aladhan timings payload. */
export function parseTimings(raw: Record<string, unknown>): Record<PrayerId, string> | null {
  const out = {} as Record<PrayerId, string>;
  for (const { id, key } of PRAYER_KEYS) {
    const value = raw[key];
    const match = typeof value === 'string' ? /^(\d{2}:\d{2})/.exec(value.trim()) : null;
    if (!match) return null;
    out[id] = match[1];
  }
  return out;
}

/** Fetch the five daily prayer times online for the given coordinates. */
export async function fetchPrayerTimes(
  lat: number,
  lon: number,
  date = new Date(),
): Promise<Record<PrayerId, string>> {
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
  const method = methodForCoordinates(lat, lon);
  const url = `${ALADHAN_API}/${day}?latitude=${lat}&longitude=${lon}&method=${method}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error('تعذّر جلب المواقيت');
    const data = (await res.json()) as { data?: { timings?: Record<string, unknown> } };
    const times = data?.data?.timings ? parseTimings(data.data.timings) : null;
    if (!times) throw new Error('لم تُعدّ الخدمة مواقيت صالحة');
    return times;
  } finally {
    clearTimeout(timeout);
  }
}

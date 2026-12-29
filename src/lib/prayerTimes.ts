import type { PrayerId } from './types';

export type CalculationMethod = 'mwl' | 'ummalqura' | 'isna' | 'egypt' | 'karachi' | 'tehran';
export type AsrSchool = 'standard' | 'hanafi';

export interface PrayerLocation {
  lat: number;
  lon: number;
  method: CalculationMethod;
  asr: AsrSchool;
  /** Minutes east of UTC; defaults to the device's current offset. */
  timezoneOffsetMinutes?: number;
}

export interface MethodInfo {
  id: CalculationMethod;
  label: string;
  fajrAngle: number;
  ishaAngle?: number;
  ishaMinutesAfterMaghrib?: number;
}

export const CALCULATION_METHODS: MethodInfo[] = [
  { id: 'ummalqura', label: 'أم القرى (السعودية)', fajrAngle: 18.5, ishaMinutesAfterMaghrib: 90 },
  { id: 'egypt', label: 'الهيئة المصرية العامة', fajrAngle: 19.5, ishaAngle: 17.5 },
  { id: 'mwl', label: 'رابطة العالم الإسلامي', fajrAngle: 18, ishaAngle: 17 },
  { id: 'karachi', label: 'جامعة العلوم الإسلامية بكراتشي', fajrAngle: 18, ishaAngle: 18 },
  { id: 'isna', label: 'الجمعية الإسلامية لأمريكا الشمالية', fajrAngle: 15, ishaAngle: 15 },
  { id: 'tehran', label: 'معهد الجيوفيزياء بطهران', fajrAngle: 17.7, ishaAngle: 14 },
];

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

function normalize360(deg: number): number {
  const r = deg % 360;
  return r < 0 ? r + 360 : r;
}

function normalizeHours(hours: number): number {
  const r = hours % 24;
  return r < 0 ? r + 24 : r;
}

function sunPosition(jd: number): { declination: number; equationOfTime: number } {
  const d = jd - 2451545.0;
  const g = normalize360(357.529 + 0.98560028 * d);
  const q = normalize360(280.459 + 0.98564736 * d);
  const l = normalize360(q + 1.915 * Math.sin(g * DEG) + 0.020 * Math.sin(2 * g * DEG));
  const e = 23.439 - 0.00000036 * d;
  const declination = Math.asin(Math.sin(e * DEG) * Math.sin(l * DEG)) * RAD;
  const ra = Math.atan2(Math.cos(e * DEG) * Math.sin(l * DEG), Math.cos(l * DEG)) * RAD;
  let equationOfTime = q / 15 - normalize360(ra) / 15;
  if (equationOfTime > 12) equationOfTime -= 24;
  if (equationOfTime < -12) equationOfTime += 24;
  return { declination, equationOfTime };
}

/** Hours from solar noon until the sun reaches `altitude` degrees. */
function hourAngle(altitude: number, lat: number, declination: number): number {
  const cosH =
    (Math.sin(altitude * DEG) - Math.sin(lat * DEG) * Math.sin(declination * DEG)) /
    (Math.cos(lat * DEG) * Math.cos(declination * DEG));
  if (!Number.isFinite(cosH)) return NaN;
  return (Math.acos(Math.max(-1, Math.min(1, cosH))) * RAD) / 15;
}

function formatMinutes(minutes: number): string {
  const rounded = Math.round(minutes);
  const dayMinutes = ((rounded % 1440) + 1440) % 1440;
  const hh = Math.floor(dayMinutes / 60);
  const mm = dayMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/**
 * Calculate the five prayer times for a civil date at the given coordinates,
 * using standard spherical astronomy formulas (no network required).
 */
export function calculatePrayerTimes(
  date: Date,
  location: PrayerLocation,
): Record<PrayerId, string> | null {
  const { lat, lon } = location;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return null;
  }
  const method = CALCULATION_METHODS.find((m) => m.id === location.method) ?? CALCULATION_METHODS[1];
  const tzMinutes =
    location.timezoneOffsetMinutes ?? -date.getTimezoneOffset();

  // Julian date at local noon (12:00 civil time), expressed in UTC.
  const noonLocal = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
  const jd = noonLocal.getTime() / 86400000 + 2440587.5;
  const { declination, equationOfTime } = sunPosition(jd);

  // Apparent solar noon in local civil time.
  const dhuhrHours = normalizeHours(12 - lon / 15 - equationOfTime + tzMinutes / 60);
  const dhuhr = dhuhrHours * 60;

  const sunriseH = hourAngle(-0.833, lat, declination);
  const fajrH = hourAngle(-method.fajrAngle, lat, declination);
  const ishaH = method.ishaAngle !== undefined
    ? hourAngle(-method.ishaAngle, lat, declination)
    : NaN;
  if (!Number.isFinite(sunriseH) || !Number.isFinite(fajrH)) return null;

  const maghrib = dhuhr + sunriseH * 60;
  const asrFactor = location.asr === 'hanafi' ? 2 : 1;
  const asrAltitude = Math.atan(
    1 / (asrFactor + Math.tan((lat - declination) * DEG)),
  ) * RAD;
  const asrH = hourAngle(asrAltitude, lat, declination);
  if (!Number.isFinite(asrH)) return null;

  const isha = method.ishaMinutesAfterMaghrib !== undefined
    ? maghrib + method.ishaMinutesAfterMaghrib
    : Number.isFinite(ishaH)
      ? dhuhr + ishaH * 60
      : NaN;
  if (!Number.isFinite(isha)) return null;

  return {
    fajr: formatMinutes(dhuhr - fajrH * 60),
    dhuhr: formatMinutes(dhuhr),
    asr: formatMinutes(dhuhr + asrH * 60),
    maghrib: formatMinutes(maghrib),
    isha: formatMinutes(isha),
  };
}

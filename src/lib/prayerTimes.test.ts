import { describe, expect, it } from 'vitest';
import { CALCULATION_METHODS, calculatePrayerTimes } from './prayerTimes';

describe('automatic prayer times', () => {
  it('matches published Egyptian Authority timings for Cairo', () => {
    const times = calculatePrayerTimes(new Date(2026, 11, 29), {
      lat: 30.0444,
      lon: 31.2357,
      method: 'egypt',
      asr: 'standard',
      timezoneOffsetMinutes: 120,
    });
    expect(times).toEqual({
      fajr: '05:18',
      dhuhr: '11:57',
      asr: '14:45',
      maghrib: '17:04',
      isha: '18:27',
    });
  });

  it('matches Umm al-Qura timings for Riyadh', () => {
    const times = calculatePrayerTimes(new Date(2026, 11, 29), {
      lat: 24.7136,
      lon: 46.6753,
      method: 'ummalqura',
      asr: 'standard',
      timezoneOffsetMinutes: 180,
    });
    expect(times).toEqual({
      fajr: '05:13',
      dhuhr: '11:55',
      asr: '14:54',
      maghrib: '17:14',
      isha: '18:44',
    });
  });

  it('orders the five prayers through the day and supports the Hanafi Asr school', () => {
    const base = {
      lat: 30.0444,
      lon: 31.2357,
      method: 'egypt' as const,
      timezoneOffsetMinutes: 120,
    };
    const standard = calculatePrayerTimes(new Date(2026, 11, 29), { ...base, asr: 'standard' });
    const hanafi = calculatePrayerTimes(new Date(2026, 11, 29), { ...base, asr: 'hanafi' });
    expect(standard).not.toBeNull();
    expect(hanafi).not.toBeNull();
    if (!standard || !hanafi) return;
    const order = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
    for (const times of [standard, hanafi]) {
      for (let i = 1; i < order.length; i++) {
        expect(times[order[i]] > times[order[i - 1]]).toBe(true);
      }
    }
    expect(hanafi.asr > standard.asr).toBe(true);
  });

  it('rejects invalid coordinates and exposes all calculation methods', () => {
    expect(calculatePrayerTimes(new Date(), {
      lat: 95,
      lon: 0,
      method: 'mwl',
      asr: 'standard',
    })).toBeNull();
    expect(CALCULATION_METHODS.length).toBeGreaterThanOrEqual(5);
  });
});

import { describe, expect, it } from 'vitest';
import { methodForCoordinates, parseTimings } from './prayerTimesApi';

describe('online prayer times', () => {
  it('chooses an appropriate calculation method by region', () => {
    expect(methodForCoordinates(24.7136, 46.6753)).toBe(4); // الرياض
    expect(methodForCoordinates(30.0444, 31.2357)).toBe(5); // القاهرة
    expect(methodForCoordinates(51.5074, -0.1278)).toBe(3); // لندن
  });

  it('parses the five HH:mm timings from the API response', () => {
    expect(parseTimings({
      Fajr: '05:18',
      Dhuhr: '11:57',
      Asr: '14:45',
      Maghrib: '17:04',
      Isha: '18:27',
      Sunrise: '06:50',
    })).toEqual({
      fajr: '05:18',
      dhuhr: '11:57',
      asr: '14:45',
      maghrib: '17:04',
      isha: '18:27',
    });
    expect(parseTimings({ Fajr: '05:18' })).toBeNull();
  });
});

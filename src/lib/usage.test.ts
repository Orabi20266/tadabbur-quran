import { describe, expect, it } from 'vitest';
import { formatCountdown, formatUsage } from './usage';

describe('usage and countdown formatting', () => {
  it('formats total usage time in Arabic', () => {
    expect(formatUsage(0)).toMatchObject({ hours: 0, minutes: 0, label: '٠ دقيقة' });
    expect(formatUsage(45 * 60000)).toMatchObject({ hours: 0, minutes: 45, label: '٤٥ دقيقة' });
    expect(formatUsage(60 * 60000)).toMatchObject({ hours: 1, minutes: 0, label: 'ساعة واحدة' });
    expect(formatUsage(205 * 60000)).toMatchObject({
      hours: 3,
      minutes: 25,
      label: '٣ ساعات و٢٥ دقيقة',
      short: '٣ س · ٢٥ د',
    });
  });

  it('formats the remaining time until the next prayer', () => {
    expect(formatCountdown(10000)).toBe('الآن');
    expect(formatCountdown(12 * 60000)).toBe('بعد ١٢ دقيقة');
    expect(formatCountdown(2 * 3600000)).toBe('بعد ساعتين');
    expect(formatCountdown(2 * 3600000 + 15 * 60000)).toBe('بعد ٢ س و١٥ د');
  });
});

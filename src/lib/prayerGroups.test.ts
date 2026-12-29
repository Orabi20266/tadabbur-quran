import { describe, expect, it } from 'vitest';
import { inviteLink, performed, scoreOf, toMembership } from './prayerGroups';
import { duePrayer, nextPrayer, parseHHMM } from './prayerReminders';
import type { PrayerId } from './types';

const times: Record<PrayerId, string> = {
  fajr: '05:18',
  dhuhr: '11:57',
  asr: '14:45',
  maghrib: '17:04',
  isha: '18:27',
};

describe('prayer groups and reminders', () => {
  it('scores performed prayers for the leaderboard', () => {
    expect(scoreOf('on_time')).toBe(2);
    expect(scoreOf('mosque')).toBe(2);
    expect(scoreOf('late')).toBe(1);
    expect(scoreOf('missed')).toBe(0);
    expect(performed('late')).toBe(true);
    expect(performed('none')).toBe(false);
  });

  it('builds invite links and membership records', () => {
    expect(inviteLink('ABCD2345')).toBe(
      'https://tadabbur-quran-elc.pages.dev/#/prayers?join=ABCD2345',
    );
    const membership = toMembership({
      group: { id: 'g', code: 'ABCD2345', name: 'عائلة الصلاة', createdAt: 1 },
      member: { id: 'm', name: 'أحمد', token: 't' },
    });
    expect(membership).toMatchObject({ code: 'ABCD2345', memberName: 'أحمد', token: 't' });
  });

  it('parses times and finds the next prayer', () => {
    expect(parseHHMM('05:18')).toBe(318);
    expect(parseHHMM('25:00')).toBeNull();
    expect(nextPrayer(times, new Date(2026, 11, 29, 12, 0))).toBe('asr');
    expect(nextPrayer(times, new Date(2026, 11, 29, 23, 0))).toBe('fajr');
  });

  it('announces each prayer once around its scheduled time', () => {
    const reminded = new Set<string>();
    const atAsr = new Date(2026, 11, 29, 14, 46);
    const due = duePrayer(times, atAsr, reminded, '2026-12-29');
    expect(due).toEqual({ id: 'asr', key: '2026-12-29-asr', name: 'العصر' });
    reminded.add(due!.key);
    expect(duePrayer(times, atAsr, reminded, '2026-12-29')).toBeNull();
    // Stale reminders are not fired hours later.
    expect(duePrayer(times, new Date(2026, 11, 29, 20, 0), new Set(), '2026-12-29')).toBeNull();
  });
});

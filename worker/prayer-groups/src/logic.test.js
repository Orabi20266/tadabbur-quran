import { describe, expect, it } from 'vitest';
import {
  PRAYER_IDS,
  STATUSES,
  cleanText,
  generateCode,
  isValidDay,
  leaderboardFrom,
  scoreOf,
  weekDaysList,
} from './logic.js';

describe('prayer groups logic', () => {
  it('scores on-time, mosque and late prayers', () => {
    expect(scoreOf('on_time')).toBe(2);
    expect(scoreOf('mosque')).toBe(2);
    expect(scoreOf('late')).toBe(1);
    expect(scoreOf('missed')).toBe(0);
    expect(scoreOf('none')).toBe(0);
    expect(PRAYER_IDS).toHaveLength(5);
    expect(STATUSES).toContain('late');
  });

  it('validates dates and cleans user text', () => {
    expect(isValidDay('2026-12-29')).toBe(true);
    expect(isValidDay('2026-13-01')).toBe(true);
    expect(isValidDay('29-12-2026')).toBe(false);
    expect(cleanText('  مجموعة   الصلاة  ', 40)).toBe('مجموعة الصلاة');
    expect(cleanText('x'.repeat(50), 10)).toBe('xxxxxxxxxx');
  });

  it('generates readable invite codes from random bytes', () => {
    expect(generateCode([0, 1, 2, 3, 31, 32, 255, 9])).toMatch(/^[A-Z2-9]{8}$/);
  });

  it('ranks members by today’s score, then the past week', () => {
    const members = [
      { id: 'a', name: 'أحمد', joined_at: 1 },
      { id: 'b', name: 'سارة', joined_at: 2 },
    ];
    const logs = [
      { member_id: 'a', day: '2026-12-29', status: 'on_time' },
      { member_id: 'b', day: '2026-12-29', status: 'late' },
      { member_id: 'a', day: '2026-12-28', status: 'mosque' },
      { member_id: 'b', day: '2026-12-28', status: 'on_time' },
    ];
    const board = leaderboardFrom(members, logs, '2026-12-29', 7);
    expect(board.map((m) => m.memberId)).toEqual(['a', 'b']);
    expect(board[0]).toMatchObject({ score: 2, done: 1, weekScore: 4 });
    expect(board[1]).toMatchObject({ score: 1, done: 1, weekScore: 3 });
    // When today's scores tie, the past week decides the order.
    const tied = leaderboardFrom(members, [
      { member_id: 'a', day: '2026-12-29', status: 'on_time' },
      { member_id: 'b', day: '2026-12-29', status: 'on_time' },
      { member_id: 'b', day: '2026-12-28', status: 'mosque' },
    ], '2026-12-29', 7);
    expect(tied.map((m) => m.memberId)).toEqual(['b', 'a']);
    expect(weekDaysList('2026-12-29', 7)).toHaveLength(7);
    expect(weekDaysList('2026-12-29', 7)[0]).toBe('2026-12-29');
  });
});

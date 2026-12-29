/** Pure validation and scoring helpers shared by the worker and its tests. */

export const PRAYER_IDS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
export const STATUSES = ['on_time', 'mosque', 'late', 'missed', 'none'];

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

export function isValidDay(day) {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day);
}

export function scoreOf(status) {
  if (status === 'on_time' || status === 'mosque') return 2;
  if (status === 'late') return 1;
  return 0;
}

export function performed(status) {
  return scoreOf(status) > 0;
}

export function generateCode(bytes) {
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

/** Build a leaderboard from member rows and prayer log rows. */
export function leaderboardFrom(members, logs, day, weekDays = 7) {
  const daySet = new Set(weekDaysList(day, weekDays));
  const byMember = new Map(
    members.map((m) => [m.id, {
      memberId: m.id,
      name: m.name,
      score: 0,
      done: 0,
      weekScore: 0,
      joinedAt: m.joined_at,
    }]),
  );
  for (const log of logs) {
    const entry = byMember.get(log.member_id);
    if (!entry) continue;
    if (log.day === day) {
      entry.score += scoreOf(log.status);
      if (performed(log.status)) entry.done += 1;
    }
    if (daySet.has(log.day)) entry.weekScore += scoreOf(log.status);
  }
  return [...byMember.values()].sort(
    (a, b) =>
      b.score - a.score ||
      b.weekScore - a.weekScore ||
      a.joinedAt - b.joinedAt,
  );
}

export function weekDaysList(day, count) {
  const [y, m, d] = day.split('-').map(Number);
  const out = [];
  for (let i = 0; i < count; i++) {
    const dt = new Date(Date.UTC(y, m - 1, d - i));
    out.push(dt.toISOString().slice(0, 10));
  }
  return out;
}

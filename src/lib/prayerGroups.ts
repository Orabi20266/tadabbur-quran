import type { PrayerGroupMembership, PrayerId, PrayerStatus } from './types';

export const PRAYER_GROUPS_API =
  (import.meta.env.VITE_PRAYER_GROUPS_API_URL as string | undefined)?.replace(/\/$/, '') ||
  'https://tadabbur-prayers.bnanbrand.workers.dev';

/** Web invite link; works on the deployed app and on any phone browser. */
export const INVITE_BASE_URL = 'https://tadabbur-quran-elc.pages.dev/#/prayers?join=';

export interface GroupInfo {
  id: string;
  code: string;
  name: string;
  createdAt: number;
}

export interface MemberInfo {
  id: string;
  name: string;
  token: string;
}

export interface BoardEntry {
  memberId: string;
  name: string;
  score: number;
  done: number;
  weekScore: number;
  joinedAt: number;
}

export interface GroupResponse {
  group: GroupInfo;
  member: MemberInfo;
}

export interface LeaderboardResponse {
  group: GroupInfo;
  day: string;
  leaderboard: BoardEntry[];
}

export function scoreOf(status: PrayerStatus): number {
  if (status === 'on_time' || status === 'mosque') return 2;
  if (status === 'late') return 1;
  return 0;
}

export function performed(status: PrayerStatus): boolean {
  return scoreOf(status) > 0;
}

export function toMembership(data: GroupResponse): PrayerGroupMembership {
  return {
    code: data.group.code,
    name: data.group.name,
    groupName: data.group.name,
    memberId: data.member.id,
    memberName: data.member.name,
    token: data.member.token,
    joinedAt: Date.now(),
  };
}

export function inviteLink(code: string): string {
  return `${INVITE_BASE_URL}${encodeURIComponent(code)}`;
}

/** Reads `?join=CODE` from a HashRouter URL, if present. */
export function joinCodeFromLocation(): string | null {
  try {
    const hash = window.location.hash;
    const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : window.location.search.slice(1);
    const code = new URLSearchParams(query).get('join');
    return code ? code.trim().toUpperCase() : null;
  } catch {
    return null;
  }
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${PRAYER_GROUPS_API}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({})) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || 'تعذّر الاتصال بمجموعة الصلوات');
  return data;
}

export function createGroup(name: string, memberName: string): Promise<GroupResponse> {
  return request<GroupResponse>('/api/groups', { name, memberName });
}

export function joinGroup(code: string, memberName: string): Promise<GroupResponse> {
  return request<GroupResponse>(`/api/groups/${encodeURIComponent(code.trim().toUpperCase())}/join`, {
    memberName,
  });
}

export function fetchLeaderboard(code: string, day: string): Promise<LeaderboardResponse> {
  return request<LeaderboardResponse>(
    `/api/groups/${encodeURIComponent(code)}?day=${encodeURIComponent(day)}`,
  );
}

export function checkIn(
  code: string,
  token: string,
  day: string,
  prayerId: PrayerId,
  status: PrayerStatus,
): Promise<LeaderboardResponse> {
  return request<LeaderboardResponse>(`/api/groups/${encodeURIComponent(code)}/checkin`, {
    token,
    day,
    prayerId,
    status,
  });
}

export async function shareInvite(code: string, groupName: string): Promise<'shared' | 'copied'> {
  const url = inviteLink(code);
  const text = `انضم إلى مجموعة «${groupName}» للتذكير بالصلوات والتنافس في أدائها: ${url}`;
  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share({ title: `مجموعة ${groupName}`, text, url });
      return 'shared';
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return 'copied';
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(url);
    return 'copied';
  }
  const input = document.createElement('textarea');
  input.value = url;
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.appendChild(input);
  input.select();
  document.execCommand('copy');
  input.remove();
  return 'copied';
}

import {
  PRAYER_IDS,
  STATUSES,
  cleanText,
  generateCode,
  isValidDay,
  leaderboardFrom,
  weekDaysList,
} from './logic.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type',
  'Cache-Control': 'no-store',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function randomBytes(n) {
  return Array.from(crypto.getRandomValues(new Uint8Array(n)));
}

function randomHex(n) {
  return randomBytes(n).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function todayUTC() {
  return new Date().toISOString().slice(0, 10);
}

function acceptableDay(day) {
  if (!isValidDay(day)) return null;
  const today = new Date(`${todayUTC()}T00:00:00Z`).getTime();
  const given = new Date(`${day}T00:00:00Z`).getTime();
  if (!Number.isFinite(given) || Math.abs(given - today) > 3 * 86400000) return null;
  return day;
}

async function readJson(request) {
  try {
    return (await request.json()) ?? {};
  } catch {
    return {};
  }
}

async function createGroup(request, env, db) {
  const body = await readJson(request);
  const name = cleanText(body.name, 40);
  const memberName = cleanText(body.memberName, 24);
  if (name.length < 2 || memberName.length < 1) {
    return json({ error: 'أدخل اسم المجموعة واسمك' }, 400);
  }
  const now = Date.now();
  const id = randomHex(12);
  let code = generateCode(randomBytes(8));
  // Retry on the unlikely event of an invite-code collision.
  for (let attempt = 0; attempt < 3; attempt++) {
    const exists = await db.prepare('SELECT 1 FROM groups WHERE code = ?').bind(code).first();
    if (!exists) break;
    code = generateCode(randomBytes(8));
  }
  const memberId = randomHex(12);
  const token = randomHex(24);

  await db.batch([
    db.prepare('INSERT INTO groups (id, code, name, created_at) VALUES (?, ?, ?, ?)')
      .bind(id, code, name, now),
    db.prepare('INSERT INTO members (id, group_id, name, token, joined_at) VALUES (?, ?, ?, ?, ?)')
      .bind(memberId, id, memberName, token, now),
  ]);
  return json({
    group: { id, code, name, createdAt: now },
    member: { id: memberId, name: memberName, token },
  }, 201);
}

async function joinGroup(request, env, db, code) {
  const body = await readJson(request);

  const memberName = cleanText(body.memberName, 24);
  if (memberName.length < 1) return json({ error: 'أدخل اسمك للانضمام' }, 400);
  const group = await db.prepare('SELECT * FROM groups WHERE code = ?').bind(code).first();
  if (!group) return json({ error: 'رمز المجموعة غير موجود' }, 404);
  const count = await db.prepare('SELECT COUNT(*) AS n FROM members WHERE group_id = ?')
    .bind(group.id).first();
  if ((count?.n ?? 0) >= 50) return json({ error: 'المجموعة مكتملة' }, 409);

  const member = { id: randomHex(12), name: memberName, token: randomHex(24) };
  await db.prepare('INSERT INTO members (id, group_id, name, token, joined_at) VALUES (?, ?, ?, ?, ?)')
    .bind(member.id, group.id, member.name, member.token, Date.now()).run();
  return json({
    group: { id: group.id, code: group.code, name: group.name, createdAt: group.created_at },
    member,
  }, 201);
}

async function leaderboard(db, group, day) {
  const members = (await db.prepare('SELECT id, name, joined_at FROM members WHERE group_id = ? ORDER BY joined_at')
    .bind(group.id).all()).results ?? [];
  const days = weekDaysList(day, 7);
  const logs = (await db.prepare(
    `SELECT member_id, day, status FROM prayer_logs
     WHERE day >= ? AND member_id IN (SELECT id FROM members WHERE group_id = ?)`,
  ).bind(days[days.length - 1], group.id).all()).results ?? [];
  return {
    group: { id: group.id, code: group.code, name: group.name, createdAt: group.created_at },
    day,
    leaderboard: leaderboardFrom(members, logs, day, 7),
  };
}

async function checkIn(request, db, code) {
  const body = await readJson(request);
  const token = typeof body.token === 'string' ? body.token : '';
  const day = acceptableDay(body.day);
  const prayerId = body.prayerId;
  const status = body.status;
  if (!token || !day || !PRAYER_IDS.includes(prayerId) || !STATUSES.includes(status)) {
    return json({ error: 'بيانات غير صالحة' }, 400);
  }
  const group = await db.prepare('SELECT * FROM groups WHERE code = ?').bind(code).first();
  if (!group) return json({ error: 'المجموعة غير موجودة' }, 404);
  const member = await db.prepare(
    'SELECT m.* FROM members m WHERE m.token = ? AND m.group_id = ?',
  ).bind(token, group.id).first();
  if (!member) return json({ error: 'انضم إلى المجموعة أولاً' }, 403);

  await db.prepare(
    `INSERT INTO prayer_logs (member_id, day, prayer_id, status, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(member_id, day, prayer_id)
     DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
  ).bind(member.id, day, prayerId, status, Date.now()).run();
  return json(await leaderboard(db, group, day));
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(request.url);
    const db = env.tadabbur_prayers;
    try {
      if (url.pathname === '/health') {
        const count = await db.prepare('SELECT COUNT(*) AS n FROM groups').first();
        return json({ ok: true, groups: count?.n ?? 0 });
      }
      if (request.method === 'POST' && url.pathname === '/api/groups') {
        return createGroup(request, env, db);
      }
      const match = url.pathname.match(/^\/api\/groups\/([A-Z0-9]{6,12})(?:\/(join|checkin|leaderboard))?$/);
      if (!match) return json({ error: 'مسار غير معروف' }, 404);
      const [, code, action] = match;
      if (request.method === 'POST' && action === 'join') return joinGroup(request, env, db, code);
      const group = await db.prepare('SELECT * FROM groups WHERE code = ?').bind(code).first();
      if (!group) return json({ error: 'المجموعة غير موجودة' }, 404);
      if (!action && request.method === 'GET') {
        const day = acceptableDay(url.searchParams.get('day')) ?? todayUTC();
        return json(await leaderboard(db, group, day));
      }
      if (action === 'checkin' && request.method === 'POST') return checkIn(request, db, code);
      return json({ error: 'طلب غير مدعوم' }, 405);
    } catch (err) {
      return json({ error: 'تعذّر إتمام الطلب', detail: String(err?.message ?? err) }, 500);
    }
  },
};

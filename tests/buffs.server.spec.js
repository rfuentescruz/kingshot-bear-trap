// KvK Buffs Planner, server side: the slot matching on its own, then the API over an in-memory database.
const { test, expect } = require('@playwright/test');
const fakeD1 = require('./d1');

const ORIGIN = 'https://kingshot.example';
const MONDAY = '2026-12-28', T0 = Date.parse(`${MONDAY}T00:00:00Z`), HOUR = 3600e3, DAY = 24 * HOUR;
let handle, signSession, buildSchedule, findConflicts, parseRoster;
test.beforeAll(async () => {
  ({ handle } = await import('../lib/app.js'));
  ({ signSession } = await import('../lib/http.js'));
  ({ buildSchedule, findConflicts } = await import('../lib/schedule.js'));
  ({ parseRoster } = await import('../lib/buffs.js'));
});
const times = (...slots) => Array.from({ length: 48 }, (_, i) => (slots.includes(i) ? '1' : '0')).join('');

test.describe('matching', () => {
  const R = (id, slots, extra = {}) => ({ id, buff: 'chief', slots: times(...slots), priority: 0, at: id, ...extra });

  test('moves people between times they ticked so everyone fits', () => {
    const r = buildSchedule({ requests: [R(1, [0, 1]), R(2, [0]), R(3, [1, 2])] });
    expect(r.unplaced).toEqual([]);
    expect(Object.fromEntries(r.assignments.map((a) => [a.id, a.slot]))).toEqual({ 1: 1, 2: 0, 3: 2 });
  });

  test('places as many players as is possible, never at a time they did not tick (500 random days against brute force)', () => {
    let seed = 7;
    const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let t = 0; t < 500; t++) {
      const requests = Array.from({ length: 2 + rnd(6) }, (_, i) => R(i + 1, Array.from({ length: 1 + rnd(3) }, () => rnd(5)), { priority: rnd(4) === 0 ? 1 : 0 }));
      const best = (i, used) => (i === requests.length ? 0 : Math.max(best(i + 1, used), ...[0, 1, 2, 3, 4]
        .filter((s) => requests[i].slots[s] === '1' && !used.includes(s)).map((s) => 1 + best(i + 1, [...used, s]))));
      const r = buildSchedule({ requests });
      expect(r.assignments.length).toBe(best(0, []));
      expect(new Set(r.assignments.map((a) => a.slot)).size).toBe(r.assignments.length);
      for (const a of r.assignments) expect(requests.find((q) => q.id === a.id).slots[a.slot]).toBe('1');
      // everyone left out is in a conflict with more players than times, and nobody else is reported as left out
      const groups = findConflicts({ requests, assigned: r.assignments });
      expect(groups.flatMap((g) => g.players).filter((id) => r.unplaced.includes(id)).sort()).toEqual([...r.unplaced].sort());
      for (const g of groups) { expect(g.fits).toBe(false); expect(g.players.length).toBeGreaterThan(g.slots.length); }
      expect(new Set(groups.flatMap((g) => g.players)).size).toBe(groups.flatMap((g) => g.players).length);
      // a chosen player only misses out if the chosen players alone can't all fit
      const chosen = requests.filter((q) => q.priority);
      if (chosen.some((q) => r.unplaced.includes(q.id))) expect(buildSchedule({ requests: chosen }).unplaced.length).toBeGreaterThan(0);
    }
  });

  test('the King\'s choice beats who answered first', () => {
    const requests = [R(1, [4]), R(2, [4])];
    expect(buildSchedule({ requests }).unplaced).toEqual([2]);
    requests[1].priority = 1;
    const r = buildSchedule({ requests });
    expect(r.unplaced).toEqual([1]);
    expect(findConflicts({ requests, assigned: r.assignments })).toEqual([{ buff: 'chief', slots: [4], players: [1, 2], fits: false, decided: true }]);
  });

  test('players who never answered fill what is left on the default buff, and pinned slots never move', () => {
    const r = buildSchedule({ requests: [R(1, [0]), R(2, [0], { buff: 'noble' })], leftovers: [{ id: 3 }, { id: 4 }, { id: 5 }], fixed: [{ id: 5, buff: 'chief', slot: 1 }], defaultBuff: 'chief', firstOpen: 0 });
    expect(r.assignments).toEqual([
      { id: 1, buff: 'chief', slot: 0, source: 'chosen' }, { id: 2, buff: 'noble', slot: 0, source: 'chosen' },
      { id: 3, buff: 'chief', slot: 2, source: 'leftover' }, { id: 4, buff: 'chief', slot: 3, source: 'leftover' },
    ]);
  });

  test('60 players who never answered get 48 slots, 12 are left out', () => {
    const r = buildSchedule({ requests: [], leftovers: Array.from({ length: 60 }, (_, i) => ({ id: i + 1 })), defaultBuff: 'chief' });
    expect(r.assignments).toHaveLength(48);
    expect(r.leftOut).toHaveLength(12);
  });
});

/* ---------- API ---------- */

function site() {
  const { DB, db, counts } = fakeD1();
  const env = { DB, SESSION_SECRET: 's', DISCORD_CLIENT_ID: 'c', DISCORD_CLIENT_SECRET: 'x', ADMIN_DISCORD_IDS: 'lando' };
  const visitor = (ip = '1.1.1.1') => {
    const jar = new Map();
    const call = async (method, path, body, headers = {}) => {
      const before = counts.queries;
      const res = await handle(new Request(`${ORIGIN}/api/buffs/${path}`, {
        method, body: method === 'GET' ? undefined : JSON.stringify(body || {}),
        headers: { 'cf-connecting-ip': ip, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(method === 'GET' ? {} : { 'content-type': 'application/json' }), ...headers },
      }), env);
      for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); jar.set(k, v); }
      if (!counts.together) expect(counts.queries - before).toBeLessThanOrEqual(50);          // the free plan's limit per request
      return { status: res.status, ...(await res.json()) };
    };
    const v = { get: (p) => call('GET', p), post: (p, b, h) => call('POST', p, b, h), put: (p, b) => call('PUT', p, b), patch: (p, b) => call('PATCH', p, b), del: (p, b) => call('DELETE', p, b), jar };
    v.discord = async (id, name = id) => {
      await DB.prepare('INSERT INTO users (id, name, created_at, last_login) VALUES (?1, ?2, 0, 0) ON CONFLICT DO NOTHING').bind(id, name).run();
      jar.set('ks_session', await signSession({ uid: id, name, exp: Date.now() + 90 * DAY }, env));
      return v;
    };
    return v;
  };
  return { env, db, counts, visitor };
}

const realNow = Date.now;
const at = (t) => { Date.now = () => t; };
test.afterEach(() => { Date.now = realNow; });

// Kingdom 2546 with a King, a roster, a KvK and everyone's links
async function ready(roster = 'ABC, Nines, 11111111\nABC, Raistlin\nXYZ, Jorgen\nXYZ, Winza') {
  at(T0 - 10 * HOUR);
  const s = site();
  const admin = await s.visitor('9.9.9.9').discord('lando');
  await admin.post('admin/kingdoms', { id: 2546 });
  const { code } = await admin.post('admin/kingdoms/2546/king');
  const king = await s.visitor('8.8.8.8').discord('king');
  expect((await king.post(`role/${code}/claim`)).status).toBe(200);
  await king.post('kingdom/2546/cycles', { start: MONDAY });
  await king.post('kingdom/2546/players', { text: roster });
  const state = await king.post('kingdom/2546/links');
  const by = (name) => state.players.find((p) => p.name === name);
  const join = async (name, pin = '1234', ip = `7.7.7.${state.players.indexOf(by(name))}`) => {
    const v = s.visitor(ip), p = by(name);
    const r = await v.post(`link/${p.code}/claim`, { alliance: p.alliance, name, pin });
    expect(r.step).toBe('in');
    return { ...v, code: p.code, id: p.id, answer: (day, buff, ...slots) => v.put(`link/${p.code}/days/${day}`, { buff, slots: times(...slots) }) };
  };
  return { ...s, admin, king, state, by, join, day: async (d) => (await king.get('kingdom/2546')).days[d - 1] };
}

test.describe('who runs a kingdom', () => {
  test('the admin seeds the first King with a one-time link', async () => {
    const s = site();
    const stranger = await s.visitor().discord('stranger');
    expect((await stranger.post('admin/kingdoms', { id: 2546 })).status).toBe(403);
    expect((await s.visitor().get('admin')).status).toBe(401);

    const admin = await s.visitor().discord('lando');
    await admin.post('admin/kingdoms', { id: 2546 });
    const { code } = await admin.post('admin/kingdoms/2546/king');
    expect(code).toMatch(/^[2-9A-HJKMNP-Z]{8}$/);
    expect(JSON.stringify(s.db.prepare('SELECT * FROM role_codes').all())).not.toContain(code);

    const anon = s.visitor('2.2.2.2');
    expect(await anon.get(`role/${code.toLowerCase()}`)).toMatchObject({ kingdom: 2546, role: 'king', user: null, replaces: null });
    expect((await anon.post(`role/${code}/claim`)).status).toBe(401);
    const king = await s.visitor().discord('king');
    expect((await king.get('kingdom/2546')).status).toBe(403);
    expect(await king.post(`role/${code}/claim`)).toMatchObject({ status: 200, role: 'king', kingdom: 2546 });
    expect((await king.get('kingdom/2546')).role).toBe('king');
    expect((await stranger.post(`role/${code}/claim`)).status).toBe(404);   // one use only
    expect((await king.get('me')).kingdoms).toEqual([{ id: 2546, role: 'king' }]);
  });

  test('the King hands over with a link, and keeps the crown until it is claimed', async () => {
    const { king, visitor, admin } = await ready();
    const { issued } = await king.post('kingdom/2546/codes', { role: 'king' });
    expect((await king.get('kingdom/2546')).status).toBe(200);
    const next = await visitor().discord('next');
    expect((await next.get(`role/${issued.code}`)).replaces).toBe('king');
    await next.post(`role/${issued.code}/claim`);
    expect((await next.get('kingdom/2546')).role).toBe('king');
    expect((await king.get('kingdom/2546')).status).toBe(403);
    expect((await admin.get('admin')).history.map((h) => [h.king, h.fromName])).toEqual([['next', 'king'], ['king', 'lando']]);
  });

  test('a cancelled, replaced or day-old King link does nothing, and an old King\'s spare links die with the handover', async () => {
    const { king, visitor } = await ready();
    const next = await visitor().discord('next');
    const issue = async (role) => (await king.post('kingdom/2546/codes', { role })).issued.code;
    const a = await issue('king'), b = await issue('king');
    expect((await next.get(`role/${a}`)).status).toBe(404);
    await king.del('kingdom/2546/codes/king');
    expect((await next.get(`role/${b}`)).status).toBe(404);
    const c = await issue('king');
    at(Date.now() + 25 * HOUR);
    expect((await next.get(`role/${c}`)).status).toBe(404);
    const spare = await issue('officer'), d = await issue('king');
    await next.post(`role/${d}/claim`);
    expect((await king.post(`role/${spare}/claim`)).status).toBe(404);
  });

  test('the admin can replace a King who left, and that King cannot block it', async () => {
    const { king, admin, visitor } = await ready();
    const { code } = await admin.post('admin/kingdoms/2546/king');
    await king.post('kingdom/2546/codes', { role: 'king' });
    await king.del('kingdom/2546/codes/king');
    const next = await visitor().discord('next');
    expect((await next.post(`role/${code}/claim`)).status).toBe(200);
    await admin.del('admin/kingdoms/2546/king');
    expect((await next.get('kingdom/2546')).status).toBe(403);
  });

  test('officers run schedules but cannot hand out roles', async () => {
    const { king, visitor } = await ready();
    const { issued } = await king.post('kingdom/2546/codes', { role: 'officer' });
    const o = await visitor().discord('officer');
    await o.post(`role/${issued.code}/claim`);
    expect((await o.post('kingdom/2546/days/1/generate')).status).toBe(200);
    expect((await o.post('kingdom/2546/codes', { role: 'king' })).status).toBe(403);
    expect((await o.post('kingdom/2546/cycles', { start: '2027-01-25' })).status).toBe(403);
    await king.del('kingdom/2546/officers/officer');
    expect((await o.get('kingdom/2546')).status).toBe(403);
  });

  test('one kingdom\'s King cannot touch another\'s', async () => {
    const { king, admin, visitor, by } = await ready();
    await admin.post('admin/kingdoms', { id: 1000 });
    const { code } = await admin.post('admin/kingdoms/1000/king');
    const other = await visitor().discord('other');
    await other.post(`role/${code}/claim`);
    await other.post('kingdom/1000/cycles', { start: MONDAY });
    expect((await other.get('kingdom/2546')).status).toBe(403);
    expect((await other.patch(`kingdom/1000/players/${by('Nines').id}`, { note: 'x' })).status).toBe(404);
    expect((await other.del(`kingdom/1000/players/${by('Nines').id}`)).status).toBe(404);
    expect((await king.get('kingdom/2546')).players).toHaveLength(4);
  });
});

test.describe('kings and officers without Discord', () => {
  const PW = 'correct horse 42', OTHER = 'another horse 77';
  // Kingdom 2546 whose King set a password instead of using Discord
  async function withPassword() {
    at(T0 - 10 * HOUR);
    const s = site();
    const admin = await s.visitor('9.9.9.9').discord('lando');
    await admin.post('admin/kingdoms', { id: 2546 });
    const kingLink = async () => (await admin.post('admin/kingdoms/2546/king')).code;
    const king = s.visitor('8.8.8.8');
    expect(await king.post(`role/${await kingLink()}/claim`, { name: 'Pat', password: PW })).toMatchObject({ status: 200, role: 'king' });
    const login = (v, name, password, kingdom = 2546) => v.post('login', { kingdom, name, password });
    return { ...s, admin, king, kingLink, login };
  }

  test('a King sets a password from the link, and signs in with it on another phone', async () => {
    const { king, visitor, login, db } = await withPassword();
    expect((await king.get('kingdom/2546')).me).toMatchObject({ name: 'Pat', password: true });
    const phone = visitor('3.3.3.3');
    expect((await phone.get('kingdom/2546')).status).toBe(401);
    expect(await login(phone, ' pat ', PW)).toMatchObject({ status: 200, kingdom: 2546 });
    expect(await phone.get('kingdom/2546')).toMatchObject({ status: 200, role: 'king', members: [{ name: 'Pat', password: 1 }] });
    expect(JSON.stringify([db.prepare('SELECT * FROM password_logins').all(), db.prepare('SELECT * FROM users').all()])).not.toContain(PW);
  });

  test('wrong kingdom, name or password all get the same answer', async () => {
    const { visitor, login } = await withPassword();
    const v = visitor('3.3.3.3');
    const replies = [await login(v, 'Pat', 'wrong horse 42'), await login(v, 'Nobody', PW), await login(v, 'Pat', PW, 1)];
    expect(new Set(replies.map((r) => JSON.stringify(r))).size).toBe(1);
    expect(replies[0].status).toBe(403);
    expect(v.jar.size).toBe(0);
  });

  test('guessing blocks the guesser for ten minutes, even many at once, and never the King', async () => {
    const { visitor, login, counts } = await withPassword();
    const bot = visitor('5.5.5.5');
    counts.together = true;
    const tries = await Promise.all(Array.from({ length: 25 }, (_, i) => login(bot, 'Pat', `wrong horse ${i}`)));
    counts.together = false;
    expect(tries.filter((r) => r.status === 403)).toHaveLength(10);
    expect((await login(bot, 'Pat', PW)).status).toBe(429);
    const king = visitor('3.3.3.3');
    for (let i = 0; i < 15; i++) expect((await login(king, 'Pat', PW)).status).toBe(200);     // right ones don't count
    at(Date.now() + 11 * 60e3);
    expect((await login(bot, 'Pat', PW)).status).toBe(200);
  });

  test('weak passwords are refused and leave the link unused', async () => {
    const { visitor, kingLink } = await withPassword();
    const code = await kingLink(), v = visitor('3.3.3.3');
    for (const password of ['short', '', 'aaaaaaaaaaaa']) expect((await v.post(`role/${code}/claim`, { name: 'Sam', password })).error).toBe('weak_password');
    expect((await v.post(`role/${code}/claim`, { name: ' ', password: PW })).error).toBe('bad_name');
    expect((await v.post(`role/${code}/claim`)).status).toBe(401);
    expect((await v.post(`role/${code}/claim`, { name: 'Sam', password: PW })).status).toBe(200);
  });

  test('changing the password signs out every other device', async () => {
    const { king, visitor, login } = await withPassword();
    const phone = visitor('3.3.3.3');
    await login(phone, 'Pat', PW);
    expect((await king.post('password', { current: 'not it at all', next: OTHER })).status).toBe(403);
    expect((await king.post('password', { current: PW, next: OTHER })).status).toBe(200);
    expect((await king.get('kingdom/2546')).status).toBe(200);
    expect((await phone.get('kingdom/2546')).status).toBe(401);
    expect((await login(phone, 'Pat', PW)).status).toBe(403);
    expect((await login(phone, 'Pat', OTHER)).status).toBe(200);
  });

  test('a King who forgot the password gets back in with a new King link, under the same name', async () => {
    const { king, visitor, kingLink, login } = await withPassword();
    const phone = visitor('3.3.3.3');
    expect((await phone.post(`role/${await kingLink()}/claim`, { name: 'Pat', password: OTHER })).status).toBe(200);
    expect((await phone.get('kingdom/2546')).members).toHaveLength(1);
    expect((await king.get('kingdom/2546')).status).toBe(401);                     // the old password's devices are out
    expect((await login(visitor('2.2.2.2'), 'Pat', PW)).status).toBe(403);
  });

  test('losing the role ends the password: handover, removal by the admin, removal by the King', async () => {
    const { king, admin, visitor, login } = await withPassword();
    const officer = visitor('4.4.4.4');
    const o = (await king.post('kingdom/2546/codes', { role: 'officer' })).issued.code;
    expect((await officer.post(`role/${o}/claim`, { name: 'Pat', password: OTHER })).error).toBe('name_taken');    // can't pose as the King
    expect((await officer.post(`role/${o}/claim`, { name: 'Olli', password: OTHER })).status).toBe(200);
    expect((await officer.post('kingdom/2546/codes', { role: 'king' })).status).toBe(403);
    const { members } = await king.get('kingdom/2546');
    await king.del(`kingdom/2546/officers/${encodeURIComponent(members.find((m) => m.name === 'Olli').id)}`);
    expect((await login(officer, 'Olli', OTHER)).status).toBe(403);

    // the crown goes to someone on Discord
    const next = await visitor('2.2.2.2').discord('next');
    await next.post(`role/${(await king.post('kingdom/2546/codes', { role: 'king' })).issued.code}/claim`);
    expect((await login(king, 'Pat', PW)).status).toBe(403);
    expect((await king.get('kingdom/2546')).status).toBe(401);
    expect((await admin.get('admin')).history.map((h) => h.king)).toEqual(['next', 'Pat']);
  });

  test('an officer with a password can take the crown and keep that password', async () => {
    const { king, visitor, login } = await withPassword();
    const heir = visitor('4.4.4.4');
    await heir.post(`role/${(await king.post('kingdom/2546/codes', { role: 'officer' })).issued.code}/claim`, { name: 'Olli', password: OTHER });
    expect((await heir.post(`role/${(await king.post('kingdom/2546/codes', { role: 'king' })).issued.code}/claim`)).status).toBe(200);
    expect(await heir.get('kingdom/2546')).toMatchObject({ role: 'king', members: [{ name: 'Olli', role: 'king' }] });
    expect((await login(visitor('2.2.2.2'), 'Olli', OTHER)).status).toBe(200);
    expect((await login(visitor('2.2.2.2'), 'Pat', PW)).status).toBe(403);
  });

  test('a password works for one kingdom, never for the admin pages or the Bear Trap planner, and signing out ends it', async () => {
    const { king, admin, env } = await withPassword();
    await admin.post('admin/kingdoms', { id: 1000 });
    const { code } = await admin.post('admin/kingdoms/1000/king');
    expect((await king.get(`role/${code}`)).user).toBe(null);
    expect((await king.post(`role/${code}/claim`)).status).toBe(401);
    expect((await king.get('admin')).status).toBe(403);
    const cookie = [...king.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const me = await handle(new Request(`${ORIGIN}/api/me`, { headers: { cookie } }), env);
    expect(await me.json()).toEqual({ user: null });
    const out = await handle(new Request(`${ORIGIN}/auth/logout`, { method: 'POST', headers: { cookie } }), env);
    expect(out.headers.getSetCookie().filter((c) => /Max-Age=0/.test(c)).map((c) => c.split('=')[0]).sort()).toEqual(['ks_pw', 'ks_session']);
  });
});

test.describe('roster and player links', () => {
  test('reads rosters pasted in different shapes', () => {
    const { rows, skipped } = parseRoster('Alliance,Name,ID\nABC, Nines, 12345678\n[XYZ] Dark Lord 87654321\n[XYZ] Agent 47\nABC\tTabby\t\n[QQQ] Ann, 5555\njust a name\nABC, Bad, id?');
    expect(rows.map((r) => [r.alliance, r.name, r.gameId])).toEqual([
      ['ABC', 'Nines', '12345678'], ['XYZ', 'Dark Lord', '87654321'], ['XYZ', 'Agent 47', null], ['ABC', 'Tabby', null], ['QQQ', 'Ann', '5555'],
    ]);
    expect(skipped).toHaveLength(2);
    expect(parseRoster('TAG\tNines').rows).toHaveLength(1);                                     // an alliance can be called TAG
    expect(parseRoster('Tag\tPlayer name\nABC\tNines').rows.map((r) => r.name)).toEqual(['Nines']);
  });

  test('pasting the roster again updates people instead of doubling them', async () => {
    const { king } = await ready();
    const r = await king.post('kingdom/2546/players', { text: 'XYZ, Nines Renamed, 11111111\nabc, raistlin\nABC, Newcomer\nABC, Newcomer' });
    expect(r.result).toMatchObject({ added: 1, updated: 1 });
    expect(r.players).toHaveLength(5);
    expect(r.players.find((p) => p.gameId === '11111111')).toMatchObject({ alliance: 'XYZ', name: 'Nines Renamed' });
  });

  test('a roster of 300 stays inside the free plan\'s query limit', async () => {
    const { king } = await ready(Array.from({ length: 300 }, (_, i) => `ABC, Player ${i}, ${10000000 + i}`).join('\n'));
    const r = await king.post('kingdom/2546/days/1/generate');
    expect(r.players).toHaveLength(300);
    expect(r.players.every((p) => p.code)).toBe(true);
    expect(r.days[0].slots).toHaveLength(48);
    expect(r.days[0].leftOut).toHaveLength(252);
  });

  test('a link opens only for its alliance and name, and never says whose it is', async () => {
    const { visitor, by } = await ready();
    const v = visitor(), { code } = by('Nines');
    const closed = await v.get(`link/${code}`);
    expect(closed).toEqual({ status: 200, step: 'claim', kingdom: 2546 });
    const wrong = await v.post(`link/${code}/claim`, { alliance: 'ABC', name: 'Raistlin', pin: '1234' });
    expect(wrong).toMatchObject({ status: 403, error: 'no_match' });
    expect(JSON.stringify(wrong)).not.toContain('Nines');
    expect((await v.post(`link/${code}/claim`, { alliance: 'ABC', name: 'Nines', pin: '12' })).error).toBe('bad_pin');
    expect((await v.post(`link/${code}/claim`, { alliance: '[abc]', name: '  nines ', pin: '1234' })).player).toEqual({ alliance: 'ABC', name: 'Nines' });
    expect((await v.get(`link/${code}`)).step).toBe('in');
  });

  test('someone else with the link cannot see or change anything without the PIN', async () => {
    const { visitor, join, king, by } = await ready();
    const nines = await join('Nines', '4321');
    await nines.answer(1, 'chief', 3, 4);
    const thief = visitor('6.6.6.6');
    expect(await thief.get(`link/${nines.code}`)).toEqual({ status: 200, step: 'pin', kingdom: 2546 });
    expect((await thief.put(`link/${nines.code}/days/1`, { buff: null, slots: times() })).status).toBe(401);
    expect((await thief.post(`link/${nines.code}/claim`, { alliance: 'ABC', name: 'Nines', pin: '9999' })).status).toBe(409);
    for (let i = 0; i < 4; i++) expect((await thief.post(`link/${nines.code}/unlock`, { pin: '0000' })).status).toBe(403);
    expect((await thief.post(`link/${nines.code}/unlock`, { pin: '0000' })).status).toBe(423);
    expect((await thief.post(`link/${nines.code}/unlock`, { pin: '4321' })).status).toBe(423);       // locked, even with the right PIN
    expect((await nines.get(`link/${nines.code}`)).step).toBe('in');                                // the player's own phone still works
    expect((await king.get('kingdom/2546')).players.find((p) => p.name === 'Nines').locked).toBe(true);

    // Reset PIN keeps the link and signs every device out; New link kills the old one
    await king.post(`kingdom/2546/players/${by('Nines').id}/reset`);
    expect((await nines.get(`link/${nines.code}`)).step).toBe('claim');
    const after = await king.post(`kingdom/2546/players/${by('Nines').id}/reset`, { newLink: true });
    expect((await nines.get(`link/${nines.code}`)).status).toBe(404);
    const again = after.players.find((p) => p.name === 'Nines');
    expect(again.answers[1].slots).toBe(times(3, 4));
    expect(again.code).not.toBe(nines.code);
  });

  test('many wrong tries at once still stop at five', async () => {
    const { visitor, join, counts } = await ready();
    const nines = await join('Nines', '4321');
    const v = visitor();
    counts.together = true;
    const tries = await Promise.all(Array.from({ length: 20 }, (_, i) => v.post(`link/${nines.code}/unlock`, { pin: String(1000 + i) })));
    expect(tries.filter((r) => r.status === 403 || (r.status === 423 && /Wrong PIN/.test(r.message))).length).toBeLessThanOrEqual(5);
  });

  test('guessing links gets a visitor blocked for ten minutes, not anyone else', async () => {
    const { visitor, by } = await ready();
    const bot = visitor('5.5.5.5');
    for (let i = 0; i < 30; i++) expect((await bot.get('link/ZZZZZZZZ')).status).toBe(404);
    expect((await bot.get(`link/${by('Nines').code}`)).status).toBe(429);
    expect((await visitor('4.4.4.4').get(`link/${by('Nines').code}`)).status).toBe(200);
    at(Date.now() + 11 * 60e3);
    expect((await bot.get(`link/${by('Nines').code}`)).status).toBe(200);
  });

  test('links last until the KvK ends, or 24 hours if the King asks', async () => {
    const { king, visitor, by } = await ready();
    await king.post('kingdom/2546/players', { text: 'ABC, Late' });
    const s = await king.post('kingdom/2546/links', { ttl: 'day' });
    const late = s.players.find((p) => p.name === 'Late');
    expect(s.players.find((p) => p.name === 'Nines').code).toBe(by('Nines').code);        // working links are left alone
    at(Date.now() + 25 * HOUR);
    expect((await visitor().get(`link/${late.code}`)).status).toBe(404);
    expect((await king.get('kingdom/2546')).players.find((p) => p.name === 'Late')).toMatchObject({ code: null, expired: true });
    expect((await visitor().get(`link/${by('Nines').code}`)).status).toBe(200);
    at(T0 + 5 * DAY);
    expect((await visitor().get(`link/${by('Nines').code}`)).status).toBe(404);
  });

  test('a player cookie is not a Discord session, and requests from other sites are refused', async () => {
    const { join, king } = await ready();
    const nines = await join('Nines');
    const token = [...nines.jar.values()][0];
    nines.jar.set('ks_session', token);
    expect((await nines.get('kingdom/2546')).status).toBe(401);
    expect((await king.post('kingdom/2546/days/1/generate', {}, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await king.post('kingdom/2546/days/1/generate', {}, { 'content-type': 'text/plain' })).status).toBe(415);
  });
});

test.describe('answers and schedules', () => {
  test('a day goes from answers to draft to published', async () => {
    const { join, king, day } = await ready();
    const nines = await join('Nines'), rai = await join('Raistlin'), jor = await join('Jorgen');
    await nines.answer(1, 'chief', 0, 1);
    await nines.answer(1, 'chief', 0);                              // editing is fine until the schedule is made
    await rai.answer(1, 'chief', 0, 1);
    await jor.answer(1, null);                                      // doesn't need a buff
    expect((await nines.answer(1, 'chief')).error).toBe('no_times');
    expect((await nines.answer(3, 'chief', 5)).error).toBe('no_buffs');

    await king.post('kingdom/2546/days/1/generate');
    const d = await day(1);
    const who = (s) => [s.playerId, s.slot, s.source];
    expect(d.slots.map(who)).toEqual([[nines.id, 0, 'chosen'], [rai.id, 1, 'chosen'], [expect.any(Number), 2, 'leftover']]);   // Winza never answered; Jorgen opted out
    expect(d.conflicts).toEqual([]);

    // draft: locked, and players can't see it yet
    expect((await nines.answer(1, 'chief', 7)).error).toBe('generated');
    let mine = (await nines.get(`link/${nines.code}`)).days[0];
    expect(mine).toMatchObject({ made: true, published: false, mine: null, slots: [] });
    await king.post('kingdom/2546/days/1/publish');
    mine = (await nines.get(`link/${nines.code}`)).days[0];
    expect(mine.mine).toEqual({ buff: 'chief', slot: 0, was: null });
    expect(mine.slots.map((s) => s.name)).toEqual(['Nines', 'Raistlin', 'Winza']);

    // redo takes it back to a draft; reopening lets players answer again
    await king.post('kingdom/2546/days/1/generate');
    expect((await nines.get(`link/${nines.code}`)).days[0].published).toBe(false);
    await king.post('kingdom/2546/days/1/reopen');
    expect((await nines.answer(1, 'chief', 7)).status).toBe(200);
    expect((await day(1)).slots).toEqual([]);
  });

  test('real conflicts go to the King with everyone who could give way, and the King\'s pick sticks', async () => {
    const { join, king, day, by } = await ready();
    const [a, b, c] = [await join('Nines'), await join('Raistlin'), await join('Jorgen')];
    at(Date.now() + 1); await a.answer(1, 'chief', 10, 11);
    at(Date.now() + 1); await b.answer(1, 'chief', 10, 11);
    at(Date.now() + 1); await c.answer(1, 'chief', 11);
    at(Date.now() + 1); await a.answer(1, 'chief', 11, 10);         // editing doesn't lose Nines' place
    await king.patch(`kingdom/2546/players/${by('Jorgen').id}`, { note: '300 days of speedups' });
    await king.post('kingdom/2546/days/1/generate');
    let d = await day(1);
    expect(d.conflicts).toEqual([{ buff: 'chief', slots: [10, 11], players: expect.arrayContaining([a.id, b.id, c.id]), fits: false, decided: false }]);
    expect(d.slots.some((s) => s.playerId === c.id)).toBe(false);
    await king.post('kingdom/2546/days/1/choose', { playerId: c.id });
    await king.post('kingdom/2546/days/1/choose', { playerId: b.id });
    d = await day(1);
    expect(d.slots.filter((s) => s.source === 'chosen').map((s) => [s.playerId, s.slot])).toEqual([[b.id, 10], [c.id, 11]]);
    expect(d.conflicts[0].decided).toBe(true);
    expect(JSON.stringify(await a.get(`link/${a.code}`))).not.toContain('speedups');   // notes never reach players
  });

  test('pins, manual moves and appointed slots survive a redo; nobody gets two buffs in a day', async () => {
    const { join, king, day } = await ready();
    const a = await join('Nines'), b = await join('Raistlin');
    await a.answer(1, 'chief', 0, 1); await b.answer(1, 'chief', 0, 1);
    await king.post('kingdom/2546/days/1/generate');
    await king.put('kingdom/2546/days/1/assign', { buff: 'noble', slot: 20, playerId: a.id });
    let d = await day(1);
    expect(d.slots.filter((s) => s.playerId === a.id)).toEqual([{ buff: 'noble', slot: 20, playerId: a.id, source: 'manual', pinned: true, appointed: false }]);
    const bs = d.slots.find((s) => s.playerId === b.id);
    await king.put('kingdom/2546/days/1/appointed', { buff: 'chief', slot: bs.slot, on: true });
    await king.post('kingdom/2546/days/1/generate');
    d = await day(1);
    expect(d.slots.find((s) => s.playerId === a.id)).toMatchObject({ buff: 'noble', slot: 20 });
    expect(d.slots.find((s) => s.playerId === b.id)).toMatchObject({ slot: bs.slot, appointed: true });
    expect(new Set(d.slots.map((s) => s.playerId)).size).toBe(d.slots.length);
    await king.put('kingdom/2546/days/1/cancel', { buff: 'noble', slot: 20 });
    expect((await day(1)).slots.some((s) => s.playerId === a.id)).toBe(false);
  });

  // Nines at 00:00, Raistlin at 00:30, both published; Jorgen and Winza never answered and follow them
  async function published() {
    const s = await ready();
    const a = await s.join('Nines'), b = await s.join('Raistlin');
    await a.answer(1, 'chief', 0); await b.answer(1, 'chief', 1);
    const put = (what, body) => s.king.put(`kingdom/2546/days/1/${what}`, body);
    await s.king.post('kingdom/2546/days/1/generate');
    await s.king.post('kingdom/2546/days/1/publish');
    const sees = async (p) => { const d = (await p.get(`link/${p.code}`)).days[0]; return { mine: d.mine, cancelled: d.cancelled }; };
    const order = async () => Object.fromEntries((await s.day(1)).slots.map((x) => [s.state.players.find((p) => p.id === x.playerId)?.name || x.playerId, `${x.buff} ${x.slot}`]));
    return { ...s, a, b, put, sees, order };
  }

  test('moving into a taken slot swaps the two, stays published, and tells both players', async () => {
    const { a, b, put, sees, order, day, king } = await published();
    await put('appointed', { buff: 'chief', slot: 0, on: true });
    expect((await put('move', { buff: 'chief', slot: 0, toSlot: 1 })).status).toBe(200);
    expect(await order()).toMatchObject({ Nines: 'chief 1', Raistlin: 'chief 0' });
    const d = await day(1);
    expect(d.publishedAt).toBeTruthy();
    expect(d.slots.slice(0, 2).map((s) => [s.pinned, s.appointed])).toEqual([[true, false], [true, false]]);     // both have to be appointed again
    expect(await sees(a)).toEqual({ mine: { buff: 'chief', slot: 1, was: { buff: 'chief', slot: 0 } }, cancelled: null });
    expect((await sees(b)).mine).toEqual({ buff: 'chief', slot: 0, was: { buff: 'chief', slot: 1 } });
    await put('move', { buff: 'chief', slot: 1, toSlot: 30 });
    expect((await sees(a)).mine.was).toEqual({ buff: 'chief', slot: 0 });                                          // still the time they first saw
    await put('move', { buff: 'chief', slot: 30, toSlot: 1 }); await put('move', { buff: 'chief', slot: 1, toSlot: 0 });
    expect((await sees(a)).mine).toEqual({ buff: 'chief', slot: 0, was: null });                                   // back where they started
    expect((await put('move', { buff: 'chief', slot: 40, toSlot: 2 })).error).toBe('empty');
    await king.post('kingdom/2546/days/1/generate');
    expect(await order()).toMatchObject({ Nines: 'chief 0', Raistlin: 'chief 1' });
  });

  test('moves on a draft are not announced as changes', async () => {
    const { join, king, day } = await ready();
    const a = await join('Nines'); await a.answer(1, 'chief', 0);
    await king.post('kingdom/2546/days/1/generate');
    await king.put('kingdom/2546/days/1/move', { buff: 'chief', slot: 0, toSlot: 20 });
    await king.post('kingdom/2546/days/1/publish');
    expect((await a.get(`link/${a.code}`)).days[0].mine).toEqual({ buff: 'chief', slot: 20, was: null });
    expect((await day(1)).slots.find((s) => s.playerId === a.id).pinned).toBe(true);
  });

  test('nobody can be moved into a time that has gone by', async () => {
    const { put, order } = await published();
    at(T0 + 40 * 60e3);                                             // 00:40: slot 0 is over, slot 1 is running
    expect((await put('move', { buff: 'chief', slot: 1, toSlot: 0 })).error).toBe('past');
    expect((await put('move', { buff: 'chief', slot: 0, toSlot: 1 })).error).toBe('past');         // the swap would send Raistlin back
    expect((await put('move', { buff: 'chief', slot: 0, toSlot: 25 })).status).toBe(200);          // a no-show gets a later time
    expect(await order()).toMatchObject({ Nines: 'chief 25', Raistlin: 'chief 1' });
  });

  test('a cancelled player is told, stays out of a redo, and can be put back', async () => {
    const { a, put, sees, order, day, king } = await published();
    await put('cancel', { buff: 'chief', slot: 0 });
    expect(await sees(a)).toEqual({ mine: null, cancelled: { buff: 'chief', slot: 0 } });
    expect((await day(1)).cancelled).toEqual([{ playerId: a.id, buff: 'chief', slot: 0 }]);
    expect((await day(1)).conflicts).toEqual([]);
    await king.post('kingdom/2546/days/1/generate');
    expect(await order()).not.toHaveProperty('Nines');
    await put('cancel', { buff: 'chief', slot: 1 });
    await king.post('kingdom/2546/days/1/restore', { playerId: a.id });
    const d = await day(1), taken = d.slots.find((s) => s.slot === 0);
    if (taken.playerId !== a.id) expect(d.slots.some((s) => s.playerId === a.id)).toBe(false);     // someone else had it by then
    expect(d.cancelled.map((x) => x.playerId)).not.toContain(a.id);
    // reopening answers is a clean start
    await king.post('kingdom/2546/days/1/reopen');
    expect((await day(1)).cancelled).toEqual([]);
  });

  test('putting someone back right away returns their old time', async () => {
    const { a, put, sees, king } = await published();
    await put('cancel', { buff: 'chief', slot: 0 });
    await king.post('kingdom/2546/days/1/restore', { playerId: a.id });
    expect((await sees(a)).mine).toMatchObject({ buff: 'chief', slot: 0 });
    expect((await king.post('kingdom/2546/days/1/restore', { playerId: a.id })).error).toBe('not_cancelled');
  });

  test('changing a published day\'s buff keeps every time, except slots appointed or already taken on the new buff', async () => {
    const { a, b, put, sees, order, king, day } = await published();
    const w = (await day(1)).slots.find((s) => s.slot === 3).playerId;
    await put('assign', { buff: 'noble', slot: 1, playerId: w });
    await put('appointed', { buff: 'chief', slot: 2, on: true });
    const r = await king.patch('kingdom/2546/days/1', { buff: 'noble' });
    expect(r.days[0]).toMatchObject({ buff: 'noble', publishedAt: expect.any(Number) });
    expect(r.days[0].slots.map((s) => `${s.buff} ${s.slot}`).sort()).toEqual(['chief 1', 'chief 2', 'noble 0', 'noble 1']);
    expect((await sees(a)).mine).toEqual({ buff: 'noble', slot: 0, was: { buff: 'chief', slot: 0 } });
    expect((await sees(b)).mine).toEqual({ buff: 'chief', slot: 1, was: null });
    expect(r.players.find((p) => p.id === a.id).answers[1].buff).toBe('noble');                    // so a redo agrees
    await king.patch('kingdom/2546/days/1', { buff: 'chief' });
    expect((await sees(a)).mine).toEqual({ buff: 'chief', slot: 0, was: null });
    expect((await king.patch('kingdom/2546/days/1', { buff: null })).error).toBe('generated');
    expect(Object.keys(await order())).toHaveLength(4);
  });

  test('changing the buff while answers are open takes everyone who had the default along', async () => {
    const { join, king } = await ready();
    const a = await join('Nines'), b = await join('Raistlin');
    await a.answer(1, 'chief', 5); await b.answer(1, 'field', 5);
    await king.patch('kingdom/2546/days/1', { buff: 'noble' });
    expect((await a.get(`link/${a.code}`)).days[0].answer.buff).toBe('noble');
    expect((await b.get(`link/${b.code}`)).days[0].answer.buff).toBe('field');
  });

  test('typing someone in gives them the slot, a place on the roster and, if asked, a link', async () => {
    const { king, visitor, put, order } = await published();
    let r = await put('assign', { buff: 'chief', slot: 30, player: { alliance: '[NEW]', name: ' Zed ' } });
    const zed = r.players.find((p) => p.name === 'Zed');
    expect(zed).toMatchObject({ alliance: 'NEW', code: null });
    expect(r.days[0].slots.find((s) => s.slot === 30)).toMatchObject({ playerId: zed.id, pinned: true });
    r = await king.post('kingdom/2546/links', { ids: [zed.id] });
    const v = visitor('3.3.3.3');
    const seen = await v.post(`link/${r.players.find((p) => p.name === 'Zed').code}/claim`, { alliance: 'new', name: 'zed', pin: '1234' });
    expect(seen.days[0].mine).toEqual({ buff: 'chief', slot: 30, was: null });
    // typing a name that's already on the roster uses that player, and moves them
    r = await put('assign', { buff: 'chief', slot: 35, player: { alliance: 'abc', name: 'nines' } });
    expect(r.players).toHaveLength(5);
    expect(await order()).toMatchObject({ Nines: 'chief 35' });
    expect((await put('assign', { buff: 'chief', slot: 36, player: { alliance: '', name: 'X' } })).error).toBe('bad_player');
  });

  test('the King can build a day by hand before anyone answers, even one with no default buff', async () => {
    const { king, by, day } = await ready();
    await king.put('kingdom/2546/days/3/assign', { buff: 'noble', slot: 5, playerId: by('Nines').id });
    await king.put('kingdom/2546/days/3/assign', { buff: 'noble', slot: 6, player: { alliance: 'NEW', name: 'Zed' } });
    await king.put('kingdom/2546/days/3/move', { buff: 'noble', slot: 5, toSlot: 6 });
    expect((await king.post('kingdom/2546/days/3/publish')).error).toBe('not_generated');
    await king.post('kingdom/2546/days/3/generate');
    const d = await day(3);
    expect(d.slots.map((s) => [s.buff, s.slot, s.playerId === by('Nines').id])).toEqual([['noble', 5, false], ['noble', 6, true]]);
    expect(d.leftOut).toEqual([]);
    expect((await king.post('kingdom/2546/days/3/publish')).status).toBe(200);
    expect((await king.post('kingdom/2546/days/2/generate')).days[1].slots).toHaveLength(5);        // Zed is on the roster now
  });

  test('redoing a day that has begun leaves the past alone and only fills times still to come', async () => {
    const { join, king, day } = await ready();
    const a = await join('Nines');
    await a.answer(1, 'chief', 0);
    await king.post('kingdom/2546/days/1/generate');
    const before = (await day(1)).slots;
    at(T0 + 10 * HOUR + 60e3);                                      // 10:01, so 10:30 (slot 21) is the first one left
    await king.post('kingdom/2546/players', { text: 'ABC, Late' });
    await king.post('kingdom/2546/days/1/generate');
    const d = await day(1);
    expect(d.slots.slice(0, before.length).map((s) => [s.playerId, s.slot])).toEqual(before.map((s) => [s.playerId, s.slot]));
    expect(d.slots.at(-1).slot).toBe(21);
    at(T0 + DAY);
    expect((await king.post('kingdom/2546/days/1/generate')).error).toBe('day_over');
  });

  test('each KvK starts clean with the same roster', async () => {
    const { king, join, by } = await ready();
    const a = await join('Nines'); await a.answer(1, 'chief', 0);
    await king.patch(`kingdom/2546/players/${by('Nines').id}`, { note: 'whale' });
    expect((await king.post('kingdom/2546/cycles', { start: '2027-01-26' })).error).toBe('bad_date');
    expect((await king.post('kingdom/2546/cycles', { start: MONDAY })).error).toBe('exists');
    const s = await king.post('kingdom/2546/cycles', { start: '2027-01-25' });
    expect(s.players).toHaveLength(4);
    expect(s.players.find((p) => p.name === 'Nines')).toMatchObject({ note: '', code: null, answers: {} });
    expect(s.days.map((d) => d.buff)).toEqual(['chief', 'chief', null, 'noble', 'chief']);
  });

  test('sharing: off by default, public shows published days only, share links expire', async () => {
    const { king, visitor, state } = await ready();
    const v = visitor();
    expect((await v.get('view/2546')).status).toBe(404);
    await king.put('kingdom/2546/public', { on: true });
    await king.post('kingdom/2546/days/1/generate');
    expect((await v.get('view/2546')).days[0].slots).toEqual([]);
    await king.post('kingdom/2546/days/1/publish');
    const seen = await v.get('view/2546');
    expect(seen.days[0].slots).toHaveLength(4);
    expect(Object.keys(seen.days[0].slots[0]).sort()).toEqual(['alliance', 'buff', 'name', 'slot']);
    await king.put('kingdom/2546/public', { on: false });
    expect((await v.get('view/2546')).status).toBe(404);

    const { shares } = await king.post('kingdom/2546/shares', { hours: 24 });
    expect((await v.get(`share/${shares[0].code}`)).days[0].slots).toHaveLength(4);
    expect((await v.get(`share/${state.players[0].code}`)).status).toBe(404);             // a player link is not a share link
    at(Date.now() + 25 * HOUR);
    expect((await v.get(`share/${shares[0].code}`)).status).toBe(404);
  });
});

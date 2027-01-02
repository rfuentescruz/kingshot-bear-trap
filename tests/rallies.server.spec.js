// KvK Rally Command, server side: the timing sums, then shared boards over an in-memory database.
const { test, expect } = require('@playwright/test');
const fakeD1 = require('./d1');

const ORIGIN = 'https://kingshot.example', SEC = 1000;
const NOW = Date.parse('2027-01-02T14:05:00Z');
let core, handle;
test.beforeAll(async () => { core = await import('../rallies/core.js'); ({ handle } = await import('../lib/app.js')); });

const at = (hms, day = '2027-01-02') => Date.parse(`${day}T${hms}Z`);
const refusal = (fn) => { try { fn(); } catch (e) { return e instanceof core.OpError ? e.message : `threw ${e}`; } return null; };
// A board with leaders [name, march to castle, group] on our side and [name, march] on theirs
function board(allies, enemies = []) {
  let s = core.blank('Test');
  s = core.apply(s, { type: 'group', id: 'g2', name: 'Second' }, NOW);
  for (const [name, castle, group = 'g1'] of allies) s = core.apply(s, { type: 'leader', side: 'ally', id: name, name, march: { castle }, group }, NOW);
  for (const [name, castle] of enemies) s = core.apply(s, { type: 'leader', side: 'enemy', id: name, name, march: { castle } }, NOW);
  return s;
}
const call = (s, over = {}, now = NOW) => core.apply(s, { type: 'call', id: 'c1', target: 'castle', group: 'g1', leaders: s.allies.map((l) => l.id), mode: 'open', at: now + 15 * SEC, ...over }, now);

test.describe('timing', () => {
  test('the slowest march opens first, and everyone lands in the same second', () => {
    const s = call(board([['Near', 20], ['Far', 65], ['Mid', 41]]));
    expect(core.callText(s.rallies, 'castle', 'Main')).toBe('Castle rally, Main. Open at (UTC):\n14:05:15 Far\n14:05:39 Mid\n14:06:00 Near\nLands 14:11:20');
  });

  test('always lands together and never opens before the chosen time (500 random groups)', () => {
    let seed = 3;
    const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let i = 0; i < 500; i++) {
      const leaders = Array.from({ length: 1 + rnd(12) }, (_, k) => ({ id: `l${k}`, name: `L${k}`, march: { castle: 1 + rnd(600) } }));
      const t = core.nextSecond(NOW + rnd(100000)), p = core.plan(leaders, 'castle', 'open', t);
      expect(new Set(p.marches.map((m) => core.landsAt(m)))).toEqual(new Set([p.land]));
      expect(Math.min(...p.marches.map((m) => m.open))).toBe(t);
      expect(p.marches.every((m) => m.open % SEC === 0)).toBe(true);
      expect(p.marches.length).toBe(leaders.length);
      const q = core.plan(leaders, 'castle', 'land', t);
      expect(new Set(q.marches.map((m) => core.landsAt(m)))).toEqual(new Set([t]));
    }
  });

  test('a call between two seconds rounds up, so what is copied is what is stored', () => {
    const s = call(board([['A', 30], ['B', 40]]), {}, NOW + 412);
    expect(s.rallies.map((r) => core.fmtClock(r.open))).toEqual(['14:05:16', '14:05:26']);
    expect(s.rallies.every((r) => r.open % SEC === 0)).toBe(true);
  });

  test('landing at a set time works back to when each leader opens, and says so when it is too late', () => {
    const s = board([['A', 30], ['B', 45]]);
    expect(call(s, { mode: 'land', at: at('14:15:00') }).rallies.map((r) => [r.name, core.fmtClock(r.open)])).toEqual([['B', '14:09:15'], ['A', '14:09:30']]);
    expect(refusal(() => call(s, { mode: 'land', at: at('14:10:00') }))).toBe('That\u2019s too soon. B would have had to open at 14:04:15.');
  });

  test('times read the way people type them on a number pad', () => {
    expect(['45', '90', '437', '4:37', '4.37', '0:05', '12:00', '0:75'].map(core.parseSpan)).toEqual([45, 90, 277, 277, 277, 5, 720, 75]);
    expect(['', '0', '3', '0:037', '120', '0437', '12345', 'x'].map(core.fillSpan)).toEqual(['', '0', '0:03', '0:37', '1:20', '4:37', '12:34', '']);
    expect(['1', '14', '140', '140530', '9', '14:05:301'].map(core.fillClock)).toEqual(['1', '14', '14:0', '14:05:30', '09', '14:05:30']);
    expect(['', 'abc', '475', '4:75', '-3', '4:3'].map(core.parseSpan)).toEqual([null, null, null, null, null, null]);
    expect(['1405', '140530', '14:05:30', '9:30'].map((v) => new Date(core.parseClock(v, NOW)).toISOString().slice(0, 19))).toEqual(['2027-01-02T14:05:00', '2027-01-02T14:05:30', '2027-01-02T14:05:30', '2027-01-02T09:30:00']);
    expect(['2405', '1460', '99', ''].map((v) => core.parseClock(v, NOW))).toEqual([null, null, null, null]);
    // either side of midnight, it's the nearest one
    expect(core.parseClock('000010', at('23:59:50'))).toBe(at('00:00:10', '2027-01-03'));
    expect(core.parseClock('235950', at('00:00:10'))).toBe(at('23:59:50', '2027-01-01'));
  });
});

test.describe('changes to a board', () => {
  test('an enemy rally lands when its timer runs out plus its march, and tracking it again corrects it', () => {
    let s = board([], [['Foe', 52]]);
    const track = (id, left) => { s = core.apply(s, { type: 'track', id, target: 'castle', leader: 'Foe', leaves: NOW + left * SEC }, NOW); };
    track('r1', 277);
    expect(core.fmtClock(core.landsAt(s.rallies[0]))).toBe('14:10:29');                // 4:37 + 0:52
    track('r2', 275);                                                                  // a second commander spots the same rally
    expect(s.rallies.map((r) => [r.id, core.fmtClock(core.landsAt(r))])).toEqual([['r2', '14:10:27']]);
    expect(refusal(() => track('r3', 400))).toBe('A rally waits 5:00 at most.');
    track('r4', -30);                                                                  // spotted while it's already marching
    expect(core.landsAt(s.rallies[0])).toBe(NOW + 22 * SEC);
  });

  test('an enemy can be tracked before anyone knows who it is or how long they march', () => {
    let s = board([]);
    const op = (o, now = NOW) => { s = core.apply(s, o, now); };
    op({ type: 'track', id: 'a', target: 'castle', leader: 'x1', name: '', leaves: NOW + 300 * SEC });
    op({ type: 'track', id: 'b', target: 'castle', leader: 'x2', name: '', leaves: NOW + 310 * SEC });
    expect(s.rallies.map((r) => [r.name, r.march])).toEqual([['Enemy 1', null], ['Enemy 2', null]]);
    expect(core.etaText(s.rallies, NOW)).toBe('Enemy rallies on the castle. Times are UTC:\n14:10:00 (in 5:00) - Enemy 1 marches, ETA TBD\n14:10:10 (in 5:10) - Enemy 2 marches, ETA TBD');
    expect(core.etaText(s.rallies, NOW + 305 * SEC)).toContain('\n14:10:00 (0:05 ago) - Enemy 1 marched, ETA TBD\n14:10:10 (in 0:05) - Enemy 2 marches, ETA TBD');
    const one = (t) => core.oneEta(s.rallies[0], t), top = 'Enemy rally on the castle\n';
    expect(one(NOW)).toBe(`${top}Enemy 1 - marches in 5:00. ETA TBD`); expect(one(NOW + 312 * SEC)).toBe(`${top}Enemy 1 - marched 0:12 ago. ETA TBD`);
    op({ type: 'identify', id: 'a', name: 'Vex' }); op({ type: 'leader', side: 'enemy', id: 'x1', march: { castle: 34 } });
    expect(one(NOW)).toBe(`${top}Vex - marches in 5:00. ETA 14:10:34 UTC`); expect(one(NOW + 312 * SEC)).toBe(`${top}Vex - marching. ETA 14:10:34 UTC`);
    expect(core.fmtClock(core.landsAt(s.rallies[0]))).toBe('14:10:34');
    op({ type: 'identify', id: 'b', name: ' vex ' });                                  // the same rally, tracked twice: the first one stays
    expect(s.rallies.map((r) => r.id)).toEqual(['a']); expect(s.enemies.map((l) => l.name)).toEqual(['Vex']);
    op({ type: 'track', id: 'c', target: 'castle', leader: 'x3', name: 'VEX', leaves: NOW + 700 * SEC }, NOW + 400 * SEC);
    expect(s.rallies.map((r) => [r.leader, r.march]).at(-1)).toEqual(['x1', 34]);       // known by name, march time and all
    op({ type: 'track', id: 'd', target: 'castle', leader: 'x4', name: '', leaves: NOW + 700 * SEC }, NOW + 400 * SEC);
    expect(core.active(s, NOW + 990 * SEC).map((r) => r.id)).toEqual(['d']);            // it stays for five minutes once it has left, waiting for a march time
    op({ type: 'title', title: 'x' }, NOW + 1200 * SEC); expect(s.enemies.map((l) => l.name)).toEqual(['Vex']);
  });

  test('the same leader can have another rally once the last one has landed, or on another target', () => {
    let s = core.apply(board([], [['Foe', 50]]), { type: 'towers', on: true }, NOW);
    s = core.apply(s, { type: 'leader', side: 'enemy', id: 'Foe', march: { north: 30 } }, NOW);
    s = core.apply(s, { type: 'track', id: 'a', target: 'castle', leader: 'Foe', leaves: NOW }, NOW);
    s = core.apply(s, { type: 'track', id: 'b', target: 'north', leader: 'Foe', leaves: NOW }, NOW);
    expect(s.rallies.map((r) => r.id)).toEqual(['a', 'b']);
    s = core.apply(s, { type: 'track', id: 'c', target: 'castle', leader: 'Foe', leaves: NOW + 300 * SEC }, NOW + 55 * SEC);
    expect(s.rallies.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(core.apply(s, { type: 'title', title: 'x' }, NOW + 200 * SEC).rallies.map((r) => r.id)).toEqual(['c']);     // long landed: dropped
  });

  test('correcting a march time moves the rallies already on their way', () => {
    let s = core.apply(board([], [['Foe', 50]]), { type: 'track', id: 'a', target: 'castle', leader: 'Foe', leaves: NOW }, NOW);
    s = core.apply(s, { type: 'leader', side: 'enemy', id: 'Foe', march: { castle: 58 } }, NOW);
    expect(core.landsAt(s.rallies[0])).toBe(NOW + 58 * SEC);
  });

  test('calling again replaces only the leaders who are in the new call', () => {
    let s = call(board([['A', 30], ['B', 40], ['C', 50]]));
    s = call(s, { id: 'c2', leaders: ['A', 'B'] }, NOW + 20 * SEC);
    expect(s.rallies.map((r) => [r.call, r.name])).toEqual([['c1', 'C'], ['c2', 'B'], ['c2', 'A']]);
  });

  test('sending any change twice does no harm', () => {
    const s = board([['A', 30], ['B', 40]], [['Foe', 50]]);
    const ops = [{ type: 'call', id: 'c9', target: 'castle', group: 'g1', leaders: ['A', 'B'], mode: 'open', at: NOW + 15 * SEC }, { type: 'track', id: 't9', target: 'castle', leader: 'Foe', leaves: NOW + 90 * SEC },
      { type: 'group', id: 'g3', name: 'Third' }, { type: 'leader', side: 'ally', id: 'D', name: 'D', march: { castle: 20 }, group: 'g3' }, { type: 'move', ids: ['A', 'D'], group: 'g3' }, { type: 'retime', id: 'c9-0', open: NOW + 17 * SEC }, { type: 'cancel', ids: ['t9'] }, { type: 'leaderRemove', side: 'enemy', id: 'Foe' }, { type: 'groupRemove', id: 'g2' }];
    let once = s, twice = s;
    for (const op of ops) { once = core.apply(once, op, NOW); twice = core.apply(core.apply(twice, op, NOW), op, NOW); }
    expect(twice).toEqual(once);
  });

  test('a leader is in one group at a time, and stays on the board when the group goes', () => {
    let s = board([['A', 30], ['B', 40], ['C', 50, 'g2']]);
    const groups = () => s.allies.map((l) => l.group);
    s = core.apply(s, { type: 'move', ids: ['A', 'C', 'gone'], group: 'g2' }, NOW); expect(groups()).toEqual(['g2', 'g1', 'g2']);
    s = core.apply(s, { type: 'move', ids: ['A'], group: null }, NOW); expect(groups()).toEqual([null, 'g1', 'g2']);
    s = core.apply(s, { type: 'move', ids: ['B'], group: 'no such group' }, NOW); expect(groups()).toEqual([null, null, 'g2']);
    s = core.apply(s, { type: 'groupRemove', id: 'g2' }, NOW); expect(groups()).toEqual([null, null, null]);
  });

  test('enemy ETAs for chat come soonest first, and name the target only when there are several', () => {
    let s = core.apply(board([], [['Late', 50], ['Soon', 20]]), { type: 'towers', on: true }, NOW);
    s = core.apply(s, { type: 'leader', side: 'enemy', id: 'Soon', march: { north: 40 } }, NOW);
    const track = (id, leader, target, left) => { s = core.apply(s, { type: 'track', id, leader, target, leaves: NOW + left * SEC }, NOW); };
    track('a', 'Late', 'castle', 60); track('b', 'Soon', 'castle', 30);
    expect(core.etaText(s.rallies, NOW)).toBe('Enemy rallies on the castle. They hit at (UTC):\n14:05:50 (in 0:50) - Soon\n14:06:50 (in 1:50) - Late');
    track('c', 'Soon', 'north', 0);
    expect(core.etaText(s.rallies, NOW)).toBe('Enemy rallies. They hit at (UTC):\n14:05:40 (in 0:40) - Soon, North Tower\n14:05:50 (in 0:50) - Soon, castle\n14:06:50 (in 1:50) - Late, castle');
  });

  test('a cancelled call can be brought back as it was', () => {
    const s = call(board([['A', 30], ['B', 40]]));
    const gone = core.apply(s, { type: 'cancel', ids: s.rallies.map((r) => r.id) }, NOW);
    expect(gone.rallies).toEqual([]);
    expect(core.apply(gone, { type: 'restore', rallies: s.rallies }, NOW).rallies).toEqual(s.rallies);
  });

  test('rallies always open on a whole second, so the timers tick together', () => {
    let s = board([]); s = core.apply(s, { type: 'track', id: 'f1', target: 'castle', leader: 'x', name: 'Vex', leaves: NOW + 100789 }, NOW);
    expect(core.leavesAt(s.rallies[0])).toBe(core.thisSecond(NOW + 100789)); expect(s.rallies[0].open % 1000).toBe(0);
    s = core.apply(s, { type: 'retime', id: 'f1', open: NOW - 20333 }, NOW); expect(s.rallies[0].open).toBe(core.thisSecond(NOW - 20333));
  });

  test('a board offers 15 and 30 seconds until someone picks others, and always keeps one', () => {
    let s = board([]); const flip = (secs, on) => { s = core.apply(s, { type: 'delay', secs, on }, NOW); };
    expect(core.delaysOf(s)).toEqual([15, 30]);
    flip(45, true); flip(45, true); flip(20, true); expect(core.delaysOf(s)).toEqual([15, 20, 30, 45]);      // in order, and twice is the same as once
    for (const x of [15, 20, 30]) flip(x, false);
    expect(() => flip(45, false)).toThrow('Keep at least one'); expect(() => flip(17, true)).toThrow(); expect(core.delaysOf(s)).toEqual([45]);
  });

  test('towers only count once they are turned on', () => {
    const s = board([['A', 30]]);
    expect(refusal(() => call(s, { target: 'north' }))).toBe('Turn on towers first.');
    const t = core.apply(core.apply(s, { type: 'towers', on: true }, NOW), { type: 'leader', side: 'ally', id: 'A', march: { north: 44 } }, NOW);
    expect(core.callText(call(t, { target: 'north' }).rallies, 'north')).toContain('North Tower rally. Open at (UTC):\n14:05:15 A\nLands 14:10:59');
  });

  test('refuses what makes no sense, in words', () => {
    const s = board([['A', 30]]);
    expect(refusal(() => core.apply(s, { type: 'leader', side: 'ally', id: 'x', name: ' a ' }, NOW))).toBe('a is already on the list.');
    expect(refusal(() => core.apply(s, { type: 'leader', side: 'ally', id: 'x', name: 'New', march: { castle: 0 } }, NOW))).toBe('Enter a march time between 0:01 and 30:00.');
    expect(refusal(() => core.apply(s, { type: 'group', id: 'x', name: 'SECOND' }, NOW))).toBe('There\u2019s already a group called SECOND.');
    expect(refusal(() => call(s, { leaders: [] }))).toBe('Pick at least one leader with a march time.');
    expect(refusal(() => call(s, { at: NOW - 60 * SEC }))).toContain('That\u2019s too soon.');
    for (const op of [null, {}, { type: 'constructor' }, { type: '__proto__' }, { type: 'call', id: 'a b', target: 'castle', at: NOW }, { type: 'retime', id: 'x', open: 'soon' }]) expect(refusal(() => core.apply(s, op, NOW))).not.toBeNull();
    expect(core.apply(s, { type: 'leader', side: 'ally', id: 'x', name: 'New\nLine\u0000', march: { moon: 4, castle: 9 } }, NOW).allies[1]).toEqual({ id: 'x', name: 'New Line', march: { castle: 9 }, group: null });
  });
});

/* ---------- boards over the API ---------- */

function site() {
  const env = { DB: fakeD1().DB, SESSION_SECRET: 's' };
  const ask = async (method, path, body, headers = {}) => {
    const r = await handle(new Request(`${ORIGIN}/api/rallies/${path}`, { method, headers: { ...(method === 'GET' ? {} : { 'content-type': 'application/json', origin: ORIGIN }), 'cf-connecting-ip': '1.1.1.1', ...headers }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }), env);
    return { status: r.status, ...(await r.json()) };
  };
  return { env, ask, ops: (code, ...ops) => ask('POST', `b/${code}/ops`, { ops }) };
}
const leader = (id, castle = 30, side = 'ally') => ({ type: 'leader', side, id, name: id, march: { castle }, ...(side === 'ally' ? { group: 'g1' } : {}) });

test.describe('shared boards', () => {
  test('one link changes the board, the other only watches', async () => {
    const { ask, ops } = site();
    const { edit, view } = await ask('POST', 'boards', { title: '  K1 vs K2 ' });
    expect(edit).toMatch(/^[2-9A-HJKMNP-Z]{12}$/);
    expect(await ops(edit, leader('A'))).toMatchObject({ status: 200, version: 2, state: { title: 'K1 vs K2', allies: [{ name: 'A' }] } });
    const seen = await ask('GET', `b/${view}`);
    expect(seen).toMatchObject({ status: 200, role: 'view', version: 2, live: false });
    expect(JSON.stringify(seen)).not.toContain(edit);
    expect(await ops(view, leader('B'))).toMatchObject({ status: 403, error: 'view_only' });
    expect(await ask('POST', `b/${view}/links`, { which: 'edit' })).toMatchObject({ status: 403 });
    expect(await ask('GET', `b/${edit}`)).toMatchObject({ role: 'edit', links: { edit, view } });
    expect(await ask('GET', `b/${edit.toLowerCase()}`)).toMatchObject({ status: 200 });
    expect(await ask('GET', `b/${edit}?v=2`)).toEqual({ status: 200, now: expect.any(Number), version: 2, same: true });
  });

  test('many commanders at once all get their change in', async () => {
    const { ask, ops } = site();
    const { edit } = await ask('POST', 'boards');
    const all = await Promise.all(Array.from({ length: 5 }, (_, i) => ops(edit, leader(`L${i}`))));
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect((await ask('GET', `b/${edit}`)).state.allies.map((l) => l.id).sort()).toEqual(['L0', 'L1', 'L2', 'L3', 'L4']);
  });

  test('a refused change says why and leaves the board alone', async () => {
    const { ask, ops } = site();
    const { edit } = await ask('POST', 'boards');
    await ops(edit, leader('A'));
    expect(await ops(edit, leader('B'), { ...leader('C'), name: 'A' })).toMatchObject({ status: 409, message: 'A is already on the list.' });
    expect(await ask('GET', `b/${edit}`)).toMatchObject({ version: 2, state: { allies: [{ id: 'A' }] } });
  });

  test('a replaced link stops working at once, and the other one keeps working', async () => {
    const { ask, ops } = site();
    const { edit, view } = await ask('POST', 'boards');
    const { links } = await ask('POST', `b/${edit}/links`, { which: 'edit' });
    expect(links.view).toBe(view);
    expect(await ops(edit, leader('A'))).toMatchObject({ status: 404 });
    expect(await ops(links.edit, leader('A'))).toMatchObject({ status: 200 });
    expect(await ask('GET', `b/${view}`)).toMatchObject({ status: 200 });
  });

  test('guessing links and making boards by the dozen both hit a limit; the right link still works', async () => {
    const { ask } = site();
    const { edit } = await ask('POST', 'boards');
    let last;
    for (let i = 0; i < 31; i++) last = await ask('GET', `b/ABCDEFGHJK${20 + i}`.replace(/[01]/g, '2'));
    expect(last.status).toBe(429);
    expect((await ask('GET', `b/${edit}`)).status).toBe(200);
    for (let i = 0; i < 10; i++) last = await ask('POST', 'boards');
    expect(last).toMatchObject({ status: 429, error: 'slow_down' });
  });

  test('other sites cannot change a board, and odd requests get an answer', async () => {
    const { ask, env } = site();
    const { edit } = await ask('POST', 'boards');
    expect(await ask('POST', `b/${edit}/ops`, { ops: [leader('A')] }, { origin: 'https://evil.example' })).toMatchObject({ status: 403, error: 'origin' });
    expect(await ask('POST', `b/${edit}/ops`, {})).toMatchObject({ status: 400 });
    expect(await ask('GET', `b/${edit}/live`)).toMatchObject({ status: 404 });
    expect(await ask('GET', 'b/')).toMatchObject({ status: 404 });
    expect(await ask('GET', 'time')).toEqual({ status: 200, now: expect.any(Number) });
    expect(env.DB).toBeTruthy();
  });

  test('boards nobody has used for three months are deleted', async () => {
    const { ask, env } = site();
    const old = await ask('POST', 'boards'), kept = await ask('POST', 'boards');
    await env.DB.prepare('UPDATE rally_boards SET updated_at = ?2 WHERE edit_code = ?1').bind(old.edit, Date.now() - 91 * 864e5).run();
    await ask('POST', 'boards');
    expect((await ask('GET', `b/${old.edit}`)).status).toBe(404);
    expect((await ask('GET', `b/${kept.edit}`)).status).toBe(200);
  });
});

// KvK Rally Command: the timing sums and every change a board can go through. The page and the server run this same file,
// so what a commander sees the moment they tap is what everyone else gets.
//
// A rally opens, waits five minutes, then marches to its target:  lands = opens + 5:00 + march time
// Times are UTC in milliseconds. March times are whole seconds.

export const WAIT = 300;
export const TARGETS = [['castle', 'Castle'], ['north', 'North Tower'], ['east', 'East Tower'], ['south', 'South Tower'], ['west', 'West Tower']];
export const targetName = (t) => (TARGETS.find(([id]) => id === t) || TARGETS[0])[1];
export const inText = (t) => (t === 'castle' ? 'castle' : targetName(t));      // as it reads in the middle of a sentence

const SEC = 1000, HOUR = 3600 * SEC;
const LATE = 15 * SEC;                 // how far in the past a call may be when it reaches the server
const LOST = 300 * SEC;                // an enemy rally nobody gave a march time leaves the board this long after it sets off
const KEEP = 60 * SEC;                 // landed rallies stay in the board's data this long
const MAX = { leaders: 80, groups: 12, rallies: 150, name: 24, title: 40, march: 1800 };

export class OpError extends Error {}
const stop = (message) => { throw new OpError(message); };

// How long until the first leader opens: what a board can offer, and what it offers until someone changes that
export const DELAYS = [15, 20, 30, 45, 60];
export const delaysOf = (s) => s.delays || [15, 30];
export const blank = (title) => ({ title: clean(title, MAX.title) || 'Castle Battle', towers: false, groups: [{ id: 'g1', name: 'Group 1' }], allies: [], enemies: [], rallies: [] });

/* ---------- reading and writing times ---------- */

const two = (n) => String(n).padStart(2, '0');
export const fmtSpan = (s) => `${Math.floor(s / 60)}:${two(s % 60)}`;
export const fmtClock = (t) => new Date(t).toISOString().slice(11, 19);

// "45" is 45 seconds, "437" and "4:37" are 4 minutes 37. Phone number pads have no colon, so digits have to be enough.
export function parseSpan(text) {
  const v = String(text ?? '').trim();
  const m = /^(\d{1,2})$/.exec(v) || /^(\d{1,2})[:. ]?(\d{2})$/.exec(v);
  if (!m) return null;
  if (m[2] === undefined) return Number(m[1]);
  return Number(m[2]) < 60 || Number(m[1]) === 0 ? Number(m[1]) * 60 + Number(m[2]) : null;       // 0:75 is 75 seconds
}
// Number pads on phones have no colon, so times fill in from the right as you type: 3 is 0:03, 37 is 0:37 and 120 is 1:20.
export function fillSpan(text) {
  const all = String(text ?? '').replace(/\D/g, ''), d = all.replace(/^0+/, '').slice(0, 4);
  return d ? `${d.slice(0, -2) || 0}:${d.slice(-2).padStart(2, '0')}` : all && '0';
}
// A time of day fills in from the left: 1405 is 14:05
export const fillClock = (text) => (String(text ?? '').replace(/\D/g, '').replace(/^([3-9])/, '0$1').slice(0, 6).match(/\d{1,2}/g) || []).join(':');

// "1405", "140530" and "14:05:30" are times of day in UTC. Gives the one nearest to now, so 00:01 works just before midnight.
export function parseClock(text, now) {
  const v = String(text ?? '').trim();
  const m = /^(\d{1,2})[:. ](\d{2})(?:[:. ](\d{2}))?$/.exec(v) || /^(\d{1,2})(\d{2})(\d{2})$/.exec(v) || /^(\d{1,2})(\d{2})$/.exec(v);
  if (!m) return null;
  const [H, M, S] = [m[1], m[2], m[3] || 0].map(Number);
  if (H > 23 || M > 59 || S > 59) return null;
  const day = Math.floor(now / (24 * HOUR)) * 24 * HOUR, t = day + ((H * 60 + M) * 60 + S) * SEC;
  return [t - 24 * HOUR, t, t + 24 * HOUR].reduce((a, b) => (Math.abs(b - now) < Math.abs(a - now) ? b : a));
}

export const nextSecond = (t) => Math.ceil(t / SEC) * SEC;
// Every rally opens on a whole second, so all the timers change together with the UTC clock. A tap comes a moment after what it's
// about, so it counts for the second it's in, not the next one.
export const thisSecond = (t) => Math.floor(t / SEC) * SEC;

/* ---------- the timing ---------- */

export const leavesAt = (r) => r.open + WAIT * SEC;
// An enemy's march time may not be known yet. Until it is, landsAt gives the earliest they could hit: when they set off.
export const known = (r) => Number.isInteger(r.march);
export const landsAt = (r) => r.open + (WAIT + (r.march || 0)) * SEC;
export const goneAt = (r) => landsAt(r) + (known(r) ? 0 : LOST);

// When each leader opens so that everyone lands together. mode 'open': the first rally opens at `at`, and that's the leader
// with the longest march. mode 'land': everyone lands at `at`.
export function plan(leaders, target, mode, at) {
  const timed = leaders.filter((l) => Number.isInteger(l.march[target]));
  if (!timed.length) return { land: null, marches: [] };
  const slowest = Math.max(...timed.map((l) => l.march[target]));
  const land = mode === 'land' ? at : at + (WAIT + slowest) * SEC;
  const marches = timed.map((l) => ({ leader: l.id, name: l.name, march: l.march[target], open: land - (WAIT + l.march[target]) * SEC }))
    .sort((a, b) => a.open - b.open || a.name.localeCompare(b.name));
  return { land, marches };
}

// The message for game chat. Times come first so they line up, and so it still reads if the game drops the line breaks.
export function callText(marches, target, group) {
  const list = [...marches].sort((a, b) => a.open - b.open), lands = list.map(landsAt);
  const first = Math.min(...lands), last = Math.max(...lands);
  return [`${targetName(target)} rally${group ? `, ${group}` : ''}. Open at (UTC):`,
    ...list.map((m) => `${fmtClock(m.open)} ${m.name}`),
    `Lands ${fmtClock(first)}${last > first ? ` to ${fmtClock(last)}` : ''}`].join('\n');
}

// When enemy rallies hit, soonest first, for game chat. It names each target when there's more than one, and says when a
// rally sets off if nobody knows its march time.
// Clock times come first because they stay right however late someone reads them. The rest is counted from when it was copied.
const fromNow = (t, now) => { const n = Math.floor(t / SEC) - Math.floor(now / SEC); return n < 0 ? `${fmtSpan(-n)} ago` : `in ${fmtSpan(n)}`; };
export function etaText(rallies, now) {
  const list = [...rallies].sort((a, b) => landsAt(a) - landsAt(b)), many = new Set(list.map((r) => r.target)).size > 1, all = list.every(known);
  const does = (r) => (known(r) ? 'hits' : now < leavesAt(r) ? 'marches' : 'marched');
  return [`Enemy rallies${many ? '' : ` on the ${inText(list[0].target)}`}. ${all ? 'They hit at (UTC):' : 'Times are UTC:'}`,
    ...list.map((r) => `${fmtClock(landsAt(r))} (${fromNow(landsAt(r), now)}) - ${r.name}${all ? '' : ` ${does(r)}`}${many ? `, ${inText(r.target)}` : ''}${known(r) ? '' : ', ETA TBD'}`)].join('\n');
}
// One enemy rally by itself
export function oneEta(r, now) {
  const leaves = leavesAt(r), does = now < leaves ? `marches ${fromNow(leaves, now)}` : known(r) ? 'marching' : `marched ${fromNow(leaves, now)}`;
  return `Enemy rally on the ${inText(r.target)}\n${r.name} - ${does}. ETA ${known(r) ? `${fmtClock(landsAt(r))} UTC` : 'TBD'}`;
}

/* ---------- changes ---------- */

export function clean(s, max) { return String(s ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }
const key = (s) => clean(s, 99).normalize('NFKC').toLowerCase();
const isId = (v) => typeof v === 'string' && /^[\w-]{1,24}$/.test(v);
const anId = (v) => (isId(v) ? v : stop('That change didn\u2019t come through properly. Try again.'));
const aTarget = (s, t) => (t === 'castle' || (s.towers && TARGETS.some(([id]) => id === t)) ? t : stop('Turn on towers first.'));
const aTime = (v) => (Number.isSafeInteger(v) ? v : stop('That change didn\u2019t come through properly. Try again.'));
const aGroup = (s, id) => (s.groups.some((g) => g.id === id) ? id : null);
const aMarch = (v) => (Number.isInteger(v) && v >= 1 && v <= MAX.march ? v : stop('Enter a march time between 0:01 and 30:00.'));
const byName = (list, name) => list.find((l) => key(l.name) === key(name));
const roster = (s, side) => (side === 'ally' ? s.allies : side === 'enemy' ? s.enemies : stop('Pick a side.'));
export const active = (s, now) => s.rallies.filter((r) => goneAt(r) > now);

const OPS = {
  title(s, op) { s.title = clean(op.title, MAX.title) || stop('Enter a name for the board.'); },
  towers(s, op) { s.towers = !!op.on; },
  delay(s, op) {
    if (!DELAYS.includes(op.secs)) stop('Pick one of the delays on the list.');
    const now = delaysOf(s), next = DELAYS.filter((x) => (x === op.secs ? !!op.on : now.includes(x)));
    if (!next.length) stop('Keep at least one delay.');
    s.delays = next;
  },

  group(s, op) {
    const id = anId(op.id), name = clean(op.name, MAX.name) || stop('Enter a name for the group.');
    if (s.groups.some((g) => g.id !== id && key(g.name) === key(name))) stop(`There\u2019s already a group called ${name}.`);
    const have = s.groups.find((g) => g.id === id);
    if (have) { have.name = name; return; }
    if (s.groups.length >= MAX.groups) stop(`A board can have up to ${MAX.groups} groups.`);
    s.groups.push({ id, name });
  },
  groupRemove(s, op) {
    s.groups = s.groups.filter((g) => g.id !== op.id);
    for (const l of s.allies) if (l.group === op.id) l.group = null;
  },
  // A leader is in one group or in none, so putting them in one takes them out of the last.
  move(s, op) {
    const ids = Array.isArray(op.ids) ? op.ids : [], group = aGroup(s, op.group);
    for (const l of s.allies) if (ids.includes(l.id)) l.group = group;
  },

  // Adds a leader or changes one. Only what's sent changes, so two people can edit different things at once.
  leader(s, op) {
    const list = roster(s, op.side), id = anId(op.id);
    let l = list.find((x) => x.id === id);
    if (!l) {
      if (list.length >= MAX.leaders) stop(`A board can have up to ${MAX.leaders} leaders on each side.`);
      l = { id, name: '', march: {}, ...(op.side === 'ally' ? { group: null } : {}) };
      list.push(l);
    }
    if (op.name !== undefined || !l.name) {
      const name = clean(op.name, MAX.name) || stop('Enter the leader\u2019s name.');
      if (list.some((x) => x !== l && key(x.name) === key(name))) stop(`${name} is already on the list.`);
      l.name = name; delete l.auto;
    }
    for (const [t, v] of Object.entries(op.march || {})) {
      if (!TARGETS.some(([x]) => x === t)) continue;
      if (v === null) { delete l.march[t]; continue; }
      l.march[t] = aMarch(v);
    }
    if (op.group !== undefined && op.side === 'ally') l.group = aGroup(s, op.group);
    // a rally already on its way takes the corrected time, so its landing time is right
    for (const r of s.rallies) if (r.leader === id && r.side === op.side) { r.name = l.name; if (l.march[r.target]) r.march = l.march[r.target]; }
  },
  leaderRemove(s, op) {
    const list = roster(s, op.side), i = list.findIndex((l) => l.id === op.id);
    if (i >= 0) list.splice(i, 1);
  },

  // Our rallies. A leader can only have one rally on a target at a time, so calling them again replaces the last one.
  call(s, op, now) {
    const id = anId(op.id), target = aTarget(s, op.target), at = nextSecond(aTime(op.at)), mode = op.mode === 'land' ? 'land' : 'open';
    if (s.rallies.some((r) => r.call === id)) return;                       // the same tap, sent twice
    const picked = s.allies.filter((l) => (Array.isArray(op.leaders) ? op.leaders : []).includes(l.id));
    const { marches } = plan(picked, target, mode, at);
    if (!marches.length) stop('Pick at least one leader with a march time.');
    if (marches[0].open < now - LATE) stop(`That\u2019s too soon. ${marches[0].name} would have had to open at ${fmtClock(marches[0].open)}.`);
    if (at > now + 12 * HOUR) stop('Pick a time in the next 12 hours.');
    const group = s.groups.find((g) => g.id === op.group);
    s.rallies = s.rallies.filter((r) => !(r.side === 'ally' && r.target === target && landsAt(r) > now && marches.some((m) => m.leader === r.leader)));
    marches.forEach((m, i) => s.rallies.push({ id: `${id}-${i}`, call: id, side: 'ally', target, group: group ? group.name : '', ...m }));
  },

  // An enemy rally, given when it stops waiting and marches. Nobody knows beforehand who will open one, so this also puts a
  // new leader on the list. The name and the march time can both come later.
  track(s, op, now) {
    const id = anId(op.id), target = aTarget(s, op.target), leaves = thisSecond(aTime(op.leaves)), name = clean(op.name, MAX.name);
    if (s.rallies.some((r) => r.id === id)) return;                        // the same tap, sent twice
    if (leaves > now + (WAIT + 15) * SEC) stop('A rally waits 5:00 at most.');
    let l = s.enemies.find((x) => x.id === op.leader) || (name && byName(s.enemies, name));
    if (!l) {
      if (op.name === undefined) stop('That leader isn\u2019t on the enemy list any more.');
      if (s.enemies.length >= MAX.leaders) stop(`A board can have up to ${MAX.leaders} leaders on each side.`);
      let n = 1;
      while (byName(s.enemies, `Enemy ${n}`)) n++;
      l = { id: anId(op.leader), name: name || `Enemy ${n}`, march: {}, ...(name ? {} : { auto: true }) };     // auto: nobody has said who it is yet
      s.enemies.push(l);
    }
    if (op.march) l.march[target] = aMarch(op.march);
    l.seen = leaves;                                                       // whoever opened last comes first next time
    const r = { id, side: 'enemy', target, leader: l.id, name: l.name, march: l.march[target] || null, open: leaves - WAIT * SEC };
    if (goneAt(r) <= now) stop('That rally has already landed.');
    s.rallies = s.rallies.filter((x) => !(x.side === 'enemy' && x.leader === l.id && x.target === target && goneAt(x) > now));
    s.rallies.push(r);
  },
  // Says who an enemy rally belongs to. If that leader is already on the list, the rally becomes theirs. If they already have
  // one on this target, two commanders tracked the same rally, so the one that was there first stays.
  identify(s, op, now) {
    const r = s.rallies.find((x) => x.id === op.id && x.side === 'enemy') || stop('That rally isn\u2019t on the board any more.');
    const name = clean(op.name, MAX.name) || stop('Enter the leader\u2019s name.'), l = s.enemies.find((x) => x.id === r.leader), other = byName(s.enemies, name);
    if (other && other !== l) {
      if (s.rallies.some((x) => x !== r && x.side === 'enemy' && x.leader === other.id && x.target === r.target && goneAt(x) > now)) { s.rallies = s.rallies.filter((x) => x !== r); return; }
      Object.assign(r, { leader: other.id, name: other.name });
      other.seen = Math.max(other.seen || 0, leavesAt(r));
      if (r.march) other.march[r.target] = r.march; else r.march = other.march[r.target] || null;
      return;
    }
    if (l) { l.name = name; delete l.auto; }
    for (const x of s.rallies) if (x === r || (l && x.side === 'enemy' && x.leader === l.id)) x.name = name;
  },

  // Moves a rally that turned out to open earlier or later. Takes the new time, not a step, so sending it twice does no harm.
  retime(s, op, now) {
    const r = s.rallies.find((x) => x.id === op.id) || stop('That rally isn\u2019t on the board any more.');
    const open = thisSecond(aTime(op.open));
    if (Math.abs(open - now) > 12 * HOUR) stop('Pick a time in the next 12 hours.');
    r.open = open;
  },
  cancel(s, op) { const ids = Array.isArray(op.ids) ? op.ids : []; s.rallies = s.rallies.filter((r) => !ids.includes(r.id)); },
  restore(s, op, now) {                                                     // undo a cancel
    for (const r of (Array.isArray(op.rallies) ? op.rallies : []).slice(0, MAX.leaders)) {
      const side = r && r.side === 'enemy' ? 'enemy' : 'ally', id = anId(r && r.id);
      const march = side === 'enemy' && r.march === null ? null : r.march;
      if (s.rallies.some((x) => x.id === id) || (march !== null && (!Number.isInteger(march) || march < 1 || march > MAX.march))) continue;
      const back = { id, side, target: aTarget(s, r.target), leader: anId(r.leader), name: clean(r.name, MAX.name), march, open: aTime(r.open), ...(side === 'ally' ? { call: anId(r.call), group: clean(r.group, MAX.name) } : {}) };
      if (goneAt(back) <= now || back.open >= now + 12 * HOUR) continue;
      s.rallies.push(back);
      if (side === 'enemy' && !s.enemies.some((l) => l.id === back.leader)) s.enemies.push({ id: back.leader, name: back.name, march: back.march ? { [back.target]: back.march } : {}, auto: true });
    }
  },
};

// Gives a new state, or throws an OpError that says what to tell the person.
export function apply(state, op, now) {
  const run = op && Object.hasOwn(OPS, op.type) ? OPS[op.type] : stop('That change didn\u2019t come through properly. Try again.');
  const s = structuredClone(state);
  s.rallies = s.rallies.filter((r) => goneAt(r) > now - KEEP);
  run(s, op, now);
  s.enemies = s.enemies.filter((l) => !l.auto || s.rallies.some((x) => x.leader === l.id));     // an enemy nobody named goes with their rally
  if (s.rallies.length > MAX.rallies) stop('There are too many rallies on the board. Remove some first.');
  return s;
}

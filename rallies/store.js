// Where a board lives. remote() keeps a page in step with the server; example() is a board that only exists on this page.
// Both have: state, version, role, links, status, send(op), replaceLink(which), and call onchange() when something moved.

import { active, apply, OpError } from './core.js';

/* ---------- the clock: this device's, corrected to the server's ---------- */

// Every answer from the server carries its time, which was right at some point between asking and hearing back. So a check is off by
// half its round trip at most, and the quickest one is the closest to the truth.
const KEEP = 10 * 60e3, JUMP = 150;
let skew = 0, samples = [], moved = () => {};
export const clock = () => Math.round(Date.now() + skew);
export const whenClockMoves = (f) => { moved = f; };
function sample(sent, now) {
  const back = Date.now(), trip = back - sent;
  if (!now || trip < 0 || trip > 5000) return;              // the device's own clock was just changed
  const s = { trip, off: now - (sent + trip / 2), at: back }, was = skew;
  // An older check that can't be true alongside this one is from before the device's clock was changed
  samples = [...samples.filter((x) => Math.abs(back - x.at) < KEEP && Math.abs(x.off - s.off) <= (x.trip + trip) / 2 + 20), s].slice(-12);
  skew = samples.reduce((a, b) => (b.trip < a.trip ? b : a)).off;
  if (Math.abs(skew - was) > 20) moved();
}
export async function checkClock(times) {
  for (let i = 0; i < times; i++) {
    const sent = Date.now();
    try { const r = await fetch('/api/rallies/time', { cache: 'no-store' }); if (r.ok) sample(sent, (await r.json()).now); } catch { return; }
  }
}
// The page's stopwatch and the device's clock run side by side. If they part, someone or something set the clock, or the phone
// slept. Either way it's time to ask again, not in two minutes.
const apart = () => Date.now() - performance.now();
let gap = apart();
export function watchClock() {
  if (Math.abs(apart() - gap) < JUMP) return;
  gap = apart();
  if (!window.RALLY_EXAMPLE) checkClock(3);
}

/* ---------- asking the server ---------- */

export async function api(method, path, body) {
  let r, j = null, sent = Date.now();
  // the page itself asks for the board before this code has even arrived, see index.html
  const early = window.early && window.early.path === path && method === 'GET' ? window.early : null;
  window.early = null;
  try {
    r = early && await early.answer;
    if (r) sent = early.sent;
    else r = await fetch(`/api/rallies/${path}`, { method, cache: 'no-store', credentials: 'same-origin', headers: method === 'GET' ? {} : { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
    j = await r.json();
  } catch { /* offline, or no server behind this page */ }
  if (r && r.ok && j) { sample(sent, j.now); return j; }
  throw Object.assign(new Error((j && j.message) || (r ? 'The server didn\u2019t answer properly. Try again in a minute.' : 'You seem to be offline. Check your connection.')), { status: r ? r.status : 0, said: !!(j && j.message) });
}

/* ---------- a shared board ---------- */

// How often a page asks, in milliseconds. Every question counts towards Cloudflare's daily limit; an open connection and its pings don't.
// A board is quiet when nobody has touched this page and nothing on the board has changed for a while. People still watch quiet
// boards, so a quiet page only asks less often, and news still comes in over the connection. After hours of that, it disconnects.
const POLL = { slow: 5000, live: 60e3 }, POLL_QUIET = { slow: 30e3, live: 600e3 }, BEAT = 20e3, QUIET = 600e3, PAUSE = 3 * 3600e3, RETRY = 60e3;

export async function remote(code, { onchange, onlost }) {
  const first = await api('GET', `b/${code}`);
  let base = first.state, version = first.version, waiting = [], sending = false, ws = null, up = false, offline = false, tries = 0, over = false, pollTimer, joinTimer, wait = 1000, swapping = false, paused = false, stirred = performance.now();
  const still = () => performance.now() - stirred, quiet = () => still() > QUIET;
  const store = {
    code, role: first.role, links: first.links, state: base,
    get status() { return paused ? 'paused' : offline ? 'offline' : up ? 'live' : first.live ? 'joining' : 'slow'; },
    get unsent() { return waiting.length; },
    // Shows the change right away and sends it. failed(message) runs if the server refuses it.
    send(op, failed) {
      apply(store.state, op, clock());                      // throws an OpError with what's wrong
      waiting.push({ op, failed }); redo(); flush();
    },
    async replaceLink(which) {
      swapping = true;                                      // the old link stops working before we hear what the new one is
      try {
        const { links } = await api('POST', `b/${code}/links`, { which });
        store.links = links;
        if (which === 'edit') code = store.code = links.edit;
        return links;
      } finally { swapping = false; look(); }
    },
  };
  function redo() {
    let s = base;
    for (const w of waiting) try { s = apply(s, w.op, clock()); } catch { /* the server will say no, too */ }
    store.state = s; onchange();
  }
  function take(j) {
    if (j.now && !j.same && j.version < version) return;
    if (j.version > version) stirred = performance.now();
    if (j.state && j.version >= version) { base = j.state; version = j.version; redo(); }
  }
  const reach = (ok) => { if (offline === ok) { offline = !ok; onchange(); } };

  async function flush() {
    if (sending || !waiting.length) return;
    sending = true;
    while (waiting.length) {
      const w = waiting[0], asked = code;
      try {
        const j = await api('POST', `b/${code}/ops`, { ops: [w.op] });
        waiting.shift(); tries = 0; reach(true); take(j);
      } catch (e) {
        if (e.status === 0 || e.status >= 500 || e.status === 429) {               // every change can safely be sent twice
          reach(false); await new Promise((r) => setTimeout(r, Math.min(5000, 600 * 2 ** tries++)));
          continue;
        }
        if (e.status === 404 && (swapping || asked !== code)) { await new Promise((r) => setTimeout(r, 300)); continue; }     // it went out on the link we just replaced
        waiting.shift(); redo();
        if (e.status === 404 || e.status === 403) { waiting = []; lost(e); break; }
        if (w.failed) w.failed(e.message);
      }
    }
    sending = false;
  }
  function lost(e) { if (over) return; over = true; hangUp(); onlost(e); }
  function hangUp() { clearTimeout(pollTimer); clearTimeout(joinTimer); const was = ws; ws = null; up = false; if (was) was.close(); }

  async function look() {
    clearTimeout(pollTimer);
    if (over || paused) return;
    if (still() > PAUSE && !active(store.state, clock()).length && !waiting.length) { paused = true; hangUp(); return onchange(); }
    const asked = code;
    if (!document.hidden) {
      try { take(await api('GET', `b/${code}?v=${version}`)); reach(true); } catch (e) {
        if (e.status !== 404 || !e.said) reach(false); else if (!swapping && asked === code) return lost(e);
      }
    }
    clearTimeout(pollTimer);
    if (!over && !paused) pollTimer = setTimeout(look, document.hidden ? POLL.live : (quiet() ? POLL_QUIET : POLL)[up ? 'live' : 'slow']);
  }
  // Somebody touched the page or came back to it
  function stir() {
    const was = quiet() || paused;
    stirred = performance.now();
    if (!was || over) return;
    if (paused) return void setTimeout(wake, 300);           // the note goes once the finger has lifted, so nothing moves under a tap
    look(); checkClock(1);
  }
  function wake() {
    if (!paused || over) return;
    paused = false; wait = 1000; onchange(); join(); look(); checkClock(3);
  }

  let probe = () => {};
  function join() {
    clearTimeout(joinTimer);
    if (over || paused || ws || document.hidden || !first.live) return;
    const mine = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/rallies/b/${code}/live`);
    let heard = Date.now(), opened = 0, beat;
    // Phones can take minutes to notice a dead connection, so it's dropped as soon as it stops answering.
    const gone = () => {
      clearInterval(beat);
      if (ws !== mine) return;
      ws = null; mine.close();
      if (over) return;
      if (up) { up = false; onchange(); look(); }
      // Somewhere that blocks these connections, or drops them at once, is asked less and less often
      if (opened && performance.now() - opened > 30e3) wait = 1000;
      joinTimer = setTimeout(join, wait); wait = Math.min(RETRY, wait * 2);
    };
    const ping = () => { const asked = Date.now(); if (mine.readyState === 1) { mine.send('ping'); setTimeout(() => { if (heard < asked) gone(); }, 5000); } };
    mine.onopen = () => { if (ws !== mine) return mine.close(); up = true; opened = performance.now(); onchange(); look(); beat = setInterval(ping, BEAT); };     // look: something may have changed while we were joining
    mine.onmessage = (e) => {
      if (ws !== mine) return;
      heard = Date.now();
      if (e.data === 'rejoin') return gone();               // a link was replaced; ours may be the one that no longer works
      if (e.data !== 'pong') try { take(JSON.parse(e.data)); } catch { /* the next look will catch up */ }
    };
    mine.onclose = gone;
    probe = ping;
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || over) return;
    stirred = performance.now();
    if (paused) return wake();
    wait = 1000; look(); join(); probe(); checkClock(3);
  });
  for (const type of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(type, stir, { capture: true, passive: true });
  window.addEventListener('online', () => { if (!over) { look(); wait = 1000; join(); } });
  setInterval(() => { if (!document.hidden && !over && !quiet()) checkClock(1); }, 120e3);
  checkClock(4);                                            // the board is already on screen with the time from its own answer, and this makes it exact
  pollTimer = setTimeout(look, POLL.slow); join();
  return store;
}

/* ---------- an example board, for trying things out ---------- */

export function example({ onchange }) {
  let n = 0;
  const now = clock(), id = () => `x${++n}`;
  let state = { title: 'Example board', towers: false, groups: [{ id: 'g1', name: 'Main' }, { id: 'g2', name: 'Second wave' }], allies: [], enemies: [], rallies: [] };
  const run = (op) => { state = apply(state, op, clock()); };
  for (const [name, castle, north, group] of [['Ashford', 38, 52, 'g1'], ['Brannoc', 45, 41, 'g1'], ['Celeste', 31, 47, 'g1'], ['Dunmore', 52, 36, 'g1'], ['Elowen', 29, 44, 'g2'], ['Fenwick', 41, 39, 'g2'], ['Gideon', 36, 58, null]])
    run({ type: 'leader', side: 'ally', id: id(), name, march: { castle, north }, group });
  for (const [name, castle, north] of [['Garrick', 34, 48], ['Hollis', 47, 33], ['Ironwood', 40, 55], ['Jarrah', 58, 37]]) run({ type: 'leader', side: 'enemy', id: id(), name, march: { castle, north } });
  const [a, b, c, d] = state.allies.map((l) => l.id);
  run({ type: 'call', id: id(), target: 'castle', group: 'g1', leaders: [a, b, c, d], mode: 'open', at: now + 5000 });
  state.rallies.forEach((r) => { r.open -= 180e3; });       // called three minutes ago
  run({ type: 'track', id: id(), target: 'castle', leader: state.enemies[0].id, leaves: Math.round(now + 41e3) });
  run({ type: 'track', id: id(), target: 'castle', leader: state.enemies[1].id, leaves: Math.round(now + 172e3) });
  const store = {
    code: null, role: 'edit', links: null, status: 'example', unsent: 0, state,
    send(op) { state = apply(state, op, clock()); store.state = state; onchange(); },
  };
  return store;
}
export { OpError };

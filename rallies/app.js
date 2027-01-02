// KvK Rally Command.
//   /rallies/   make a board, or go back to one you've opened here
//   /r/CODE     a board. The code decides whether you can change it or only watch.
//   /rallies/?app   where the home screen icon starts: the board you had open last
import { active, callText, DELAYS, delaysOf, etaText, fmtClock, fmtSpan, goneAt, inText, known, landsAt, leavesAt, nextSecond, oneEta, thisSecond, OpError, parseClock, parseSpan, fillSpan, fillClock, plan, TARGETS, targetName, WAIT } from './core.js';
import { api, checkClock, clock, example, remote, watchClock, whenClockMoves } from './store.js';
import { closeSheet, copyText, drawSheet, h, hideToast, icon, openSheet, paint, raw, toast } from './ui.js';

const $ = (id) => document.getElementById(id);
const $app = $('app'), $bar = $('bar');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const newId = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');
const on = (yes, attr) => (yes ? raw(attr) : '');
const pressed = (yes) => raw(`aria-pressed="${!!yes}"`);

/* ---------- remembered on this device ---------- */

const load = (k, or) => { try { return JSON.parse(localStorage.getItem(k)) ?? or; } catch { return or; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* only for this visit then */ } };
const BOARDS = 'kvk-boards', PREFS = 'kvk-rally-prefs', SIZE = 'kvk-rally-size';
const boards = () => load(BOARDS, []);
const remember = (b) => save(BOARDS, [b, ...boards().filter((x) => x.code !== b.code)].slice(0, 12));
const forget = (code) => save(BOARDS, boards().filter((x) => x.code !== code));

/* ---------- the page's own state ---------- */

let S = null;                                               // the board, see store.js
const prefs = load(PREFS, {});
const ui = {
  tab: 'board',                                             // on phones, the page you're on; wider screens show the board and one of the others
  target: 'castle', watch: 'castle',                           // where you're calling or tracking, and which target the board shows
  when: prefs.when || '15', mode: 'open', at: '',
  picked: new Set(), last: null,                            // who opens in the call you're setting up, and the group you called last
  edit: null,                                               // the rally you're lining up; nobody else sees it until you confirm
  typing: null,                                             // a time being typed: when the last digit went in, and what it's the time left on
  mine: new Set(),                                          // calls made on this device: they unfold to show who opens next
  back: null,                                               // while you plan a call: the time setting to go back to
  odd: '',                                                  // the time box that makes no sense yet
  roster: 'ally',                                           // what's beside the board: our leaders, the enemies or the settings
  adding: null, sel: new Set(), into: undefined,                          // the leaders you're about to move, and the group new ones go into
  open: {},                                                 // calls folded open or shut by hand
  focus: '',                                                // what gets the focus once the page is redrawn
};
const keepPrefs = () => { prefs.when = ui.when; save(PREFS, prefs); };
const board = () => S.state;
const canEdit = () => S.role === 'edit';
const targets = () => (board().towers ? TARGETS : TARGETS.slice(0, 1)).map(([id]) => id);
// Nobody knows how long an enemy marches until they set off. Until someone enters it, landsAt() is when they set off: the earliest they could hit.
const mouse = matchMedia('(hover:hover) and (pointer:fine)'), still = matchMedia('(prefers-reduced-motion:reduce)'), wide = matchMedia('(min-width:760px)');
wide.addEventListener('change', () => { if (S) draw(); });

/* ---------- the mini view: for a small window floating over the game ---------- */

const agent = navigator.userAgent, android = /Android/i.test(agent), iphone = /iPhone|iPad|iPod/i.test(agent);
// A floating window is short for how wide it is. On Android it's also clearly shorter than the screen, and browser bars never take that much.
const isSmall = () => innerWidth < 300 || (innerWidth <= 480 && (innerHeight <= 480 || (android && window === top && innerHeight < screen.height * 0.74)));
let small = isSmall(), changed = 0, away = false;            // away: on another page of the full board, and back to the mini view after that
let chosen = load(SIZE, null);                              // what you picked by hand, which holds for windows of that kind
const mini = () => !wide.matches && !away && (chosen && chosen.small === small ? chosen.mini : small);
// Only the mini view is remembered for next time. Leaving it once shouldn't switch it off for good.
const setMini = (yes) => { away = false; chosen = { small, mini: yes }; save(SIZE, yes ? chosen : null); };
// The keyboard makes the window short too, so the view never changes while you type, and only once the new size has settled.
function checkSize() {
  const busy = $('sheet').open || /^(INPUT|SELECT)$/.test(document.activeElement.nodeName);
  if (busy || isSmall() === small) { changed = 0; return false; }
  changed ||= performance.now();
  if (performance.now() - changed < 600) return false;
  small = !small; changed = 0;
  return true;
}

/* ---------- times that tick: written into the page five times a second without redrawing it ---------- */

const countdown = (ms) => fmtSpan(Math.max(0, Math.ceil(ms / 1000)));
const until = (t, cls = '') => h`<span class="n ${cls}" data-until="${t}">${countdown(t - clock())}</span>`;
// How far from the wall, 0 to 1. The last minute gets the most room. With reduced motion the marks move once every ten seconds.
const place = (ms) => Math.sqrt(Math.min(1, Math.max(0, (still.matches ? Math.ceil(ms / 10e3) * 10e3 : ms) / 480e3))).toFixed(4);

// A mark on its way glides, so it's sent to where it will be a second from now. The others move a pixel or so a second, which needs no gliding.
const far = (ms, moving) => place(moving && !still.matches ? Math.max(0, ms - 1000) : ms);

const phase = (r, now) => (now < r.open ? 'soon' : now < leavesAt(r) ? 'waits' : now < goneAt(r) ? 'marches' : 'landed');
const HOLD = 8e3, NEAR = 15e3;                              // a landed rally stays on the board this long; one this close stands out
const near = (lands, now) => lands > now && lands - now <= NEAR;
const justNow = (r, now) => now >= r.open && now - r.open < 5e3;       // the seconds in which "open now" still makes sense
const shown = (now) => board().rallies.filter((r) => goneAt(r) + (known(r) ? HOLD : 0) > now);
const moment = () => { const now = clock(); return S ? `${shown(now).map((r) => r.id + phase(r, now) + (known(r) && near(landsAt(r), now)) + (mini() ? near(r.open, now) + '' + justNow(r, now) : '')).join()}|${ui.edit ? phase(lined(), now) + !!typing(now) : ''}` : ''; };
let was = '';
function tick() {
  const now = clock();
  if (S && (checkSize() || moment() !== was)) return draw();
  for (const el of document.querySelectorAll('[data-clock]')) { const t = fmtClock(now); if (el.textContent !== t) el.textContent = t; }
  for (const el of document.querySelectorAll('[data-until]')) { const t = countdown(el.dataset.until - now), box = el.tagName === 'INPUT'; if ((box ? el.placeholder : el.textContent) !== t) el[box ? 'placeholder' : 'textContent'] = t; }
  for (const el of document.querySelectorAll('[data-since]')) { const t = fmtSpan(Math.max(0, Math.floor((now - el.dataset.since) / 1000))); if (el.textContent !== t) el.textContent = t; }
  for (const el of document.querySelectorAll('[data-lands]')) el.style.setProperty('--far', far(el.dataset.lands - now, el.classList.contains('moving')));
  for (const el of document.querySelectorAll('[data-from-now]')) { const t = fmtClock(nextSecond(now + Number(el.dataset.fromNow))); if (el.textContent !== t) el.textContent = t; }
}
// Once a second, right after each UTC second begins, so the times change on the beat on every phone. It's quicker only while a typed
// time or a new window size is settling, and it stops while nobody can see the page.
let next = 0;
const beat = () => { watchClock(); try { tick(); adBeat(); } finally { schedule(); } };
function schedule() {
  clearTimeout(next);
  const rest = 1005 - (clock() % 1000);
  if (!document.hidden) next = setTimeout(beat, ui.typing || changed ? Math.min(200, rest) : rest);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return clearTimeout(next);
  if (S) draw();
  adOnReturn(); beat();
});
addEventListener('resize', () => { if (S) checkSize(); schedule(); });
whenClockMoves(() => { if (S) draw(); beat(); });

/* ---------- a line of our own, now and then ---------- */

// A sprite flies in to say it where the board has empty space, and otherwise it's a small label. Both have a place of their own, so
// nothing moves or gets covered when they come and go, and they can't be tapped. Each line has the words for his bubble and a short
// version for the label.
const AD = { lines: [['Love the tools?\nWant more? Join FAE!', 'Join FAE!']], show: 8e3, every: [120e3, 300e3], onReturn: 0.3, apart: 60e3, quiet: 20e3 };     // onReturn: how often it greets you when you come back
const nextAd = () => performance.now() + AD.every[0] + Math.random() * (AD.every[1] - AD.every[0]);
let ad = { on: false, big: false, line: AD.lines[0] || [], next: nextAd(), ends: 0, last: -AD.apart, rolled: -AD.apart };
// Not while anything is about to open or land or needs its march time, and never while a form is open or you're typing
const calm = (now) => document.hasFocus() && $('toast').hidden && !$('sheet').open && !['offline', 'paused'].includes(S.status) && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.nodeName)
  && (mini() || wide.matches || !canEdit() || ui.tab === 'board')
  && !active(board(), now).some((x) => justNow(x, now) || (!known(x) && now >= leavesAt(x)) || [x.open, landsAt(x)].some((t) => t > now && t - now < AD.quiet));
function adBeat() {
  if (!S || !AD.lines.length) return;
  const t = performance.now(), ok = calm(clock());
  if (ad.on ? ok && t < ad.ends : !ok || t < ad.next) return;
  ad.on = !ad.on;
  if (ad.on) {
    const space = document.querySelector('.adspace');
    Object.assign(ad, { ends: t + AD.show, line: AD.lines[Math.floor(Math.random() * AD.lines.length)], big: !!space && space.clientHeight >= 92 });
  } else { ad.last = t; ad.next = nextAd(); }
  for (const el of document.querySelectorAll('.ad,.says')) el.textContent = ad.line[el.matches('.ad') ? 1 : 0];
  for (const el of document.querySelectorAll('.adspace,.bar .ad')) { el.classList.toggle('big', ad.on && ad.big); el.classList.toggle('small', ad.on && !ad.big); }
}
function adOnReturn() {
  const t = performance.now();
  if (ad.on || t - ad.last < AD.apart || t - ad.rolled < 5e3) return;      // coming back sends two events, which is still one return
  ad.rolled = t;
  if (Math.random() < AD.onReturn) ad.next = Math.min(ad.next, t + 2e3);
}
addEventListener('focus', adOnReturn);
const adNow = () => (ad.on ? (ad.big ? 'big' : 'small') : '');
const adLabel = () => h`<p class="ad ${adNow()}" data-part="ad" aria-hidden="true">${ad.line[1]}</p>`;
// An acorn in a knight's helmet, with wings, a shield and a flag
const SPRITE = `<svg viewBox="122 205 830 800" aria-hidden="true" stroke-linejoin="round" stroke-linecap="round">
<g class="wings" fill="#DCEFF8" stroke="#8FB6C8" stroke-width="9"><path d="M320 690C260 625 195 600 158 616c-40 22-16 90 40 134l122 10z"/><path d="M620 700c55-62 128-100 172-82 42 28 4 102-60 138l-112 14z"/><path d="M600 800c20 62 92 92 134 70 30-28-2-72-44-82z"/></g>
<g fill="#9B9EA3" stroke="#45464B" stroke-width="13"><path d="m356 895 10 70c6 20 18 27 34 25s26-16 28-35l8-45z"/><path d="m584 895-8 70c-6 20-18 27-34 25s-26-16-27-35l-9-45z"/><path d="M600 800c70-4 150-22 153-64 0-28-18-42-40-35l-80 32z"/></g>
<path d="M283 535l2 40c3 95 30 160 68 215l2 82c30 45 70 64 115 73 48-9 100-28 132-73l23-90c22-60 34-130 31-207l2-40z" fill="#E3AE57"/><path d="M602 540l2 40c12 90-2 150-34 205l-20 130c24-10 40-24 52-43l23-90c22-60 34-130 31-207l2-35z" fill="#CD9643"/><path d="M283 535l2 40c3 95 30 160 68 215l2 82c30 45 70 64 115 73 48-9 100-28 132-73l23-90c22-60 34-130 31-207l2-40z" fill="none" stroke="#5E3D20" stroke-width="13"/>
<path d="M330 733c48 26 95 37 140 37s90-10 125-33l30 52-22 73c-42 22-88 32-133 34-45-4-90-14-128-34z" fill="#A6A9AE" stroke="#45464B" stroke-width="13"/><path d="M470 798v66" stroke="#5F6166" stroke-width="9"/>
<path d="M263 550c-6-118 96-184 207-184s216 66 210 184z" fill="#99693F" stroke="#4A301C" stroke-width="13"/><path d="m300 482 62-66 50 46 58-62 58 62 50-46 62 66M362 416l34-34M578 416l-34-34" fill="none" stroke="#75492A" stroke-width="8"/>
<path d="M425 305c14-20 32-26 42-14 18 24 24 48 23 74h-36c0-26-10-44-29-60z" fill="#8E603A" stroke="#4A301C" stroke-width="12"/>
<path d="M498 350c6-38 8-66 22-88 12-17 30-14 42 6 4-28 26-52 46-44 14 5 22 12 24 22 18-26 58-20 53 9-3 20-22 30-40 35 24 10 22 35 4 40-18 4-34-4-48-12 14 24 2 44-22 44-30 0-54-6-81-12z" fill="#86BC5A" stroke="#3E6934" stroke-width="12"/><path d="M512 340c30-34 60-54 98-68" fill="none" stroke="#3E6934" stroke-width="8"/>
<path d="M259 541c2-8 10-12 21-16l190-73 194 76c14 4 22 8 22 17l-6 52c-4 12-18 10-30 4-58-26-118-38-180-38s-124 14-184 40c-12 6-20 6-23-6z" fill="#5D88D3" stroke="#26365F" stroke-width="13"/><path d="M470 474v54" stroke="#26365F" stroke-width="10"/>
<g class="eyes" fill="#553114"><ellipse cx="385" cy="636" rx="22" ry="27"/><ellipse cx="557" cy="636" rx="22" ry="27"/></g><path d="M438 660c18 30 46 30 64 0" fill="none" stroke="#553114" stroke-width="12"/>
<path d="m790 450 148 92-172 38z" fill="#E2664B" stroke="#5A2A1E" stroke-width="12"/><path d="m775 434-80 376" stroke="#4A301C" stroke-width="44"/><path d="m775 434-80 376" stroke="#AD7F4B" stroke-width="22"/><path d="M590 745c0-24 24-40 46-34 22 8 24 28 8 44-12 20-34 24-48 12-4-4-6-12-6-22z" fill="#A6A9AE" stroke="#45464B" stroke-width="12"/>
<path d="M152 742c38-4 70-14 98-28 32 12 64 16 101 16l1 130c-16 46-46 80-88 105-46-24-78-58-96-105z" fill="#C3C7CD" stroke="#3C3D42" stroke-width="14"/><path d="M182 768c26-4 48-12 68-22 24 8 50 12 78 12v94c-12 34-34 60-64 80-32-18-56-44-69-80z" fill="#5D88D3"/><path d="M212 792c16-2 30-5 42-10 14 2 28 3 44 2l-1 66c-6 18-18 32-35 44-22-10-38-26-46-46z" fill="#fff"/><path d="M256 782c14 2 26 3 42 2l-1 66c-6 18-18 32-35 44z" fill="#DDE1E8"/></svg>`;
const adSpace = () => h`<div class="adspace ${adNow()}" data-part="adspace" aria-hidden="true">${!mini() && h`<p class="ad">${ad.line[1]}</p>`}<div class="sprite"><span class="says">${ad.line[0]}</span>${raw(SPRITE)}</div></div>`;
adOnReturn(); beat();

/* ---------- what's on its way: one row for each call of ours and each enemy rally, soonest first ---------- */

function rowsOf(list, now) {
  const calls = new Map();
  for (const r of list) { const k = r.side === 'ally' ? r.call : r.id; calls.set(k, [...(calls.get(k) || []), r]); }
  return [...calls.entries()].map(([id, all]) => {
    const rs = all.sort((a, b) => a.open - b.open), left = rs.filter((r) => landsAt(r) > now), sure = rs.every(known), lands = Math.min(...(left.length ? left : rs).map(landsAt)), off = rs.every((r) => now >= leavesAt(r));
    return { id, rs, side: rs[0].side, target: rs[0].target, name: rs.length > 1 ? rs[0].group || (rs.length === 2 ? `${rs[0].name}, ${rs[1].name}` : `${rs[0].name} +${rs.length - 1}`) : rs[0].name, lands, sure, off, lost: off && !sure };      // off: on the way, so it can't be a bluff any more. lost: nobody has said when it lands
  }).sort((a, b) => a.lands - b.lands);
}

// The next one with a time on it. One we've lost track of only counts when there's nothing else to show.
const soonest = (rows) => rows.find((r) => !r.lost) || rows[0];
const eta = (row) => (row.lost ? h`<span class="n">?</span>` : row.sure ? until(row.lands) : h`<span class="n plus">${until(row.lands)}<span aria-hidden="true">+</span><span class="sr"> or more</span></span>`);

/* ---------- the bar: the UTC clock and who hits next are always in sight ---------- */

const STATUS = { live: ['ok', 'Live'], joining: ['', 'Connecting'], slow: ['ok', '5 s updates'], offline: ['bad', 'Offline'], paused: ['', 'Paused'], example: ['', 'Example'] };
const homeLink = h`<a class="tools" href="${window.RALLY_EXAMPLE ? 'https://kingshot.auberon.ph/' : '/'}" aria-label="All Kingshot tools" title="All Kingshot tools">${icon('home')}</a>`;
const utc = () => h`<div class="utc"><span class="n" data-clock role="timer" aria-label="UTC clock">${fmtClock(clock())}</span><small>UTC</small></div>`;
const cutoff = () => (S.status === 'paused' ? h`<p class="cutoff" role="status">Tap anywhere to reconnect. Nothing happened here for 3 hours, so this board is paused.</p>` : S.status === 'offline' && h`<p class="cutoff" role="status">You’re offline, so this board may be out of date.${S.unsent > 0 && ` We’ll send your ${plural(S.unsent, 'change')} when you’re back.`}</p>`);
function drawBar() {
  if (mini()) return paint($bar, h`<div class="bar">${utc()}${adLabel()}<button type="button" class="full" data-act="full">${icon('grow')}Full board</button></div>${cutoff()}`);
  const [cls, state] = STATUS[S.status], label = canEdit() || ['offline', 'paused'].includes(S.status) ? state : 'Watch only', now = clock(), rows = rowsOf(active(board(), now), now), away = canEdit() && ui.tab !== 'board';
  const cells = [['enemy', 'hits', 'No enemy rally'], ['ally', 'lands', 'No rally of ours']].map(([side, verb, none]) => {
    const mine = rows.filter((x) => x.side === side), r = soonest(mine), where = r && [board().towers ? targetName(r.target) : !r.sure ? 'march unknown' : r.off ? 'on the way' : 'waiting', mine.length > 1 && `+${mine.length - 1}`].filter(Boolean);
    return h`<span class="cell ${side} ${r && r.sure && near(r.lands, now) && 'near'}"><small><i class="mark ${r && r.off && 'solid'}"></i>${r ? h`<b>${r.name}</b><span>${r.lost ? '' : `${verb} in`}</span>` : h`<span>${none}</span>`}</small><span class="num">${r ? eta(r) : h`<span class="n">–</span>`}${where && h`<small class="where">${where.map((w) => h`<span>${w} </span>`)}</small>`}</span></span>`;
  });
  paint($bar, h`<div class="bar">
    ${homeLink}<div class="who"><h1>${board().title}</h1><span class="status ${cls}">${label}</span></div>
    ${rows.length ? (away ? h`<button type="button" class="next" data-act="toBoard">${cells}</button>` : h`<div class="next">${cells}</div>`) : ''}
    ${utc()}
  </div>${cutoff()}`);
}

// iPhones slide the whole page up when the keyboard opens, header included. This keeps the clock in sight.
const view = window.visualViewport;
if (view) for (const what of ['resize', 'scroll']) view.addEventListener(what, () => { $bar.style.transform = view.scale < 1.01 && view.offsetTop > 0 ? `translateY(${view.offsetTop}px)` : ''; });

/* ---------- the board ---------- */

let drawn = false;                                          // the board has been on the page once
function draw() {
  was = moment();
  document.title = `${board().title} · KvK Rally Command`;
  const tiny = mini();
  document.body.dataset.tab = canEdit() && !tiny ? ui.tab : 'board';
  document.body.classList.toggle('mini', tiny);
  document.body.classList.toggle('king', canEdit());
  drawBar();
  paint($app, tiny ? miniView() : h`<div class="war ${!canEdit() && 'solo'}" data-part="war">
    ${wide.matches || !canEdit() || ui.tab === 'board' ? h`<section class="board-col" aria-label="Incoming rallies" data-part="board">${boardView()}</section>` : h`<section data-part="board" data-keep></section>`}
    ${canEdit() && (wide.matches || ui.tab !== 'board' ? h`<section class="side-col" aria-label="Leaders" data-part="side"><div class="pane">${leadersView()}</div></section>` : h`<section class="side-col" data-part="side" data-keep></section>`)}
  </div>
  ${canEdit() && h`<nav id="nav" aria-label="Pages">${[['board', 'castle', 'Board'], ['leaders', 'people', 'Leaders'], ['settings', 'gear', 'Settings']].map(([id, glyph, label]) => h`<button type="button" data-act="tab" data-id="${id}" ${on(ui.tab === id, 'aria-current="page"')}>${icon(glyph)}${label}</button>`)}</nav>`}`);
  const dock = document.querySelector('.quick');
  document.documentElement.style.setProperty('--dock', `${dock ? dock.offsetHeight : 0}px`);      // messages sit just above it on phones
  drawSheetIfOpen();
  if (ui.typing) schedule();
  drawn = true;
}
const drawSheetIfOpen = () => { if ($('sheet').open) { settleTyping(); drawSheet(); } };

function boardView() {
  const now = clock(), list = shown(now), all = targets(), target = quickTarget();
  return h`${canEdit() && quickView()}${all.length > 1 && h`<div class="seg targets" role="group" aria-label="Target">${all.map((t) => {
    const rows = rowsOf(active(board(), now).filter((r) => r.target === t), now), foes = rows.filter((r) => r.side === 'enemy'), e = soonest(foes), x = e || rows[0];
    return h`<button type="button" class="${x ? x.side : ''} ${e && e.sure && near(e.lands, now) && 'near'}" data-act="watch" data-id="${t}" ${pressed(target === t)}><span>${targetName(t)}</span><small>${x ? h`<i class="mark ${x.off && 'solid'}"></i>${eta(x)}<span class="sr">${x === e ? 'until an enemy hits' : 'until we land'}</span>${rows.length > 1 && h`<span class="more">+${rows.length - 1}</span>`}` : '–'}</small></button>`;
  })}</div>`}
  ${field(target, rowsOf(list.filter((r) => r.target === target), now), now)}
  ${!canEdit() && h`<div class="extras">${canFloat && h`<button type="button" class="quiet flush" data-act="floatHelp">${icon('float')}Keep this over the game</button>`}<button type="button" class="quiet flush" data-act="colors">${icon('eye')}Colors</button></div>`}
  ${adSpace()}`;
}

// Who hits next and when your next rally opens, then a line for each rally. It has the same rows, buttons and panels as the board.
function miniView() {
  const now = clock(), rows = rowsOf(shown(now), now), live = rowsOf(active(board(), now), now), foe = soonest(live.filter((x) => x.side === 'enemy')), all = targets(), me = board().allies.find((l) => l.id === mineIs()), many = all.length > 1;
  const to = incoming(all, now);
  return h`<div class="war solo" data-part="mini">
    <div class="glance">
      <div class="cell enemy ${foe && foe.sure && near(foe.lands, now) && 'near'}"><small><i class="mark ${foe && foe.off && 'solid'}"></i><b>${foe ? foe.name : 'Enemy'}</b></small>${foe ? eta(foe) : h`<span class="n">–</span>`}<small>${foe ? (!foe.sure ? (many ? `${targetName(foe.target)}, march ?` : 'march unknown') : many ? `hits ${targetName(foe.target)}` : 'until they hit') : 'no rally'}</small></div>
      ${ourNext(me, live, now)}
    </div>
    ${rows.length > 0 && h`<article class="field"><ol class="rows">${rows.map((x) => (x.side === 'ally' ? callRow(x, now) : enemyRow(x, now)))}</ol></article>`}
    ${to.length > 0 && h`<div><button type="button" data-act="copyEta" data-targets="${all.join()}">${icon('copy')}Copy enemy ETAs</button></div>`}
    ${adSpace()}
    ${canEdit() && h`<div class="dock">${many && h`<label>On<select data-type="watch" aria-label="Target">${all.map((t) => h`<option value="${t}" ${on(t === quickTarget(), 'selected')}>${targetName(t)}</option>`)}</select></label>`}${quickView()}</div>`}
  </div>`;
}
// The board can't know who's holding the phone, so each leader picks their name once.
const mineIs = () => (prefs.me || {})[S.code || 'example'] || '';
function ourNext(me, live, now) {
  const ours = live.filter((x) => x.side === 'ally'), rs = me ? active(board(), now).filter((r) => r.side === 'ally' && r.leader === me.id).sort((a, b) => a.open - b.open) : ours.flatMap((x) => x.rs).sort((a, b) => a.open - b.open);
  const r = rs.find((x) => justNow(x, now)) || rs.find((x) => now < x.open) || (me ? rs[0] : null), lands = soonest(ours), who = r && !me ? `${r.name} ` : '';
  let time = h`<span class="n">–</span>`, words = 'no rally', hot = false;
  if (r && justNow(r, now)) { time = h`<span class="n">Now</span>`; words = me ? 'open your rally' : `${r.name} opens`; hot = true; }
  else if (r && now < r.open) { time = until(r.open); words = me ? 'until you open' : `until ${who}opens`; hot = near(r.open, now); }
  else if (me && r) { const off = now >= leavesAt(r); time = until(off ? landsAt(r) : leavesAt(r)); words = off ? 'until you land' : 'until you march'; }
  else if (lands) { time = until(lands.lands); words = `until ${lands.name} ${lands.rs.length > 1 ? 'land' : 'lands'}`; }
  return h`<div class="cell ally ${hot && 'near'}"><label><i class="mark ${r && now >= leavesAt(r) && 'solid'}"></i><select data-type="me" aria-label="Whose rallies to show"><option value="">All our rallies</option>${[...board().allies].sort((a, b) => a.name.localeCompare(b.name)).map((l) => h`<option value="${l.id}" ${on(me && l.id === me.id, 'selected')}>${l.name}</option>`)}</select></label>${time}<small>${words}</small></div>`;
}

/* ---------- the two buttons that are always there ---------- */

const quickTarget = () => (targets().includes(ui.watch) ? ui.watch : 'castle');     // the target you're looking at is the one you launch on
const outNow = (now) => new Set(active(board(), now).filter((r) => r.side === 'ally').map((r) => r.leader));     // our leaders who already have a rally out
const freeIn = (g, target, out) => inGroup(g.id).filter((l) => l.march[target] && !out.has(l.id));
const quickView = () => h`<section class="quick" data-part="quick" aria-label="Launch">
  ${board().allies.length ? h`<button type="button" class="primary" data-act="plan">${icon('flag')}Call a rally</button>` : h`<button type="button" data-act="tab" data-id="leaders" data-to="#ally-name">${icon('plus')}Add leaders</button>`}
  <button type="button" class="primary foe" data-act="spot">${icon('plus')}Enemy opened</button></section>`;
// Copies when enemy rallies hit, for chat. Everyone gets this one, commanders or not.
const incoming = (ts, now) => active(board(), now).filter((r) => r.side === 'enemy' && ts.includes(r.target));
const etaButton = (t, now) => incoming([t], now).length > 0 && h`<button type="button" class="eta-copy" data-act="copyEta" data-targets="${t}" aria-label="Copy enemy ETAs">${icon('copy')}<span>Copy <span class="long">enemy </span>ETAs</span></button>`;

// One target. Every march runs along its own row to the wall on the right, all on the same scale, so the one nearest the wall lands first.
function field(target, rows, now) {
  return h`<article class="field ${target !== 'castle' && 'tower'}" data-part="f-${target}">
    <header><h2>${icon(target === 'castle' ? 'castle' : 'tower')}${targetName(target)}</h2>${etaButton(target, now)}${rows.length > 0 && h`<span class="scale" aria-hidden="true">${[[300, '5:00'], [120, '2:00'], [30, '0:30']].map(([s, label]) => h`<i style="--far:${place(s * 1000)}">${label}</i>`)}</span>`}</header>
    ${rows.length ? h`<ol class="rows">${rows.map((r) => (r.side === 'ally' ? callRow(r, now) : enemyRow(r, now)))}</ol>` : emptyField()}
  </article>`;
}
function emptyField() {
  if (!canEdit()) return h`<p class="empty">Nothing is on its way. Rallies show up here as soon as a commander adds them.</p>`;
  if (board().allies.length) return h`<p class="empty">Nothing is on its way.</p>`;
  return h`<ol class="first empty">
    <li><div><h3>Add your rally leaders</h3><p>Enter each name and how long they march to the castle.</p><button type="button" class="gold" data-act="tab" data-id="leaders" data-to="#ally-name">Add leaders</button></div></li>
    <li><div><h3>Send your team the links</h3><p>Commanders get one link. Everyone else gets a link that only shows the board.</p><button type="button" data-act="share">Get the links</button></div></li>
    <li><div><h3>Call a rally</h3><p>Each leader gets the second to open, and all their rallies land together.</p></div></li></ol>`;
}

// The solid part of the line is the march itself. Until the mark reaches it, the rally is still waiting for people to join.
const track = (row, now) => !row.lost &&
  h`<span class="track ${row.off && 'moving'} ${now >= row.lands && row.sure && 'hit'}" aria-hidden="true" data-lands="${row.lands}" style="--far:${far(row.lands - now, row.off)};--leg:${place(Math.max(...row.rs.map((r) => r.march || 0)) * 1000)}"><i class="leg"></i><i class="run"></i></span>`;
const WORDS = { soon: 'Opens in', waits: 'Marches in', marches: 'On the way', landed: 'Landed' };
const say = (r, now) => { const p = phase(r, now); return h`${WORDS[p]}${p === 'soon' ? h` ${until(r.open)}` : p === 'waits' && h` ${until(leavesAt(r))}`}`; };
function sayCall(rs, now) {
  const n = rs.length, next = rs.find((r) => now < r.open), gone = rs.filter((r) => now >= leavesAt(r)).length;
  if (phase(rs[n - 1], now) === 'landed') return 'Landed';
  if (next) return h`${next.name} opens in ${until(next.open)}`;
  return gone === n ? n > 1 && plural(n, 'rally', 'rallies') : gone ? `${gone} of ${n} have left` : h`${n > 1 && `${n} `}${n > 1 ? 'march' : 'marches'} in ${until(leavesAt(rs[0]))}`;
}
// Waiting rallies can still be called off, so they look hollow. Ones on their way are filled in and say so.
const state = (row, now) => (now >= row.lands && row.sure ? '' : h`<b class="state ${row.off && 'off'}">${row.off ? 'On the way' : 'Waiting'}</b>`);
const line = (row, now, words, glyph) => h`<span class="who"><span class="name"><i class="mark"></i><span class="sr">${row.side === 'enemy' ? 'Enemy rally:' : 'Our rally:'} </span>${row.name}${glyph === 'edit' && h`<span class="pen">${icon('edit')}</span>`}</span><small>${mini() && board().towers && h`<span>${targetName(row.target)}</span>`}${state(row, now)}<span>${words}</span></small></span>
  <span class="eta"><span class="sr">${row.side === 'enemy' ? 'Hits in' : 'Lands in'} </span>${!row.sure ? h`${!(row.lost && canEdit()) && eta(row)}${row.off && canEdit() ? h`<span class="askfor">Enter march time</span>` : h`<small class="unknown">march unknown</small>`}` : h`${row.lands > now ? until(row.lands) : h`<span class="n">${row.side === 'enemy' ? 'Hit' : 'Landed'}</span>`}<small>${fmtClock(row.lands)}</small>`}</span>
  <span class="glyph">${glyph && glyph !== 'edit' && icon(glyph)}</span>${track(row, now)}`;
const born = new Map();                                     // when each row first showed up, so only new ones slide in
const fresh = (row) => { const t = performance.now(); if (!born.has(row.id)) born.set(row.id, drawn ? t : -1e3); return t - born.get(row.id) < 400; };
const rowClass = (row, now) => `${fresh(row) ? 'fresh' : ''} ${row.side} ${row.sure && near(row.lands, now) ? 'near' : ''} ${row.off ? 'off' : 'waits'} ${row.sure && now >= row.lands ? 'over' : ''}`;

function callRow(row, now) {
  const next = row.rs.find((r) => now < r.open), open = ui.open[row.id] ?? (!!next && (!canEdit() || ui.mine.has(row.id)));       // leaders watching see their opening time; commanders see their own call
  return h`<li class="call ${rowClass(row, now)}" data-part="r-${row.id}">
    <button type="button" class="line" data-act="fold" data-id="${row.id}" data-open="${String(open)}" aria-expanded="${String(open)}">${line(row, now, sayCall(row.rs, now), 'down')}</button>
    ${open && h`<ul class="crew">${row.rs.map((r) => { const words = h`<span class="n">${fmtClock(r.open)}</span><span class="name">${r.name}</span><small>${say(r, now)}${landsAt(r) !== row.lands && h`<br>Lands ${fmtClock(landsAt(r))}`}</small>`;
      return h`<li class="${phase(r, now)} ${r === next && 'up'}" data-part="c-${r.id}">${canEdit() ? h`<button type="button" data-act="adjust" data-id="${r.id}">${words}<span class="glyph">${icon('edit')}</span><span class="sr">Adjust</span></button>` : h`<div>${words}</div>`}</li>`; })}</ul>
      ${canEdit() && h`<div class="row"><button type="button" data-act="recopy" data-id="${row.id}">${icon('copy')}Copy times</button><button type="button" class="quiet push" data-act="cancel" data-ids="${row.rs.map((r) => r.id).join()}">Cancel this call</button></div>`}`}
  </li>`;
}
// The first time an enemy opens, nobody knows how far they are until they set off. Then the game shows it, and the row asks.
const sayFoe = (r, now) => (now < leavesAt(r) ? h`marches in ${until(leavesAt(r))}` : !known(r) && h`set off <span class="n" data-since="${leavesAt(r)}">${fmtSpan(Math.max(0, Math.floor((now - leavesAt(r)) / 1000)))}</span> ago`);
const enemyRow = (row, now) => h`<li class="foe ${rowClass(row, now)}" data-part="r-${row.id}">${canEdit() ? h`<button type="button" class="line" data-act="adjust" data-id="${row.id}">${line(row, now, sayFoe(row.rs[0], now), 'edit')}</button>` : h`<div class="line">${line(row, now, sayFoe(row.rs[0], now))}</div>`}
  <button type="button" class="one" data-act="copyOne" data-id="${row.id}" aria-label="Copy ${row.name}’s ETA">${icon('copy')}</button></li>`;

/* ---------- calling a rally ---------- */

const inGroup = (g) => board().allies.filter((l) => l.group === g);
const timeAt = () => parseClock(ui.at, clock());

// What the choices so far come to: who opens when, and when it lands
function draft(ids = ui.picked, target = ui.target, when = ui.when) {
  const now = clock(), picked = board().allies.filter((l) => ids.has(l.id) && l.march[target]), g = picked.length ? board().groups.find((x) => picked.every((l) => l.group === x.id)) : null;
  const mode = when === 'at' ? ui.mode : 'open', at = when === 'at' ? timeAt() : nextSecond(now + Number(when) * 1000);
  const p = at === null ? { land: null, marches: [] } : plan(picked, target, mode, at);
  let wrong = '';
  if (!picked.length) wrong = 'Pick who opens.';
  else if (at === null) wrong = 'Enter a time like 14:05:30.';
  else if (p.marches[0].open < now) wrong = mode === 'land' ? `That\u2019s too soon. ${p.marches[0].name} would have had to open at ${fmtClock(p.marches[0].open)}.` : 'That time has passed.';
  return { g, picked, mode, at, ...p, wrong };
}
const later = (ms) => (ms ? `${ms < 60e3 ? `${ms / 1000} s` : fmtSpan(ms / 1000)} later` : 'opens first');

const callSheet = () => {
  if (ui.when !== 'at' && !delaysOf(board()).includes(Number(ui.when))) ui.when = String(delaysOf(board())[0]);
  const s = board(), d = draft(), now = clock(), out = outNow(now), first = d.marches[0], timed = ui.when === 'at';
  const outOf = (l) => active(s, now).filter((r) => r.side === 'ally' && r.leader === l.id).sort((a, b) => landsAt(b) - landsAt(a))[0], lifted = d.picked.filter((l) => active(s, now).some((r) => r.side === 'ally' && r.leader === l.id && r.target === ui.target));
  const opens = (l) => { const m = d.marches.find((x) => x.leader === l.id); return m ? (timed ? `opens ${fmtClock(m.open)}` : later(m.open - first.open)) : 'picked'; };
  const place = (l) => { const i = s.groups.findIndex((g) => g.id === l.group); return i < 0 ? s.groups.length : i; };
  return { id: 'call', title: 'Call a rally', sub: s.towers && `On the ${inText(ui.target)}`, body: h`<fieldset><legend>Who opens?</legend>
      <div class="into">${s.groups.filter((g) => inGroup(g.id).length).map((g) => { const free = freeIn(g, ui.target, out); return h`<button type="button" data-act="pickGroup" data-id="${g.id}" ${on(!free.length, 'disabled')} ${pressed(free.length && free.length === d.picked.length && free.every((l) => ui.picked.has(l.id)))}>${g.name} <small>${free.length || 'all out'}</small></button>`; })}</div>
      <div class="opts">${[...s.allies].sort((a, b) => place(a) - place(b)).map((l) => { const march = l.march[ui.target], r = outOf(l), yes = d.picked.includes(l);
        return h`<button type="button" data-act="${march ? 'own' : 'edit'}" data-side="ally" data-id="${l.id}" ${pressed(yes)}><span class="name">${l.name}</span><small>${!march ? 'add a march time' : yes ? opens(l) : r ? h`<span class="flag">out until ${fmtClock(landsAt(r))}</span>` : `marches ${fmtSpan(march)}`}</small></button>`; })}</div></fieldset>
    <fieldset><legend>When?</legend><div class="seg" role="group" aria-label="When">${[...delaysOf(s).map((x) => [String(x), `${delaysOf(s).length > 3 ? '' : 'In '}${x} s`]), ['at', 'At a time']].map(([id, label]) => h`<button type="button" data-act="when" data-id="${id}" ${pressed(ui.when === id)}>${label}</button>`)}</div>
      ${timed && h`<div class="attime"><label class="f">UTC time<input id="at" data-fill="clock" inputmode="numeric" autocomplete="off" placeholder="14:05:30" value="${ui.at}" data-type="at"></label>
        <div class="seg" role="group" aria-label="What happens at that time">${[['open', 'First opens'], ['land', 'All land']].map(([id, label]) => h`<button type="button" data-act="mode" data-id="${id}" ${pressed(ui.mode === id)}>${label}</button>`)}</div></div>`}</fieldset>
    <div class="go">${lifted.length > 0 && !d.wrong && h`<p class="note flag">${lifted.length === 1 ? `${lifted[0].name}’s rally that’s already out` : `${lifted.length} rallies that are already out`} will come off the board.</p>`}
      <p>${d.wrong ? h`<span class="flag">${d.wrong}</span>` : h`${d.marches.length > 1 ? 'All land at' : 'Lands at'} <b class="n" ${timed ? '' : raw(`data-from-now="${Number(ui.when) * 1000 + d.land - first.open}"`)}>${fmtClock(d.land)}</b>`}</p>
      <button type="button" data-act="close">Cancel</button><button type="button" class="primary" data-act="call" ${on(d.wrong, 'disabled')}>${icon('copy')}Call and copy</button></div>` };
};

/* ---------- lining up a rally: match the timer first, then confirm. Nobody else sees it before that ---------- */

// The time left as someone types it. A rally waits 5:00 at most.
const spanLeft = (text, most = WAIT) => { const s = parseSpan(text); return s !== null && s <= most ? s : null; };
const foeNamed = (name) => board().enemies.find((l) => l.name.toLowerCase() === String(name || '').trim().toLowerCase());
const foeOf = (e) => board().enemies.find((l) => l.id === e.leader) || foeNamed(e.name);
// While digits are still going in, they mean what they meant when you started, even if the rally sets off halfway.
// The time itself is the box's placeholder, so it keeps running until you type, and typing always starts afresh.
const typing = (now) => (ui.typing && now - ui.typing.at < 1500 ? ui.typing : null);
const setOff = (r, now) => { const t = typing(now); return t ? t.box === 'march' && t.off : now >= leavesAt(r); };
// The rally as it would be if you confirmed now. The march time is the one you just gave, or their last one to this target.
const lined = () => { const e = ui.edit, l = e.side === 'enemy' && foeOf(e); return { ...e, march: e.march || (l && l.march[e.target]) || null }; };

const stepper = (box, label, value, until_, wrong, unknown) => h`<div class="step" role="group" aria-label="${label}">${[[-10, '−10'], [-1, '−1'], 0, [1, '+1'], [10, '+10']].map((x) => (x
  ? h`<button type="button" data-act="nudge" data-box="${box}" data-by="${x[0]}" ${on(unknown && x[0] < 0, 'disabled')} aria-label="${x[0] > 0 ? 'Add' : 'Take off'} ${plural(Math.abs(x[0]), 'second')}">${x[1]}</button>`
  : h`<input id="left-${box}" data-type="left" data-box="${box}" data-fill="span" inputmode="numeric" enterkeyhint="done" autocomplete="off" aria-label="${label}" placeholder="${value}" ${until_ ? raw(`data-until="${until_}"`) : ''} ${on(wrong, 'aria-invalid="true"')}>`))}</div>`;
const rallySheet = () => {
  const e = ui.edit, now = clock(), mine = e && e.id && board().rallies.find((x) => x.id === e.id);
  if (!e || (e.id && !mine)) return null;
  const r = lined(), foe = r.side === 'enemy', off = setOff(r, now), sure = known(r), ends = landsAt(r), over = off && sure && now >= ends && !typing(now), lost = off && !sure, wrong = !typing(now) && ui.odd, where = inText(r.target), hits = foe ? 'hits' : 'lands';
  const nameless = mine && foe && (foeOf(mine) || {}).auto, mates = foe || !mine ? [] : board().rallies.filter((x) => x.call === mine.call);
  const regulars = foe && !mine ? board().enemies.filter((l) => !l.auto && !active(board(), now).some((x) => x.side === 'enemy' && x.target === r.target && x.leader === l.id)).sort((a, b) => (b.seen || 0) - (a.seen || 0)) : [];
  const help = !sure && (off ? 'Tap the timer and type the time left in the game. They’re marching now.' : mine ? 'Sync this once they’re marching. The game shows the time left then.' : 'You can put the rally on the board now. Sync the march timer once they’re marching.');
  return { id: `rally-${e.id || 'new'}`, title: !mine ? 'Enemy opened a rally' : nameless ? 'Enemy rally' : mine.name, sub: `${foe ? 'Aimed at' : 'Our rally on'} the ${where}`, body: h`<form class="stack" data-act="saveRally" autocomplete="off">
    <div class="legs">
      <section class="${off ? 'past' : 'now'}" data-part="t-rally"><header><h3>Rally timer</h3><span>${off ? h`set off <span class="n" data-since="${leavesAt(r)}">${fmtSpan(Math.max(0, Math.floor((now - leavesAt(r)) / 1000)))}</span> ago` : now < r.open ? h`opens in ${until(r.open)}` : 'running now'}</span></header>
        ${stepper('rally', 'Time left on the rally', countdown(leavesAt(r) - now), leavesAt(r), wrong === 'rally')}
        ${wrong === 'rally' && h`<p class="flag">Enter a time up to 5:00. Type 437 for 4:37.</p>`}</section>
      <section class="${off ? 'now' : 'later'} ${lost && 'lost'}" data-part="t-march"><header><h3>March timer</h3><span>${over ? (foe ? 'hit' : 'landed') : !sure ? 'unknown' : off ? 'running now' : 'starts after the rally'}</span></header>
        ${stepper('march', off ? 'Time left on the march' : 'March time', !sure ? '–:––' : off ? countdown(ends - now) : fmtSpan(r.march), off && sure && ends, wrong === 'march', !sure)}
        ${wrong === 'march' ? h`<p class="flag">Enter a time like 0:37. Type 37 for that.</p>` : help && h`<p>${help}</p>`}
        ${off && sure && h`<p class="full">Full march: <b class="n">${fmtSpan(r.march)}</b></p>`}</section>
    </div>
    <p class="lands">${lost ? 'Sync the march timer to see when they hit.' : h`${sure ? hits[0].toUpperCase() + hits.slice(1) : 'Marches'} at <b class="n">${fmtClock(ends)}</b>`}</p>
    ${foe && h`<fieldset data-part="who"><legend>Who is it?</legend>${regulars.length > 0 && h`<div class="into names">${regulars.map((l) => h`<button type="button" data-act="who" data-id="${l.id}" ${pressed(e.leader === l.id)}>${l.name}</button>`)}</div>`}
      <input id="foe-name" name="name" maxlength="24" autocapitalize="off" autocomplete="off" enterkeyhint="done" aria-label="Name" placeholder="${regulars.length ? 'Someone new' : nameless ? mine.name : 'Name, if you know it'}" value="${mine && !nameless ? mine.name : ''}" data-type="foeName"></fieldset>`}
    <div class="acts">${!mine ? h`<button type="button" data-act="close">Cancel</button>` : foe ? h`<button type="button" class="danger" data-act="cancel" data-ids="${e.id}">Remove</button>` : mates.length > 1 ? h`<button type="button" class="danger" data-act="drop" data-id="${e.id}">Take out</button>` : h`<button type="button" class="danger" data-act="cancel" data-ids="${e.id}">Cancel call</button>`}
      <button class="primary ${!mine && 'foe'}">${!mine ? h`${icon('copy')}Post and copy` : foe && sure && !known(mine) ? h`${icon('copy')}Save and copy` : 'Save'}</button></div></form>` };
};
// A moment after the last digit, or when you leave the box, the time you typed starts running.
function settleTyping() {
  const el = ui.typing && $(`left-${ui.typing.box}`);
  if (!el || typing(clock()) || ui.odd || el.value === '0') return;
  ui.typing = null; el.value = '';
}

/* ---------- leaders and groups ---------- */

const marchText = (l) => targets().map((t) => h`<span class="n ${!l.march[t] && 'none'}">${targets().length > 1 && h`<span class="sr">${targetName(t)} </span>`}${l.march[t] ? fmtSpan(l.march[t]) : targets().length > 1 ? '–' : 'no time'}</span>`);
const addForm = (which) => h`<form class="addform" data-act="add" data-side="${which}" autocomplete="off"><label class="f">Name<input id="${which}-name" name="name" maxlength="24" autocapitalize="off" autocomplete="off" enterkeyhint="next" required></label>
  <label class="f">${board().towers ? 'Castle' : 'March time'}<input id="${which}-march" name="march" data-fill="span" inputmode="numeric" placeholder="0:00" autocomplete="off"></label>
  ${targets().slice(1).map((t) => h`<label class="f">${targetName(t)}<input name="${t}" data-fill="span" inputmode="numeric" placeholder="0:00" autocomplete="off"></label>`)}<button class="primary">Add</button></form>`;
const intoGroup = () => { const s = board(); return ui.into === null ? null : (s.groups.find((g) => g.id === ui.into) || s.groups[0] || { id: null }).id; };

function leadersView() {
  const s = board(), many = s.towers, adding = ui.adding ?? !s.allies.length, sel = s.allies.filter((l) => ui.sel.has(l.id)), into = intoGroup(), loose = s.allies.filter((l) => !l.group);
  const box = (id, name, list) => h`<section class="box" data-drop="${id || ''}" data-part="g-${id || 'none'}"><header><h3>${name} <span class="tag">${list.length}</span></h3>${id && h`<button type="button" class="quiet icon" data-act="editGroup" data-id="${id}" aria-label="Rename or remove ${name}">${icon('edit')}</button>`}</header>
    ${list.length ? h`<ul class="roll">${list.map((l) => h`<li data-part="l-${l.id}" data-who="${l.id}" ${on(mouse.matches, 'draggable="true"')}>${mouse.matches && h`<span class="grip" aria-hidden="true">${icon('grip')}</span>`}<button type="button" class="sel" data-act="sel" data-id="${l.id}" ${pressed(ui.sel.has(l.id))}><i class="tickbox">${icon('check')}</i><span class="name">${l.name}</span><span class="marches">${marchText(l)}</span></button><button type="button" class="quiet icon" data-act="edit" data-side="ally" data-id="${l.id}" aria-label="Edit ${l.name}">${icon('edit')}</button></li>`)}</ul>` : h`<p class="muted small">Nobody yet.</p>`}</section>`;
  const pages = [['ally', 'Our leaders'], ['enemy', 'Enemies'], ...(wide.matches ? [['settings', 'Settings']] : [])];     // phones have a tab for the settings
  const pickSide = h`<div class="seg" role="group" aria-label="Show">${pages.map(([id, label]) => h`<button type="button" data-act="roster" data-id="${id}" ${pressed(ui.roster === id)}>${label}</button>`)}</div>`;
  if (ui.roster === 'settings') return h`<h2 class="sr">Settings</h2>${wide.matches && pickSide}${settingsView()}`;
  if (ui.roster === 'enemy') return h`<h2 class="sr">Enemy leaders</h2>${pickSide}
    <section class="people ${many && 'many'}" data-part="foes"><p class="muted">Enemy leaders are saved here when you track their rallies. You can also add the ones you already know.</p>
      ${s.enemies.some((l) => !l.auto) && h`<ul class="foes">${s.enemies.filter((l) => !l.auto).map((l) => h`<li data-part="e-${l.id}"><button type="button" class="who" data-act="edit" data-side="enemy" data-id="${l.id}"><span class="name">${l.name}</span><span class="marches">${marchText(l)}</span><span class="glyph">${icon('edit')}</span><span class="sr">Edit</span></button></li>`)}</ul>`}
      <h3>Add an enemy leader</h3>${addForm('enemy')}</section>`;
  return h`<h2 class="sr">Our leaders</h2>${pickSide}
    ${s.allies.length > 0 && h`<div class="pair-row" data-part="new"><button type="button" data-act="adding" aria-expanded="${String(adding)}">${icon(adding ? 'x' : 'plus')}${adding ? 'Close' : 'Add leaders'}</button><button type="button" data-act="newGroup">${icon('plus')}New group</button></div>`}
    ${adding && h`<section class="people ${many && 'many'}" data-part="add"><h3>Add a rally leader</h3>${addForm('ally')}
      ${s.groups.length > 1 && h`<div class="into" role="group" aria-label="Add new leaders to"><span class="muted">Add them to</span>${[...s.groups, { id: null, name: 'No group' }].map((x) => h`<button type="button" data-act="into" data-id="${x.id || ''}" ${pressed(x.id === into)}>${x.name}</button>`)}</div>`}
      ${!s.allies.length && h`<p class="muted small">Enter each leader’s march time to the castle. The game shows it when they set off. Type 37 for 0:37, or 120 for 1:20.</p>`}</section>`}
    ${s.allies.length > 0 && h`<section class="people groups ${many && 'many'}" data-part="groups"><p class="muted">${mouse.matches ? 'Drag leaders to another group, or tap a few and pick where they go.' : 'Tap leaders, then pick the group to move them to.'}</p>
      ${many && h`<div class="cols" aria-hidden="true">${targets().map((t) => h`<span>${targetName(t)}</span>`)}</div>`}
      ${s.groups.map((g) => box(g.id, g.name, inGroup(g.id)))}
      ${(loose.length > 0 || sel.length > 0) && box(null, 'No group', loose)}</section>`}
    ${sel.length ? h`<div class="go tall" data-part="move"><div class="note top"><b>Move ${sel.length === 1 ? sel[0].name : plural(sel.length, 'leader')} to</b><button type="button" class="quiet icon" data-act="unsel" aria-label="Close">${icon('x')}</button></div>
      <div class="into big">${[...s.groups, { id: null, name: 'No group' }].filter((g) => sel.some((l) => l.group !== g.id)).map((g) => h`<button type="button" data-act="move" data-id="${g.id || ''}">${g.name}</button>`)}<button type="button" class="new" data-act="moveNew">${icon('plus')}New group</button></div></div>` : ''}`;
}

/* ---------- sheets ---------- */

const editSheet = (side, id) => () => {
  const s = board(), l = (side === 'ally' ? s.allies : s.enemies).find((x) => x.id === id);
  return l && { id: `edit-${id}`, title: l.name, sub: side === 'ally' ? 'Our leader' : 'Enemy leader', body: h`<form class="stack" data-act="saveLeader" data-side="${side}" data-id="${id}" autocomplete="off">
    <label class="f">Name<input id="e-name" name="name" maxlength="24" required value="${l.name}"></label>
    <fieldset><legend>March time${targets().length > 1 ? ' to each target' : ' to the castle'}</legend><div class="marchgrid">${targets().map((t) => h`<label class="f">${targetName(t)}<input id="e-${t}" name="${t}" data-fill="span" inputmode="numeric" placeholder="0:00" value="${l.march[t] ? fmtSpan(l.march[t]) : ''}"></label>`)}</div></fieldset>
    ${side === 'ally' && s.groups.length > 0 && h`<label class="f">Group<select id="e-group" name="group">${[...s.groups, { id: '', name: 'No group' }].map((g) => h`<option value="${g.id}" ${on(g.id === (l.group || ''), 'selected')}>${g.name}</option>`)}</select></label>`}
    <div class="row"><button class="primary">Save</button><button type="button" class="quiet danger push" data-act="removeLeader" data-side="${side}" data-id="${id}" data-sure="Tap again to remove">Remove</button></div></form>` };
};
const groupSheet = (id, fresh) => () => {
  const s = board(), g = s.groups.find((x) => x.id === id);
  return (g || fresh) && { id: `group-${id}`, title: g ? g.name : 'New group', body: h`<form class="stack" data-act="saveGroup" data-id="${id}" autocomplete="off">
    <label class="f">Name<input id="g-name" name="name" maxlength="24" required value="${g ? g.name : ''}"></label>
    ${g && inGroup(id).length > 0 && h`<p class="muted small">If you remove this group, its leaders stay on the board under No group.</p>`}
    <div class="row"><button class="primary">Save</button>${g && h`<button type="button" class="quiet danger push" data-act="removeGroup" data-id="${id}" data-sure="Tap again to remove">Remove group</button>`}</div></form>` };
};
$('sheet').addEventListener('close', () => {
  if ($('sheet').open) return;
  ui.edit = ui.typing = null; ui.odd = '';
  if (ui.back) { ui.when = ui.back.when; ui.back = null; ui.picked = new Set(); keepPrefs(); }     // picks and set times are for one call only
});
const linkOf = (code) => `${location.host}/r/${code}`;

/* ---------- keeping the board over the game ---------- */

const inApp = matchMedia('(display-mode:standalone)').matches || navigator.standalone === true, canFloat = android || iphone;
let install = null;                                         // Chrome hands this over when it can add the icon itself
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); install = e; if (S) draw(); });
addEventListener('appinstalled', () => { install = null; if (S) draw(); });
// iPhones open whichever page you added, so they get no manifest: its start page wouldn't know your board there.
if (!iphone && !window.RALLY_EXAMPLE) document.head.append(Object.assign(document.createElement('link'), { rel: 'manifest', href: '/rallies/app.webmanifest' }));
const floatView = () => h`<div class="float">
  ${!inApp && h`<div><b>Add it to your home screen</b><p class="muted small">${iphone ? 'In Safari, tap Share, then Add to Home Screen. The icon opens this board.' : 'You get a KvK Rally icon that opens the last board you used.'}</p>
    ${install ? h`<button type="button" class="primary" data-act="install">${icon('plus')}Add the icon</button>` : !iphone && h`<p class="muted small">Open your browser’s menu and tap <b>Add to Home screen</b>.</p>`}</div>`}
  ${iphone ? h`<p class="muted small">iPhones don’t let one app float over another, so you switch between the game and the board.</p>` : h`<div><b>Float it over the game</b>
    <ul class="muted small"><li>On a Pixel with Android 17, hold the KvK Rally icon and tap <b>Bubble</b>.</li><li>On a Samsung, open KvK Rally and go to your recent apps. Tap its icon there, then <b>Open in pop-up view</b>.</li></ul></div>`}
  <div><b>Mini view</b><p class="muted small">It shows the next enemy hit, your next rally and the buttons you need. Small windows switch to it by themselves.</p><button type="button" data-act="mini">${icon('float')}Show the mini view</button></div></div>`;
const floatSheet = () => ({ id: 'float', title: 'Keep the board over the game', body: floatView() });

/* ---------- colors: light or dark, and color blind modes. Only for this device ---------- */

const THEMES = [['', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], SIGHTS = [['', 'Off'], ['rg', 'Red-green'], ['by', 'Blue-yellow']], darkOut = matchMedia('(prefers-color-scheme:dark)');
const showColors = () => Object.assign(document.documentElement.dataset, { theme: prefs.theme || (darkOut.matches ? 'dark' : 'light'), sight: prefs.sight || '' });
showColors(); darkOut.addEventListener('change', showColors);
const pickOne = (act, label, list) => h`<div class="seg" role="group" aria-label="${label}">${list.map(([id, name]) => h`<button type="button" data-act="${act}" data-id="${id}" ${pressed((prefs[act] || '') === id)}>${name}</button>`)}</div>`;
const colorView = () => h`<div class="choice"><h4>Light or dark</h4>${pickOne('theme', 'Light or dark', THEMES)}<p class="muted small">Auto matches your device.</p></div>
  <div class="choice"><h4>Color blind mode</h4>${pickOne('sight', 'Color blind mode', SIGHTS)}<p class="swatch" aria-hidden="true"><span class="enemy"><i class="mark solid"></i>Enemy</span><span class="ally"><i class="mark solid"></i>Ours</span><span class="clock">12:34</span></p>
    <p class="muted small">Pick the one where these three look different to you.</p></div>`;
const colorSheet = () => ({ id: 'colors', title: 'Colors', sub: 'This only changes your device.', body: h`<div class="stack">${colorView()}</div>` });
const settingsView = () => h`
  ${[['view', 'Watch link', 'Send this to everyone. They see the clock and the board, and can’t change anything.'], ['edit', 'Commander link', 'Send this only to people who call rallies. Anyone with it can change everything here.']].map(([which, title, hint]) => h`<section class="people" data-part="s-${which}"><div><h3>${title}</h3><p class="muted small">${hint}</p></div>
    <div class="linkbox"><code>${S.links ? linkOf(S.links[which]) : 'kingshot.auberon.ph/r/…'}</code><button type="button" data-act="copyLink" data-id="${which}">${icon('copy')}Copy</button></div>
    ${S.links && h`<div><button type="button" class="quiet flush" data-act="replace" data-id="${which}" data-sure="Tap again to stop the old link">Replace this link</button></div>`}</section>`)}
  <section class="people" data-part="towers"><label class="check"><input type="checkbox" data-act="towers" ${on(board().towers, 'checked')}><span>Attack towers too<small class="muted">The board gets a tab for each tower, and leaders get a march time to each one.</small></span></label></section>
  <section class="people" data-part="delays"><div><h3>When you call a rally, it can open in</h3><p class="muted small">Pick the ones you want as buttons. A set time is always there too.</p></div>
    <div class="into" role="group" aria-label="Seconds until the first rally opens">${DELAYS.map((x) => h`<button type="button" data-act="delay" data-secs="${x}" ${pressed(delaysOf(board()).includes(x))}>${x} s</button>`)}</div></section>
  ${!wide.matches && canFloat && h`<section class="people" data-part="s-float"><h3>Keep the board over the game</h3>${floatView()}</section>`}
  <section class="people" data-part="s-colors"><div><h3>Colors</h3><p class="muted small">This only changes your device.</p></div>${colorView()}</section>
  <section class="people" data-part="s-name"><form class="stack" data-act="title" autocomplete="off"><label class="f">Board name<input id="title" name="title" maxlength="40" required value="${board().title}"></label><div><button>Save name</button></div></form>
  ${!window.RALLY_EXAMPLE && h`<p><a href="/rallies/">All your boards</a></p>`}</section>`;

/* ---------- doing things ---------- */

let undone = null, calledOff = '';
// Shows a change at once and sends it on. Says so if it can't be done.
function send(op, failed) {
  try { S.send(op, (m) => { toast(m, { bad: true }); if (failed) failed(); }); return true; } catch (e) {
    if (!(e instanceof OpError)) throw e;
    toast(e.message, { bad: true }); return false;
  }
}
// Puts a call on the board and starts copying its message. Browsers only allow the copy if it starts within the tap itself.
function launch(d, target) {
  const id = newId(), lifted = active(board(), clock()).filter((r) => r.side === 'ally' && r.target === target && d.picked.some((l) => l.id === r.leader));
  if (!send({ type: 'call', id, target, group: d.g ? d.g.id : null, leaders: d.picked.map((l) => l.id), mode: d.mode, at: d.at })) return null;
  // taking it back also puts back the rallies it replaced
  const undo = () => { send({ type: 'cancel', ids: d.marches.map((m, i) => `${id}-${i}`) }); if (lifted.length) send({ type: 'restore', rallies: lifted }); };
  ui.mine.add(id); ui.show = `r-${id}`;
  return { id, undo, copying: copyText(callText(d.marches, target, d.g ? d.g.name : '')) };
}
// Copies a message for chat. If this browser won't, it shows the text to copy by hand.
async function share(text, done, buttons) {
  if (await copyText(text)) return toast(done, { buttons });
  openSheet(() => ({ id: 'text', title: 'Copy this and paste it in chat', body: h`<pre class="msg" id="msg">${text}</pre>` }));
}
// The same for an enemy's ETA, which is copied when it's posted and when someone syncs the march timer
async function told(copying, name, done, buttons) {
  if (await copying) toast(`${done}. ETA copied, paste it in chat.`, { buttons });
  else toast(`${done}, but the ETA wasn\u2019t copied. Tap the copy button next to ${name}.`, { bad: true, buttons });
}
// Back on the board after a call, a message says whether it was copied and offers to take it back.
async function tell(c, name) {
  undone = c.undo;
  const ok = await c.copying, buttons = [['undo', 'Undo']];
  if (ok) toast(`${name ? `${name} copied` : 'Copied'}. Paste it in chat.`, { buttons });
  else toast('The rally is on the board, but it wasn\u2019t copied. Tap Copy times under it.', { bad: true, buttons });
}
function moveTo(group) { if (send({ type: 'move', ids: [...ui.sel], group })) ui.sel = new Set(); }
const spanOr = (form, name) => {                              // a march time from a form: null when empty
  const v = form.elements[name].value.trim();
  if (!v) return null;
  const s = parseSpan(v);
  if (!s) { form.elements[name].focus(); throw new OpError('Enter a march time like 0:45 or 1:20.'); }
  return s;
};

const toTop = () => { window.scrollTo(0, 0); const side = document.querySelector('.side-col'); if (side) side.scrollTop = 0; };

const ACTS = {
  close: () => closeSheet(),
  tab: (d) => {
    hideToast(); closeSheet();
    away = d.id !== 'board' && (away || mini());
    ui.tab = d.id; ui.sel = new Set();
    if (d.id === 'settings') ui.roster = 'settings'; else if (d.id === 'leaders' && ui.roster === 'settings') ui.roster = 'ally';
    if (d.to === '#ally-name') { ui.adding = true; ui.roster = 'ally'; }
    ui.focus = d.to || ''; toTop();
  },
  toBoard: () => ACTS.tab({ id: 'board' }),
  watch: (d) => { ui.watch = d.id; },
  mini: () => { hideToast(); closeSheet(); ui.tab = 'board'; setMini(true); toTop(); },
  full: () => { hideToast(); ui.tab = 'board'; setMini(false); toTop(); },
  floatHelp: () => openSheet(floatSheet),
  colors: () => openSheet(colorSheet),
  theme: (d) => { prefs.theme = d.id; keepPrefs(); showColors(); },
  sight: (d) => { prefs.sight = d.id; keepPrefs(); showColors(); },
  install: async () => { const ask = install; install = null; await ask.prompt(); },
  fold: (d) => { ui.open[d.id] = d.open !== 'true'; },
  // Starts with the group you called last, so calling it again is one more tap
  plan: () => {
    hideToast();
    if (!delaysOf(board()).includes(Number(ui.when))) ui.when = String(delaysOf(board())[0]);     // the one you used last isn't offered any more
    ui.back = { when: ui.when }; ui.target = quickTarget();
    const out = outNow(clock()), ready = board().groups.filter((g) => freeIn(g, ui.target, out).length), g = ready.find((x) => x.id === ui.last) || ready[0];
    ui.picked = new Set(g ? freeIn(g, ui.target, out).map((l) => l.id) : []); openSheet(callSheet);
  },
  pickGroup: (d) => {
    const free = freeIn(board().groups.find((g) => g.id === d.id), ui.target, outNow(clock())).map((l) => l.id), same = free.length === ui.picked.size && free.every((id) => ui.picked.has(id));
    ui.picked = new Set(same ? [] : free);
  },
  own: (d) => { if (!ui.picked.delete(d.id)) ui.picked.add(d.id); },
  when: (d) => {
    ui.when = d.id; keepPrefs();
    if (d.id === 'at' && (timeAt() === null || timeAt() < clock())) ui.at = fmtClock(Math.ceil((clock() + 45e3) / 60e3) * 60e3);     // the next whole minute, with time to paste
  },
  mode: (d) => { ui.mode = d.id; if (d.id === 'land' && timeAt() < clock() + 330e3) ui.at = fmtClock(Math.ceil((clock() + 420e3) / 60e3) * 60e3); },
  call: () => {
    const d = draft(), c = !d.wrong && launch(d, ui.target);
    if (!c) return;
    if (d.g) ui.last = d.g.id;
    closeSheet(); return tell(c, d.g && d.g.name);
  },
  // Someone can't make it. Everyone else's time still holds.
  drop: (d) => {
    const r = board().rallies.find((x) => x.id === d.id);
    if (!r || !send({ type: 'cancel', ids: [r.id] })) return;
    undone = () => send({ type: 'restore', rallies: [r] });
    closeSheet(); toast(`${r.name} is out of the call.`, { buttons: [['undo', 'Undo']] });
  },
  recopy: (d) => { const rs = board().rallies.filter((r) => r.call === d.id); return share(callText(rs, rs[0].target, rs[0].group), 'Copied. Paste it in chat.'); },
  copyOne: (d) => { const r = board().rallies.find((x) => x.id === d.id); return r && share(oneEta(r, clock()), `${r.name}\u2019s ETA copied. Paste it in chat.`); },
  copyEta: (d) => { const now = clock(); return share(etaText(incoming(d.targets.split(','), now), now), 'Enemy ETAs copied. Paste them in chat.'); },
  cancel: (d) => {
    const ids = d.ids.split(','), gone = board().rallies.filter((r) => ids.includes(r.id));
    if (!send({ type: 'cancel', ids })) return;
    closeSheet(); undone = () => send({ type: 'restore', rallies: gone });
    if (gone[0].side === 'enemy') return toast(`${gone[0].name}\u2019s rally is off the board.`, { buttons: [['undo', 'Undo']] });
    const name = gone.length > 1 && gone[0].group ? gone[0].group : gone.map((r) => r.name).join(', ');
    calledOff = `${name}: the ${inText(gone[0].target)} rally is cancelled. Don\u2019t open.`;
    toast('The call is cancelled.', { buttons: [['sayOff', 'Copy for chat'], ['undo', 'Undo']] });
  },
  sayOff: () => share(calledOff, 'Copied. Paste it in chat.'),
  undo: () => { hideToast(); if (undone) undone(); undone = null; },

  // The timer runs from this tap. Nothing goes on the board until it's confirmed.
  spot: () => { hideToast(); ui.typing = null; ui.odd = ''; ui.edit = { id: null, side: 'enemy', target: quickTarget(), leader: null, name: '', march: null, open: thisSecond(clock()) }; openSheet(rallySheet); ui.focus = mouse.matches ? '#left-rally' : ''; },
  adjust: (d) => {
    const r = board().rallies.find((x) => x.id === d.id);
    if (!r) return;
    hideToast(); ui.typing = null; ui.odd = ''; ui.edit = { ...r, open: thisSecond(r.open), march: r.march || null }; openSheet(rallySheet);
    if (!known(r) && clock() >= leavesAt(r)) ui.focus = '#left-march';                       // the one thing that's missing
  },
  who: (d) => { const e = ui.edit; e.leader = e.leader === d.id ? null : d.id; e.name = ''; $('foe-name').value = ''; },
  nudge: (d) => {
    const e = ui.edit, now = clock(), by = Number(d.by), foe = e.side === 'enemy';
    ui.typing = null; ui.odd = '';
    for (const el of document.querySelectorAll('[data-type=left]')) el.value = '';
    if (d.box === 'march') e.march = Math.max(1, (lined().march || Math.max(0, Math.floor((now - leavesAt(e)) / 1000))) + by);      // with nothing there yet, +10 means ten seconds left
    else e.open = foe ? Math.min(thisSecond(now), e.open + by * 1000) : e.open + by * 1000;              // an enemy's rally can't have more than five minutes left
  },
  saveRally: () => {
    const e = ui.edit, was = board().rallies.find((x) => x.id === e.id), name = e.name.trim();
    const t = clock(), gone = t >= leavesAt(e);
    if ($('left-rally').value === '0') e.open = thisSecond(t) - WAIT * 1000;                            // confirmed as it is, so it's a real 0: they've just set off
    if ($('left-march').value === '0' && gone) e.march = Math.max(1, Math.floor((t - leavesAt(e)) / 1000));      // or they've just hit
    ui.typing = null;                                        // so a time that makes no sense says so right away
    if (ui.odd) { ui.focus = `#left-${ui.odd}`; return; }
    if (!e.id) {
      const id = newId(), l = foeOf(e);
      if (!send({ type: 'track', id, target: e.target, leader: l ? l.id : newId(), ...(l ? {} : { name }), march: e.march, leaves: leavesAt(e) })) return;
      const r = board().rallies.find((x) => x.id === id);
      if (r) ui.show = `r-${id}`;
      const copying = r && copyText(oneEta(r, clock()));
      closeSheet(); undone = () => send({ type: 'cancel', ids: [id] });
      return r && told(copying, r.name, `${r.name} is on the board`, [['undo', 'Undo']]);
    }
    if (e.side === 'enemy' && name && name !== was.name && !send({ type: 'identify', id: e.id, name })) return;
    const r = board().rallies.find((x) => x.id === e.id);
    closeSheet();
    if (!r) return toast(`${name}\u2019s rally was already on the board.`);
    if (e.open !== was.open) send({ type: 'retime', id: r.id, open: e.open });
    if (e.march && e.march !== was.march) send({ type: 'leader', side: r.side, id: r.leader, ...((r.side === 'enemy' ? board().enemies : board().allies).some((l) => l.id === r.leader) ? {} : { name: r.name }), march: { [r.target]: e.march } });
    const now = board().rallies.find((x) => x.id === r.id);
    if (e.side === 'enemy' && !known(was) && now && known(now)) return told(copyText(oneEta(now, clock())), now.name, `${now.name}\u2019s march time is saved`);
  },
  roster: (d) => { ui.roster = d.id; ui.sel = new Set(); },

  adding: () => { ui.adding = !(ui.adding ?? !board().allies.length); ui.focus = ui.adding ? '#ally-name' : ''; },
  sel: (d) => { if (!ui.sel.delete(d.id)) ui.sel.add(d.id); },
  unsel: () => { ui.sel = new Set(); },
  move: (d) => moveTo(d.id || null),
  moveNew: () => {
    const s = board(), id = newId();
    let n = s.groups.length + 1;
    while (s.groups.some((g) => g.name === `Group ${n}`)) n++;
    if (send({ type: 'group', id, name: `Group ${n}` })) moveTo(id);
  },

  add: (d, form) => {
    if (d.side === 'ally') ui.adding = true;               // the form stays open for the next one
    const name = form.elements.name.value;
    const march = Object.fromEntries(targets().map((t) => [t, spanOr(form, t === 'castle' ? 'march' : t)]).filter(([, v]) => v));
    if (!send({ type: 'leader', side: d.side, id: newId(), name, march, ...(d.side === 'ally' ? { group: intoGroup() } : {}) })) return;
    form.reset(); form.elements.name.focus();
  },
  into: (d) => { ui.into = d.id || null; ui.focus = mouse.matches ? '#ally-name' : ''; },
  edit: (d) => openSheet(editSheet(d.side, d.id)),
  saveLeader: (d, form) => {
    const march = Object.fromEntries(targets().map((t) => [t, spanOr(form, t)]));
    const group = form.elements.group ? form.elements.group.value || null : undefined;
    if (send({ type: 'leader', side: d.side, id: d.id, name: form.elements.name.value, march, group })) { if (ui.back) openSheet(callSheet); else closeSheet(); }     // back to the call you were setting up
  },
  removeLeader: (d) => { if (send({ type: 'leaderRemove', side: d.side, id: d.id })) closeSheet(); },
  newGroup: () => openSheet(groupSheet(newId(), true)),
  editGroup: (d) => openSheet(groupSheet(d.id)),
  saveGroup: (d, form) => { if (send({ type: 'group', id: d.id, name: form.elements.name.value })) closeSheet(); },
  removeGroup: (d) => { if (send({ type: 'groupRemove', id: d.id })) closeSheet(); },
  delay: (d) => { const secs = Number(d.secs); send({ type: 'delay', secs, on: !delaysOf(board()).includes(secs) }); },
  towers: (d, el) => { send({ type: 'towers', on: el.checked }); if (!el.checked) ui.target = ui.watch = 'castle'; },

  share: () => ACTS.tab({ id: 'settings' }),
  copyLink: async (d) => (!S.links ? toast('This is an example, so it has no link. A board of your own has both.') : toast(await copyText(`${location.origin}/r/${S.links[d.id]}`) ? 'Copied' : 'Copying isn\u2019t allowed here. Select the link instead.')),
  replace: async (d) => {
    const old = S.code;
    await S.replaceLink(d.id);
    if (d.id === 'edit') { forget(old); remember({ code: S.code, title: board().title, role: 'edit' }); history.replaceState(null, '', `/r/${S.code}`); }
    toast('The old link no longer works. Send the new one.');
  },
  title: (d, form) => { if (send({ type: 'title', title: form.elements.title.value })) toast('Saved'); },

  make: async (d, form) => { const b = await api('POST', 'boards', { title: form.elements.title.value }); location.href = `/r/${b.edit}`; },
  tryIt: () => startExample(),
  dropBoard: (d) => { forget(d.id); home(); },
};

// A panel at the bottom slides up by itself (see style.css). When it's closed, a copy of it slides back down.
function putAway(panel, box) {
  if (still.matches || !panel.animate) return;
  panel.inert = true; panel.classList.add('leaving');
  for (const el of [panel, ...panel.querySelectorAll('[id],[data-act],[data-until]')]) for (const a of ['id', 'data-act', 'data-until']) el.removeAttribute(a);
  Object.assign(panel.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  document.body.append(panel);
  panel.animate({ transform: ['none', `translateY(${innerHeight - box.top}px)`] }, { duration: 200, easing: 'ease-in' }).finished.finally(() => panel.remove());
}
async function run(name, el) {
  if (el.dataset.sure && !el.classList.contains('sure')) {     // things that can't be undone take a second tap
    const label = el.textContent;
    el.classList.add('sure'); el.textContent = el.dataset.sure;
    setTimeout(() => { if (el.isConnected && el.classList.contains('sure')) { el.classList.remove('sure'); el.textContent = label; } }, 5000);
    return;
  }
  try { await ACTS[name]({ ...el.dataset }, el); } catch (e) {
    if (!(e instanceof OpError) && e.status === undefined) console.error(e);
    toast(e.message, { bad: true });
  }
  const panel = document.querySelector('.go.tall'), box = panel && panel.getBoundingClientRect(), twin = panel && panel.cloneNode(true);
  if (S) draw();
  if (box && box.height && !document.querySelector('.go.tall')) putAway(twin, box);
  const to = ui.focus && document.querySelector(ui.focus);
  ui.focus = '';
  if (to) to.focus();
  const row = ui.show && document.querySelector(`[data-part="${ui.show}"]`);
  ui.show = '';
  if (row) row.scrollIntoView({ block: 'nearest', behavior: still.matches ? 'auto' : 'smooth' });
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el && el.tagName !== 'FORM' && el.type !== 'checkbox') run(el.dataset.act, el);
});
document.addEventListener('change', (e) => {
  const { type } = e.target.dataset;
  if (type === 'me') { prefs.me = { ...prefs.me, [S.code || 'example']: e.target.value }; keepPrefs(); e.target.blur(); draw(); }
  if (type === 'watch') { ui.watch = e.target.value; e.target.blur(); draw(); }
  if (e.target.type === 'checkbox' && e.target.dataset.act) run(e.target.dataset.act, e.target); });
document.addEventListener('submit', (e) => { const el = e.target.closest('form[data-act]'); if (el) { e.preventDefault(); run(el.dataset.act, el); } });
// Enter confirms a typed time. On a phone it goes from a leader's name to their march time.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && S && !$('sheet').open && ui.sel.size) { run('unsel', document.body); return; }
  if (e.key !== 'Enter' || e.isComposing) return;
  const march = !mouse.matches && e.target.name === 'name' && e.target.form.elements.march;
  if (march && !march.value) { e.preventDefault(); march.focus(); }
});
// Tapping a time that's already filled in selects it, so the next digit replaces it
let entered = null;
document.addEventListener('focusin', (e) => { const el = e.target; entered = el.dataset && el.dataset.fill && el.value ? el : null; if (entered) el.setSelectionRange(0, 9); });
document.addEventListener('click', (e) => { if (entered && e.target === entered) entered.setSelectionRange(0, 9); entered = null; });      // the tap itself put the cursor somewhere in the middle
document.addEventListener('focusout', (e) => { const el = e.target, s = el.dataset && el.dataset.fill === 'span' && el.dataset.type !== 'left' ? parseSpan(el.value) : null; if (s) el.value = fmtSpan(s); if (ui.edit && ui.typing) { ui.typing.at = 0; draw(); } });      // 0:75 becomes 1:15
// Typing a time takes effect with each digit, so the countdown starts from the moment the last one goes in.
document.addEventListener('input', (e) => {
  const kind = e.target.dataset.type, fill = e.target.dataset.fill;
  if (fill) {
    let to = fill === 'clock' ? fillClock(e.target.value) : fillSpan(e.target.value);
    if (to === '0' && /^delete/.test(e.inputType)) to = '';
    if (to !== e.target.value) e.target.value = to;
  }
  const v = e.target.value;
  if (kind === 'at') { ui.at = v; draw(); }
  if (kind === 'foeName') { ui.edit.name = v; if (!ui.edit.id) ui.edit.leader = null; draw(); }
  if (kind === 'left') {
    const it = ui.edit, now = clock(), box = e.target.dataset.box, t = ui.typing && ui.typing.box === box ? ui.typing : { box, off: now >= leavesAt(it), was: { open: it.open, march: it.march } };
    ui.typing = v ? { ...t, at: now } : null;
    const s = v === '0' ? null : spanLeft(v, box === 'rally' ? WAIT : 1800);                              // a lone 0 is the start of 0:37, not no time left
    ui.odd = v && v !== '0' && s === null ? box : '';
    if (!v) Object.assign(it, t.was);                       // emptied again: back to how it was
    else if (s !== null && box === 'rally') it.open = thisSecond(now) + (s - WAIT) * 1000;
    else if (s !== null) it.march = Math.max(1, t.off ? Math.floor((now - leavesAt(it)) / 1000) + s : s);       // on the way, it's how long they've been going plus what's left
    draw();
  }
});

// With a mouse, leaders can be dragged from group to group. A dragged leader who is one of several picked takes the others along.
const boxAt = (e) => document.body.classList.contains('dragging') && e.target.closest && e.target.closest('[data-drop]');
const lift = (box) => { for (const el of document.querySelectorAll('.over-me')) if (el !== box) el.classList.remove('over-me'); if (box) box.classList.add('over-me'); };
document.addEventListener('dragstart', (e) => {
  const li = e.target.closest && e.target.closest('[data-who]');
  if (!li) return;
  if (!ui.sel.has(li.dataset.who)) ui.sel = new Set([li.dataset.who]);
  e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', li.innerText);
  setTimeout(() => { document.body.classList.add('dragging'); draw(); });     // changing the page any sooner cancels the drag
});
document.addEventListener('dragover', (e) => { const box = boxAt(e); if (box) e.preventDefault(); lift(box); });
document.addEventListener('drop', (e) => { const box = boxAt(e); if (!box) return; e.preventDefault(); moveTo(box.dataset.drop || null); dropped(); });
// Also called on a drop: by then the row has moved to its new group, so the browser has nothing left to send dragend to.
function dropped() { document.body.classList.remove('dragging'); lift(null); ui.sel = new Set(); draw(); }
document.addEventListener('dragend', () => { if (document.body.classList.contains('dragging')) dropped(); });

/* ---------- getting in ---------- */

function plainBar() { document.body.classList.remove('king', 'mini'); delete document.body.dataset.tab; paint($bar, h`<div class="bar">${homeLink}<a class="home" href="/rallies/">KvK Rally Command</a>${utc()}</div>`); }
function home() {
  document.title = 'KvK Rally Command'; plainBar(); checkClock(2);
  const mine = boards();
  const make = h`<form class="stack" data-act="make" autocomplete="off">${mine.length > 0 && h`<h2>Make a new board</h2>`}<label class="f">Board name<input id="title" name="title" maxlength="40" placeholder="Castle Battle"></label><button class="primary wide">Make a board</button><p class="muted small">You get two links: one for commanders, one for everyone who only watches. Nobody needs to sign in.</p></form>`;
  paint($app, h`<div class="wrap narrow start" data-part="home">
    ${mine.length > 0 ? h`<section class="stack"><h1>Your boards</h1><ul class="boards">${mine.map((b) => h`<li><a href="/r/${b.code}"><b>${b.title}</b><small>${b.role === 'edit' ? 'You can change it' : 'You can watch it'}</small></a><button type="button" class="quiet icon" data-act="dropBoard" data-id="${b.code}" aria-label="Take ${b.title} off this list">${icon('x')}</button></li>`)}</ul></section>`
    : h`<div class="stack"><h1>Land every rally together</h1><p>Set how long each leader marches. Pick a group, and everyone gets the second to open their rally. Track enemy rallies on the same board to see who hits first.</p></div>`}
    ${make}
    <div class="or">or</div>
    <button type="button" data-act="tryIt">Try it with example leaders</button>
    <p><a href="/">All Kingshot tools</a></p></div>`);
}
const problem = (title, text) => { S = null; document.title = title; closeSheet(); plainBar(); paint($app, h`<div class="wrap narrow"><div class="stack notice" data-part="problem">${icon('alert')}<h1>${title}</h1><p>${text}</p><a class="btn" href="/rallies/">Go to your boards</a></div></div>`); };

function startExample() { S = example({ onchange: () => draw() }); draw(); toTop(); }
async function open(code) {
  plainBar();
  try {
    S = await remote(code, { onchange: () => { if (S) draw(); }, onlost: (e) => { forget(code); problem('This link stopped working', e.message); } });
  } catch (e) {
    if (e.status === 404 && e.said) { forget(code); return problem('This link doesn\u2019t open a board', e.message); }
    problem('The board didn\u2019t load', `${e.message} This page keeps trying.`);
    return setTimeout(() => open(code), 3000);
  }
  remember({ code: S.code, title: board().title, role: S.role });
  draw();
}

const code = /^\/r\/([^/]+)/.exec(location.pathname);
const last = !code && new URLSearchParams(location.search).has('app') && boards()[0];
if (window.RALLY_EXAMPLE) startExample(); else if (last) location.replace(`/r/${last.code}`); else if (code) open(code[1].toUpperCase()); else home();

// KvK Buffs Planner, all pages. The address decides which one:
//   /buffs/          who you are, your kingdoms, and the site admin's list
//   /buffs/king?k=N  the King's dashboard            /buffs/k/N  a kingdom's public schedule
//   /b/CODE          a player's own page             /s/CODE     a shared schedule
//   /k/CODE          claim the crown (or an officer role)
(() => {
'use strict';

/* ---------- basics ---------- */

const $ = (id) => document.getElementById(id);
const $app = $('app'), $bar = $('bar'), $sheet = $('sheet'), $toast = $('toast');
const BUFFS = {
  chief: ['Chief Minister', '+10% construction, research and training speed'],
  noble: ['Noble Advisor', '+50% training speed, +200 training capacity'],
  justice: ['Minister of Justice', '+80% resource production'],
  interior: ['Minister of the Interior', '+100% healing speed, +5,000 infirmary capacity'],
  field: ['Field Commander', '+10% squads\u2019 lethality'],
  marshal: ['Marshal', '+5% squads\u2019 attack, +2,500 deployment capacity'],
};
const buffName = (b) => BUFFS[b][0];
const DAY = 864e5, HALF = 18e5, NONE = '0'.repeat(48);

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (v) => (v == null || v === false || v === true ? '' : Array.isArray(v) ? v.map(fmt).join('') : v.html !== undefined ? v.html : esc(v));
// Everything put into a page goes through here, so names and notes can't carry markup.
const h = (parts, ...vals) => ({ html: parts.reduce((out, p, i) => out + p + (i < vals.length ? fmt(vals[i]) : ''), '') });
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
const oops = (text) => Object.assign(new Error(text), { status: 0 });
const SELECTED = { html: 'selected' }, DISABLED = { html: 'disabled' };

const ICONS = {
  copy: '<rect x="9" y="9" width="11.5" height="11.5" rx="2"/><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5"/>',
  check: '<path d="M5 12.5 10 17.5 19 7"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  find: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.5"/>',
  pin: '<path d="M12 16v5M8 3.5h8l-1 6 3 3.5v2.5H6V13l3-3.5z"/>', ask: '<path d="M8.5 9a3.5 3.5 0 1 1 5.2 3.1c-1.1.6-1.7 1.3-1.7 2.7M12 18.5v.01"/>',
  alert: '<path d="M12 4 2.8 20h18.4zM12 10.5V15M12 17.5v.01"/>', lock: '<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>',
  note: '<path d="M6 3.5h8.5L19 8v12.5H6zM9.5 12h6M9.5 16h4"/>', day: '<rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M4 10.5h16M8.5 3v4M15.5 3v4"/>',
  people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c.4-3.3 2.7-5 6-5s5.6 1.7 6 5M15.5 5.6a3.2 3.2 0 0 1 0 5.8M17.6 14.9c2 .6 3.1 2.1 3.4 4.6"/>',
  share: '<path d="M12 15V4M8 8l4-4 4 4M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6"/>', team: '<path d="M12 3.5 5 6v6c0 4.2 2.8 7 7 8.5 4.2-1.5 7-4.3 7-8.5V6z"/>',
  user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c.6-4 3.4-6 7.5-6s6.9 2 7.5 6"/>', redo: '<path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.5 3.5v4h-4"/>',
  swap: '<path d="M7 4v15M4 16l3 3 3-3M17 20V5M14 8l3-3 3 3"/>', edit: '<path d="m4 20 1-4.5 11-11L19.5 8l-11 11z"/>', out: '<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>', bin: '<path d="M5 7h14M9.5 7V4.5h5V7M7 7l1 13h8l1-13"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', go: '<path d="m9 5 7 7-7 7"/>', back: '<path d="m15 5-7 7 7 7"/>', undo: '<path d="M8 5 4 9l4 4M4 9h10.5a5.5 5.5 0 0 1 0 11H9"/>',
};
const icon = (name) => ({ html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>` });

/* ---------- drawing: only what changed is touched, so focus, scroll and half-typed text survive ---------- */

const keyOf = (n) => (n.dataset && n.dataset.part) || n.id || '';
const chosen = (select) => { const o = [...select.options].find((x) => x.defaultSelected); return o && o.value; };
function sync(live, next) {
  if (live.nodeType !== 1) { if (live.data !== next.data) live.data = next.data; return; }
  const kind = live.nodeName, was = kind === 'SELECT' ? chosen(live) : kind === 'INPUT' || kind === 'TEXTAREA' ? live.defaultValue : null;
  for (const { name } of [...live.attributes]) if (!next.hasAttribute(name) && !(name === 'open' && kind === 'DETAILS')) live.removeAttribute(name);
  for (const { name, value } of next.attributes) if (live.getAttribute(name) !== value) live.setAttribute(name, value);
  if (kind === 'INPUT') live.checked = next.defaultChecked;
  if (kind !== 'TEXTAREA') children(live, next); else live.defaultValue = next.defaultValue;
  if (kind === 'SELECT') { const now = chosen(live); if (now !== undefined && now !== was) live.value = now; }
  else if (was !== null && was !== live.defaultValue && live !== document.activeElement) live.value = live.defaultValue;
}
function children(live, next) {
  const want = [...next.childNodes], wanted = new Set(want.map(keyOf)), keyed = new Map([...live.childNodes].map((n) => [keyOf(n), n]));
  let at = live.firstChild;
  for (const n of want) {
    const k = keyOf(n);
    let have = k ? keyed.get(k) : at;
    if (!k) while (have && (keyOf(have) || have.nodeName !== n.nodeName)) have = have.nextSibling;
    if (!have || have.nodeName !== n.nodeName) { live.insertBefore(n, at); continue; }
    while (at && at !== have && !(keyOf(at) && wanted.has(keyOf(at)))) { const gone = at; at = at.nextSibling; gone.remove(); }
    if (at === have) at = at.nextSibling; else live.insertBefore(have, at);
    sync(have, n);
  }
  while (at) { const gone = at; at = at.nextSibling; gone.remove(); }
}
function paint(el, view) {
  const t = document.createElement('template');
  t.innerHTML = fmt(view);
  const had = document.activeElement, d = el.contains(had) && had !== el ? { ...had.dataset } : null;
  children(el, t.content);
  if (!d || had.isConnected) return;                       // the button that was used is gone: go to its twin, or to the top of this part
  const twin = d.act && [...el.querySelectorAll('[data-act]')].find((x) => x.dataset.act === d.act && x.dataset.id === d.id && x.dataset.key === d.key && x.dataset.day === d.day);
  (twin || el.querySelector('h2[tabindex]') || $app).focus({ preventScroll: true });
}
const show = (view) => paint($app, view);

/* ---------- the sheet: one dialog for everything that opens over a page ---------- */

let sheetView = null, sheetFrom = null;                    // sheetView() gives { id, title, sub, body, tall }, or nothing to close
$sheet.innerHTML = '<div id="sheet-in" style="display:contents"></div>';
function openSheet(view) { sheetView = view; drawSheet(); }
const closeSheet = () => { sheetView = null; if ($sheet.open) $sheet.close(); };
function drawSheet() {
  const v = sheetView && sheetView();
  if (!v) return closeSheet();
  const fresh = $sheet.open && $sheet.dataset.view !== v.id;
  $sheet.dataset.view = v.id;
  $sheet.classList.toggle('tall', !!v.tall);
  if (!$sheet.open) sheetFrom = document.activeElement;
  paint($('sheet-in'), h`<div class="sheethead" data-part="head">${v.back && h`<button type="button" class="quiet icon" data-act="${v.back}" aria-label="Back">${icon('back')}</button>`}<div><h2 id="sheet-title" tabindex="-1" autofocus>${v.title}</h2>${v.sub && h`<p>${v.sub}</p>`}</div>
      <button type="button" class="quiet icon" data-act="close" aria-label="Close">${icon('x')}</button></div>
    <div class="sheetbody" data-part="${v.id}">${v.body}</div>`);
  if (fresh) $('sheet-title').focus({ preventScroll: true });
  if (!$sheet.open) { $sheet.append($toast); $sheet.showModal(); }    // the page behind is out of reach, so messages move in here
}
$sheet.addEventListener('close', () => {
  if ($sheet.open) return;                                 // another one opened straight away
  document.body.append($toast); sheetView = null;
  (sheetFrom && sheetFrom.isConnected ? sheetFrom : $app).focus({ preventScroll: true });
});
$sheet.addEventListener('cancel', () => { if (document.activeElement) document.activeElement.blur(); });   // Escape still saves the note being typed
let pressed = null;
$sheet.addEventListener('pointerdown', (e) => { pressed = e.target; });
$sheet.addEventListener('click', (e) => { if (e.target === $sheet && pressed === $sheet) closeSheet(); });
// A row in a sheet's list of actions
const item = (glyph, label, hint, attrs, danger) => h`<li><button type="button" class="${danger ? 'danger' : ''}" ${attrs}>${icon(glyph)}<span><span data-label>${label}</span>${hint && h`<small>${hint}</small>`}</span></button></li>`;

let toastTimer;
function toast(text, bad) {
  $toast.textContent = text; $toast.className = bad ? 'bad' : ''; $toast.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $toast.hidden = true; }, bad ? 7000 : 3500);
}

async function api(method, path, body) {
  let r, j = null;
  try {
    r = await fetch(`/api/buffs/${path}`, { method, credentials: 'same-origin', headers: method === 'GET' ? {} : { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
    j = await r.json();
  } catch { /* offline, or no server behind this page */ }
  if (r && r.ok && j) { if (j.now) skew = j.now - Date.now(); return j; }
  throw Object.assign(new Error((j && j.message) || (r ? 'The server didn\u2019t answer properly. Try again in a minute.' : 'You seem to be offline. Check your connection and try again.')), { status: r ? r.status : 0, code: j && j.error });
}

async function copy(text, done = 'Copied') {
  try { await navigator.clipboard.writeText(text); } catch {
    const t = Object.assign(document.createElement('textarea'), { value: text });
    ($sheet.open ? $sheet : document.body).append(t); t.select(); document.execCommand('copy'); t.remove();
  }
  toast(done);
}
// Which links were already copied on this device, so a King sending 70 of them can see where they got to.
const COPIED = 'kvk-copied';
let copied = [];
try { copied = JSON.parse(localStorage.getItem(COPIED)) || []; } catch { /* storage is off */ }
const markCopied = (codes) => { copied = [...new Set([...copied, ...codes])].slice(-1500); try { localStorage.setItem(COPIED, JSON.stringify(copied)); } catch { /* only for this visit then */ } };

/* ---------- times ---------- */

let skew = 0;                                              // how far this device's clock is from the server's
const clock = () => Date.now() + skew;
const two = (n) => String(n).padStart(2, '0');
const utc = (slot) => `${two(slot >> 1)}:${slot % 2 ? '30' : '00'}`;     // 48 is 24:00, the end of the day
const dayAt = (start, day) => Date.parse(`${start}T00:00:00Z`) + (day - 1) * DAY;
const dayName = (start, day, weekday = 'long') => new Date(dayAt(start, day)).toLocaleDateString('en-GB', { weekday, timeZone: 'UTC' });
const dayDate = (start, day) => new Date(dayAt(start, day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const when = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const nowSlot = (start, day) => { const t = clock() - dayAt(start, day); return t < 0 || t >= DAY ? -1 : Math.floor(t / HALF); };   // -1 on any other day
const firstOpen = (start, day) => Math.max(0, Math.min(48, Math.floor((clock() - dayAt(start, day)) / HALF) + 1));                 // the first that hasn't started
const isOver = (start, day) => clock() >= dayAt(start, day) + DAY;
// The viewer's own clock, with the weekday when it isn't the same day there. Empty when they're on UTC anyway.
function yours(start, day, slot) {
  const d = new Date(dayAt(start, day) + slot * HALF);
  if (!d.getTimezoneOffset()) return null;
  return { weekday: d.getDay() !== new Date(dayAt(start, day)).getUTCDay() ? d.toLocaleDateString('en-GB', { weekday: 'short' }) : '', time: `${two(d.getHours())}:${two(d.getMinutes())}` };
}
const local = (start, day, slot) => { const y = yours(start, day, slot); return y ? `${y.weekday && `${y.weekday} `}${y.time}` : ''; };
// The two clocks side by side, for the ticket
const clocks = (start, day, slot, said) => { const y = yours(start, day, slot); return h`<div class="clocks"><span><span class="big">${utc(slot)}</span> <span>${said || 'UTC, game clock'}</span></span>${y && h`<span class="yours"><span class="big">${y.time}</span> <span>${y.weekday && `${y.weekday}, `}your time</span></span>`}</div>`; };
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone.split('/').pop().replace(/_/g, ' ');
const zoneNote = (start) => (local(start, 1, 0) ? `Times are in UTC, the game clock. The small times are in your time zone (${zone()}).` : 'Times are in UTC, the game clock.');
const span = (ms) => { const m = Math.max(1, Math.ceil(ms / 6e4)), H = Math.floor(m / 60); return m >= 2880 ? plural(Math.floor(m / 1440), 'day') : H ? `${H} h ${m % 60} min` : plural(m, 'minute'); };
// "10:00 to 12:30, 18:00 to 18:30", from the slots a player picked
function rangesOf(slots, from = 0, most = 4) {
  const out = [];
  for (let i = from; i < 48; i++) if (slots[i] === '1') { let j = i; while (j < 48 && slots[j] === '1') j++; out.push(`${utc(i)} to ${utc(j)}`); i = j; }
  return out.length > most ? `${out.slice(0, most).join(', ')} and ${out.length - most} more` : out.join(', ');
}
const HOURS = h`<div class="hours" aria-hidden="true"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>`;

// Keeps "now" honest: redraws each minute, and asks the server again each half hour or when the page comes back into view.
let pageNo = 0;                                            // goes up when another page takes over, so the last one stops drawing
function keepTime(render, refresh) {
  const mine = pageNo;
  let minute = Math.floor(clock() / 6e4), slot = Math.floor(clock() / HALF), asked = Date.now();
  const look = (back) => {
    if (document.hidden || mine !== pageNo || document.querySelector('.sure')) return;
    const m = Math.floor(clock() / 6e4), s = Math.floor(clock() / HALF);
    if (s !== slot || (back && Date.now() - asked > 2e4)) { asked = Date.now(); queue = queue.then(refresh).catch(() => {}); render(); } else if (m !== minute) render();
    minute = m; slot = s;
  };
  setInterval(look, 5000);
  document.addEventListener('visibilitychange', () => look(true));
}

const site = location.host;
const linkText = (kind, code) => `${site}/${kind}/${code}`;
const linkBox = (text, what = 'link', code) => h`<div class="linkbox"><code>${text.split('/').map((part, i) => h`${i > 0 && h`/<wbr>`}${part}`)}</code><button type="button" data-act="copy" data-text="${text}" ${code ? h`data-code="${code}"` : ''} aria-label="Copy ${what}">${icon('copy')}Copy</button></div>`;

/* ---------- clicks and forms: one listener each, looked up in the page's own actions ---------- */

let actions = {}, queue = Promise.resolve();
const waiting = new Set();
const shared = {
  copy: async (d) => { await copy(d.text, d.done); if (d.code) { markCopied([d.code]); if (actions.redraw) actions.redraw(); } },
  account: () => openSheet(accountSheet),
  signout: async () => { await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' }); location.href = '/buffs/'; },
  reload: () => location.reload(),
};
// One at a time and in order: leaving a note field and tapping a button right after must do both. A double tap counts once.
// An action gets what the button said when it was tapped (its data and value), even if the page has been redrawn since.
function run(name, el) {
  const act = shared[name] || actions[name];
  if (!act) return;
  if (el.dataset.sure && !el.classList.contains('sure')) {                 // things that can't be undone take a second tap
    const label = el.querySelector('[data-label]') || el, was = label.textContent;
    label.setAttribute('aria-live', 'polite');
    el.classList.add('sure'); label.textContent = el.dataset.sure;
    setTimeout(() => { if (el.isConnected && el.classList.contains('sure')) { el.classList.remove('sure'); label.textContent = was; } }, 5000);
    return;
  }
  const d = { ...el.dataset }, v = el.type === 'checkbox' ? el.checked : el.value, key = JSON.stringify([name, d]);
  if (waiting.has(key) && el.type !== 'checkbox') return;
  waiting.add(key);
  if (el.tagName === 'BUTTON') el.setAttribute('aria-busy', 'true');
  queue = queue.then(() => act(d, el, v)).catch((e) => {
    if (e.status === undefined) console.error(e);
    if (el.type === 'checkbox') el.checked = el.defaultChecked;            // it didn't happen, so don't show that it did
    else if (el.tagName === 'SELECT' && chosen(el) !== undefined) el.value = chosen(el);
    toast(e.message, true);
    if (e.status === 401 && actions.signedOut) { closeSheet(); return actions.signedOut(); }
  }).catch((e) => toast(e.message, true)).finally(() => { waiting.delete(key); el.removeAttribute('aria-busy'); el.classList.remove('sure'); });
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.tagName === 'FORM' || el.tagName === 'SELECT' || el.type === 'checkbox' || el.dataset.on === 'change') return;
  if (el.dataset.act === 'close') return closeSheet();
  run(el.dataset.act, el);
});
document.addEventListener('change', (e) => { const el = e.target.closest('[data-act]'); if (el && (el.tagName === 'SELECT' || el.type === 'checkbox' || el.dataset.on === 'change')) run(el.dataset.act, el); });
document.addEventListener('submit', (e) => { const el = e.target.closest('form[data-act]'); if (el) { e.preventDefault(); run(el.dataset.act, el); } });
document.addEventListener('input', (e) => { const f = e.target.dataset.typing && actions[e.target.dataset.typing]; if (f) f(e.target.value); });
const field = (form, name) => form.elements[name].value;

/* ---------- pieces more than one page uses ---------- */

let user = null;                                           // who's signed in, for the bar and the account sheet
const accountSheet = () => ({ id: 'account', title: user.name, sub: user.password ? 'Signed in with a password' : 'Signed in with Discord',
  body: h`<ul class="menu" style="border:0;margin-top:-16px"><li><a href="/buffs/">${icon('team')}Your kingdoms</a></li><li><a href="/">${icon('day')}All Kingshot tools</a></li>
    <li><button type="button" id="signout" data-act="signout">${icon('out')}Sign out</button></li></ul>` });
function bar({ title, sub, nav }) {
  document.body.classList.toggle('king', !!nav);            // leaves room for the thumb bar
  paint($bar, h`<div class="bar">${title ? h`<h1>${title}</h1>` : h`<a class="home" href="/buffs/">KvK Buffs Planner</a>`}${sub && h`<span class="span">${sub}</span>`}
    ${nav && h`<nav id="nav" aria-label="Sections">${nav}</nav>`}
    ${user ? h`<button type="button" class="quiet" data-act="account" aria-label="Your account, ${user.name}">${icon('user')}<span>${user.name}</span></button>` : h`<a class="btn quiet" href="/">All tools</a>`}</div>`);
}

const discordUrl = () => `/auth/discord/login?next=${encodeURIComponent(location.pathname + location.search.replace(/[?&]signin=failed/, ''))}`;
const signInButton = () => h`${new URLSearchParams(location.search).has('signin') && h`<div class="callout">${icon('alert')}<p>Discord sign-in didn\u2019t finish. Try again.</p></div>`}<a class="btn primary wide" href="${discordUrl()}">Sign in with Discord</a>`;
// Discord or a password. The password form is on the start page; on a King or officer link it sets a new one instead.
const passwordForm = () => h`<form class="stack" data-act="login"><h3>Sign in with a password</h3>
  <label class="f">Kingdom number<input name="kingdom" inputmode="numeric" pattern="[0-9]{1,5}" required value="${new URLSearchParams(location.search).get('k') || ''}"></label>
  <label class="f">Your name<input name="name" required maxlength="30" autocomplete="username" autocapitalize="off"></label>
  <label class="f">Password<input name="password" type="password" required maxlength="128" autocomplete="current-password"></label>
  <button class="wide">Sign in</button>
  <details><summary>Forgot your password?</summary><p>If you\u2019re King, ask this site\u2019s admin for a new King link. If you\u2019re an officer, ask your King to remove you and send a new officer link.</p></details></form>`;
const login = async (d, f) => { const r = await api('POST', 'login', { kingdom: field(f, 'kingdom'), name: field(f, 'name'), password: field(f, 'password') }); location.href = `/buffs/king?k=${r.kingdom}`; };
// A page with nothing to show but what happened and what to do about it
const problem = (title, text, glyph = 'alert', button) => { document.title = title; bar({}); show(h`<div class="stack notice narrow" data-part="problem">${icon(glyph)}<h1>${title}</h1><p>${text}</p>${button}</div>`); };

// The five prep days. status(d) gives [text, class].
const dayTabs = (start, days, current, status) => h`<nav class="days" aria-label="Prep days" data-part="days">${days.map((d) => {
  const [text, cls] = status(d), today = nowSlot(start, d.day) >= 0;
  return h`<button type="button" data-act="day" data-day="${d.day}" ${d.day === current ? { html: 'aria-current="true"' } : ''} class="${today ? 'today' : ''}"><b>${dayName(start, d.day, 'short')} ${new Date(dayAt(start, d.day)).getUTCDate()}</b><span class="${cls || ''}">${text}</span>${today && h`<span class="sr">, today</span>`}</button>`;
})}</nav>`;
const timeCell = (start, day, s) => h`<span class="t">${utc(s)}${local(start, day, s) && h`<small>${local(start, day, s)}</small>`}</span>`;
const person = (p) => h`${p.name} <span class="tag">${p.alliance}</span>`;

// A published day, grouped by buff, for players, shared links and the King's preview. Today's earlier slots fold away.
function scheduleView(start, d, { me, earlier } = {}) {
  const buffs = Object.keys(BUFFS).filter((b) => d.slots.some((s) => s.buff === b));
  if (!buffs.length) return h`<p class="muted">Nobody has a slot on ${dayName(start, d.day)}.</p>`;
  const now = nowSlot(start, d.day);
  return buffs.map((b) => {
    const all = d.slots.filter((s) => s.buff === b), old = all.filter((s) => s.slot < now), mine = (s) => me && s.name === me.name && s.alliance === me.alliance;
    return h`<section data-part="${b}"><div class="lanehead"><h3>${buffName(b)}</h3><span class="muted small">${plural(all.length, 'player')}, 30 minutes each</span></div>
      <ol class="slots ${all.length > 12 ? 'two' : ''}">${old.length > 2 && fold(old, earlier)}${all.filter((s) => old.length < 3 || earlier || s.slot >= now).map((s) => h`
        <li data-part="${b}${s.slot}" class="${s.slot < now ? 'past' : ''} ${s.slot === now ? 'now' : ''} ${mine(s) ? 'me' : ''}"><span class="line">${timeCell(start, d.day, s.slot)}<span class="who">${person(s)}${mine(s) && h` <strong>(you)</strong>`}${s.slot === now && h` <span class="sr">now</span>`}</span></span></li>`)}</ol></section>`;
  });
}
const fold = (old, open, extra) => h`<li data-part="fold"><button type="button" class="fold" data-act="earlier" aria-expanded="${String(!!open)}"><span class="who">${plural(old.length, 'earlier slot')}${extra}</span><b>${open ? 'Hide' : 'Show'}</b></button></li>`;

// Today, unless there's something more useful to open on
const todayOf = (start, days) => { const n = Math.floor((clock() - dayAt(start, 1)) / DAY) + 1; return n >= 1 && n <= 5 ? n : (days.find((d) => d.buff) || days[0]).day; };

/* ---------- a player's page, /b/CODE ---------- */

async function playerPage(code) {
  let S, day, drafts = {}, earlier = false;
  const path = `link/${encodeURIComponent(code)}`;
  const enter = (s) => { S = s; document.title = `${s.player.name}: KvK buff times`; day = day || bestDay(); render(); };
  const load = async () => {
    const s = await api('GET', path);
    if (s.step === 'in') return enter(s);
    S = null; bar({});
    document.title = 'KvK buff times';
    if (s.step === 'locked') return problem('This link is locked', 'There were too many wrong tries. Ask your King to reset your PIN, then open this link again.', 'lock');
    show(s.step === 'claim' ? h`<form class="stack narrow" data-act="claim" data-part="claim">
      <h1>Pick your KvK buff times</h1>
      <p>Your King in Kingdom ${s.kingdom} made this link for one player. Type your details as they are in the game.</p>
      <label class="f">Alliance tag<input name="alliance" required maxlength="12" autocomplete="off" autocapitalize="off" placeholder="ABC"></label>
      <label class="f">Your name in the game<input name="name" required maxlength="40" autocomplete="off" autocapitalize="off"></label>
      <label class="f">Choose a PIN, 4 to 8 digits<span class="hint">You need it to open this link on another phone. It stops other people from changing your times.</span><input class="pin" name="pin" required inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" autocomplete="off"></label>
      <button class="primary wide">Continue</button></form>`
      : h`<form class="stack narrow" data-act="unlock" data-part="unlock">
      <h1>Enter your PIN</h1>
      <p>You chose it when you first opened this link.</p>
      <label class="f">PIN<input class="pin" name="pin" type="password" required inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" autocomplete="off"></label>
      <button class="primary wide">Continue</button>
      <p class="muted">Forgot it, or never set one? Ask your King to reset your PIN.</p></form>`);
  };

  const start = () => S.cycle.start, info = (n = day) => S.days[n - 1], name = (n = day) => dayName(start(), n);
  const over = (d) => isOver(start(), d.day);
  const open = (d) => d.buff && !d.made && !over(d);
  const from = (d) => firstOpen(start(), d.day);
  const saved = (d) => (d.answer ? { buff: d.answer.buff, slots: d.answer.slots } : { buff: d.buff, slots: NONE });
  const draft = () => drafts[day] || (drafts[day] = saved(info()));
  const dirty = (d) => open(d) && drafts[d.day] && (drafts[d.day].slots !== saved(d).slots || drafts[d.day].buff !== saved(d).buff);
  const count = (slots, first = 0) => [...slots].filter((c, i) => c === '1' && i >= first).length;
  const starts = (d) => dayAt(start(), d.day) + d.mine.slot * HALF;
  const todo = () => S.days.filter((d) => open(d) && !d.answer);
  const others = () => S.days.filter((d) => d.day !== day && open(d));
  // A slot that's coming up, then a cancelled one, then the first day still to answer
  function bestDay() {
    const mine = S.days.filter((d) => d.mine && clock() < starts(d) + HALF)[0], gone = S.days.find((d) => d.cancelled && !d.mine && !over(d));
    return (mine || gone || todo()[0] || { day: todayOf(start(), S.days) }).day;
  }

  const status = (d) => {
    if (d.mine) return [utc(d.mine.slot), 'ok'];
    if (dirty(d)) return ['Not saved', 'todo'];
    if (d.cancelled) return ['Cancelled', 'todo'];
    if (d.published) return ['No slot'];
    if (!d.buff) return ['No buffs'];
    if (d.made) return ['Closed'];
    if (over(d)) return ['Over'];
    if (d.answer) return d.answer.buff ? [plural(count(d.answer.slots), 'time'), 'ok'] : ['Skipping', 'ok'];
    return ['To do', 'todo'];
  };

  function mine(d) {
    const { buff, slot, was } = d.mine, t = starts(d) - clock(), wasYours = was && local(start(), d.day, was.slot);
    return h`<section class="ticket slot-mine" data-part="mine"><h2>Your slot on ${name(d.day)}</h2>
      ${clocks(start(), d.day, slot)}
      <p><strong>${t <= -HALF ? 'This slot has ended.' : t <= 0 ? `It\u2019s yours now, for ${span(t + HALF)} more.` : `Starts in ${span(t)}.`}</strong> ${t > 0 && 'You hold it for 30 minutes, so have your upgrades or training ready to start.'}</p>
      <p><strong>${buffName(buff)}</strong><br><span class="muted">${BUFFS[buff][1]}</span></p>
      ${was && h`<div class="changed">${icon('swap')}<p><strong>Your King changed this.</strong> It was ${utc(was.slot)} UTC${wasYours && ` (${wasYours} your time)`}${was.buff !== buff && `, ${buffName(was.buff)}`}.</p></div>`}</section>`;
  }

  function closed(d) {
    const picked = d.answer && (d.answer.buff ? `You picked ${rangesOf(d.answer.slots)}.` : 'You said you don\u2019t need a buff.');
    const say = (glyph, title, text) => h`<section class="stack" data-part="say"><div class="callout plain">${icon(glyph)}<div class="stack" style="gap:4px"><h2>${title}</h2><p>${text}</p></div></div></section>`;
    const lead = h`${d.mine && mine(d)}
      ${!d.mine && d.cancelled && h`<div class="callout" data-part="gone">${icon('alert')}<div class="stack" style="gap:4px"><h2>Your slot is cancelled</h2><p><strong>Your King cancelled your ${utc(d.cancelled.slot)} UTC slot on ${name()}.</strong> Message them if you didn\u2019t expect that.</p></div></div>`}
      ${d.made && !d.published ? say('clock', `${name()} is closed`, h`Answers for ${name()} are closed while your King makes the schedule. ${picked} Message your King if your times changed.`)
        : !d.buff && !d.published ? say('day', `No buffs on ${name()}`, 'Your King isn\u2019t giving buffs that day, so there\u2019s nothing to pick.')
        : !d.published ? say('day', `${name()} is over`, 'It passed without a schedule.')
        : !d.mine && !d.cancelled && say('day', `No slot on ${name()}`, `You don\u2019t have a slot on ${name()}. Message your King if you need one.`)}
      ${todo().length > 0 && h`<div class="callout tip" data-part="todo">${icon('day')}<div class="stack"><p><strong>${todo().map((o) => name(o.day)).join(' and ')} still ${todo().length === 1 ? 'needs' : 'need'} your times.</strong></p><div><button type="button" class="primary" data-act="day" data-day="${todo()[0].day}">Pick times for ${name(todo()[0].day)}</button></div></div></div>`}`;
    return h`<div class="board" data-part="closed${day}"><div class="lead">${lead}</div>${d.published && h`<section class="stack" data-part="all"><div><h2>Everyone on ${name()}</h2><p class="muted small">${zoneNote(start())}</p></div>${scheduleView(start(), d, { me: S.player, earlier })}</section>`}</div>`;
  }

  function picker(d) {
    const f = draft(), first = from(d), rest = others(), hasMore = rest.some((o) => o.answer);
    const names = rest.map((o) => dayName(start(), o.day, 'short')).join(' and ');
    if (!f.buff) return h`<section class="stack" data-part="skipping"><h2>You\u2019re skipping ${name()}</h2><p>Your King won\u2019t give you a slot that day.</p><div><button type="button" data-act="unskip">Pick times instead</button></div></section>${dock(d)}`;
    const blocks = [0, 12, 24, 36].filter((a) => a + 12 > first);
    return h`<section class="stack" data-part="pick${day}">
      <div><h2>When are you free on ${name()}?</h2><p>Tap or slide over every half hour you could make. You get one of them, so more is better.</p></div>
      <label class="f side"><span>Buff</span><select data-act="buff">${Object.keys(BUFFS).map((b) => h`<option value="${b}" ${f.buff === b ? SELECTED : ''}>${buffName(b)}${b === d.buff ? ' (your King\u2019s pick)' : ''}</option>`)}</select><span class="hint">${BUFFS[f.buff][1]}</span></label>
      ${blocks.length < 4 && h`<p class="muted">${utc(0)} to ${utc(blocks.length ? blocks[0] : 48)} has passed.</p>`}
      <div class="blocks">${blocks.map((a) => {
        const live = range(Math.max(a, first), a + 11), all = live.every((s) => f.slots[s] === '1'), l = local(start(), day, a), y = yours(start(), day, a), z = yours(start(), day, a + 12);
        return h`<section class="block" data-part="b${a}"><header><h3>${utc(a)} to ${utc(a + 12)} UTC${y && h`<small>${l} to ${z.weekday === y.weekday ? z.time : local(start(), day, a + 12)} your time</small>`}</h3><button type="button" class="quiet" data-act="block" data-from="${a}" data-to="${all ? 0 : 1}" >${all ? 'Clear these' : 'Pick all'}<span class="sr">, ${utc(a)} to ${utc(a + 12)}</span></button></header>
          <div class="cells">${range(a, a + 11).map((s) => h`<button type="button" data-part="c${s}" data-slot="${s}" aria-pressed="${String(f.slots[s] === '1')}" ${s < first ? DISABLED : ''}>${utc(s)}${l && h`<small>${local(start(), day, s).replace(/^\w+ /, '')}</small>`}</button>`)}</div></section>`;
      })}</div>
      <details data-part="more"><summary>Add a range, or start again</summary><form class="stack" data-act="range"><div class="row" style="flex-wrap:nowrap;align-items:flex-end"><label class="f" style="flex:1">From<select name="from">${range(first, 47).map((s) => h`<option value="${s}">${utc(s)}</option>`)}</select></label>
        <label class="f" style="flex:1">Until<select name="to">${range(first + 1, 48).map((s) => h`<option value="${s}" ${s === Math.min(48, first + 4) ? SELECTED : ''}>${utc(s)}</option>`)}</select></label><button>Add</button></div>
        <div><button type="button" class="quiet" data-act="clear">Clear all my times on ${name()}</button></div></form></details>
      <div class="row"><button type="button" data-act="skip">I don\u2019t need a buff on ${name()}</button>${d.answer && d.answer.buff && !dirty(d) && rest.length > 0 && h`<button type="button" data-act="same" ${hasMore ? h`data-sure="Tap again: replaces your times on ${names}"` : ''}>Use these times on ${names} too</button>`}</div>
    </section>${dock(d)}`;
  }
  // The bar at the bottom always says whether this day is saved, and leads on to the next day that isn't answered
  function dock(d) {
    const f = draft(), n = count(f.slots, from(d)), next = todo().find((o) => o.day !== day), changed = dirty(d) || !d.answer;
    const said = changed ? (f.buff ? (n ? h`<strong>${plural(n, 'time')}, not saved</strong>` : 'No times picked yet') : h`<strong>Not saved</strong>`) : h`${icon('check')}<strong>Saved</strong>${f.buff && `, ${plural(n, 'time')}`}<span class="muted">. You can still change it.</span>`;
    return h`<div class="dock" data-part="dock"><div class="said" id="picked" role="status">${said}</div><div class="row">${changed ? h`<button type="button" class="primary" data-act="save" ${f.buff && !n ? DISABLED : ''}>Save ${name()}</button>` : next ? h`<button type="button" class="primary" data-act="day" data-day="${next.day}">Next: ${name(next.day)}</button>` : h`<span class="muted">Every day is answered</span>`}</div></div>`;
  }

  function render() {
    bar({});
    const d = info();
    show(h`${dayTabs(start(), S.days, day, status)}
      <h1 class="me" data-part="top">${S.player.name} <span class="tag">${S.player.alliance}, Kingdom ${S.kingdom}</span></h1>
      ${open(d) ? picker(d) : closed(d)}`);
  }

  // Tap one, or slide to pick everything between two times. Up and down still scrolls the page on a phone.
  let stroke = null, slid = false;
  const cell = (n) => n && n.closest && n.closest('.cells button:not(:disabled)');
  const put = (slots, lo, hi, to) => [...slots].map((c, i) => (i >= Math.max(lo, from(info())) && i <= hi ? to : c)).join('');
  $app.addEventListener('pointerdown', (e) => { const el = e.button === 0 && cell(e.target); slid = false; stroke = el ? { at: +el.dataset.slot, last: +el.dataset.slot, to: el.getAttribute('aria-pressed') === 'true' ? '0' : '1', slots: draft().slots } : null; });
  addEventListener('pointermove', (e) => {
    const el = stroke && cell(document.elementFromPoint(e.clientX, e.clientY));
    if (!el || +el.dataset.slot === stroke.last) return;
    slid = true; stroke.last = +el.dataset.slot;
    draft().slots = put(stroke.slots, Math.min(stroke.at, stroke.last), Math.max(stroke.at, stroke.last), stroke.to);
    render();
  });
  addEventListener('pointerup', () => { stroke = null; });
  addEventListener('pointercancel', () => { stroke = null; slid = false; });
  $app.addEventListener('click', (e) => { const el = cell(e.target); if (el && !slid) { const f = draft(), i = +el.dataset.slot; f.slots = put(f.slots, i, i, f.slots[i] === '1' ? '0' : '1'); render(); } slid = false; });
  addEventListener('beforeunload', (e) => { if (S && S.days.some(dirty)) e.preventDefault(); });

  const send = async (n, buff, slots) => { S = await api('PUT', `${path}/days/${n}`, { buff, slots }); delete drafts[n]; };
  const save = async () => {
    const f = draft();
    try { await send(day, f.buff, f.slots); } catch (e) { if (e.code === 'generated') { delete drafts[day]; await load(); } throw e; }
    render(); toast(`Saved ${name()}`);
  };
  actions = {
    claim: async (d, f) => enter(await api('POST', `${path}/claim`, { alliance: field(f, 'alliance'), name: field(f, 'name'), pin: field(f, 'pin') })),
    unlock: async (d, f) => { try { enter(await api('POST', `${path}/unlock`, { pin: field(f, 'pin') })); } catch (e) { f.elements.pin.value = ''; if (e.status === 423) await load(); throw e; } },
    signedOut: load,
    earlier: () => { earlier = !earlier; render(); },
    day: (d) => { day = +d.day; render(); scrollTo(0, 0); },
    buff: (d, el, v) => { draft().buff = v; render(); },
    block: (d) => { const f = draft(); f.slots = put(f.slots, +d.from, +d.from + 11, d.to); render(); },
    range: (d, f) => { const [a, b] = [+field(f, 'from'), +field(f, 'to')]; if (b <= a) throw oops('\u201cUntil\u201d has to be later than \u201cFrom\u201d.'); draft().slots = put(draft().slots, a, b - 1, '1'); render(); },
    clear: () => { draft().slots = NONE; render(); },
    skip: async () => { drafts[day] = { buff: null, slots: NONE }; await save(); },
    unskip: () => { drafts[day] = { buff: info().buff, slots: NONE }; render(); },
    save,
    same: async () => {
      const { slots } = info().answer, rest = others().map((o) => [o.day, o.buff]);
      for (const [n, buff] of rest) await send(n, buff, slots);
      render(); toast(`Saved the same times for ${rest.map(([n]) => name(n)).join(' and ')}`);
    },
  };
  await load();
  keepTime(() => S && render(), async () => { if (!S) return; const s = await api('GET', path); if (s.step !== 'in') return; S.days.filter((d) => !dirty(d)).forEach((d) => delete drafts[d.day]); S = s; render(); });
}

/* ---------- a schedule anyone with the address can see, /s/CODE and /buffs/k/N ---------- */

async function sharedPage(path) {
  let S = await api('GET', path), earlier = false;
  document.title = `Kingdom ${S.kingdom} KvK buffs`;
  let day = todayOf(S.cycle.start, S.days);
  const upNow = (d) => {
    const n = nowSlot(S.cycle.start, d.day), at = d.slots.filter((s) => s.slot === n), next = d.slots.filter((s) => s.slot > n), first = next.filter((s) => s.slot === next[0].slot);
    return d.published && n >= 0 && at.length + next.length > 0 && h`<section class="ticket" data-part="now">${clocks(S.cycle.start, d.day, n, `Now, ${span(dayAt(S.cycle.start, d.day) + (n + 1) * HALF - clock())} left`)}
      ${at.length ? at.map((s) => h`<div class="held"><div><p class="name">${person(s)}</p><p class="muted">${buffName(s.buff)}</p></div></div>`) : h`<p>Nobody has this half hour.</p>`}
      ${first.map((s) => h`<div class="next"><span>Next</span><span class="t">${utc(s.slot)}</span><span class="who">${person(s)}</span></div>`)}</section>`;
  };
  const render = () => { bar({}); const d = S.days[day - 1]; show(h`${dayTabs(S.cycle.start, S.days, day, (x) => (x.published ? [plural(x.slots.length, 'slot'), 'ok'] : x.buff || x.made ? ['Not out yet'] : ['No buffs']))}
    <div class="stack" style="gap:4px" data-part="top"><h1>Kingdom ${S.kingdom} KvK buffs</h1><p class="muted">${zoneNote(S.cycle.start)}${S.expiresAt && ` This link works until ${when(S.expiresAt)}.`}</p></div>
    ${d.published ? h`<div class="${nowSlot(S.cycle.start, day) >= 0 ? 'board' : ''}" data-part="list${day}">${nowSlot(S.cycle.start, day) >= 0 && h`<div class="lead">${upNow(d)}</div>`}<div class="stack" style="gap:24px"><h2 class="sr">Everyone on ${dayName(S.cycle.start, day)}</h2>${scheduleView(S.cycle.start, d, { earlier })}</div></div>`
      : h`<div class="callout plain" data-part="none">${icon('day')}<p>${d.buff || d.made ? `${dayName(S.cycle.start, day)}\u2019s schedule isn\u2019t out yet. Look again later.` : `No buffs are planned for ${dayName(S.cycle.start, day)}.`}</p></div>`}`); };
  actions = { day: (d) => { day = +d.day; render(); }, earlier: () => { earlier = !earlier; render(); } };
  render();
  keepTime(render, async () => { S = await api('GET', path); render(); });
}

/* ---------- becoming King or officer, /k/CODE ---------- */

const samePassword = (a, b) => { if (a !== b) throw oops('The two passwords aren\u2019t the same.'); };

async function claimPage(code) {
  const S = await api('GET', `role/${encodeURIComponent(code)}`);
  const king = S.role === 'king', become = king ? 'Become King' : 'Become an officer';
  document.title = king ? `King of Kingdom ${S.kingdom}` : `Officer of Kingdom ${S.kingdom}`;
  user = S.user; bar({});
  show(h`<div class="stack narrow" style="gap:16px" data-part="role"><h1>${king ? `Take the crown of Kingdom ${S.kingdom}` : `Help run Kingdom ${S.kingdom}`}</h1>
    <p>${king ? 'As King you manage the players, their links and the buff schedule.' : 'As an officer you manage the players, their links and the buff schedule. Only the King hands out roles.'} This link works once, until ${when(S.expiresAt)}.</p>
    ${S.replaces && h`<div class="callout">${icon('alert')}<p><strong>${S.replaces}</strong> is King now and loses access when you accept.</p></div>`}
    ${S.user ? h`<p>You\u2019re signed in${S.user.password ? '' : ' to Discord'} as <strong>${S.user.name}</strong>.</p><div><button type="button" class="quiet flush" data-act="signout">Not you? Sign out</button></div><button type="button" class="primary wide" data-act="accept">${become}</button>`
      : h`<h2>How do you want to sign in from now on?</h2><p>Discord is safer if you have it: there\u2019s no password to share or forget.</p>${signInButton()}
      <div class="or">or</div>
      <form class="stack" data-act="acceptWithPassword"><h3>Set a password</h3>
        <label class="f">Your name<input name="name" required minlength="2" maxlength="30" autocomplete="username" autocapitalize="off"></label>
        <label class="f">Password, at least 10 characters<span class="hint">Don\u2019t reuse your Kingshot or email password.</span><input name="password" type="password" required minlength="10" maxlength="128" autocomplete="new-password"></label>
        <label class="f">Password again<input name="again" type="password" required maxlength="128" autocomplete="new-password"></label>
        <button class="wide">${become}</button>
        <p class="muted small">You\u2019ll sign in with kingdom ${S.kingdom}, this name and this password.</p></form>`}</div>`);
  const accept = async (body) => { const r = await api('POST', `role/${encodeURIComponent(code)}/claim`, body); location.href = `/buffs/king?k=${r.kingdom}`; };
  actions = {
    accept: () => accept(),
    acceptWithPassword: (d, f) => { samePassword(field(f, 'password'), field(f, 'again')); return accept({ name: field(f, 'name'), password: field(f, 'password') }); },
  };
}

/* ---------- /buffs/ ---------- */

async function homePage() {
  pageNo++;
  const me = await api('GET', 'me');
  document.title = 'KvK Buffs Planner';
  user = me.user;
  let A = me.admin ? await api('GET', 'admin') : null, issued = null;
  const render = () => { bar({}); show(h`<div class="stack narrow" style="gap:24px;width:100%" data-part="home"><div class="stack" style="gap:6px"><h1>KvK Buffs Planner</h1>
      <p class="muted">Players say when they can take a buff in prep week. The King turns that into a schedule, half an hour each.</p></div>
    ${me.user ? h`${me.kingdoms.length ? h`<nav class="tools" aria-label="Your kingdoms">${me.kingdoms.map((k) => h`<a href="/buffs/king?k=${k.id}"><strong>Kingdom ${k.id}</strong><span>You\u2019re ${k.role === 'king' ? 'King' : 'an officer'}</span>${icon('go')}</a>`)}</nav>`
        : !me.admin && h`<div class="callout plain">${icon('team')}<p><strong>You don\u2019t run a kingdom yet.</strong> The King link comes from the last King, or from this site\u2019s admin if your kingdom is new here.</p></div>`}`
      : h`<div class="callout tip">${icon('link')}<p><strong>Picking your times?</strong> Open the short link your King sent you in the game. You don\u2019t need an account.</p></div>
        <section class="stack"><h2>Kings and officers</h2><p>Sign in the way you chose when you opened your King or officer link.</p>${signInButton()}<div class="or">or</div>${passwordForm()}</section>`}
    ${A && adminView()}
    ${me.user && !me.user.password && h`<p class="muted small">Your Discord ID is ${me.user.id}.</p>`}</div>`); };
  const adminView = () => h`<section class="stack"><h2>All kingdoms</h2>
    <p>Send the King link through in-game mail to whoever holds the crown. That mail is the only proof it reached the real King.</p>
    ${issued && h`<div class="stack" data-part="issued"><p><strong>King link for Kingdom ${issued.kingdom}.</strong> Copy it now, it won\u2019t be shown again. It works once, until ${when(issued.expiresAt)}.</p>${linkBox(linkText('k', issued.code), 'the King link')}</div>`}
    <ul class="lines">${A.kingdoms.map((k) => h`<li data-part="k${k.id}"><div><strong>Kingdom ${k.id}</strong><p class="muted small">${k.king ? `King: ${k.king}, since ${when(k.since)}` : 'No King yet'}. ${plural(k.players, 'player')}.${k.pendingUntil && ` A King link is waiting until ${when(k.pendingUntil)}.`}</p></div>
      <span class="row"><button type="button" data-act="kingLink" data-k="${k.id}" ${k.king ? h`data-sure="Tap again to make one"` : ''}>${k.king ? 'Replace the King' : 'Make King link'}</button>${k.pendingUntil && h`<button type="button" class="quiet" data-act="cancel" data-k="${k.id}">Cancel link</button>`}${k.king && h`<button type="button" class="quiet danger" data-act="unking" data-k="${k.id}" data-sure="Tap again to remove">Remove King</button>`}</span></li>`)}</ul>
    <form class="row" data-act="add" style="align-items:flex-end;flex-wrap:nowrap"><label class="f" style="flex:1">Add a kingdom<input name="id" inputmode="numeric" pattern="[0-9]{1,5}" required placeholder="Its number, like 2546"></label><button>Add</button></form>
    ${A.history.length > 0 && h`<details><summary>Past handovers</summary><ul class="lines">${A.history.map((x) => h`<li><span>${when(x.at)}: ${x.king} became King of ${x.kingdom}, from ${x.byAdmin ? 'the site admin' : x.fromName}</span></li>`)}</ul></details>`}</section>`;
  actions = {
    login,
    add: async (d, f) => { A = await api('POST', 'admin/kingdoms', { id: field(f, 'id') }); issued = null; f.reset(); render(); },
    kingLink: async (d) => { const r = await api('POST', `admin/kingdoms/${d.k}/king`); issued = { code: r.code, kingdom: r.kingdom, expiresAt: r.expiresAt }; A = r; render(); },
    cancel: async (d) => { A = await api('DELETE', `admin/kingdoms/${d.k}/code`); issued = null; render(); toast('Link cancelled'); },
    unking: async (d) => { A = await api('DELETE', `admin/kingdoms/${d.k}/king`); render(); toast('King removed'); },
  };
  render();
}

/* ---------- the King's dashboard ---------- */

async function kingPage(k) {
  const base = `kingdom/${k}`;
  let S = null, tab = 'schedule', day = 1, issued = null, skipped = [], preview = false, earlier = false, reopened = '';
  let find = '', only = 'all';                             // players: search and filter
  let sel = null, picking = '', typing = false;            // the slot that's open: { buff, slot, any }; the search in it; adding someone new
  let who = null, editing = false, changing = false;       // the player that's open, editing them, and the buff form in a day's options
  let adds = [], addNo = 0, asList = false, listText = '', listAlliance = '', withIds = false;   // players being typed in, or pasted as a list
  const load = async (promise) => { S = await promise; user = S.me; };
  const act = async (method, path, body, done) => { await load(api(method, `${base}/${path}`, body)); render(); if (done) toast(done); };
  const byId = (id) => S.players.find((p) => p.id === id);
  const isKing = () => S.role === 'king';
  const start = () => S.cycle.start, info = () => S.days[day - 1], name = (n = day) => dayName(start(), n);
  const over = (d) => isOver(start(), d.day);
  const TABS = { schedule: ['Schedule', 'day'], players: ['Players', 'people'], sharing: ['Sharing', 'share'], people: ['Team', 'team'] };

  function render() {
    document.title = `Kingdom ${S.kingdom}: KvK Buffs Planner`;
    bar({ title: `Kingdom ${S.kingdom}`, sub: S.cycle && `KvK ${dayDate(start(), 1)} to ${dayDate(start(), 5)}`,
      nav: S.cycle && Object.entries(TABS).map(([id, [t, glyph]]) => h`<button type="button" data-act="tab" data-tab="${id}" ${tab === id ? { html: 'aria-current="page"' } : ''}>${icon(glyph)}${t}</button>`) });
    show(!S.cycle ? h`<div class="stack narrow" data-part="first">${isKing() ? h`<h2>Start your first KvK</h2>${startForm('Start this KvK')}
        <ol class="steps"><li>Start the KvK, then paste your player list.</li><li>Send every player their own link. They pick the times they can make.</li><li>Make each day\u2019s schedule, check it and publish it.</li></ol>`
      : h`<h2>No KvK yet</h2><p>The King hasn\u2019t started one. Come back once they have.</p>`}</div>`
      : { schedule: scheduleTab, players: playersTab, sharing: sharingTab, people: peopleTab }[tab]());
    if (sheetView) drawSheet();
  }

  const nextMonday = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7)); return d.toISOString().slice(0, 10); };
  const startForm = (button) => h`<form class="stack" data-act="start"><p>Prep runs Monday to Friday. Each day has 48 half-hour slots for each buff.</p>
    <label class="f">Monday prep starts<input type="date" name="start" value="${nextMonday()}" step="7" min="2024-01-01" required></label><button class="primary">${button}</button></form>`;

  /* ----- schedule ----- */

  const at = (buff, slot) => info().slots.find((x) => x.buff === buff && x.slot === slot);
  const slotOf = (d, id) => d.slots.find((x) => x.playerId === id);
  const running = () => Math.max(0, firstOpen(start(), day) - 1);                                  // the half hour going on now can still be changed
  const buffsOf = (d) => Object.keys(BUFFS).filter((b) => (d.generatedAt && b === d.buff) || d.slots.some((s) => s.buff === b)).sort((a, b) => (b === d.buff) - (a === d.buff));
  const unsettled = (d) => d.conflicts.filter((c) => !c.decided && !c.fits && c.slots.length);
  const buffOptions = (now, none) => h`${none && h`<option value="" ${now ? '' : SELECTED}>${none}</option>`}${Object.keys(BUFFS).map((b) => h`<option value="${b}" ${now === b ? SELECTED : ''}>${buffName(b)}</option>`)}`;
  const dayStatus = (d) => {
    if (d.publishedAt) return ['Published', 'ok'];
    if (d.generatedAt) return ['Draft', 'todo'];
    if (over(d)) return ['Over'];
    if (!d.buff) return ['No buffs'];
    return [`${S.players.filter((p) => p.answers[d.day]).length} of ${S.players.length}`];
  };

  function scheduleTab() {
    if (!S.players.length) return h`<div class="stack narrow" data-part="empty"><h2>Add your players first</h2><p>Paste your player list and send everyone their link. The times they pick show up here.</p><div><button type="button" class="primary" data-act="tab" data-tab="players">Add players</button></div></div>`;
    const d = info();
    return h`${dayTabs(start(), S.days, day, dayStatus)}
      ${isOver(start(), 5) && h`<section class="stack narrow" data-part="done"><h2>This KvK is over</h2>${isKing() ? startForm('Start the next KvK') : h`<p>The King can start the next one.</p>`}</section>`}
      ${preview ? previewView(d) : d.generatedAt ? made(d) : notMade(d)}`;
  }

  function notMade(d) {
    const got = S.players.map((p) => p.answers[day]).filter(Boolean), want = got.filter((a) => a.buff), missing = S.players.length - got.length;
    const others = Object.keys(BUFFS).filter((b) => b !== d.buff).map((b) => [b, want.filter((a) => a.buff === b).length]).filter(([, n]) => n);
    const can = range(0, 47).map((s) => want.filter((a) => a.slots[s] === '1').length), top = Math.max(1, ...can), ready = d.buff || d.slots.length > 0;
    return h`<div class="board" data-part="open${day}"><div class="lead"><section class="stack"><h2>${over(d) ? `${name()} is over` : d.buff ? `${name()} is collecting answers` : `No buffs on ${name()}`}</h2>
      ${over(d) ? h`<p>No schedule was made for this day.</p>` : d.buff ? h`<p>${got.length ? h`<strong>${got.length} of ${S.players.length} have answered.</strong> ${plural(want.length, 'player wants', 'players want')} a buff${got.length > want.length && `, ${got.length - want.length} said no`}.` : h`<strong>Nobody has answered yet.</strong> Send every player their link, then come back when enough have picked their times.`}${others.length > 0 && ` Some asked for a different buff: ${others.map(([b, n]) => `${buffName(b)} ${n}`).join(', ')}.`}</p>
        ${!got.length ? !over(d) && h`<button type="button" class="primary wide" data-act="chase">Go to their links</button>` : missing > 0 && h`<div><button type="button" class="quiet flush" data-act="chase">See who hasn\u2019t answered</button></div>`}` : h`<p>Players aren\u2019t asked about this day. Pick a buff to start asking.</p>`}
      ${!over(d) && h`<label class="f">Buff for ${name()}<select data-act="dayBuff">${buffOptions(d.buff, 'None, don\u2019t ask players')}</select></label>
      ${ready && h`<button type="button" class="${got.length || d.slots.length ? 'primary' : ''} wide" data-act="generate">Make ${name()}\u2019s schedule</button><p class="muted small">This closes answers for ${name()}. Players who answered go first, at a time they picked. ${d.buff && `Players who never answered fill the ${buffName(d.buff)} slots that are left. `}You get a draft only you and your officers can see.</p>`}
      <div><button type="button" ${ready ? { html: 'class="quiet flush"' } : ''} data-act="put">${icon('plus')}Put someone in a slot yourself</button></div>`}</section></div>
      <div class="stack" style="gap:24px">${d.buff && want.length > 0 && h`<section data-part="demand"><h3>When players can come</h3><p class="muted" style="margin:4px 0 16px">${demand(can)}</p>
        <div class="strip bars" aria-hidden="true">${can.map((n, s) => h`<i style="--n:${n / top}" title="${utc(s)}: ${n}"></i>`)}</div>${HOURS}</section>`}
      ${d.slots.length > 0 && h`<section data-part="held" class="stack"><div><h3>${over(d) ? 'Slots you filled' : 'Held by you'}</h3><p class="muted small">These stay where they are when you make the schedule.</p></div>${lanes(d)}</section>`}</div></div>`;
  }
  // "Most can come at 20:00 (18 players). Nobody can make 03:00 to 06:00."
  function demand(can) {
    const top = Math.max(...can), none = rangesOf(can.map((n) => (n ? '0' : '1')).join(''), 0, 3);
    return `Most can come at ${utc(can.indexOf(top))} (${plural(top, 'player')}).${none && ` Nobody can make ${none}.`}`;
  }

  // The same list players and shared links get, built from the draft: names and times, nothing else.
  function previewView(d) {
    const slots = d.slots.map((s) => ({ buff: s.buff, slot: s.slot, alliance: byId(s.playerId).alliance, name: byId(s.playerId).name })), open = unsettled(d).length;
    return h`<div class="stack" style="gap:20px" data-part="preview${day}"><section class="stack" style="gap:6px"><h2>${d.publishedAt ? `What players see for ${name()}` : `Preview: ${name()}`}</h2>
        <p>${d.publishedAt ? 'This is live now.' : 'Players will see exactly this once you publish. Your notes, conflicts and flags stay private.'} Each player also sees their own slot at the top.</p></section>
      ${!d.publishedAt && open > 0 && h`<div class="callout">${icon('alert')}<p><strong>${plural(open, 'conflict')} still ${open === 1 ? 'needs' : 'need'} your call.</strong> If you publish now, whoever answered first keeps the slot.</p></div>`}
      ${scheduleView(start(), { ...d, slots }, { earlier })}
      <div class="dock two-up" data-part="dock"><div class="row"><button type="button" data-act="preview">Back to editing</button>${!d.publishedAt && h`<button type="button" class="primary" data-act="publish">Publish ${name()}</button>`}</div></div></div>`;
  }

  function made(d) {
    const n = nowSlot(start(), day), open = unsettled(d).length, done = d.slots.filter((s) => s.appointed).length;
    const rooms = d.conflicts.filter((c) => c.fits).map((c) => room(d, c)), clashes = d.conflicts.filter((c) => !c.fits).map((c) => clash(d, c));
    const state = h`<section class="stack" data-part="state"><div class="stack" style="gap:4px"><h2>${name()} is ${over(d) ? 'over' : d.publishedAt ? 'published' : 'a draft'}</h2>
        <p>${over(d) ? `${done} of ${d.slots.length} appointed in the game.` : d.publishedAt ? 'Changes show right away, but nobody gets a message. Tell anyone you move or cancel.'
          : open ? `Settle ${open === 1 ? 'the conflict' : `the ${open} conflicts`} below, then publish. Only you and your officers can see this.` : 'Only you and your officers can see this. Change anything you like, then publish it.'}</p></div>
      <div class="row" style="flex-wrap:nowrap"><button type="button" class="${d.publishedAt || open ? '' : 'primary'}" style="flex:1" data-act="preview">${d.publishedAt ? 'See what players see' : 'Preview and publish'}</button><button type="button" data-act="options" aria-label="More for ${name()}">${icon('more')}More</button></div></section>`;
    return h`<div class="board" data-part="day${day}"><div class="lead">${n >= 0 && d.publishedAt ? [ticket(d, n), state] : [state, n >= 0 && ticket(d, n)]}${clashes}${!d.publishedAt && rooms}</div>
      <div class="stack" style="gap:24px">${lanes(d)}${d.publishedAt && rooms}
        ${d.cancelled.length > 0 && h`<section data-part="off"><h3 style="padding-bottom:8px">Cancelled</h3><ul class="slots off">${d.cancelled.map((x) => h`<li data-part="off${x.playerId}">${timeCell(start(), day, x.slot)}<span class="who">${person(byId(x.playerId))}${x.buff !== d.buff && h`<br><span class="muted small">${buffName(x.buff)}</span>`}</span>${!over(d) && h`<button type="button" data-act="restore" data-id="${x.playerId}">Put back</button>`}</li>`)}</ul></section>`}
        ${d.leftOut.length > 0 && h`<details data-part="left"><summary>No slot for ${plural(d.leftOut.length, 'player')} who never answered</summary><p class="muted">${d.leftOut.map((id) => byId(id).name).join(', ')}</p></details>`}</div></div>`;
  }

  // Today: who to appoint now, and who's next
  function ticket(d, n) {
    const main = d.slots.filter((s) => s.buff === d.buff), at = d.slots.filter((s) => s.slot === n), later = d.slots.filter((s) => s.slot > n), next = later.filter((s) => s.slot === later[0].slot);
    const many = buffsOf(d).length > 1, cls = (s) => { const x = main.find((y) => y.slot === s); return s === n ? 'now' : !x ? 'free' : x.appointed ? 'done' : ''; };
    return h`<section class="ticket" data-part="now" aria-label="Now and next">${clocks(start(), day, n, `Now, ${span(dayAt(start(), day) + (n + 1) * HALF - clock())} left`)}
      ${at.length ? at.map((x) => { const p = byId(x.playerId), key = `${x.buff}:${n}`; return h`<div class="held" data-part="h${key}"><div><p class="name">${person(p)}</p>${many && h`<p class="muted">${buffName(x.buff)}</p>`}</div>
        <button type="button" class="do ${x.appointed ? 'is' : ''}" data-act="appointed" data-key="${key}" data-to="${x.appointed ? '' : '1'}" aria-pressed="${String(x.appointed)}">${x.appointed ? h`${icon('check')}Appointed in the game` : 'Mark as appointed'}</button></div>`; })
        : h`<div class="held" data-part="hfree"><p class="name">Nobody has this slot</p>${d.buff && h`<button type="button" class="do" data-act="slot" data-key="${d.buff}:${n}">Give it to someone</button>`}</div>`}
      ${next.length ? next.map((x) => h`<div class="next" data-part="n${x.buff}"><span>Next</span><span class="t">${utc(x.slot)}</span><span class="who">${person(byId(x.playerId))}${many && h`<br><span class="muted" style="font-weight:400">${buffName(x.buff)}</span>`}</span><button type="button" data-act="slot" data-key="${x.buff}:${x.slot}" aria-label="Open ${utc(x.slot)}, ${byId(x.playerId).name}">Open</button></div>`) : h`<div class="next"><span>Nobody else has a slot today.</span></div>`}
      ${d.buff && h`<div class="next" style="display:block;padding:14px 16px 12px"><div class="strip" aria-hidden="true">${range(0, 47).map((s) => h`<i class="${cls(s)}"></i>`)}</div>${HOURS}<p class="small" style="margin-top:6px">${main.filter((x) => x.appointed).length} of ${main.length} appointed, ${48 - main.length ? plural(48 - main.length, 'free slot') : 'no free slots'}</p></div>`}</section>`;
  }

  /* conflicts */

  const holds = (p, c) => { const s = slotOf(info(), p.id); return s && s.buff === c.buff ? s : null; };
  const noteOf = (p) => p.note && h`<p>${p.note}</p>`;
  function clash(d, c) {
    const rows = c.players.map(byId).sort((a, b) => a.answers[day].at - b.answers[day].at), without = rows.filter((p) => !slotOf(d, p.id)), id = c.buff + Math.min(...c.players);
    if (!c.slots.length) return h`<section class="clash calm" data-part="c${id}"><h3>${plural(rows.length, 'player')} without a slot</h3><p>${rows.map((p) => p.name).join(', ')}: every time ${rows.length === 1 ? 'this player' : 'these players'} picked is already pinned, appointed or past. Move someone, or give them another time.</p></section>`;
    if (c.decided && reopened !== id) return h`<section class="clash calm" data-part="c${id}"><h3>${icon('check')}Settled: ${buffName(c.buff)}</h3>
      <p>${rows.filter((p) => slotOf(d, p.id)).map((p) => `${p.name} has ${utc(slotOf(d, p.id).slot)}`).join(', ')}. ${without.map((p) => p.name).join(', ')} ${without.length === 1 ? 'goes' : 'go'} without.</p><div><button type="button" data-act="reopenClash" data-id="${id}">Change this</button></div></section>`;
    const times = c.slots.length > 1, sure = d.publishedAt ? h`data-sure="Tap again: back to a draft"` : '';
    return h`<section class="clash" data-part="c${id}"><h3 id="clash">${!c.decided && icon('alert')}${rows.length} players want ${times ? `the same ${c.slots.length} times` : utc(c.slots[0])}</h3>
      <p>${buffName(c.buff)}${times && `, ${c.slots.map(utc).join(', ')}`}. They can\u2019t make any other time, so choose who gets ${times ? `the ${c.slots.length} slots` : 'it'}.${d.publishedAt && ' Choosing turns this day back into a draft.'}</p>
      <ul>${rows.map((p, i) => { const s = holds(p, c), pick = p.answers[day].priority; return h`<li data-part="p${p.id}"><div><p class="who">${person(p)}</p>${noteOf(p)}
        <p class="muted">${pick ? (s ? `Your choice, has ${utc(s.slot)}` : 'Your choice') : s ? `Has ${utc(s.slot)} for now${i ? '' : ', answered first'}` : 'No slot'}${times && `. Can make ${rangesOf(p.answers[day].slots, firstOpen(start(), day)) || 'no time that\u2019s left'}`}</p></div>
        <button type="button" data-act="choose" data-id="${p.id}" ${pick ? { html: 'data-off="1"' } : ''} ${sure} aria-pressed="${String(!!pick)}"><span data-label>${pick ? 'Undo' : 'Choose'}</span><span class="sr"> ${p.name}</span></button></li>`; })}</ul></section>`;
  }
  // Someone without a slot picked a time that has come free. Often it can go straight to them; otherwise a redo makes room.
  function room(d, c) {
    const taken = new Set(d.slots.filter((s) => s.buff === c.buff && s.source !== 'leftover').map((s) => s.slot)), first = firstOpen(start(), day);
    const rows = c.players.map(byId).filter((p) => !slotOf(d, p.id)).map((p) => [p, range(first, 47).find((s) => p.answers[day].slots[s] === '1' && !taken.has(s))]);
    return h`<section class="clash calm" data-part="r${c.buff}${c.players[0]}"><h3>There\u2019s room for ${rows.length === 1 ? rows[0][0].name : plural(rows.length, 'more player')}</h3>
      <p>${rows.length === 1 ? 'They have' : 'These players have'} no ${buffName(c.buff)} slot, and a time ${rows.length === 1 ? 'they' : 'one of them'} picked is open now.</p>
      <ul>${rows.map(([p, s]) => h`<li data-part="p${p.id}"><div><p class="who">${person(p)}</p>${noteOf(p)}<p class="muted">Can make ${rangesOf(p.answers[day].slots, first)}</p></div>${s !== undefined && h`<button type="button" data-act="give" data-key="${c.buff}:${s}" data-id="${p.id}">Give ${utc(s)}</button>`}</li>`)}</ul>
      ${rows.some(([, s]) => s === undefined) && h`<p class="muted small" style="padding-bottom:8px">No time left? Use \u201cRedo the schedule\u201d under More. It moves others to make room.</p>`}</section>`;
  }

  /* the list of slots */

  const FLAGS = { leftover: ['ask', 'Never answered, so check with them', 'warn'], off: ['alert', 'Didn\u2019t pick this time', 'warn'], pin: ['pin', 'Pinned, a redo won\u2019t move them', ''] };
  function flagsOf(p, x) {
    const a = p.answers[day];
    return [x.source === 'leftover' && 'leftover', x.source === 'manual' && a && a.buff && a.slots[x.slot] !== '1' && 'off', x.pinned && 'pin'].filter(Boolean);
  }
  const mark = (f) => h`<span class="mark ${FLAGS[f][2]}" title="${FLAGS[f][1]}">${icon(FLAGS[f][0])}<span class="sr">${FLAGS[f][1]}</span></span>`;

  function lanes(d) {
    const n = nowSlot(start(), day), first = running(), fixed = over(d);
    return buffsOf(d).map((b, i) => {
      const mine = d.slots.filter((s) => s.buff === b), old = mine.filter((s) => s.slot < n), folds = n > 0 && old.length > 2, used = new Set(mine.flatMap((x) => flagsOf(byId(x.playerId), x)));
      const rows = [];
      if (folds) rows.push(fold(old, earlier, d.publishedAt && (old.every((s) => s.appointed) ? ', all appointed' : `, ${old.filter((s) => !s.appointed).length} not ticked`)));
      for (let s = folds && !earlier ? n : 0; s < 48; s++) {
        const x = mine.find((y) => y.slot === s);
        if (x) { rows.push(filled(d, x, n)); continue; }
        if (b !== d.buff || !d.generatedAt) continue;                          // other buffs only list who has them
        let e = s; while (e < 48 && !mine.some((y) => y.slot === e) && !(e > s && e === first)) e++;
        rows.push(gap(b, s, e, s < first || fixed)); s = e - 1;
      }
      return h`<section data-part="lane-${b}"><div class="lanehead"><h3>${buffName(b)}</h3><span class="muted small">${plural(mine.length, 'player')}${d.generatedAt && `, ${mine.filter((s) => s.appointed).length} appointed`}</span></div>
        ${!i && h`<p class="muted small" style="margin-top:-6px;padding-bottom:8px">${zoneNote(start())}</p>`}
        ${used.size > 0 && h`<p class="key">${[...used].map((f) => h`<span><span class="mark ${FLAGS[f][2]}">${icon(FLAGS[f][0])}</span>${FLAGS[f][1]}</span>`)}</p>`}
        <ol class="slots ${rows.length > 12 ? 'two' : ''}">${rows}</ol></section>`;
    });
  }
  function filled(d, x, n) {
    const p = byId(x.playerId), key = `${x.buff}:${x.slot}`, tick = d.publishedAt || x.appointed || (n >= 0 && x.slot <= n) || over(d);
    return h`<li data-part="${key}" class="${x.slot < n ? 'past' : ''} ${x.slot === n ? 'now' : ''}"><button type="button" class="open" data-act="slot" data-key="${key}" aria-haspopup="dialog">${timeCell(start(), day, x.slot)}<span class="who">${person(p)}</span>${flagsOf(p, x).map(mark)}</button>
      ${tick && h`<button type="button" class="tick" data-act="appointed" data-key="${key}" data-to="${x.appointed ? '' : '1'}" aria-pressed="${String(x.appointed)}" aria-label="Appointed: ${p.name}, ${utc(x.slot)}"><i>${icon('check')}</i></button>`}</li>`;
  }
  // Free half hours in a row take one line, however many there are
  function gap(b, s, e, past) {
    const text = h`<span class="t">${utc(s)}${e - s > 1 && ` to ${utc(e)}`}</span><span class="who">${past ? 'Nobody' : e - s > 1 ? `${e - s} free` : 'Free'}</span>`;
    return h`<li class="gap" data-part="${b}:${s}">${past ? h`<span class="line">${text}</span>` : h`<button type="button" class="open" data-act="slot" data-key="${b}:${s}" aria-haspopup="dialog">${text}<span class="sr">, give to someone</span>${icon('plus')}</button>`}</li>`;
  }

  /* one slot, in the sheet: what's in it and everything you can do about it */

  function slotSheet() {
    if (!sel) return null;
    const { buff, slot } = sel, d = info(), x = at(buff, slot), p = x && byId(x.playerId), first = running();
    if (!x || sel.give) return giveSheet(d);
    const key = `${buff}:${slot}`, a = p.answers[day], flags = flagsOf(p, x).filter((f) => f !== 'pin'), due = x.appointed || over(d) || (nowSlot(start(), day) >= 0 && slot <= nowSlot(start(), day) + 1);
    const holder = (t) => { const y = at(buff, t); return y ? `swap with ${byId(y.playerId).name}` : 'free'; };
    const step = (by) => { const t = slot + by, off = t < first || t > 47; return h`<button type="button" data-act="nudge" data-by="${by}" data-key="${key}" ${off ? DISABLED : ''}><span>${by < 0 ? 'Earlier' : 'Later'}</span><small>${off ? (t > 47 ? 'end of the day' : t < 0 ? 'start of the day' : 'already past') : `${utc(t)}, ${holder(t)}`}</small></button>`; };
    return { id: `slot-${day}`, title: person(p), sub: `${name()} ${utc(slot)} UTC${local(start(), day, slot) && `, ${local(start(), day, slot)} your time`}. ${buffName(buff)}.`, body: h`
      ${due && h`<button type="button" class="wide ${x.appointed ? '' : 'primary'}" data-act="appointed" data-key="${key}" data-to="${x.appointed ? '' : '1'}" aria-pressed="${String(x.appointed)}">${x.appointed ? h`${icon('check')}Appointed in the game` : 'Mark as appointed'}</button>`}
      ${(flags.length > 0 || p.note || (a && a.buff)) && h`<div class="about">${flags.map((f) => h`<p class="flag">${icon(FLAGS[f][0])}${FLAGS[f][1]}</p>`)}${a && a.buff && h`<p>${icon('clock')}<span>Can make ${rangesOf(a.slots) || 'no times'}</span></p>`}${p.note && h`<p>${icon('note')}<span>${p.note}</span></p>`}</div>`}
      ${!over(d) && h`<section class="stack" style="gap:8px"><h3>Move</h3><div class="shift">${step(-1)}${step(1)}<select data-act="moveTo" data-key="${key}" aria-label="Move ${p.name} to"><option value="${slot}" ${SELECTED}>Another time</option>${range(first, 47).filter((t) => t !== slot).map((t) => h`<option value="${t}">${utc(t)}, ${holder(t)}</option>`)}</select></div></section>`}
      ${p.code && h`<section class="stack" style="gap:8px"><h3>Their link</h3>${linkBox(linkText('b', p.code), `${p.name}\u2019s link`, p.code)}</section>`}
      <ul class="menu">
        ${!due && item('check', 'Mark as appointed', 'If you already gave them the title in the game.', h`data-act="appointed" data-key="${key}" data-to="1"`)}
        ${!over(d) && slot >= first && item('people', `Give ${utc(slot)} to someone else`, `${p.name} loses this slot unless the two swap.`, h`data-act="giveAway" data-key="${key}"`)}
        ${!over(d) && item('pin', x.pinned ? 'Unpin' : 'Pin', x.pinned ? 'A redo could move them again.' : 'A redo won\u2019t move them.', h`data-act="pin" data-key="${key}" data-to="${x.pinned ? '' : '1'}"`)}
        ${!p.code && item('link', `Make a link for ${p.name}`, 'They have no link that works.', h`data-act="oneLink" data-id="${p.id}"`)}
        ${item('user', 'Open player', 'Note, answers, PIN and name.', h`data-act="player" data-id="${p.id}"`)}
        ${item('x', `Cancel ${p.name}\u2019s slot`, 'They stay out until you put them back. Nobody gets a message.', h`data-act="cancelSlot" data-key="${key}" data-sure="Tap again to cancel it"`, true)}</ul>` };
  }

  // Who gets a slot: search the roster, or type in someone who isn't on it. Whoever asked for this time comes first.
  function giveSheet(d) {
    const { buff, slot } = sel, key = `${buff}:${slot}`, x = at(buff, slot), q = picking.trim().toLowerCase(), first = running();
    let a = slot, e = slot; const free = (s) => s >= first && s < 48 && !at(buff, s);
    if (!x) { while (free(a - 1)) a--; while (free(e + 1)) e++; }
    const wanted = (p) => { const y = p.answers[day]; return y && y.buff && y.slots[slot] === '1'; };
    const why = (p) => { const y = p.answers[day], s = slotOf(d, p.id); return s ? `${x ? 'swaps' : 'moves'} from ${utc(s.slot)}` : !y ? 'no answer' : !y.buff ? 'doesn\u2019t need one' : wanted(p) ? (y.buff === buff ? '' : `asked for ${buffName(y.buff)}`) : 'picked other times'; };
    const list = S.players.filter((p) => (!x || p.id !== x.playerId) && (!q || `${p.alliance} ${p.name} ${p.gameId || ''}`.toLowerCase().includes(q)));
    const rank = (p) => { const y = p.answers[day]; return !y ? 1 : y.buff ? 0 : 2; }, none = list.filter((p) => !slotOf(d, p.id)).sort((l, m) => rank(l) - rank(m)), groups = [['Picked this time, no slot yet', none.filter(wanted)], ['No slot yet', none.filter((p) => !wanted(p))], ['Has a slot that day', list.filter((p) => slotOf(d, p.id))]];
    const what = local(start(), day, slot);
    return { id: `give-${day}`, tall: true, back: x && !sel.any && 'keep', title: sel.any ? 'Put someone in a slot' : `Give ${utc(slot)} to`, sub: sel.any ? name() : `${name()}.${what && ` Your time: ${what}.`} ${buffName(buff)}.${x ? ` ${byId(x.playerId).name} has it now.` : ''}`, body: h`
      ${sel.any && h`<div class="pairup" style="grid-template-columns:minmax(0,1fr) 110px"><label class="f">Buff<select name="buff" data-act="giveBuff">${buffOptions(buff)}</select></label><label class="f">Time<select name="slot" data-act="giveTime">${range(first, 47).map((s) => h`<option value="${s}" ${s === slot ? SELECTED : ''}>${utc(s)}</option>`)}</select></label></div>${x && h`<p class="muted">${byId(x.playerId).name} has this slot now.</p>`}`}
      ${!sel.any && e > a && h`<div class="times" role="group" aria-label="Free times">${range(a, e).map((s) => h`<button type="button" data-act="giveTime" data-slot="${s}" aria-pressed="${String(s === slot)}">${utc(s)}</button>`)}</div>`}
      <div class="search">${icon('find')}<input type="search" id="pick" data-typing="pickFind" value="${picking}" placeholder="Find a player" aria-label="Find a player" autocomplete="off"></div>
      ${typing ? h`<form class="stack" data-act="addNew" data-key="${key}"><div class="pairup"><label class="f">Alliance<input name="alliance" required maxlength="12" autocomplete="off" autocapitalize="off" placeholder="ABC"></label><label class="f">Name in the game<input name="name" required maxlength="40" value="${picking}" autocomplete="off" autocapitalize="off"></label></div>
        <button class="primary">Add to ${utc(slot)}</button><p class="muted small">This adds them to your roster too.</p></form>` : h`<div><button type="button" data-act="typeNew">${icon('plus')}Someone who isn\u2019t on the roster</button></div>`}
      <div class="pick">${groups.map(([title, ps], i) => ps.length > 0 && h`<section data-part="g${i}"><h3>${title}</h3><ul>${ps.map((p) => h`<li data-part="p${p.id}"><button type="button" data-act="give" data-key="${key}" data-id="${p.id}"><span>${person(p)}</span><small>${why(p)}</small></button></li>`)}</ul></section>`)}${!list.length && h`<h3>Nobody on your roster matches.</h3>`}</div>` };
  }

  // Everything about a whole day that isn't the next thing to do
  const optionsSheet = () => {
    const d = info(), live = !!d.publishedAt;
    return { id: `options-${day}`, title: `More for ${name()}`, body: h`${over(d) && h`<p>${name()} is over, so its schedule can\u2019t be changed.</p>`}<ul class="menu" style="border:0;margin-top:-16px">
      ${!over(d) && item('redo', 'Redo the schedule', `Pinned and appointed slots stay. Cancelled players stay out.${live ? ' The day becomes a draft until you publish again.' : ''}`, h`data-act="generate" ${live ? h`data-sure="Tap again: ${name()} becomes a draft"` : ''}`)}
      ${!over(d) && item('user', 'Give someone a different buff', `For a player who needs something other than ${d.buff ? buffName(d.buff) : 'the day\u2019s buff'}.`, h`data-act="put"`)}
      ${!over(d) && item('swap', `Change ${name()}\u2019s buff`, d.buff ? `It\u2019s ${buffName(d.buff)} now.` : 'It has none now.', h`data-act="changing" aria-expanded="${String(changing)}"`)}
      ${!over(d) && changing && h`<li><form class="stack" data-act="changeBuff"><label class="f">New buff<select name="buff">${buffOptions(d.buff)}</select></label><p class="muted small">${d.buff ? `Everyone on ${buffName(d.buff)} keeps their time and gets the new buff. Slots already appointed or past don\u2019t change.` : 'New slots will be for this buff.'}</p><button class="primary">Change buff</button></form></li>`}
      ${live && item('undo', 'Take back to draft', 'Players stop seeing it until you publish again.', h`data-act="publish" data-off="1"`)}
      ${!over(d) && item('day', 'Reopen answers', 'Clears the schedule so players can change their times. Only pinned and appointed slots stay.', h`data-act="reopen" data-sure="Tap again: this clears the schedule"`, true)}</ul>` };
  };

  /* ----- players ----- */

  const asked = () => S.days.filter((d) => d.buff);
  const FILTERS = [['all', 'Everyone', () => true], ['missing', 'Still to answer', (p) => asked().some((d) => !d.generatedAt && !over(d) && !p.answers[d.day])], ['unopened', 'Not opened', (p) => p.code && !p.opened && !p.locked], ['locked', 'Locked', (p) => p.locked], ['nolink', 'No link', (p) => !p.code]];
  function playersTab() {
    if (!S.players.length) return h`<div class="stack narrow" data-part="first"><h2>Add your players</h2>${addForm()}${skippedNote()}</div>`;
    const none = S.players.filter((p) => !p.code).length, q = find.trim().toLowerCase(), test = FILTERS.find(([id]) => id === only)[2];
    const list = S.players.filter((p) => test(p) && (!q || `${p.alliance} ${p.name} ${p.gameId || ''}`.toLowerCase().includes(q))), days = asked();
    return h`<div class="stack" data-part="players"><h2 class="sr">Players</h2>
      <div class="filters stack"><div class="tools-row"><div class="search">${icon('find')}<input type="search" id="find" data-typing="find" value="${find}" placeholder="Find a player" aria-label="Find a player by name, alliance or ID" autocomplete="off"></div><button type="button" data-act="adding" aria-haspopup="dialog">${icon('plus')}Add</button></div>
      <div class="chips" role="group" aria-label="Show">${FILTERS.map(([id, label, f]) => [id, label, S.players.filter(f).length]).filter(([id, , n]) => n || id === 'all' || id === only).map(([id, label, n]) => h`<button type="button" data-act="only" data-to="${id}" aria-pressed="${String(only === id)}">${label} <b>${n}</b></button>`)}</div></div>
      ${skippedNote()}
      ${none > 0 && h`<form class="bulk" data-act="links" data-part="bulk"><strong>${plural(none, 'player has', 'players have')} no working link</strong><select name="ttl" aria-label="How long new links work"><option value="kvk">Until this KvK ends</option><option value="day">For 24 hours</option></select><button class="primary">Create ${plural(none, 'link')}</button></form>`}
      ${none < S.players.length && !S.players.some((p) => p.opened) && h`<p class="muted small">Send each player their own link through in-game mail. Links can\u2019t be tapped in the game, so they\u2019re short enough to type.</p>`}
      <div class="roster" id="roster" style="--days:${days.length}">
        <div class="heads" aria-hidden="true"><span>${list.length === S.players.length ? plural(list.length, 'player') : `${list.length} of ${S.players.length}`}</span>${days.map((d) => h`<span>${dayName(start(), d.day, 'short')}</span>`)}<span></span></div>
        ${[...new Set(list.map((p) => p.alliance))].map((a) => { const ps = list.filter((p) => p.alliance === a), linked = ps.filter((p) => p.code);
          return h`<section data-part="a${a}"><div class="group"><h3>${a}</h3><span class="muted">${ps.length}</span>${linked.length > 1 && h`<button type="button" class="quiet" data-act="copyLinks" data-alliance="${a}">${icon('copy')}Copy ${linked.length} links</button>`}</div><ul>${ps.map((p) => playerRow(p, days))}</ul></section>`; })}
        ${!list.length && h`<div class="stack" style="padding:20px 0" data-part="nobody"><p>Nobody matches${q && ` \u201c${find.trim()}\u201d`}.</p><div><button type="button" data-act="everyone">Show everyone</button></div></div>`}</div>
      ${list.length > 0 && h`<p class="key"><span><i class="dot sm yes"></i>answered</span><span><i class="dot sm none"></i>doesn\u2019t need a buff</span><span><i class="dot sm"></i>no answer yet</span></p>`}</div>`;
  }
  const stateOf = (p) => (p.locked ? ['Locked out', 'lock'] : !p.code ? [p.expired ? 'Link expired' : 'No link', 'link'] : !p.opened ? ['Not opened'] : Object.keys(p.answers).length ? null : ['Opened, no answers']);
  function playerRow(p, days) {
    const state = stateOf(p), did = p.code && copied.includes(p.code);
    return h`<li data-part="p${p.id}"><div class="cell"><button type="button" class="p" data-act="player" data-id="${p.id}" aria-haspopup="dialog">${p.name}</button>${(state || p.note) && h`<div class="info">${state && h`<span class="${state[1] ? 'flag' : ''}">${state[1] && icon(state[1])}${state[0]}</span>`}${p.note && h`<span class="note">${p.note}</span>`}</div>`}</div>
      ${days.map((d, i) => { const a = p.answers[d.day]; return h`<span class="dot ${a ? (a.buff ? 'yes' : 'none') : ''}" style="grid-column:${i + 2}"><span class="sr">${name(d.day)}: ${a ? (a.buff ? 'answered' : 'doesn\u2019t need a buff') : 'no answer'}</span></span>`; })}
      ${p.code ? h`<button type="button" class="get ${did ? 'did' : ''}" data-act="copy" data-text="${linkText('b', p.code)}" data-code="${p.code}" data-done="Copied ${p.name}\u2019s link" aria-label="Copy ${p.name}\u2019s link${did ? ', copied before' : ''}">${icon(did ? 'check' : 'copy')}<span class="txt">${did ? 'Copied' : 'Copy link'}</span></button>`
        : h`<button type="button" class="get" data-act="oneLink" data-id="${p.id}" aria-label="Make a link for ${p.name}">${icon('plus')}<span class="txt">Make link</span></button>`}</li>`;
  }
  // Adding players: a row each, with an empty one always waiting at the end, or a pasted list
  const addRow = (v) => { adds.push({ n: ++addNo, alliance: '', name: '', id: '', ...v }); };
  const startAdding = () => { adds = []; asList = withIds = false; listText = listAlliance = ''; range(1, 3).forEach(() => addRow()); };
  const typed = () => adds.filter((x) => x.name.trim() || (withIds && x.id.trim()));
  function addForm() {
    if (asList) return h`<form class="stack" data-act="addPlayers" data-part="aslist"><p>One player per line. Copy it straight from a sheet, or separate alliance, name and Player ID with commas.</p>
      <label class="f">Your list<textarea name="text" rows="8" required placeholder="ABC, Bob&#10;ABC, Alice&#10;ABC, Carol, 12345678">${listText}</textarea></label>
      <label class="f">Alliance for lines with only a name<input name="alliance" value="${listAlliance}" maxlength="12" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="ABC" style="max-width:140px"></label>
      <button class="primary wide">Add players</button><button type="button" class="wide" data-act="asRows">Type them in instead</button></form>`;
    const plain = { html: 'autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next"' }, n = typed().length;
    return h`<form class="stack" data-act="addPlayers" data-part="asrows" novalidate><p>Type names as they are in the game. Adding someone again updates them.</p>
      <div class="addrows"><div class="addrow addhead" aria-hidden="true"><span>Alliance</span><span>Name in the game</span></div>
        ${adds.map((x, i) => h`<div class="addrow" role="group" aria-label="Player ${i + 1}" data-part="add${x.n}" data-row="${x.n}"><input name="alliance" value="${x.alliance}" maxlength="12" aria-label="Alliance" ${!i ? { html: 'placeholder="ABC"' } : ''} ${plain}><input name="name" value="${x.name}" maxlength="40" aria-label="Name in the game" ${plain}>
          ${x.alliance || x.name || x.id ? h`<button type="button" class="quiet icon" data-act="dropRow" data-n="${x.n}" aria-label="Remove this row">${icon('x')}</button>` : h`<span></span>`}${withIds && h`<input name="id" value="${x.id}" maxlength="12" inputmode="numeric" placeholder="Player ID" aria-label="Player ID" ${plain}>`}</div>`)}</div>
      <label class="check"><input type="checkbox" role="switch" data-act="withIds" ${withIds ? { html: 'checked' } : ''}>Add Player IDs too</label>
      <button class="primary wide">Add ${n ? plural(n, 'player') : 'players'}</button><div class="or">or</div><button type="button" class="wide" data-act="asList">Paste a list</button></form>`;
  }
  const addField = (n, name) => document.querySelector(`[data-row="${n}"] [name=${name}]`);
  const tidyTag = (v) => v.replace(/[[\]()\s]/g, '');
  // What's in the rows as lines the server reads, or what's missing and where
  function rowsText() {
    const used = typed();
    if (!used.length) { addField(adds[0].n, 'name').focus(); throw oops('Type at least one name.'); }
    for (const x of used) {
      const wrong = !tidyTag(x.alliance) ? ['alliance', 'needs an alliance'] : !x.name.trim() ? ['name', 'needs a name'] : withIds && x.id.trim() && !/^\d{4,12}$/.test(x.id.trim()) ? ['id', 'has a Player ID that isn\u2019t a number'] : null;
      if (wrong) { addField(x.n, wrong[0]).focus(); throw oops(`${x.name.trim() || `Row ${adds.indexOf(x) + 1}`} ${wrong[1]}.`); }
    }
    return used.map((x) => [tidyTag(x.alliance), x.name.trim(), withIds ? x.id.trim() : ''].join('\t')).join('\n');
  }
  const pastedText = (f) => { const a = tidyTag(field(f, 'alliance')); return field(f, 'text').split('\n').map((l) => (a && l.trim() && !/[,\t]|^\s*[[(]/.test(l) ? `${a}\t${l.trim()}` : l)).join('\n'); };
  const rowOf = (e) => { const el = e.target.closest && e.target.closest('[data-row]'); return el && adds.find((x) => x.n === +el.dataset.row); };
  document.addEventListener('input', (e) => {
    const x = rowOf(e), i = adds.indexOf(x);
    if (!x) return;
    x[e.target.name] = e.target.value;
    // The alliance carries down: a name typed under others joins the same one, until the King types a different one
    if (e.target.name === 'alliance') { x.same = false; for (const y of adds.slice(i + 1)) { if (y.same) y.alliance = x.alliance; else if (y.alliance) break; } }
    else if (x.name && !x.alliance) { const above = adds.slice(0, i).reverse().find((y) => y.alliance); if (above) Object.assign(x, { alliance: above.alliance, same: true }); }
    if (x === adds[adds.length - 1] && (x.name || x.id)) addRow();
    render();
  });
  document.addEventListener('keydown', (e) => {                            // Enter goes to the next field, then the next player
    const x = e.key === 'Enter' && !e.isComposing && e.target.name && rowOf(e);
    if (!x) return;
    e.preventDefault();
    const next = adds[adds.indexOf(x) + 1], to = e.target.name === 'alliance' ? addField(x.n, 'name') : e.target.name === 'name' && withIds ? addField(x.n, 'id') : x.name.trim() && next ? addField(next.n, 'name') : e.target.form.querySelector('.primary');
    to.focus();
  });
  document.addEventListener('paste', (e) => {                              // a whole list pasted into a row becomes a list
    const x = rowOf(e), text = x && e.clipboardData ? e.clipboardData.getData('text').trim() : '';
    if (!/[\n\t]/.test(text)) return;
    e.preventDefault();
    if (!text.includes('\n')) { [x.alliance, x.name, x.id = ''] = text.split('\t').map((v) => v.trim()); if (x.id) withIds = true; if (x === adds[adds.length - 1]) addRow(); return render(); }
    listAlliance = x.alliance || (adds.slice(0, adds.indexOf(x)).reverse().find((y) => y.alliance) || {}).alliance || '';
    listText = [...typed().filter((y) => y !== x).map((y) => [y.alliance, y.name, y.id].filter(Boolean).join(', ')), text].join('\n');
    asList = true; render();
    const box = document.querySelector('[data-part=aslist] textarea'); if (box) box.focus();
    toast('That looks like a whole list, so it\u2019s all in one box now. Check it, then add.');
  });
  const skippedNote = () => skipped.length > 0 && h`<div class="callout" data-part="skipped">${icon('alert')}<div class="stack"><h3>${plural(skipped.length, 'line')} skipped</h3><ul>${skipped.map((s) => h`<li>${s.line}: ${s.why}</li>`)}</ul><div><button type="button" data-act="seen">Got it</button></div></div></div>`;

  function playerSheet() {
    const p = byId(who), state = p && stateOf(p);
    if (!p) return null;
    return { id: `player-${p.id}`, title: person(p), sub: [state && `${state[0]}.`, p.gameId && `Player ID ${p.gameId}.`].filter(Boolean).join(' '), body: h`
      ${p.locked && h`<div class="callout">${icon('lock')}<p>Five wrong tries locked this link. Reset the PIN to let them back in.</p></div>`}
      ${p.code ? h`<div class="stack" style="gap:6px">${linkBox(linkText('b', p.code), `${p.name}\u2019s link`, p.code)}<p class="muted small">Works until ${when(p.codeExpiresAt)}.</p></div>` : h`<button type="button" class="primary wide" data-act="oneLink" data-id="${p.id}">Make a link for ${p.name}</button>`}
      <label class="f">Private note<span class="hint">Only you and your officers see this. It helps when you settle conflicts.</span><textarea data-act="note" data-on="change" data-id="${p.id}" maxlength="500" aria-label="Private note about ${p.name}">${p.note}</textarea></label>
      <section><h3 style="padding-bottom:4px">Answers</h3><ul class="answers">${S.days.map((d) => { const a = p.answers[d.day], s = slotOf(d, p.id); return (d.buff || a || s) && h`<li><b>${dayName(start(), d.day, 'short')}</b><span>${s && h`<strong>Has ${utc(s.slot)}, ${buffName(s.buff)}.</strong> `}${a ? (a.buff ? `Can make ${rangesOf(a.slots)}${a.buff === d.buff ? '' : ` for ${buffName(a.buff)}`}` : 'Doesn\u2019t need a buff') : h`<span class="muted">No answer</span>`}</span></li>`; })}</ul></section>
      <ul class="menu">
        ${item('edit', 'Edit name, alliance or ID', '', h`data-act="rename" aria-expanded="${String(editing)}"`)}
        ${editing && h`<li><form class="stack" data-act="savePlayer" data-id="${p.id}"><div class="pairup"><label class="f">Alliance<input name="alliance" required maxlength="12" value="${p.alliance}" autocomplete="off" autocapitalize="off"></label><label class="f">Name<input name="name" required maxlength="40" value="${p.name}" autocomplete="off" autocapitalize="off"></label></div><label class="f">Player ID<input name="gameId" inputmode="numeric" pattern="[0-9]{4,12}" value="${p.gameId || ''}" autocomplete="off" placeholder="Optional"></label><button class="primary">Save changes</button></form></li>`}
        ${(p.opened || p.locked) && item('lock', 'Reset PIN', 'Use this for a forgotten PIN or a locked link. The link stays the same.', h`data-act="resetPin" data-id="${p.id}"`)}
        ${p.code && item('link', 'Make a new link', 'Use this if someone else got their link. The old link stops working.', h`data-act="newLink" data-id="${p.id}" data-sure="Tap again: the old link stops working"`)}
        ${item('bin', 'Remove from the roster', 'Deletes their answers, note and slots too.', h`data-act="removePlayer" data-id="${p.id}" data-sure="Tap again to remove"`, true)}</ul>` };
  }

  /* ----- sharing ----- */

  const sharingTab = () => h`<div class="stack" data-part="sharing" style="gap:28px"><h2 class="sr">Sharing</h2><div class="pair stack"><section class="panel"><h2>Public schedule</h2>
      <label class="check"><input type="checkbox" role="switch" data-act="public" ${S.public ? { html: 'checked' } : ''}>Anyone can see published days</label>
      <p>That includes the kingdom you\u2019re fighting. Your own players always see published days through their link, so they don\u2019t need this.</p>
      ${S.public && linkBox(`${site}/buffs/k/${S.kingdom}`, 'the public address')}</section>
    <section class="panel"><h2>Links that expire</h2><p>For people who aren\u2019t on your roster, without making the schedule public. Anyone with the link can open it.</p>
      ${S.shares.map((s) => h`<div data-part="s${s.id}">${linkBox(linkText('s', s.code), 'this shared link')}<div class="when"><span class="muted small">Works until ${when(s.expiresAt)}</span><button type="button" class="quiet danger" data-act="unshare" data-id="${s.id}" data-sure="Tap again to remove">Remove</button></div></div>`)}
      <form class="row" data-act="share" style="align-items:flex-end;flex-wrap:nowrap"><label class="f" style="flex:1">New link works for<select name="hours"><option value="24">24 hours</option><option value="72">3 days</option><option value="168">7 days</option></select></label><button>Create link</button></form></section></div></div>`;

  /* ----- team ----- */

  function peopleTab() {
    const kings = S.members.filter((m) => m.role === 'king'), officers = S.members.filter((m) => m.role === 'officer');
    const wait = (role) => S.codes.find((c) => c.role === role && !c.byAdmin);
    const pending = (role) => (issued && issued.role === role ? h`<div class="stack" style="gap:6px">${linkBox(linkText('k', issued.code), 'this one-time link')}<p><strong>Copy it now, it won\u2019t be shown again.</strong> It works once, until ${when(issued.expiresAt)}.</p></div>` : wait(role) && h`<p>A link is waiting to be used, until ${when(wait(role).expiresAt)}.</p>`);
    const buttons = (role, text) => h`<div class="row"><button type="button" data-act="roleLink" data-role="${role}" ${wait(role) ? h`data-sure="Tap again: the old link stops working"` : ''}>${wait(role) ? 'Make a new link' : text}</button>${wait(role) && h`<button type="button" class="quiet danger" data-act="cancelRole" data-role="${role}">Cancel link</button>`}</div>`;
    return h`<div class="pair stack" data-part="team"><h2 class="sr">King and officers</h2><div class="stack"><section class="panel"><h2>King</h2><p>${kings.map((m) => m.name).join('') || 'Nobody'}${kings[0] && kings[0].id === S.me.id && ' (you)'}</p>
        ${isKing() && h`<h3>Hand over the crown</h3><p>Send this link to the next King through in-game mail, so it only reaches their account. You stay King until they use it, then you lose access.</p>${pending('king')}${buttons('king', 'Make a link for the next King')}`}</section>
      ${isKing() && clock() >= dayAt(start(), 5) && h`<section class="panel"><h2>Start the next KvK</h2>${startForm('Start this KvK')}</section>`}</div>
      <div class="stack"><section class="panel"><h2>Officers</h2><p>Officers manage players, links and schedules. They can\u2019t hand out roles or start a KvK.</p>
        <ul class="lines">${officers.length ? officers.map((m) => h`<li data-part="o${m.id}"><div>${m.name}${m.password ? h`<p class="muted small">Signs in with a password</p>` : ''}</div>${isKing() && h`<button type="button" class="quiet danger" data-act="removeOfficer" data-id="${m.id}" data-sure="Tap again to remove">Remove</button>`}</li>`) : h`<li class="muted">No officers yet.</li>`}</ul>
        ${isKing() && h`${pending('officer')}${buttons('officer', 'Make an officer link')}`}</section>
      ${S.me.password && h`<form class="panel" data-act="changePassword"><h2>Your password</h2><p>Changing it signs you out everywhere else.</p>
        <input type="text" name="username" value="${S.me.name}" autocomplete="username" hidden>
        <label class="f">Current password<input name="current" type="password" required maxlength="128" autocomplete="current-password"></label>
        <label class="f">New password, at least 10 characters<span class="hint">Don\u2019t reuse your Kingshot or email password.</span><input name="next" type="password" required minlength="10" maxlength="128" autocomplete="new-password"></label>
        <label class="f">New password again<input name="again" type="password" required maxlength="128" autocomplete="new-password"></label><button>Change password</button></form>`}</div></div>`;
  }

  /* ----- what the buttons do ----- */

  const from = (d) => { const [buff, slot] = d.key.split(':'); return { buff, slot: +slot }; };
  const days = (path, method, body, done) => act(method, `days/${day}${path && `/${path}`}`, body, done);
  const inGame = (...slots) => (slots.some((x) => x && x.appointed) ? ' Change it in the game too.' : '');
  const openSlot = (next) => { sel = next; picking = ''; typing = false; openSheet(slotSheet); };
  const reset = () => { issued = null; preview = false; reopened = ''; earlier = false; closeSheet(); };
  async function moveTo(d, toSlot) {
    const { buff, slot } = from(d), a = at(buff, slot), b = at(buff, toSlot);
    if (!a || toSlot === slot) return;
    sel = { buff, slot: toSlot };                                              // the sheet follows the player
    try { await days('move', 'PUT', { buff, slot, toSlot }); } catch (e) { sel = { buff, slot }; throw e; }
    toast(`${byId(a.playerId).name} is now at ${utc(toSlot)}${b ? `, ${byId(b.playerId).name} at ${utc(slot)}` : ''}.${inGame(a, b)}`);
  }
  actions = {
    signedOut: () => homePage(),
    redraw: () => render(),
    tab: (d) => { reset(); tab = d.tab; render(); history.replaceState(null, '', `#${tab}`); scrollTo(0, 0); },
    day: (d) => { reset(); day = +d.day; render(); },
    chase: () => { reset(); tab = 'players'; only = 'missing'; find = ''; render(); history.replaceState(null, '', '#players'); scrollTo(0, 0); },
    preview: () => { closeSheet(); preview = !preview; render(); scrollTo(0, 0); },
    earlier: () => { earlier = !earlier; render(); },
    options: () => { changing = false; openSheet(optionsSheet); },
    changing: () => { changing = !changing; render(); },
    start: async (d, f) => { await load(api('POST', `${base}/cycles`, { start: field(f, 'start') })); tab = S.players.length ? 'schedule' : 'players'; day = todayOf(start(), S.days); render(); history.replaceState(null, '', `#${tab}`); scrollTo(0, 0); },
    dayBuff: (d, el, v) => act('PATCH', `days/${day}`, { buff: v || null }, 'Buff saved'),
    changeBuff: async (d, f) => {
      const x = info(), was = x.buff, to = field(f, 'buff'), first = firstOpen(start(), day);
      if (to !== was) await days('', 'PATCH', { buff: to });
      closeSheet();
      const stay = to === was ? 0 : info().slots.filter((s) => s.buff === was && !s.appointed && s.slot >= first).length;
      toast(stay ? `Changed to ${buffName(to)}. ${plural(stay, 'player')} stayed on ${buffName(was)} because their time was taken.` : `${name()}\u2019s buff is ${buffName(to)}`);
    },
    generate: async () => { await days('generate', 'POST'); closeSheet(); scrollTo(0, 0); const n = unsettled(info()).length; toast(n ? `Draft made, with ${plural(n, 'conflict')} for you to settle` : 'Draft made'); },
    publish: async (d) => { await days('publish', 'POST', { on: !d.off }); preview = false; closeSheet(); render(); scrollTo(0, 0); toast(d.off ? 'Back to draft' : `Published ${name()}`); },
    reopen: async () => { await days('reopen', 'POST'); closeSheet(); scrollTo(0, 0); toast('Answers are open again'); },
    reopenClash: (d) => { reopened = d.id; render(); },
    choose: async (d) => { reopened = ''; await days('choose', 'POST', { playerId: +d.id, on: !d.off }); const s = slotOf(info(), +d.id); toast(d.off ? 'Choice undone' : s ? `${byId(+d.id).name} gets ${utc(s.slot)}` : `Saved, but the slots went to players you chose earlier`); },
    slot: (d) => openSlot(from(d)),
    put: () => { const x = info(), first = running(); openSlot({ buff: x.generatedAt || !x.buff ? Object.keys(BUFFS).find((b) => b !== x.buff) : x.buff, slot: first, any: true, give: true }); },
    giveAway: (d) => openSlot({ ...from(d), give: true }),
    keep: () => { sel = { buff: sel.buff, slot: sel.slot }; drawSheet(); },
    giveBuff: (d, el, v) => { sel = { ...sel, buff: v, give: true }; drawSheet(); },
    giveTime: (d, el, v) => { sel = { ...sel, slot: +(d.slot || v), give: sel.any || sel.give }; drawSheet(); },
    pickFind: (v) => { picking = v; drawSheet(); },
    typeNew: () => { typing = true; drawSheet(); $sheet.querySelector('[name=alliance]').focus(); },
    give: async (d) => { const { buff, slot } = from(d), was = at(buff, slot), id = +d.id; await days('assign', 'PUT', { buff, slot, playerId: id }); closeSheet(); toast(`${byId(id).name} has ${utc(slot)}, pinned.${was && !slotOf(info(), was.playerId) ? ` ${byId(was.playerId).name} has no slot now.` : ''}${inGame(was)}`); },
    addNew: async (d, f) => {
      const { buff, slot } = from(d), was = at(buff, slot), called = field(f, 'name').trim();
      await days('assign', 'PUT', { buff, slot, player: { alliance: field(f, 'alliance'), name: called } });
      if ($sheet.open) openSlot({ buff, slot }); toast(`${called} has ${utc(slot)}.${inGame(was)}`);                                 // stays open, so their link can be made from here
    },
    nudge: (d) => moveTo(d, from(d).slot + +d.by),
    moveTo: (d, el, v) => moveTo(d, +v),
    pin: (d) => days('pin', 'PUT', { ...from(d), on: !!d.to }, d.to ? 'Pinned' : 'Unpinned'),
    appointed: (d) => days('appointed', 'PUT', { ...from(d), on: !!d.to }),
    cancelSlot: async (d) => { const x = from(d), was = at(x.buff, x.slot); await load(api('PUT', `${base}/days/${day}/cancel`, x)); sel = null; closeSheet(); render(); toast(`Cancelled ${byId(was.playerId).name}\u2019s slot.${inGame(was)}`); },
    restore: async (d) => { const id = +d.id, { slot } = info().cancelled.find((x) => x.playerId === id); await days('restore', 'POST', { playerId: id }); toast(slotOf(info(), id) ? `${byId(id).name} is back at ${utc(slot)}` : `The cancel is undone, but ${utc(slot)} is taken or past. Give them another time.`); },
    adding: () => { skipped = []; startAdding(); openSheet(() => ({ id: 'adding', title: 'Add players', body: addForm() })); },
    seen: () => { skipped = []; render(); },
    addPlayers: async (d, f) => { const text = asList ? pastedText(f) : rowsText(); await load(api('POST', `${base}/players`, { text })); ({ skipped } = S.result); startAdding(); closeSheet(); render(); scrollTo(0, 0); toast(`${plural(S.result.added, 'player')} added${S.result.updated ? `, ${S.result.updated} updated` : ''}`); },
    asList: () => { listText = typed().map((x) => [x.alliance, x.name, withIds && x.id].filter(Boolean).join(', ')).join('\n'); asList = true; render(); },
    asRows: () => { asList = false; render(); },
    withIds: (d, f, on) => { withIds = on; render(); },
    dropRow: (d) => { adds = adds.filter((x) => x.n !== +d.n); if (adds[adds.length - 1].name) addRow(); render(); },
    links: (d, f) => act('POST', 'links', { ttl: field(f, 'ttl') }, 'Links created'),
    oneLink: (d) => act('POST', 'links', { ids: [+d.id] }, 'Link made. Send it to them in the game.'),
    copyLinks: async (d) => { const list = S.players.filter((p) => p.alliance === d.alliance && p.code); await copy(list.map((p) => `${p.name}: ${linkText('b', p.code)}`).join('\n'), `Copied ${plural(list.length, 'link')} for ${d.alliance}`); markCopied(list.map((p) => p.code)); render(); },
    find: (v) => { find = v; render(); },
    only: (d) => { only = d.to; render(); },
    everyone: () => { only = 'all'; find = ''; render(); },
    player: (d) => { who = +d.id; editing = false; openSheet(playerSheet); },
    note: async (d, el, v) => { await load(api('PATCH', `${base}/players/${d.id}`, { note: v })); render(); toast('Note saved'); },
    rename: () => { editing = !editing; drawSheet(); if (editing) $sheet.querySelector('[name=name]').focus(); },
    savePlayer: async (d, f) => { await load(api('PATCH', `${base}/players/${d.id}`, { alliance: field(f, 'alliance'), name: field(f, 'name'), gameId: field(f, 'gameId') })); editing = false; render(); toast('Saved'); },
    resetPin: (d) => act('POST', `players/${d.id}/reset`, {}, 'PIN reset. They set a new one with the same link.'),
    newLink: (d) => act('POST', `players/${d.id}/reset`, { newLink: true }, 'New link made. Send it to them.'),
    removePlayer: async (d) => { const gone = byId(+d.id).name; await load(api('DELETE', `${base}/players/${d.id}`)); who = null; closeSheet(); render(); toast(`${gone} is off the roster`); },
    public: (d, el, v) => act('PUT', 'public', { on: v }, v ? 'Published days are public' : 'Schedule is private'),
    share: (d, f) => act('POST', 'shares', { hours: +field(f, 'hours') }, 'Link created'),
    unshare: (d) => act('DELETE', `shares/${d.id}`, {}, 'Link removed'),
    roleLink: async (d) => { await load(api('POST', `${base}/codes`, { role: d.role })); issued = S.issued; render(); },
    cancelRole: async (d) => { issued = null; await act('DELETE', `codes/${d.role}`, {}, 'Link cancelled'); },
    changePassword: async (d, f) => { samePassword(field(f, 'next'), field(f, 'again')); await api('POST', 'password', { current: field(f, 'current'), next: field(f, 'next') }); f.reset(); toast('Password changed'); },
    removeOfficer: (d) => act('DELETE', `officers/${d.id}`, {}, 'Officer removed'),
  };

  startAdding();
  await load(api('GET', base));
  if (TABS[location.hash.slice(1)]) tab = location.hash.slice(1);
  if (S.cycle) day = todayOf(start(), S.days);
  if (S.cycle && !S.players.length) tab = 'players';
  render();
  keepTime(() => { if (S.cycle) render(); }, async () => { await load(api('GET', base)); render(); });
}

/* ---------- start ---------- */

(async () => {
  const [, a, b, c] = location.pathname.split('/');
  try {
    if (a === 'b' && b) await playerPage(b);
    else if (a === 's' && b) await sharedPage(`share/${encodeURIComponent(b)}`);
    else if (a === 'k' && b) await claimPage(b);
    else if (a === 'buffs' && b === 'k' && c) await sharedPage(`view/${encodeURIComponent(c)}`);
    else if (a === 'buffs' && b === 'king') await kingPage(new URLSearchParams(location.search).get('k'));
    else await homePage();
  } catch (e) {
    if (e.status === undefined) console.error(e);
    if (e.status === 401) return homePage().catch(() => problem('KvK Buffs Planner', e.message));
    if (e.status === 404) return problem('This link doesn\u2019t work', e.message, 'link');
    if (e.status === 403) return problem('You can\u2019t open this', e.message, 'lock', h`<a class="btn" href="/buffs/">Go to the start page</a>`);
    if (e.status === 429) return problem('Too many tries', e.message, 'clock');
    problem('That didn\u2019t load', e.message, 'alert', h`<button type="button" class="primary" data-act="reload">Try again</button>`);
  }
})();
})();

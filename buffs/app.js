// KvK Buffs Planner, all pages. The address decides which one:
//   /buffs/          who you are, your kingdoms, and the site admin's list
//   /buffs/king?k=N  the King's dashboard            /buffs/k/N  a kingdom's public schedule
//   /b/CODE          a player's own page             /s/CODE     a shared schedule
//   /k/CODE          claim the crown (or an officer role)
(() => {
'use strict';

/* ---------- basics ---------- */

const $app = document.getElementById('app');
const BUFFS = {
  chief: ['Chief Minister', '+10% construction, research and training speed'],
  noble: ['Noble Advisor', '+50% training speed, +200 training capacity'],
  justice: ['Minister of Justice', '+80% resource production'],
  interior: ['Minister of the Interior', '+100% healing speed, +5,000 infirmary capacity'],
  field: ['Field Commander', '+10% squads\u2019 lethality'],
  marshal: ['Marshal', '+5% squads\u2019 attack, +2,500 deployment capacity'],
};
const buffName = (b) => BUFFS[b][0];
const DAY = 864e5, HALF = 18e5;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (v) => (v == null || v === false || v === true ? '' : Array.isArray(v) ? v.map(fmt).join('') : v.html !== undefined ? v.html : esc(v));
// Everything put into a page goes through here, so names and notes can't carry markup.
const h = (parts, ...vals) => ({ html: parts.reduce((out, p, i) => out + p + (i < vals.length ? fmt(vals[i]) : ''), '') });
const show = (view) => { $app.innerHTML = fmt(view); };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

let toastTimer;
function toast(text, bad) {
  const t = document.getElementById('toast');
  t.textContent = text; t.className = bad ? 'bad' : ''; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 7000 : 3000);
}

async function api(method, path, body) {
  let r, j = null;
  try {
    r = await fetch(`/api/buffs/${path}`, { method, credentials: 'same-origin', headers: method === 'GET' ? {} : { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
    j = await r.json();
  } catch { /* offline, or no server behind this page */ }
  if (r && r.ok && j) return j;
  throw Object.assign(new Error((j && j.message) || (r ? 'The server didn\u2019t answer properly. Try again in a minute.' : 'You seem to be offline. Check your connection and try again.')), { status: r ? r.status : 0, code: j && j.error });
}

async function copy(text, done = 'Copied') {
  try { await navigator.clipboard.writeText(text); } catch {
    const t = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
  }
  toast(done);
}

/* ---------- times ---------- */

const two = (n) => String(n).padStart(2, '0');
const utc = (slot) => `${two(slot >> 1)}:${slot % 2 ? '30' : '00'}`;
const dayAt = (start, day) => Date.parse(`${start}T00:00:00Z`) + (day - 1) * DAY;
const dayName = (start, day, weekday = 'long') => new Date(dayAt(start, day)).toLocaleDateString('en-GB', { weekday, timeZone: 'UTC' });
const dayDate = (start, day) => new Date(dayAt(start, day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const when = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
// The viewer's own clock, with the weekday when it isn't the same day there. Empty when they're on UTC anyway.
function local(start, day, slot) {
  const d = new Date(dayAt(start, day) + slot * HALF);
  if (!d.getTimezoneOffset()) return '';
  const other = d.getDay() !== d.getUTCDay();
  return `${other ? `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ` : ''}${two(d.getHours())}:${two(d.getMinutes())}`;
}
const zoneNote = (start) => (local(start, 1, 0) ? h`Times are UTC, the in-game clock. The smaller time is yours (${Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' ')}).` : h`Times are UTC, the in-game clock, which matches yours right now.`);

const site = location.host;
const linkText = (kind, code) => `${site}/${kind}/${code}`;
const linkBox = (kind, code) => h`<div class="linkbox"><code>${linkText(kind, code)}</code><button data-act="copy" data-text="${linkText(kind, code)}" class="push">Copy</button></div>`;

/* ---------- clicks and forms: one listener each, looked up in the page's own actions ---------- */

let actions = {}, queue = Promise.resolve();
const waiting = new Set();
// One at a time and in order: leaving a note field and tapping a button right after must do both. A double tap counts once.
function run(name, el, ev) {
  const act = name === 'copy' ? () => copy(el.dataset.text) : actions[name];
  if (!act) return;
  if (el.dataset.sure && !el.classList.contains('sure')) {                 // things that can't be undone take a second tap
    const was = el.textContent;
    el.classList.add('sure'); el.textContent = el.dataset.sure;
    setTimeout(() => { if (el.isConnected) { el.classList.remove('sure'); el.textContent = was; } }, 4000);
    return;
  }
  const key = JSON.stringify([name, { ...el.dataset }]);
  if (waiting.has(key) && el.type !== 'checkbox') return;
  waiting.add(key);
  queue = queue.then(() => act(el, ev)).catch((e) => {
    if (e.status === undefined) console.error(e);
    toast(e.message, true);
    if (e.status === 401 && actions.signedOut) return actions.signedOut();
  }).catch((e) => toast(e.message, true)).finally(() => waiting.delete(key));
}
document.addEventListener('click', (e) => { const el = e.target.closest('[data-act]'); if (el && el.tagName !== 'FORM' && el.tagName !== 'SELECT' && el.type !== 'checkbox' && !el.dataset.on) run(el.dataset.act, el, e); });
document.addEventListener('change', (e) => { const el = e.target.closest('[data-act]'); if (el && (el.tagName === 'SELECT' || el.type === 'checkbox' || el.dataset.on === 'change')) run(el.dataset.act, el, e); });
document.addEventListener('submit', (e) => { const el = e.target.closest('form[data-act]'); if (el) { e.preventDefault(); run(el.dataset.act, el, e); } });
const field = (form, name) => form.elements[name].value;

const discordUrl = () => `/auth/discord/login?next=${encodeURIComponent(location.pathname + location.search.replace(/[?&]signin=failed/, ''))}`;
// Discord or a password. The password form is on the start page; on a King or officer link it sets a new one instead.
const passwordForm = () => h`<form class="panel" data-act="login" style="max-width:420px"><h2>Sign in with a password</h2>
  <label class="f">Kingdom number<input name="kingdom" inputmode="numeric" pattern="[0-9]{1,5}" required value="${new URLSearchParams(location.search).get('k') || ''}" placeholder="2546"></label>
  <label class="f">Your name<input name="name" required maxlength="30" autocomplete="username" autocapitalize="off"></label>
  <label class="f">Password<input name="password" type="password" required maxlength="128" autocomplete="current-password"></label>
  <div><button class="primary">Sign in</button></div>
  <p class="muted small">Forgot it? A King asks this site\u2019s admin for a new King link. An officer asks the King to remove them and send a new officer link.</p></form>`;
const login = async (f) => { const r = await api('POST', 'login', { kingdom: field(f, 'kingdom'), name: field(f, 'name'), password: field(f, 'password') }); location.href = `/buffs/king?k=${r.kingdom}`; };
const signInButton = () => h`${new URLSearchParams(location.search).has('signin') && h`<p class="flag">Discord sign-in didn\u2019t finish. Try again.</p>`}<div><a class="btn primary" href="${discordUrl()}">Sign in with Discord</a></div>`;
function who(user) {
  document.getElementById('who').innerHTML = user ? fmt(h`${user.name} <button class="quiet" id="signout">Sign out</button>`) : '';
  const b = document.getElementById('signout');
  if (b) b.addEventListener('click', async () => { await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' }); location.href = '/buffs/'; });
}
const problem = (title, text) => { document.title = title; show(h`<div class="stack"><h1>${title}</h1><p>${text}</p></div>`); };

// The five prep days as tabs. status(d) gives [text, class].
const dayTabs = (start, days, current, status) => h`<div class="days" role="tablist" aria-label="Prep days">${days.map((d) => {
  const [text, cls] = status(d);
  return h`<button role="tab" data-act="day" data-day="${d.day}" aria-selected="${String(d.day === current)}"><b>${dayName(start, d.day, 'short')} ${new Date(dayAt(start, d.day)).getUTCDate()}</b><span class="${cls || ''}">${text}</span></button>`;
})}</div>`;

// A published day, grouped by buff, for players and shared links.
function scheduleView(start, d, me) {
  if (!d.published) return h`<p class="muted">${d.buff || d.made ? `${dayName(start, d.day)}\u2019s schedule isn\u2019t out yet.` : `No buffs are planned for ${dayName(start, d.day)}.`}</p>`;
  const buffs = Object.keys(BUFFS).filter((b) => d.slots.some((s) => s.buff === b));
  if (!buffs.length) return h`<p class="muted">Nobody has a slot on ${dayName(start, d.day)}.</p>`;
  return buffs.map((b) => h`<section class="stack"><h3>${buffName(b)}</h3><ol class="lane cols">${d.slots.filter((s) => s.buff === b).map((s) => h`
    <li class="${s.slot < d.firstOpen - 1 ? 'past' : ''} ${me && s.name === me.name && s.alliance === me.alliance ? 'me' : ''}"><span class="t">${utc(s.slot)}<small>${local(start, d.day, s.slot)}</small></span><span class="who"><span class="tag">[${s.alliance}]</span> ${s.name}</span></li>`)}</ol></section>`);
}

const todayOf = (start, days, now) => { const n = Math.floor((now - dayAt(start, 1)) / DAY) + 1; return n >= 1 && n <= 5 ? n : (days.find((d) => d.buff) || days[0]).day; };

/* ---------- a player's page, /b/CODE ---------- */

async function playerPage(code) {
  let S, day, drafts = {};
  const path = `link/${encodeURIComponent(code)}`;
  const enter = (s) => { S = s; document.title = `${s.player.name}: KvK buff times`; day = day || todayOf(s.cycle.start, s.days, s.now); render(); };
  const load = async () => {
    const s = await api('GET', path);
    if (s.step === 'in') return enter(s);
    document.title = 'KvK buff times';
    if (s.step === 'locked') return problem('This link is locked', 'There were too many wrong tries. Ask your King to reset it, then open it again.');
    show(s.step === 'claim' ? h`<form class="stack" data-act="claim" style="max-width:420px">
      <h1>Pick your KvK buff times</h1>
      <p>Your King in Kingdom ${s.kingdom} made this link for one player. Enter your details as they appear in the game.</p>
      <label class="f">Alliance tag<input name="alliance" required maxlength="12" autocomplete="off" autocapitalize="off" placeholder="ABC"></label>
      <label class="f">Your name in the game<input name="name" required maxlength="40" autocomplete="off" autocapitalize="off"></label>
      <label class="f">Choose a PIN, 4 to 8 digits<input class="pin" name="pin" required inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" autocomplete="off"></label>
      <p class="muted small">You\u2019ll need the PIN on any other phone or browser. It stops anyone else who gets this link from changing your times.</p>
      <div><button class="primary">Continue</button></div></form>`
      : h`<form class="stack" data-act="unlock" style="max-width:420px">
      <h1>Enter your PIN</h1>
      <p>It\u2019s the one you chose when you first opened this link.</p>
      <label class="f">PIN<input class="pin" name="pin" type="password" required inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" autocomplete="off"></label>
      <div><button class="primary">Continue</button></div>
      <p class="muted small">Forgot it, or never set one? Ask your King to reset your PIN.</p></form>`);
  };

  const info = () => S.days[day - 1];
  const over = (d) => S.now >= dayAt(S.cycle.start, d.day) + DAY;
  const open = (d) => d.buff && !d.made && !over(d);
  const saved = (d) => (d.answer ? { buff: d.answer.buff, slots: d.answer.slots } : { buff: d.buff, slots: '0'.repeat(48) });
  const draft = () => drafts[day] || (drafts[day] = saved(info()));
  const dirty = (d) => drafts[d.day] && (drafts[d.day].slots !== saved(d).slots || drafts[d.day].buff !== saved(d).buff);
  const count = (slots, from = 0) => [...slots].filter((c, i) => c === '1' && i >= from).length;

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

  function dayView() {
    const d = info(), start = S.cycle.start, name = dayName(start, day);
    if (!open(d)) {
      return h`${d.mine && h`<section class="panel slot-mine"><p>Your slot on ${name}</p><p class="big">${utc(d.mine.slot)} UTC${local(start, day, d.mine.slot) && h` <span style="font-size:.6em">${local(start, day, d.mine.slot)} your time</span>`}</p>
          <p><strong>${buffName(d.mine.buff)}</strong>, ${BUFFS[d.mine.buff][1]}. You hold it for 30 minutes, so start your upgrades or training inside it.</p>${d.mine.was && h`<p><strong>Your King changed this.</strong> It was ${utc(d.mine.was.slot)} UTC${local(start, day, d.mine.was.slot) && ` (${local(start, day, d.mine.was.slot)} your time)`}, ${buffName(d.mine.was.buff)}.</p>`}</section>`}
        <section class="panel">${d.made && !d.published ? h`<p>Answers for ${name} are closed while your King makes the schedule. Message your King if your times changed.</p>`
          : h`${d.cancelled ? h`<p><strong>Your King cancelled your ${utc(d.cancelled.slot)} UTC slot on ${name}.</strong> Message them if you didn\u2019t expect that.</p>` : d.published && !d.mine && h`<p>You don\u2019t have a slot on ${name}. Message your King if you need one.</p>`}${scheduleView(start, d, S.player)}`}</section>`;
    }
    const f = draft(), n = count(f.slots, d.firstOpen);
    return h`<section class="panel">
      <label class="f">Buff for ${name}<select data-act="buff">${Object.keys(BUFFS).map((b) => h`<option value="${b}" ${f.buff === b ? { html: 'selected' } : ''}>${buffName(b)}${b === d.buff ? ' (best for this day)' : ''}</option>`)}<option value="" ${f.buff === null ? { html: 'selected' } : ''}>I don\u2019t need a buff this day</option></select></label>
      ${f.buff && h`<p class="muted small">${BUFFS[f.buff][1]}. You can have one buff a day.</p>
      <div class="stack"><h2>Every half hour you could make</h2>
        <p>Pick as many as you can. You\u2019ll get one of them, and more times means a better chance.</p>
        <form class="row end" data-act="range"><label class="f">From<select name="from">${range(d.firstOpen, 47).map((s) => h`<option value="${s}">${utc(s)}</option>`)}</select></label>
          <label class="f">Until<select name="to">${range(d.firstOpen + 1, 48).map((s) => h`<option value="${s}" ${s === Math.min(48, d.firstOpen + 4) ? { html: 'selected' } : ''}>${s === 48 ? '24:00' : utc(s)}</option>`)}</select></label>
          <button>Add these times</button><button type="button" class="quiet" data-act="clear">Clear all</button></form>
        <div class="grid48">${range(0, 47).map((s) => h`<button type="button" data-slot="${s}" aria-pressed="${String(f.slots[s] === '1')}" ${s < d.firstOpen ? { html: 'disabled' } : ''}>${utc(s)}<small>${local(start, day, s)}</small></button>`)}</div>
      </div>`}
      <div class="savebar"><span class="small muted" id="picked">${pickedText(d, f, n)}</span><button class="primary" data-act="save" ${f.buff && !n ? { html: 'disabled' } : ''}>Save ${name}</button></div>
    </section>
    ${d.answer && d.answer.buff && !dirty(d) && S.days.some((o) => o.day !== day && open(o)) && h`<div><button data-act="same">Use these times for my other open days</button></div>`}`;
  }
  const pickedText = (d, f, n) => (f.buff ? (n ? `${plural(n, 'time')} picked` : 'No times picked yet') : 'No buff that day');

  function render() {
    show(h`<div class="stack"><h1>${S.player.name}, when can you take a buff?</h1>
        <p class="muted">Kingdom ${S.kingdom}, KvK prep ${dayDate(S.cycle.start, 1)} to ${dayDate(S.cycle.start, 5)}. You can change your answers until your King makes that day\u2019s schedule. ${zoneNote(S.cycle.start)}</p></div>
      ${dayTabs(S.cycle.start, S.days, day, status)}${dayView()}`);
  }

  // Tap one, or drag with a mouse to paint several.
  let paint = null, painted = false;
  const flip = (el) => { paint = el.getAttribute('aria-pressed') === 'true' ? '0' : '1'; set(el); };
  const set = (el) => {
    const f = draft(), i = +el.dataset.slot;
    f.slots = f.slots.slice(0, i) + paint + f.slots.slice(i + 1);
    el.setAttribute('aria-pressed', String(paint === '1'));
    const n = count(f.slots, info().firstOpen);
    document.getElementById('picked').textContent = pickedText(info(), f, n);
    $app.querySelector('[data-act=save]').disabled = !n;
  };
  const cell = (t) => t && t.closest && t.closest('.grid48 button:not(:disabled)');
  $app.addEventListener('pointerdown', (e) => { const el = cell(e.target); painted = !!el && e.pointerType === 'mouse' && e.button === 0; if (painted) flip(el); });
  $app.addEventListener('pointerover', (e) => { const el = cell(e.target); if (el && painted && paint !== null) set(el); });
  addEventListener('pointerup', () => { paint = null; });
  $app.addEventListener('click', (e) => { const el = cell(e.target); if (el && !(painted && e.detail)) { flip(el); paint = null; } painted = false; });   // touch and keyboard
  addEventListener('beforeunload', (e) => { if (S && S.days.some(dirty)) e.preventDefault(); });

  const put = async (n, buff, slots) => { S = await api('PUT', `${path}/days/${n}`, { buff, slots }); delete drafts[n]; };
  actions = {
    claim: async (f) => enter(await api('POST', `${path}/claim`, { alliance: field(f, 'alliance'), name: field(f, 'name'), pin: field(f, 'pin') })),
    unlock: async (f) => { try { enter(await api('POST', `${path}/unlock`, { pin: field(f, 'pin') })); } catch (e) { f.elements.pin.value = ''; throw e; } },
    signedOut: load,
    day: (el) => { day = +el.dataset.day; render(); },
    buff: (el) => { draft().buff = el.value || null; render(); },
    range: (f) => { const [a, b] = [+field(f, 'from'), +field(f, 'to')]; if (b <= a) throw Object.assign(new Error('\u201cUntil\u201d has to be later than \u201cFrom\u201d.'), { status: 0 }); const d = draft(); d.slots = [...d.slots].map((c, i) => (i >= a && i < b ? '1' : c)).join(''); render(); },
    clear: () => { draft().slots = '0'.repeat(48); render(); },
    save: async () => { const f = draft(); try { await put(day, f.buff, f.slots); } catch (e) { if (e.code === 'generated') { delete drafts[day]; await load(); } throw e; } render(); toast(`Saved ${dayName(S.cycle.start, day)}`); },
    same: async () => {
      const { slots } = info().answer, others = S.days.filter((o) => o.day !== day && open(o)).map((o) => [o.day, o.buff]);
      for (const [n, buff] of others) await put(n, buff, slots);
      render(); toast(`Saved the same times for ${plural(others.length, 'other day')}`);
    },
  };
  await load();
}
const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

/* ---------- a schedule anyone with the address can see, /s/CODE and /buffs/k/N ---------- */

async function sharedPage(path) {
  const S = await api('GET', path);
  document.title = `Kingdom ${S.kingdom} KvK buffs`;
  let day = todayOf(S.cycle.start, S.days, S.now);
  const render = () => show(h`<div class="stack"><h1>Kingdom ${S.kingdom} KvK buffs</h1>
      <p class="muted">Each slot lasts 30 minutes. ${zoneNote(S.cycle.start)}${S.expiresAt && ` This link works until ${when(S.expiresAt)}.`}</p></div>
    ${dayTabs(S.cycle.start, S.days, day, (d) => (d.published ? [plural(d.slots.length, 'slot'), 'ok'] : d.buff || d.made ? ['Not out yet'] : ['No buffs']))}
    <section class="panel">${scheduleView(S.cycle.start, S.days[day - 1])}</section>`);
  actions = { day: (el) => { day = +el.dataset.day; render(); } };
  render();
}

/* ---------- becoming King or officer, /k/CODE ---------- */

const samePassword = (a, b) => { if (a !== b) throw Object.assign(new Error('The two passwords aren\u2019t the same.'), { status: 0 }); };

async function claimPage(code) {
  const S = await api('GET', `role/${encodeURIComponent(code)}`);
  const king = S.role === 'king';
  document.title = king ? `King of Kingdom ${S.kingdom}` : `Officer of Kingdom ${S.kingdom}`;
  who(S.user);
  show(h`<div class="stack"><h1>${king ? `Take the crown of Kingdom ${S.kingdom}` : `Help run Kingdom ${S.kingdom}`}</h1>
    <p>${king ? 'This link makes you King in the KvK Buffs Planner: you manage the roster, the links and the buff schedule.' : 'This link makes you an officer in the KvK Buffs Planner: you can manage the roster and the buff schedule, but not hand out roles.'}</p>
    ${S.replaces && h`<p><strong>${S.replaces}</strong> is King now and loses access when you accept.</p>`}
    ${S.user ? h`<p>You\u2019re signed in${S.user.password ? '' : ' to Discord'} as <strong>${S.user.name}</strong>. Not you? Sign out at the top first.</p><div><button class="primary" data-act="accept">${king ? 'Become King' : 'Become an officer'}</button></div>` : h`<p>Choose how you\u2019ll sign in from now on. Discord is the safer choice if you have it, because there\u2019s no password to share or forget.</p>${signInButton()}
      <form class="panel" data-act="acceptWithPassword" style="max-width:420px"><h2>Or set a password</h2>
        <label class="f">Your name<input name="name" required minlength="2" maxlength="30" autocomplete="username" autocapitalize="off"></label>
        <label class="f">Password, at least 10 characters<input name="password" type="password" required minlength="10" maxlength="128" autocomplete="new-password"></label>
        <label class="f">Password again<input name="again" type="password" required maxlength="128" autocomplete="new-password"></label>
        <p class="muted small">Don\u2019t reuse your Kingshot or email password. You\u2019ll sign in with kingdom ${S.kingdom}, this name and this password.</p>
        <div><button class="primary">${king ? 'Become King' : 'Become an officer'}</button></div></form>`}
    <p class="muted small">Works once, until ${when(S.expiresAt)}.</p></div>`);
  const accept = async (body) => { const r = await api('POST', `role/${encodeURIComponent(code)}/claim`, body); location.href = `/buffs/king?k=${r.kingdom}`; };
  actions = {
    accept: () => accept(),
    acceptWithPassword: (f) => { samePassword(field(f, 'password'), field(f, 'again')); return accept({ name: field(f, 'name'), password: field(f, 'password') }); },
  };
}

/* ---------- /buffs/ ---------- */

async function homePage() {
  const me = await api('GET', 'me');
  document.title = 'KvK Buffs Planner';
  who(me.user);
  let A = me.admin ? await api('GET', 'admin') : null, issued = null;
  const render = () => show(h`<div class="stack"><h1>KvK Buffs Planner</h1>
      <p class="lede">Players say when they can take a buff in prep week. The King turns that into a schedule, one half hour each.</p></div>
    ${me.user ? h`${me.kingdoms.length ? h`<nav class="tools" aria-label="Your kingdoms">${me.kingdoms.map((k) => h`<a href="/buffs/king?k=${k.id}"><strong>Kingdom ${k.id}</strong><span>You\u2019re ${k.role === 'king' ? 'King' : 'an officer'}</span></a>`)}</nav>`
        : !me.admin && h`<p>You don\u2019t run a kingdom yet. The King link comes from the last King, or from this site\u2019s admin for a kingdom that\u2019s new here.</p>`}
        ${!me.user.password && h`<p class="muted small">Your Discord ID is ${me.user.id}.</p>`}`
      : h`<p>Picking your times? Open the short link your King sent you in the game. You don\u2019t need an account.</p><p>Running the schedule as King or officer? Sign in the way you chose when you opened your King or officer link.</p>${signInButton()}${passwordForm()}`}
    ${A && adminView()}`);
  const adminView = () => h`<section class="panel"><h2>All kingdoms</h2>
    <p class="muted small">Send the King link through in-game mail to whoever holds the crown. That mail is the only proof it reached the real King.</p>
    ${issued && h`<div class="stack"><p>King link for Kingdom ${issued.kingdom}. It works once, until ${when(issued.expiresAt)}, and won\u2019t be shown again.</p>${linkBox('k', issued.code)}</div>`}
    <ul class="people">${A.kingdoms.map((k) => h`<li class="wide"><span><strong>Kingdom ${k.id}</strong><span class="tagline">${k.king ? `King: ${k.king}, since ${when(k.since)}` : 'No King yet'}, ${plural(k.players, 'player')}${k.pendingUntil && `. A King link is waiting until ${when(k.pendingUntil)}`}</span></span>
      <span class="row"><button data-act="kingLink" data-k="${k.id}" ${k.king ? { html: 'data-sure="Tap again to make one"' } : ''}>${k.king ? 'Replace the King' : 'Make King link'}</button>${k.pendingUntil && h`<button class="quiet" data-act="cancel" data-k="${k.id}">Cancel link</button>`}${k.king && h`<button class="quiet danger" data-act="unking" data-k="${k.id}" data-sure="Tap again to remove">Remove King</button>`}</span></li>`)}</ul>
    <form class="row end" data-act="add"><label class="f">Add a kingdom<input name="id" inputmode="numeric" pattern="[0-9]{1,5}" required placeholder="2546" style="width:130px"></label><button>Add</button></form>
    ${A.history.length > 0 && h`<details><summary>Past handovers</summary><ul>${A.history.map((x) => h`<li>${when(x.at)}: ${x.king} became King of ${x.kingdom}, from ${x.byAdmin ? 'the site admin' : x.fromName}</li>`)}</ul></details>`}</section>`;
  actions = {
    login,
    add: async (f) => { A = await api('POST', 'admin/kingdoms', { id: field(f, 'id') }); issued = null; render(); },
    kingLink: async (el) => { const r = await api('POST', `admin/kingdoms/${el.dataset.k}/king`); issued = { code: r.code, kingdom: r.kingdom, expiresAt: r.expiresAt }; A = r; render(); },
    cancel: async (el) => { A = await api('DELETE', `admin/kingdoms/${el.dataset.k}/code`); issued = null; render(); toast('Link cancelled'); },
    unking: async (el) => { A = await api('DELETE', `admin/kingdoms/${el.dataset.k}/king`); render(); toast('King removed'); },
  };
  render();
}

/* ---------- the King's dashboard ---------- */

async function kingPage(k) {
  const base = `kingdom/${k}`;
  let S = null, tab = 'schedule', day = 1, editing = null, more = null, issued = null, find = '', only = 'all', adding = false, skipped = [], preview = false;
  const load = async (promise) => { S = await promise; who(S.me); };
  const act = async (method, path, body, done) => { await load(api(method, `${base}/${path}`, body)); render(); if (done) toast(done); };
  const byId = (id) => S.players.find((p) => p.id === id);
  const label = (p) => h`<span class="tag">[${p.alliance}]</span> ${p.name}`;
  const isKing = () => S.role === 'king';
  const TABS = { schedule: 'Schedule', players: 'Players', sharing: 'Sharing', people: 'King and officers' };

  function render() {
    document.title = `Kingdom ${S.kingdom}: KvK Buffs Planner`;
    show(h`<div class="stack"><h1>Kingdom ${S.kingdom}</h1>${S.cycle && h`<p class="muted">KvK prep ${dayDate(S.cycle.start, 1)} to ${dayDate(S.cycle.start, 5)}. ${zoneNote(S.cycle.start)}</p>`}</div>
      ${!S.cycle ? h`${isKing() ? startForm('Start your first KvK') : h`<p>The King hasn\u2019t started a KvK yet.</p>`}`
        : h`<div class="tabs" role="tablist">${Object.entries(TABS).map(([id, t]) => h`<button role="tab" data-act="tab" data-tab="${id}" aria-selected="${String(tab === id)}">${t}</button>`)}</div>
          ${{ schedule: scheduleTab, players: playersTab, sharing: sharingTab, people: peopleTab }[tab]()}`}`);
  }

  const nextMonday = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7)); return d.toISOString().slice(0, 10); };
  const startForm = (title) => h`<form class="panel" data-act="start"><h2>${title}</h2><p>Prep runs Monday to Friday. Every day has 48 half-hour slots for each buff.</p>
    <div class="row end"><label class="f">Monday prep starts<input type="date" name="start" value="${nextMonday()}" step="7" min="2024-01-01" required></label><button class="primary">Start this KvK</button></div></form>`;

  /* schedule */

  const over = (d) => S.now >= dayAt(S.cycle.start, d.day) + DAY;
  const dayStatus = (d) => {
    if (d.publishedAt) return ['Published', 'ok'];
    if (d.generatedAt) return ['Draft', 'todo'];
    if (over(d)) return ['Over'];
    if (!d.buff) return ['No buffs'];
    return [`${S.players.filter((p) => p.answers[d.day]).length} of ${S.players.length}`];
  };

  function scheduleTab() {
    if (!S.players.length) return h`<section class="panel"><h2>Add your players first</h2><p>Paste your roster, send each player their short link, and their times show up here.</p><div><button class="primary" data-act="tab" data-tab="players">Add players</button></div></section>`;
    const d = S.days[day - 1];
    return h`${dayTabs(S.cycle.start, S.days, day, dayStatus)}${d.generatedAt ? made(d) : notMade(d)}`;
  }

  function notMade(d) {
    const name = dayName(S.cycle.start, day);
    const got = S.players.map((p) => p.answers[day]).filter(Boolean), want = got.filter((a) => a.buff);
    const others = Object.keys(BUFFS).filter((b) => b !== d.buff).map((b) => [b, want.filter((a) => a.buff === b).length]).filter(([, n]) => n);
    const missing = S.players.length - got.length;
    return h`<section class="panel"><h2>${name}: ${over(d) ? 'over' : d.buff ? 'open for answers' : 'no buffs planned'}</h2>
      ${!over(d) && h`<label class="f" style="max-width:340px">Buff for this day<select data-act="dayBuff"><option value="" ${d.buff ? '' : { html: 'selected' }}>None: players aren\u2019t asked about this day</option>${Object.keys(BUFFS).map((b) => h`<option value="${b}" ${d.buff === b ? { html: 'selected' } : ''}>${buffName(b)}</option>`)}</select></label>`}
      ${d.buff && h`<p>${plural(want.length, 'player wants', 'players want')} a buff, ${got.length - want.length} said no, ${missing} ${missing === 1 ? 'hasn\u2019t' : 'haven\u2019t'} answered.${others.length > 0 && ` Asked for something else: ${others.map(([b, n]) => `${buffName(b)} ${n}`).join(', ')}.`}</p>
      ${!over(d) && h`<p class="muted small">Making the schedule closes answers for ${name}. Everyone who answered goes first, at a time they picked. Players who never answered fill the ${buffName(d.buff)} slots that are left. It starts as a draft only you and your officers can see.</p>
      <div><button class="primary" data-act="generate">Make ${name}\u2019s schedule</button></div>`}`}
      ${!d.buff && d.slots.length > 0 && !over(d) && h`<div><button class="primary" data-act="generate">Make ${name}\u2019s schedule</button></div>`}
      ${!over(d) && slotForm(d, 'Put someone in a slot yourself')}</section>
      ${d.slots.length > 0 && h`<section class="panel"><h2>Held by you</h2><p class="muted small">These stay where they are when you make the schedule.</p>${lanes(d, false)}</section>`}`;
  }

  // The same list players and shared links get, built from the draft: names and times, nothing else.
  function previewView(d) {
    const name = dayName(S.cycle.start, day), slots = d.slots.map((s) => ({ buff: s.buff, slot: s.slot, alliance: byId(s.playerId).alliance, name: byId(s.playerId).name }));
    return h`<section class="panel"><h2>${d.publishedAt ? `What players see for ${name}` : `Preview: ${name}`}</h2>
        <p>${d.publishedAt ? 'This is live now.' : 'Players will see exactly this once you publish. Your notes, conflicts and flags stay private.'} Each player also sees their own slot at the top.</p>
        <div class="row">${!d.publishedAt && h`<button class="primary" data-act="publish">Publish ${name}</button>`}<button data-act="preview">Back to editing</button></div></section>
      <section class="panel">${scheduleView(S.cycle.start, { ...d, published: true, slots })}</section>`;
  }

  function made(d) {
    if (preview) return previewView(d);
    const name = dayName(S.cycle.start, day), done = d.slots.filter((s) => s.appointed).length, open = d.conflicts.filter((x) => !x.decided);
    return h`<section class="panel"><h2>${name}: ${d.publishedAt ? 'published' : 'draft'}</h2>
        <p>${d.publishedAt ? 'Players can see this schedule, and your changes show right away. Nobody gets a message, so tell anyone you move or cancel.' : 'Only you and your officers can see this. Change anything you like below, then publish it.'}</p>
        ${!d.publishedAt && open.length > 0 && h`<p class="tagline"><span class="flag">${plural(open.length, 'conflict')} below still ${open.length === 1 ? 'needs' : 'need'} your call.</span> If you publish now, whoever answered first keeps the slot.</p>`}
        <div class="row">${d.publishedAt ? h`<button data-act="publish" data-off="1">Take back to draft</button>` : h`<button class="primary" data-act="publish">Publish ${name}</button>`}
        <button data-act="preview">${d.publishedAt ? 'See what players see' : 'Preview'}</button>${!over(d) && h`<button data-act="generate">Redo</button><button class="quiet danger" data-act="reopen" data-sure="Tap again: this clears the schedule">Reopen answers</button>`}</div>
        <p class="muted small">Redo keeps pinned and appointed slots where they are, leaves cancelled players out, and turns a published day back into a draft.</p>
        ${!over(d) && h`<details><summary>Change ${name}\u2019s buff</summary><form class="row end" data-act="changeBuff" style="margin-top:10px"><label class="f">Buff for ${name}<select name="buff">${Object.keys(BUFFS).map((b) => h`<option value="${b}" ${d.buff === b ? { html: 'selected' } : ''}>${buffName(b)}</option>`)}</select></label><button>Change buff</button></form>
          <p class="muted small" style="margin-top:8px">${d.buff ? `Everyone on ${buffName(d.buff)} keeps their time and gets the new buff. Slots already appointed or past don\u2019t change.` : 'New slots will be for this buff.'}</p></details>`}</section>
      ${d.conflicts.map((c, i) => conflict(d, c, i))}
      <section class="panel"><div class="row"><h2>Slots</h2><span class="muted push">${done} of ${d.slots.length} appointed in the game</span></div>${lanes(d, true)}
        ${d.leftOut.length > 0 && h`<p class="muted">No slot for ${plural(d.leftOut.length, 'player')} who never answered: ${d.leftOut.map((id) => byId(id).name).join(', ')}.</p>`}</section>
      ${d.cancelled.length > 0 && h`<section class="panel"><h2>Cancelled</h2><ul class="people">${d.cancelled.map((x) => h`<li><span class="who">${label(byId(x.playerId))}<span class="tagline">Was ${utc(x.slot)}, ${buffName(x.buff)}</span></span>${!over(d) && h`<button data-act="restore" data-id="${x.playerId}">Put back</button>`}</li>`)}</ul></section>`}`;
  }

  function conflict(d, c) {
    const slotOf = (id) => d.slots.find((s) => s.playerId === id);
    const rows = c.players.map(byId).sort((a, b) => a.answers[day].at - b.answers[day].at);
    const left = rows.filter((p) => !slotOf(p.id)).length;
    const list = (p) => rangesOf(p.answers[day].slots, d.firstOpen);
    return h`<section class="panel ${c.decided ? '' : 'alert'}"><h2>${c.decided ? 'Settled' : c.fits ? 'There\u2019s room now' : `${rows.length} players, ${plural(c.slots.length, 'slot')}`}: ${buffName(c.buff)}</h2>
      ${c.fits ? h`<p>A time these players picked is free. Fill it below${d.publishedAt ? '' : ', or tap Redo to place everyone'}.</p>`
        : c.slots.length === 0 ? h`<p>Every time ${rows.length === 1 ? 'this player' : 'these players'} picked is pinned, appointed or already past.</p>`
        : c.decided ? h`<p>${plural(left, 'player goes', 'players go')} without. Undo a choice to change it.</p>`
        : h`<p>These players can only make ${c.slots.length === 1 ? 'the same time' : 'the same times'} (${c.slots.map(utc).join(', ')}), so ${left} of them can\u2019t get a slot. Choose who should.</p>`}
      <ul class="people">${rows.map((p) => { const s = slotOf(p.id), chosen = p.answers[day].priority; return h`<li><span class="who">${label(p)}<span class="tagline">${s ? `${utc(s.slot)}${chosen ? ', your choice' : ' for now, answered earlier'}` : 'No slot'}. Can make ${list(p)}.</span>${p.note && h`<span class="tagline">Note: ${p.note}</span>`}</span>
        ${c.slots.length > 0 && h`<button data-act="choose" data-id="${p.id}" ${chosen ? { html: 'data-off="1"' } : ''}>${chosen ? 'Undo' : 'Give a slot'}</button>`}</li>`; })}</ul></section>`;
  }
  // "10:00 to 12:30, 18:00 to 18:30"
  function rangesOf(slots, from) {
    const out = [];
    for (let i = from; i < 48; i++) if (slots[i] === '1') { let j = i; while (j < 48 && slots[j] === '1') j++; out.push(`${utc(i)} to ${j === 48 ? '24:00' : utc(j)}`); i = j; }
    return out.length > 4 ? `${out.slice(0, 4).join(', ')} and ${out.length - 4} more` : out.join(', ') || 'no times that are left';
  }

  function lanes(d, full) {
    const used = Object.keys(BUFFS).filter((b) => (full && b === d.buff) || d.slots.some((s) => s.buff === b)).sort((a, b) => (b === d.buff) - (a === d.buff));
    const at = (b, s) => d.slots.find((x) => x.buff === b && x.slot === s);
    const row = (b, s) => {
      const x = at(b, s), p = x && byId(x.playerId), key = `${b}:${s}`, past = s < d.firstOpen - 1;
      const ans = p && p.answers[day];
      const flag = x && (x.source === 'leftover' ? 'Never answered, so check with them' : x.source === 'manual' && ans && ans.buff && ans.slots[s] !== '1' ? 'Didn\u2019t pick this time' : '');
      return h`<li class="${past ? 'past' : ''} ${p ? '' : 'open'}"><span class="t">${utc(s)}<small>${local(S.cycle.start, day, s)}</small></span>
        <span class="who ${p ? '' : 'free'}">${p ? label(p) : 'Free'}${x && (flag || x.pinned) && h`<span class="tagline">${flag && h`<span class="flag">${flag}</span>`}${flag && x.pinned && '. '}${x.pinned && 'Pinned'}</span>`}</span>
        <span class="acts">${x && full && h`<label class="check small"><input type="checkbox" data-act="appointed" data-key="${key}" ${x.appointed ? { html: 'checked' } : ''}>Appointed</label>`}<button class="quiet" data-act="edit" data-key="${key}" aria-expanded="${String(editing === key)}" aria-label="${p ? `Change ${utc(s)}, ${p.name}` : `Fill ${utc(s)}`}">${p ? 'Change' : 'Fill'}</button></span>
        ${editing === key && editor(d, b, s, x)}</li>`;
    };
    return h`${used.map((b) => h`<div class="stack"><h3>${buffName(b)}</h3><ol class="lane">${(full && b === d.buff ? range(0, 47) : d.slots.filter((s) => s.buff === b).map((s) => s.slot)).map((s) => row(b, s))}</ol></div>`)}
      ${full && slotForm(d, 'Give someone a different buff')}`;
  }
  // Everyone who could take a slot: those who asked for this time first, then anyone without one, then swaps.
  const pickList = (d, s, x) => {
    const slotOf = (p) => d.slots.find((y) => y.playerId === p.id), option = (p) => { const y = slotOf(p); return h`<option value="${p.id}">[${p.alliance}] ${p.name}${y ? ` (${x ? 'swaps' : 'moves'} from ${utc(y.slot)})` : ''}</option>`; };
    const wanted = (p) => s !== undefined && p.answers[day] && p.answers[day].buff && p.answers[day].slots[s] === '1';
    const free = S.players.filter((p) => !slotOf(p)), group = (name, list) => list.length > 0 && h`<optgroup label="${name}">${list.map(option)}</optgroup>`;
    return h`<option value="">Choose a player</option><option value="new">Someone not on the roster\u2026</option>${group('Picked this time, no slot', free.filter(wanted))}${group('No slot', free.filter((p) => !wanted(p)))}${group('Has a slot', S.players.filter((p) => slotOf(p) && (!x || p.id !== x.playerId)))}`;
  };
  const newPlayer = h`<label class="f" style="flex:0 1 110px">Alliance<input name="alliance" maxlength="12" autocomplete="off" autocapitalize="off" placeholder="ABC"></label><label class="f" style="flex:1 1 160px">Name in the game<input name="name" maxlength="40" autocomplete="off" autocapitalize="off"></label>`;
  function editor(d, b, s, x) {
    const key = `${b}:${s}`, p = x && byId(x.playerId), first = Math.max(0, d.firstOpen - 1);
    const holder = (t) => { const y = d.slots.find((z) => z.buff === b && z.slot === t); return y ? `swaps with ${byId(y.playerId).name}` : 'free'; };
    return h`<div class="edit stack">
      ${p && h`<div class="row end"><button data-act="nudge" data-by="-1" data-key="${key}" ${s - 1 < first ? { html: 'disabled' } : ''}>Earlier</button><button data-act="nudge" data-by="1" data-key="${key}" ${s === 47 ? { html: 'disabled' } : ''}>Later</button>
        <label class="f" style="flex:1 1 220px">Move ${p.name} to<select data-act="moveTo" data-key="${key}"><option value="">Choose a time</option>${range(first, 47).filter((t) => t !== s).map((t) => h`<option value="${t}">${utc(t)}, ${holder(t)}</option>`)}</select></label></div>`}
      ${s >= first && h`<label class="f">${p ? `Give ${utc(s)} to someone else` : `Give ${utc(s)} to`}<select data-act="assign" data-key="${key}">${pickList(d, s, x)}</select></label>
      <form class="row end" data-act="addNew" data-key="${key}" hidden>${newPlayer}<button class="primary">Add to ${utc(s)}</button><p class="muted small" style="width:100%">This adds them to your roster too.</p></form>`}
      ${p && h`${p.code ? h`<div class="stack"><p class="small muted">${p.name}\u2019s link</p>${linkBox('b', p.code)}</div>` : ''}
      <div class="row">${!p.code && h`<button data-act="oneLink" data-id="${p.id}">Make a link for ${p.name}</button>`}<button data-act="pin" data-key="${key}" data-on-value="${x.pinned ? '' : '1'}">${x.pinned ? 'Unpin' : 'Pin'}</button><button class="danger" data-act="cancelSlot" data-key="${key}" data-sure="Tap again to cancel it">Cancel appointment</button></div>`}</div>`;
  }
  const slotForm = (d, title) => h`<details><summary>${title}</summary><form class="row end" data-act="addSlot" style="margin-top:10px"><label class="f">Buff<select name="buff">${Object.keys(BUFFS).filter((b) => !d.generatedAt || b !== d.buff).sort((a, b) => (b === d.buff) - (a === d.buff)).map((b) => h`<option value="${b}">${buffName(b)}</option>`)}</select></label><label class="f">Time<select name="slot">${range(Math.max(0, d.firstOpen - 1), 47).map((s) => h`<option value="${s}">${utc(s)}</option>`)}</select></label><label class="f" style="flex:1 1 220px">Player<select name="player" data-act="pickNew" required>${pickList(d)}</select></label><div class="row end new" hidden style="flex:1 1 280px">${newPlayer}</div><button>Add</button></form></details>`;

  /* players */

  const STATUS = { all: 'Everyone', missing: 'Haven\u2019t answered every day', unopened: 'Haven\u2019t opened their link', locked: 'Locked out', nolink: 'No working link' };
  const asked = () => S.days.filter((d) => d.buff);
  const matches = {
    all: () => true, missing: (p) => asked().some((d) => !p.answers[d.day]), unopened: (p) => p.code && !p.opened, locked: (p) => p.locked, nolink: (p) => !p.code,
  };
  function playersTab() {
    const noLink = S.players.filter((p) => !p.code).length, q = find.toLowerCase();
    const list = S.players.filter((p) => matches[only](p) && (!q || `${p.alliance} ${p.name} ${p.gameId || ''}`.toLowerCase().includes(q)));
    const alliances = [...new Set(S.players.map((p) => p.alliance))];
    const answered = S.players.filter((p) => Object.keys(p.answers).length).length;
    return h`${(adding || !S.players.length) && h`<form class="panel" data-act="addPlayers"><h2>Add players</h2><p>One player per line: alliance, name, and their Player ID if you have it. You can paste straight from a sheet. Pasting someone again updates them.</p>
        <label class="f">Players<textarea name="text" required placeholder="ABC, Nines, 12345678&#10;ABC, Raistlin"></textarea></label>
        <div class="row"><button class="primary">Add players</button>${S.players.length > 0 && h`<button type="button" class="quiet" data-act="adding">Close</button>`}</div></form>`}
      ${skipped.length > 0 && h`<section class="panel alert"><h3>${plural(skipped.length, 'line')} skipped</h3><ul>${skipped.map((s) => h`<li>${s.line}: ${s.why}</li>`)}</ul></section>`}
      ${S.players.length > 0 && h`<section class="panel"><div class="row"><h2>${plural(S.players.length, 'player')}</h2><span class="muted">${answered} answered, ${S.players.filter((p) => p.opened).length} opened their link</span>${!adding && h`<button class="push" data-act="adding">Add players</button>`}</div>
        ${noLink > 0 && h`<form class="row end linkbox" data-act="links"><span style="flex:1 1 200px">${plural(noLink, 'player has', 'players have')} no working link.</span><label class="f">New links work<select name="ttl"><option value="kvk">until this KvK ends</option><option value="day">for 24 hours</option></select></label><button class="primary">Create links</button></form>`}
        ${noLink < S.players.length && h`<div class="row"><span>Copy every link:</span>${alliances.map((a) => h`<button data-act="copyLinks" data-alliance="${a}">${a}</button>`)}</div><p class="muted small">Send each player their own link through in-game mail. Links aren\u2019t tappable in the game, so they\u2019re short enough to type.</p>`}
        <div class="row end"><label class="f" style="flex:1 1 180px">Find<input type="search" id="find" value="${find}" placeholder="Name, alliance or ID"></label><label class="f" style="flex:1 1 180px">Show<select data-act="only">${Object.entries(STATUS).map(([v, t]) => h`<option value="${v}" ${only === v ? { html: 'selected' } : ''}>${t}</option>`)}</select></label></div>
        <ul class="people" id="roster">${list.length ? list.map(playerRow) : h`<li>Nobody matches.</li>`}</ul></section>`}`;
  }
  function playerRow(p) {
    const state = p.locked ? h`<span class="flag">Locked after five wrong tries</span>` : !p.code ? (p.expired ? 'Link expired' : 'No link yet') : p.opened ? (Object.keys(p.answers).length ? '' : 'Opened, no answers yet') : 'Hasn\u2019t opened the link';
    return h`<li class="player"><span class="who">${label(p)}<span class="tagline"><span class="pips">${S.days.map((d) => { const a = p.answers[d.day], w = dayName(S.cycle.start, d.day); return d.buff && h`<i class="${a ? (a.buff ? 'yes' : 'none') : ''}" title="${w}: ${a ? (a.buff ? `answered, ${buffName(a.buff)}` : 'doesn\u2019t need a buff') : 'no answer'}">${w[0]}</i>`; })}</span> ${state}</span></span>
      <input class="note" data-act="note" data-on="change" data-id="${p.id}" value="${p.note}" maxlength="500" placeholder="Private note" aria-label="Private note about ${p.name}">
      <span class="acts row">${p.code && h`<button data-act="copy" data-text="${linkText('b', p.code)}" aria-label="Copy ${p.name}\u2019s link">Copy link</button>`}<button class="quiet" data-act="more" data-id="${p.id}" aria-expanded="${String(more === p.id)}" aria-label="More for ${p.name}">More</button></span>
      ${more === p.id && h`<div class="more">${p.code && h`<p class="small muted" style="width:100%">${linkText('b', p.code)}, works until ${when(p.codeExpiresAt)}${p.gameId && `. Player ID ${p.gameId}`}</p>`}
        ${(p.opened || p.locked) && h`<button data-act="resetPin" data-id="${p.id}">Reset PIN</button>`}<button data-act="newLink" data-id="${p.id}" ${p.code ? { html: 'data-sure="Tap again: the old link stops working"' } : ''}>New link</button><button data-act="rename" data-id="${p.id}">Edit name</button><button class="danger" data-act="removePlayer" data-id="${p.id}" data-sure="Tap again to remove">Remove player</button></div>`}</li>`;
  }

  /* sharing */

  const sharingTab = () => h`<section class="panel"><h2>Public schedule</h2><p>When this is on, anyone can see the days you\u2019ve published, including the kingdom you\u2019re fighting. Players on your roster always see them through their own link.</p>
      <label class="check"><input type="checkbox" data-act="public" ${S.public ? { html: 'checked' } : ''}>Anyone can see published days</label>
      ${S.public && h`<div class="linkbox"><code>${site}/buffs/k/${S.kingdom}</code><button class="push" data-act="copy" data-text="${site}/buffs/k/${S.kingdom}">Copy</button></div>`}</section>
    <section class="panel"><h2>Links that expire</h2><p>For sharing published days with people who aren\u2019t on your roster, without making them public.</p>
      ${S.shares.map((s) => h`<div class="stack">${linkBox('s', s.code)}<div class="row"><span class="muted small">Works until ${when(s.expiresAt)}</span><button class="quiet danger push" data-act="unshare" data-id="${s.id}" data-sure="Tap again to remove">Remove</button></div></div>`)}
      <form class="row end" data-act="share"><label class="f">Works for<select name="hours"><option value="24">24 hours</option><option value="72">3 days</option><option value="168">7 days</option></select></label><button>Create link</button></form></section>`;

  /* people */

  function peopleTab() {
    const kings = S.members.filter((m) => m.role === 'king'), officers = S.members.filter((m) => m.role === 'officer');
    const wait = (role) => S.codes.find((c) => c.role === role && !c.byAdmin);
    const pending = (role) => (issued && issued.role === role ? h`<div class="stack"><p>Works once, until ${when(issued.expiresAt)}. Copy it now: it won\u2019t be shown again.</p>${linkBox('k', issued.code)}</div>` : wait(role) && h`<p>A link is waiting to be used, until ${when(wait(role).expiresAt)}.</p>`);
    const buttons = (role, text) => h`<div class="row"><button data-act="roleLink" data-role="${role}" ${wait(role) ? { html: 'data-sure="Tap again: the old link stops working"' } : ''}>${wait(role) ? 'Make a new link' : text}</button>${wait(role) && h`<button class="quiet danger" data-act="cancelRole" data-role="${role}">Cancel link</button>`}</div>`;
    return h`<section class="panel"><h2>King</h2><p>${kings.map((m) => m.name).join('') || 'Nobody'}${kings[0] && kings[0].id === S.me.id && ' (you)'}</p>
        ${isKing() && h`<h3>Hand over the crown</h3><p>Send this link to the next King through in-game mail, so it can only reach their account. You stay King until they use it, then you lose access.</p>${pending('king')}${buttons('king', 'Make a link for the next King')}`}</section>
      <section class="panel"><h2>Officers</h2><p>Officers can manage players and schedules. They can\u2019t hand out roles or start a KvK.</p>
        <ul class="people">${officers.length ? officers.map((m) => h`<li><span>${m.name}${m.password ? h`<span class="tagline">Signs in with a password</span>` : ''}</span>${isKing() && h`<button class="quiet danger" data-act="removeOfficer" data-id="${m.id}" data-sure="Tap again to remove">Remove</button>`}</li>`) : h`<li>No officers yet.</li>`}</ul>
        ${isKing() && h`${pending('officer')}${buttons('officer', 'Make an officer link')}`}</section>
      ${S.me.password && h`<form class="panel" data-act="changePassword"><h2>Your password</h2><p>Changing it signs you out everywhere else.</p>
        <input type="text" name="username" value="${S.me.name}" autocomplete="username" hidden>
        <div class="row end"><label class="f" style="flex:1 1 200px">Current password<input name="current" type="password" required maxlength="128" autocomplete="current-password"></label>
        <label class="f" style="flex:1 1 200px">New password, at least 10 characters<input name="next" type="password" required minlength="10" maxlength="128" autocomplete="new-password"></label>
        <label class="f" style="flex:1 1 200px">New password again<input name="again" type="password" required maxlength="128" autocomplete="new-password"></label><button>Change password</button></div></form>`}
      ${isKing() && S.now >= dayAt(S.cycle.start, 5) && startForm('Start the next KvK')}`;
  }

  /* what the buttons do */

  const at = (el) => { const [buff, slot] = el.dataset.key.split(':'); return { buff, slot: +slot }; };
  const days = (path, method, body, done) => act(method, `days/${day}${path && `/${path}`}`, body, done);
  const inGame = (...slots) => (slots.some((x) => x && x.appointed) ? ' Change it in the game too.' : '');
  const slotAt = (buff, slot) => S.days[day - 1].slots.find((x) => x.buff === buff && x.slot === slot);
  async function moveTo(el, toSlot, again) {
    const { buff, slot } = at(el), a = slotAt(buff, slot), b = slotAt(buff, toSlot);
    editing = `${buff}:${toSlot}`;                                              // the open row follows the player
    try { await days('move', 'PUT', { buff, slot, toSlot }); } catch (e) { editing = `${buff}:${slot}`; throw e; }
    const next = again && $app.querySelector(`.edit [data-act=nudge][data-by="${again}"]`);
    if (next) next.focus();
    toast(`${byId(a.playerId).name} is now at ${utc(toSlot)}${b ? `, ${byId(b.playerId).name} at ${utc(slot)}` : ''}.${inGame(a, b)}`);
  }
  const showNew = (form, on) => { form.hidden = !on; form.querySelectorAll('input').forEach((i) => { i.required = on; }); if (on) form.querySelector('input').focus(); };
  actions = {
    signedOut: () => homePage(),
    tab: (el) => { tab = el.dataset.tab; issued = null; editing = null; preview = false; render(); history.replaceState(null, '', `#${tab}`); },
    day: (el) => { day = +el.dataset.day; editing = null; preview = false; render(); },
    preview: () => { preview = !preview; editing = null; render(); scrollTo(0, 0); },
    start: async (f) => { await act('POST', 'cycles', { start: field(f, 'start') }); tab = S.players.length ? 'schedule' : 'players'; day = todayOf(S.cycle.start, S.days, S.now); render(); },
    dayBuff: (el) => act('PATCH', `days/${day}`, { buff: el.value || null }, 'Buff saved'),
    changeBuff: async (f) => { const d = S.days[day - 1], was = d.buff, to = field(f, 'buff'); if (to === was) return; await days('', 'PATCH', { buff: to }); const stay = S.days[day - 1].slots.filter((s) => s.buff === was && !s.appointed && s.slot >= d.firstOpen).length; toast(stay ? `Changed to ${buffName(to)}. ${plural(stay, 'player')} stayed on ${buffName(was)} because their time was taken.` : `Changed to ${buffName(to)}`); },
    generate: async () => { editing = null; await days('generate', 'POST'); const n = S.days[day - 1].conflicts.filter((c) => !c.decided).length; toast(n ? `Draft made, with ${plural(n, 'conflict')} for you to settle` : 'Draft made'); },
    publish: async (el) => { await days('publish', 'POST', { on: !el.dataset.off }, el.dataset.off ? 'Back to draft' : 'Published'); if (preview) { preview = false; render(); } },
    reopen: () => days('reopen', 'POST', {}, 'Answers are open again'),
    choose: (el) => days('choose', 'POST', { playerId: +el.dataset.id, on: !el.dataset.off }),
    edit: (el) => { editing = editing === el.dataset.key ? null : el.dataset.key; render(); const s = $app.querySelector('.edit select'); if (s) s.focus(); },
    nudge: (el) => moveTo(el, at(el).slot + +el.dataset.by, el.dataset.by),
    moveTo: (el) => (el.value ? moveTo(el, +el.value) : undefined),
    assign: async (el) => {
      showNew(el.closest('.edit').querySelector('[data-act=addNew]'), el.value === 'new');
      if (!el.value || el.value === 'new') return;
      const { buff, slot } = at(el), was = slotAt(buff, slot); editing = null;
      await days('assign', 'PUT', { buff, slot, playerId: +el.value }, `Saved and pinned.${inGame(was)}`);
    },
    addNew: async (f) => { const { buff, slot } = at(f), was = slotAt(buff, slot), name = field(f, 'name'); await days('assign', 'PUT', { buff, slot, player: { alliance: field(f, 'alliance'), name } }, `${name} has ${utc(slot)}.${inGame(was)}`); },
    oneLink: (el) => act('POST', 'links', { ids: [+el.dataset.id] }, 'Link made. Send it to them in the game.'),
    cancelSlot: async (el) => { const { buff, slot } = at(el), was = slotAt(buff, slot); editing = null; await days('cancel', 'PUT', { buff, slot }, `Cancelled.${inGame(was)}`); },
    restore: async (el) => { const id = +el.dataset.id, { slot } = S.days[day - 1].cancelled.find((x) => x.playerId === id); await days('restore', 'POST', { playerId: id }); toast(S.days[day - 1].slots.some((x) => x.playerId === id) ? `Back at ${utc(slot)}` : `Not cancelled any more, but ${utc(slot)} is taken or past. Give them another time.`); },
    pickNew: (el) => showNew(el.form.querySelector('.new'), el.value === 'new'),
    pin: async (el) => { editing = null; await days('pin', 'PUT', { ...at(el), on: !!el.dataset.onValue }, el.dataset.onValue ? 'Pinned' : 'Unpinned'); },
    addSlot: (f) => days('assign', 'PUT', { buff: field(f, 'buff'), slot: +field(f, 'slot'), ...(field(f, 'player') === 'new' ? { player: { alliance: field(f, 'alliance'), name: field(f, 'name') } } : { playerId: +field(f, 'player') }) }, 'Saved and pinned'),
    appointed: (el) => days('appointed', 'PUT', { ...at(el), on: el.checked }),
    adding: () => { adding = !adding; skipped = []; render(); },
    addPlayers: async (f) => { await load(api('POST', `${base}/players`, { text: field(f, 'text') })); ({ skipped } = S.result); adding = false; render(); toast(`${plural(S.result.added, 'player')} added${S.result.updated ? `, ${S.result.updated} updated` : ''}`); },
    links: (f) => act('POST', 'links', { ttl: field(f, 'ttl') }, 'Links created'),
    copyLinks: (el) => { const list = S.players.filter((p) => p.alliance === el.dataset.alliance && p.code); return copy(list.map((p) => `${p.name}: ${linkText('b', p.code)}`).join('\n'), `Copied ${plural(list.length, 'link')} for ${el.dataset.alliance}`); },
    only: (el) => { only = el.value; render(); },
    note: async (el) => { await load(api('PATCH', `${base}/players/${el.dataset.id}`, { note: el.value })); toast('Note saved'); },
    more: (el) => { more = more === +el.dataset.id ? null : +el.dataset.id; render(); },
    resetPin: (el) => act('POST', `players/${el.dataset.id}/reset`, {}, 'PIN reset. They set a new one with the same link.'),
    newLink: (el) => act('POST', `players/${el.dataset.id}/reset`, { newLink: true }, 'New link made. Send it to them.'),
    rename: async (el) => { const p = byId(+el.dataset.id), v = prompt('Alliance, name, Player ID', [p.alliance, p.name, p.gameId].filter(Boolean).join(', ')); if (!v) return; const [alliance, name, gameId = ''] = v.split(',').map((x) => x.trim()); await act('PATCH', `players/${p.id}`, { alliance, name: name || '', gameId }, 'Saved'); },
    removePlayer: (el) => act('DELETE', `players/${el.dataset.id}`, {}, 'Player removed'),
    public: (el) => act('PUT', 'public', { on: el.checked }, el.checked ? 'Published days are public' : 'Schedule is private'),
    share: (f) => act('POST', 'shares', { hours: +field(f, 'hours') }, 'Link created'),
    unshare: (el) => act('DELETE', `shares/${el.dataset.id}`, {}, 'Link removed'),
    roleLink: async (el) => { await load(api('POST', `${base}/codes`, { role: el.dataset.role })); issued = S.issued; render(); },
    cancelRole: async (el) => { issued = null; await act('DELETE', `codes/${el.dataset.role}`, {}, 'Link cancelled'); },
    changePassword: async (f) => { samePassword(field(f, 'next'), field(f, 'again')); await api('POST', 'password', { current: field(f, 'current'), next: field(f, 'next') }); f.reset(); toast('Password changed'); },
    removeOfficer: (el) => act('DELETE', `officers/${el.dataset.id}`, {}, 'Officer removed'),
  };
  $app.addEventListener('input', (e) => { if (e.target.id !== 'find') return; find = e.target.value; const pos = e.target.selectionStart; render(); const i = document.getElementById('find'); i.focus(); i.setSelectionRange(pos, pos); });

  await load(api('GET', base));
  if (TABS[location.hash.slice(1)]) tab = location.hash.slice(1);
  if (S.cycle) day = todayOf(S.cycle.start, S.days, S.now);
  if (S.cycle && !S.players.length) tab = 'players';
  render();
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
    problem(e.status === 404 ? 'This link doesn\u2019t work' : e.status === 403 ? 'You can\u2019t open this' : 'That didn\u2019t load', e.message);
  }
})();
})();

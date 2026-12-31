// Drawing helpers for KvK Rally Command. They work the same way as the ones in buffs/app.js.

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (v) => (v == null || v === false || v === true ? '' : Array.isArray(v) ? v.map(fmt).join('') : v.html !== undefined ? v.html : esc(v));
// Everything put into a page goes through here, so names can't carry markup.
export const h = (parts, ...vals) => ({ html: parts.reduce((out, p, i) => out + p + (i < vals.length ? fmt(vals[i]) : ''), '') });
export const raw = (html) => ({ html });

const ICONS = {
  copy: '<rect x="9" y="9" width="11.5" height="11.5" rx="2"/><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5"/>',
  check: '<path d="M5 12.5 10 17.5 19 7"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  share: '<path d="M12 15V4M8 8l4-4 4 4M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6"/>',
  people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c.4-3.3 2.7-5 6-5s5.6 1.7 6 5M15.5 5.6a3.2 3.2 0 0 1 0 5.8M17.6 14.9c2 .6 3.1 2.1 3.4 4.6"/>',
  castle: '<path d="M4 20V8h3v2.5h3V8h4v2.5h3V8h3v12zM10 20v-4a2 2 0 0 1 4 0v4M12 8V3.5l4 1.5-4 1.5"/>',
  tower: '<path d="M7 20V9.5L5.5 8V4h3v2h2V4h3v2h2V4h3v4L17 9.5V20zM10.5 20v-3.5a1.5 1.5 0 0 1 3 0V20"/>',
  flag: '<path d="M6 21V4M6 4.5c4-2 7 2 12 0v9c-5 2-8-2-12 0"/>', eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  edit: '<path d="m4 20 1-4.5 11-11L19.5 8l-11 11z"/>', bin: '<path d="M5 7h14M9.5 7V4.5h5V7M7 7l1 13h8l1-13"/>', alert: '<path d="M12 4 2.8 20h18.4zM12 10.5V15M12 17.5v.01"/>',
  float: '<path d="M20 10V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><rect x="12.5" y="12.5" width="8.5" height="8.5" rx="1.8"/>', grow: '<path d="M14 4h6v6M20 4l-6.5 6.5M10 20H4v-6M4 20l6.5-6.5"/>',
  gear: '<path d="M4 7h9M18 7h2M4 17h2M11 17h9"/><circle cx="15.5" cy="7" r="2.5"/><circle cx="8.5" cy="17" r="2.5"/>',
  home: '<path d="M4 11.5 12 4.5l8 7M6.5 10v9.5h11V10M10 19.5v-5h4v5"/>', grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="3"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', down: '<path d="m5 9 7 7 7-7"/>', back: '<path d="m15 5-7 7 7 7"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.5"/>',
};
export const icon = (name) => raw(`<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`);

/* ---------- drawing: only what changed is touched, so focus, scroll and half-typed text survive ---------- */

const keyOf = (n) => (n.dataset && n.dataset.part) || n.id || '';
function sync(live, next) {
  if (live.nodeType !== 1) { if (live.data !== next.data) live.data = next.data; return; }
  if (next.hasAttribute('data-keep')) return;                // a page that isn't showing: it's left alone, with whatever was typed in it
  const kind = live.nodeName, was = kind === 'INPUT' ? live.defaultValue : null, ticked = live.defaultChecked;
  for (const { name } of [...live.attributes]) if (!next.hasAttribute(name) && !(name === 'open' && kind === 'DETAILS')) live.removeAttribute(name);
  for (const { name, value } of next.attributes) if (live.getAttribute(name) !== value) live.setAttribute(name, value);
  // a switch in a form keeps what was tapped until it's saved, unless the board itself changed
  if (kind === 'INPUT' && (live.dataset.act || ticked !== next.defaultChecked)) live.checked = next.defaultChecked;
  children(live, next);
  if (was !== null && was !== live.defaultValue && live !== document.activeElement) live.value = live.defaultValue;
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
export function paint(el, view) {
  const t = document.createElement('template');
  t.innerHTML = fmt(view);
  children(el, t.content);
}

/* ---------- the bar's height, so that sheets and messages can stay clear of the clock ---------- */

new ResizeObserver(() => document.documentElement.style.setProperty('--bar', `${$('bar').offsetHeight}px`)).observe($('bar'));

/* ---------- the sheet: one dialog for everything that opens over the board ---------- */

const $sheet = $('sheet'), $toast = $('toast');
let sheetView = null, from = null;                          // sheetView() gives { id, title, sub, body }, or nothing to close
$sheet.innerHTML = '<div id="sheet-in" style="display:contents"></div>';
let closing = null;                                         // the slide back down, while it runs
export function openSheet(view) { if (closing) closing.finish(); sheetView = view; drawSheet(); }
export function closeSheet() {
  sheetView = null;
  if (!$sheet.open || closing) return;
  document.body.append($toast);
  const shut = () => { closing = null; if ($sheet.open) $sheet.close(); };
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return shut();
  closing = $sheet.animate({ transform: ['none', matchMedia('(min-width:760px)').matches ? 'translateX(100%)' : 'translateY(100%)'] }, { duration: 180, easing: 'ease-in', fill: 'forwards' });
  const slide = closing;
  slide.onfinish = () => { slide.cancel(); shut(); };
}
$sheet.addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); });      // Escape, and Back on Android
export function drawSheet() {
  const v = sheetView && sheetView();
  if (!v) return closeSheet();
  if (closing) return;
  if (!$sheet.open) from = document.activeElement;
  paint($('sheet-in'), h`<div class="sheethead" data-part="head"><div><h2 id="sheet-title" tabindex="-1" autofocus>${v.title}</h2>${v.sub && h`<p>${v.sub}</p>`}</div>
      <button type="button" class="quiet icon" data-act="close" aria-label="Close">${icon('x')}</button></div>
    <div class="sheetbody" data-part="${v.id}">${v.body}</div>`);
  if (!$sheet.open) { $sheet.append($toast); $sheet.showModal(); }     // the page behind is out of reach, so messages move in here
}
$sheet.addEventListener('close', () => {
  if ($sheet.open) return;
  document.body.append($toast); sheetView = null;
  if (from && from.isConnected) from.focus({ preventScroll: true });
});
let pressed = null;
$sheet.addEventListener('pointerdown', (e) => { pressed = e.target; });
$sheet.addEventListener('click', (e) => { if (e.target === $sheet && pressed === $sheet) closeSheet(); });

/* ---------- messages and copying ---------- */

let toastTimer;
// buttons is a list of [act, label, id] to show in the message
export function toast(text, { bad, buttons = [] } = {}) {
  paint($toast, h`<span>${text}</span>${buttons.length > 0 && h`<span class="row">${buttons.map(([act, label, id = '']) => h`<button type="button" data-act="${act}" data-id="${id}">${label}</button>`)}</span>`}`);
  $toast.className = bad ? 'bad' : ''; $toast.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $toast.hidden = true; }, bad || buttons.length ? 7000 : 3500);
}
export const hideToast = () => { $toast.hidden = true; };

// Call this straight from a tap: browsers only allow copying then.
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* try the older way */ }
  const t = Object.assign(document.createElement('textarea'), { value: text });
  ($sheet.open ? $sheet : document.body).append(t); t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* not allowed here */ }
  t.remove();
  return ok;
}

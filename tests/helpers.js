// Shared setup: open the planner from disk with a given saved state and reach its optimizer.
const { expect } = require('@playwright/test');

const KEY = 'kingshot-bear-planner-v1';

// troops as [[tier, infantry, cavalry, archers], ...]
function troops(rows) {
  const z = () => Array(11).fill(0), t = { inf: z(), cav: z(), arc: z() };
  for (const [tier, a, b, c] of rows) { t.inf[tier - 1] = a; t.cav[tier - 1] = b; t.arc[tier - 1] = c; }
  return t;
}
const leader = (name, k, at = '', extra = {}) => ({ name, k, count: 1, on: true, early: false, cap: '', min: '', at, ...extra });

// A realistic guild setup: you lead, two strong leaders take 70k, the rest are joiner rallies on a staggered timer.
function guild(over = {}) {
  return {
    troops: troops([[9, 116000, 109211, 253427]]), marches: 5, formations: 4, leading: true, ownK: 1, ownAt: '29:15',
    leadCap: '119350', leadQueue: false, lowTier: 0, joinMin: '20000', joinCap: '45000', calScale: 0, calHit: 0, buffA: 10, buffL: 10,
    leaders: [
      leader('Raistlin', 0.75, '30:00', { cap: '70000' }), leader('MAGVAI', 0.13, '30:00'), leader('Jorgen', 1.26, '28:30', { cap: '70000' }),
      leader('Winza', 0.34, '27:45'), leader('Ferox', 0.19, '27:00'), leader('Dipa', 0.29, '26:15'), leader('Kohljupp', 0.46, '25:45'),
      leader('Rahell', 0.23, ''),
    ],
    mode: 'rot', tWait: 300, tTravel: 20, rotJoin: '2:45', tJoinBy: 60, tSlack: 10, shareOn: true,
    stats: { sq: { a: 52.5, l: 43.5 }, inf: { a: 276.1, l: 244.3 }, cav: { a: 275.5, l: 182.8 }, arc: { a: 306.3, l: 294.4 } }, pitfall: 25,
    ...over,
  };
}

// Open the page. state=null keeps the built-in example. Fails the test on any page error.
async function open(page, state, { advanced = true, viewport } = {}) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (viewport) await page.setViewportSize(viewport);
  await page.addInitScript(([s, adv, key]) => {
    window.__plannerTest = {};
    if (sessionStorage.getItem('test-seeded')) return;   // keep what the page saved across reloads
    sessionStorage.setItem('test-seeded', '1');
    if (s) localStorage.setItem(key, JSON.stringify({ current: 'T', advanced: adv, profiles: { T: s } }));
    else localStorage.removeItem(key);
  }, [state, advanced, KEY]);
  await page.goto('/bear-trap/');
  await expect(page.locator('#gain')).not.toHaveText('–');
  return errors;
}

// the planner's tabs: bear, presets (phones only), after, setup
const tab = (page, t) => page.click('#t-' + t);
// the rallies list as "time: names", leaders opening together on one line, "–" for no set time
const rallyRows = (page, scope = '#rallies') => page.$$eval(scope + ' .rrow', rs => {
  const out = [];
  for (const r of rs) { const n = r.querySelector('.rname').textContent;
    if (r.classList.contains('with') && out.length) out[out.length - 1] += ', ' + n;
    else out.push((r.dataset.slot === '-1' ? '–' : r.querySelector('.rtime').lastChild.textContent) + ': ' + n); }
  return out;
});
// a leader's row in the rallies list, and a step in the launch order from its open row
const rallyRow = (page, name) => page.locator('#rallies .rrow', { has: page.locator('.rname', { hasText: new RegExp('^' + name + '$') }) });
async function moveRally(page, name, how) {
  const r = rallyRow(page, name);
  if (!/\bopen\b/.test(await r.getAttribute('class'))) await r.locator('.rmain').click();
  await rallyRow(page, name).locator(`[data-mv="${how}"]`).click();
}

const saved = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), KEY);

module.exports = { KEY, troops, leader, guild, open, saved, tab, rallyRows, rallyRow, moveRally };

const { test, expect } = require('@playwright/test');
const { open, saved, guild, troops, tab } = require('./helpers');

// best plan value after changing settings in place
// damage of the plan with the most damage after changing settings in place
const valueWith = (page, patch) => page.evaluate(p => {
  const t = window.__plannerTest; Object.assign(t.S, p); t.compute(); return t.last.kinds.most.v;
}, patch);
const lastWith = (page, patch) => page.evaluate(p => {
  const t = window.__plannerTest; Object.assign(t.S, p); t.compute(); return t.last;
}, patch);

test('example account loads and produces a plan', async ({ page }) => {
  const errors = await open(page, null);
  await expect(page.locator('#marchCards .march').first()).toBeVisible();
  await expect(page.locator('#marchCards .cp').first()).toBeVisible();
  expect(await page.locator('#presetTable tr').count()).toBeGreaterThan(2);
  expect(errors).toEqual([]);
});

test('presets use exactly the troops you have and respect every cap', async ({ page }) => {
  const errors = await open(page, guild({ troops: troops([[9, 60000, 70000, 150000], [8, 20000, 15000, 30000], [5, 275, 275, 103]]) }));
  const r = await page.evaluate(() => {
    const { last } = window.__plannerTest;
    return { its: last.its.map(i => i.n), groups: last.groups.map(g => ({ role: g.role, m: g.m, cap: g.cap })), presets: last.presets };
  });
  r.its.forEach((n, i) => {
    const used = r.groups.reduce((s, g, gi) => s + (g.role === 'home' ? 1 : g.m) * r.presets[gi][i], 0);
    expect(used, `troop item ${i}`).toBe(n);
  });
  r.groups.forEach((g, gi) => {
    r.presets[gi].forEach(x => expect(x).toBeGreaterThanOrEqual(0));
    if (g.role !== 'home' && g.cap !== null && isFinite(g.cap)) expect(r.presets[gi].reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(Math.floor(g.cap));
  });
  expect(errors).toEqual([]);
});

test('more march queues never lower damage when sharing is off', async ({ page }) => {
  await open(page, guild({ shareOn: false }));
  let prev = 0;
  for (const marches of [3, 4, 5, 6, 7]) {
    const v = await valueWith(page, { marches });
    expect(v, `${marches} queues`).toBeGreaterThanOrEqual(prev * 0.999);
    prev = v;
  }
});

// regression: only the top 4 plans by the quick estimate were refined, so 6 queues could pick a worse plan than 5
test('more march queues never lower damage in the shared-march case that used to regress', async ({ page }) => {
  await open(page, guild({ rotJoin: '2:45' }));
  const v5 = await valueWith(page, { marches: 5 }), v6 = await valueWith(page, { marches: 6 }), v7 = await valueWith(page, { marches: 7 });
  expect(v6).toBeGreaterThanOrEqual(v5 * 0.999);
  expect(v7).toBeGreaterThanOrEqual(v6 * 0.999);
});

test('the most-damage plan is the best of every plan, fully optimized', async ({ page }) => {
  await open(page, guild({ shareOn: false, marches: 6 }));
  const r = await page.evaluate(() => {
    const t = window.__plannerTest, its = t.items(), T = its.reduce((a, b) => a + b.n, 0), M = t.typeMult();
    const seen = new Set(); let best = 0;
    for (const p of t.enumeratePlans(T)) { const n = t.planName(p); if (seen.has(n)) continue; seen.add(n); best = Math.max(best, t.optimize(p, its, M).value); }
    return { chosen: t.last.kinds.most.v, best, plans: seen.size };
  });
  expect(r.plans).toBeGreaterThan(10);
  expect(r.chosen).toBeGreaterThanOrEqual(r.best * 0.999);
});

test('Plans shows the one-joiner-preset, simple, one-share and most-damage plans, and recommends the simple one unless another is clearly better', async ({ page }) => {
  await open(page, guild());
  const seen = new Set();
  for (const p of [{ marches: 5, rotJoin: '3:30' }, { marches: 6, rotJoin: '3:30' }, { marches: 6, rotJoin: '2:45' }, { marches: 7, rotJoin: '2:45', formations: 5 }, { marches: 5, shareOn: false }]) {
    const { kinds: k, top, alts } = await lastWith(page, p), at = JSON.stringify(p);
    expect(alts.length, at).toBeLessThanOrEqual(4);
    expect(k.flex, at).toBeDefined();
    expect(k.flex.pins + k.flex.shares, at).toBe(0);
    expect(alts[0].kinds[0], at).toBe('One joiner preset');
    expect(k.simple.shares, at).toBe(0);
    expect(k.simple.pins, at).toBeLessThanOrEqual(2);
    if (k.share) expect(k.share.shares, at).toBe(1);
    if (k.share) expect(k.share.pins, at).toBeLessThanOrEqual(2);
    if (p.shareOn === false) expect(k.share, at).toBeUndefined();
    let pick = k.simple;
    if (k.share && k.share.v >= pick.v * 1.02) pick = k.share;
    if (k.most.v >= pick.v * 1.03) pick = k.most;
    expect(top, at).toBe(pick.n);
    // no two rows within half a percent of each other
    const v = alts.map(a => a.v).sort((a, b) => a - b);
    for (let i = 1; i < v.length; i++) expect(v[i], at).toBeGreaterThanOrEqual(v[i - 1] * 1.005);
    seen.add(top === k.simple.n ? 'simple' : top === k.share?.n ? 'share' : 'most');
  }
  expect(seen.size).toBeGreaterThan(1);   // the cases above exercise more than one kind of pick
});

test('low tiers only ever go in your own rally', async ({ page }) => {
  await open(page, guild({ lowTier: 7, leadCap: '200000', troops: troops([[9, 60000, 70000, 150000], [7, 5000, 5000, 5000]]) }));
  const r = await page.evaluate(() => {
    const { last } = window.__plannerTest;
    return { low: last.its.map((it, i) => it.tier <= 7 ? i : -1).filter(i => i >= 0), groups: last.groups.map(g => g.role), presets: last.presets };
  });
  expect(r.low.length).toBe(3);
  r.groups.forEach((role, gi) => { if (role !== 'lead' && role !== 'home') for (const i of r.low) expect(r.presets[gi][i]).toBe(0); });
});

test('hits come from the event timings', async ({ page }) => {
  await open(page, guild({ rotJoin: '3:30' }));
  await expect(page.locator('#hitsNote')).toContainText('each leader gets up to 5 rallies');
  await expect(page.locator('#hitsNote')).toContainText('each rotating march gets up to 7 hits');
});

test('a save from the old Simple view gets every setting counted: per-leader caps and the launch order', async ({ page }) => {
  const errors = await open(page, guild(), { advanced: false });
  const last = await page.evaluate(() => window.__plannerTest.last);
  expect(last.groups.filter(g => g.role === 'pin').every(g => g.cap === 70000)).toBe(true);
  expect(errors).toEqual([]);
});

// regression: merging plans down to the number of formations used to put a 70k leader into a 45k joiner preset
test('fitting into fewer formations never squeezes a 70k leader into a 45k preset here (any listed plan)', async ({ page }) => {
  const st = guild({ marches: 6 });
  for (const n of ['Tamsin', 'OSRIC', 'Nessa']) st.leaders.find(l => l.name === n).early = true;
  await open(page, st);
  for (const p of [{ rotJoin: '2:45' }, { rotJoin: '3:30' }, { marches: 7, rotJoin: '3:30' }, { formations: 3, rotJoin: '3:30' }]) {
    const groups = await page.evaluate(p => {
      const t = window.__plannerTest; Object.assign(t.S, p); t.compute();
      return Object.values(t.last.kinds).flatMap(k => k.mixes);
    }, p);
    for (const g of groups) expect(new Set(g.caps).size, `${JSON.stringify(p)}: ${g.label}`).toBe(1);
  }
});

test('One joiner preset uses your rally plus a single preset for every other march', async ({ page }) => {
  await open(page, guild({ marches: 6 }));
  const r = await page.evaluate(() => {
    const t = window.__plannerTest, its = t.items(), T = its.reduce((a, b) => a + b.n, 0), M = t.typeMult();
    const n = t.last.kinds.flex.n, p = t.enumeratePlans(T).find(p => t.planName(p) === n);
    return { roles: p.groups.map(g => g.role), rot: p.groups.find(g => g.role === 'rot').m, row: document.querySelector('#alts li').innerText };
  });
  expect(r.roles.filter(x => x !== 'home')).toEqual(['lead', 'rot']);
  expect(r.rot).toBeGreaterThanOrEqual(1);
  expect(r.rot).toBeLessThanOrEqual(6);
  expect(r.row).toContain('One joiner preset');
  expect(r.row).toContain(`${r.rot} marches on one preset`);
});

test('marches into other rallies use the typical leader mix, your rally uses yours', async ({ page }) => {
  // your archers are much stronger than a typical leader's, so other leaders' rallies get relatively more cavalry
  const st = guild({ stats: { sq: { a: 52.5, l: 43.5 }, inf: { a: 276.1, l: 249.4 }, cav: { a: 275.5, l: 184.5 }, arc: { a: 385.8, l: 298.6 } } });
  await open(page, st);
  const r = await page.evaluate(() => {
    const t = window.__plannerTest, { groups, presets, its } = t.last;
    const share = gi => { const tot = presets[gi].reduce((a, b) => a + b, 0); return presets[gi].reduce((a, x, i) => a + (its[i].t === 'cav' ? x : 0), 0) / tot; };
    const lead = groups.findIndex(g => g.role === 'lead'), other = groups.findIndex(g => g.role !== 'lead' && g.role !== 'home');
    const M = t.typeMult(), lvl = m => Math.hypot(m.inf, 3 * m.cav, 4 * m.arc);
    return { lead: share(lead), other: share(other), lvlLead: lvl(M.lead), lvlOther: lvl(M.other) };
  });
  expect(r.other).toBeGreaterThan(r.lead + 0.03);
  expect(r.lvlOther).toBeCloseTo(r.lvlLead, 6);   // same overall level: strength keeps meaning "compared with your rally"
});

test('with typical leader stats equal to yours, every march uses the same multipliers', async ({ page }) => {
  const st = guild();
  st.leaderStats = JSON.parse(JSON.stringify(st.stats));
  await open(page, st);
  const M = await page.evaluate(() => window.__plannerTest.typeMult());
  for (const t of ['inf', 'cav', 'arc']) expect(M.other[t]).toBeCloseTo(M.lead[t], 9);
});

test('measuring strengths: a row per joining leader plus you, five hits each', async ({ page }) => {
  const st = guild();
  st.leaders.find(l => l.name === 'Nessa').on = false;
  st.mPresets = 'Lead (120,000)\n  T9 Infantry: 4,000\n  T9 Cavalry: 25,000\n  T9 Archers: 91,000\nTamsin (70,000)\n  T9 Infantry: 2,000\n  T9 Cavalry: 15,000\n  T9 Archers: 53,000\nJoiner ×3 (45,000)\n  T9 Infantry: 1,000\n  T9 Cavalry: 9,000\n  T9 Archers: 35,000';
  await open(page, st);
  await tab(page, 'after');
  const names = await page.$$eval('#mGrid tbody td.mname', t => t.map(x => x.textContent));
  expect(names[0]).toBe('You');
  expect(names).toContain('Tamsin');
  expect(names).not.toContain('Nessa');
  const fill = async (row, vals) => { for (let i = 0; i < vals.length; i++) await page.fill(`#mGrid input[data-mid="${row}"][data-n="${i}"]`, vals[i]); };
  const ids = await page.evaluate(() => Object.fromEntries(window.__plannerTest.S.leaders.map(l => [l.name, l.id])));
  await fill('me', ['10,000,000', '11,000,000', '12,000,000']);
  await fill(ids.Tamsin, ['6,000,000', '6,500,000']);
  await fill(ids.Pella, ['2,000,000', '2,200,000']);
  const k = row => page.locator(`#mGrid tr[data-row="${row}"] [data-k]`);
  await expect(k('me')).toHaveText('1.00');
  await expect(k(ids.Tamsin)).not.toHaveText('');
  await page.click('#mApply');
  const s = await page.evaluate(() => window.__plannerTest.S);
  const r = s.leaders.find(l => l.name === 'Tamsin').k, w = s.leaders.find(l => l.name === 'Pella').k;
  expect(r).toBeGreaterThan(w);
  expect(s.calHit).toBe(11000000);
});

test('a hit list pasted before the grid existed moves into it, and shorthand like 12.6m works', async ({ page }) => {
  const st = guild();
  st.meName = 'Nines';
  st.mHits = 'Nines 10,415,137\nTamsin 6,410,122\nTamsin 6,298,598\nPella 2,100,000\nNobody 1,000,000';
  await open(page, st);
  await tab(page, 'after');
  const ids = await page.evaluate(() => Object.fromEntries(window.__plannerTest.S.leaders.map(l => [l.name, l.id])));
  await expect(page.locator('#mGrid input[data-mid="me"][data-n="0"]')).toHaveValue('10,415,137');
  await expect(page.locator(`#mGrid input[data-mid="${ids.Tamsin}"][data-n="1"]`)).toHaveValue('6,298,598');
  await expect(page.locator(`#mGrid input[data-mid="${ids.Pella}"][data-n="0"]`)).toHaveValue('2,100,000');
  const cell = page.locator('#mGrid input[data-mid="me"][data-n="1"]');
  await cell.fill('12.6m');
  await cell.press('Tab');
  await expect(cell).toHaveValue('12,600,000');
  const grid = await page.evaluate(() => window.__plannerTest.S.mGrid.me);
  expect(grid.slice(0, 2)).toEqual(['10,415,137', '12,600,000']);
});

// guards against slowdowns: the heaviest common setup (8 queues, 9 leaders, sharing on) must stay well inside a second
test('a full recalculation stays fast', async ({ page }) => {
  const { leader } = require('./helpers');
  const L = [leader('Tamsin', 0.75, '30:00', { cap: '70000' }), leader('OSRIC', 0.13, '30:00'), leader('Torvald', 1.26, '28:30', { cap: '70000' }), leader('Pella', 0.34, '27:45'),
    leader('Quill', 0.21, '27:00'), leader('Nessa', 0.29, '26:15'), leader('Halvard', 0.46, '25:45'), leader('Grimwald', 0.62, '25:00'), leader('Ysolde', 0.24, '')];
  await open(page, guild({ marches: 8, leaders: L }));
  const ms = await page.evaluate(() => {
    const t = window.__plannerTest, T = [];
    for (let i = 0; i < 5; i++) { t.S.leaders[3].k = 0.35 + i * 0.01; const a = performance.now(); t.compute(); T.push(performance.now() - a); }
    T.sort((a, b) => a - b); return T[2];
  });
  expect(ms).toBeLessThan(1000);
  // picking a plan or typing in the hit grid reuses the last search
  const cached = await page.evaluate(() => { const t = window.__plannerTest; t.S.planChoice = 'x'; const a = performance.now(); t.compute(); return performance.now() - a; });
  expect(cached).toBeLessThan(100);
});

// regression: hits in two far-apart groups were all left out as outliers, showing "NaNk (0 of 4)"
test('hits in two far-apart groups are all averaged and flagged, never NaN', async ({ page }) => {
  const st = guild();
  st.mPresets = 'Lead (120,000)\n  T9 Infantry: 4,000\n  T9 Cavalry: 25,000\n  T9 Archers: 91,000\nJoiner ×3 (45,000)\n  T9 Infantry: 1,000\n  T9 Cavalry: 9,000\n  T9 Archers: 35,000';
  await open(page, st);
  await tab(page, 'after');
  const ids = await page.evaluate(() => Object.fromEntries(window.__plannerTest.S.leaders.map(l => [l.name, l.id])));
  const fill = async (row, vals) => { for (let i = 0; i < vals.length; i++) await page.fill(`#mGrid input[data-mid="${row}"][data-n="${i}"]`, vals[i]); };
  await fill('me', ['13,000,000', '12,000,000']);
  await fill(ids.Nessa, ['1,089,796', '1,076,745', '493,019', '436,975']);
  const row = page.locator(`#mGrid tr[data-row="${ids.Nessa}"]`);
  await expect(row.locator('[data-avg]')).toHaveText('774kvs Joiner ×3');   // the preset it was compared with shows under the average
  await expect(row.locator('[data-k]')).toContainText('⚠');
  await expect(row).not.toContainText('NaN');
  await expect(row).not.toContainText('No matching preset');
});

test('hits with a jump of 25% or more between neighbours count as two groups and are flagged', async ({ page }) => {
  const st = guild();
  st.leaders = st.leaders.map((l, i) => ({ ...l, name: ['Aldric', 'Brannoc', 'Corvina', 'Dagny', 'Eldric', 'Fenna', 'Gorm', 'Hilde'][i] }));
  st.mPresets = 'Lead (120,000)\n  T9 Archers: 120,000\nJoiner ×3 (45,000)\n  T9 Archers: 45,000';
  await open(page, st);
  await tab(page, 'after');
  const ids = await page.evaluate(() => Object.fromEntries(window.__plannerTest.S.leaders.map(l => [l.name, l.id])));
  const fill = async (row, vals) => { for (let i = 0; i < vals.length; i++) await page.fill(`#mGrid input[data-mid="${row}"][data-n="${i}"]`, vals[i]); };
  await fill('me', ['35,400,000', '34,700,000', '31,500,000']);
  await fill(ids.Dagny, ['21,000,000', '23,700,000', '26,700,000', '34,600,000', '36,300,000']);   // 26.7M to 34.6M is a 30% jump
  await fill(ids.Eldric, ['21,900,000', '20,900,000', '20,800,000', '18,700,000']);                // the biggest step is 12%
  await expect(page.locator(`#mGrid tr[data-row="${ids.Dagny}"] [data-k]`)).toContainText('⚠');
  await expect(page.locator(`#mGrid tr[data-row="${ids.Eldric}"] [data-k]`)).not.toContainText('⚠');
});

test('typical leader stats default to the guild averages, and old untouched defaults switch to them', async ({ page }) => {
  const old = { sq: { a: 58.9, l: 41.1 }, inf: { a: 311, l: 223.1 }, cav: { a: 317.7, l: 245.5 }, arc: { a: 309, l: 289.5 } };
  await open(page, guild({ leaderStats: old }), { advanced: true });
  await expect(page.locator('#ta-sq')).toHaveValue('70');
  await expect(page.locator('#tl-sq')).toHaveValue('30');
  await expect(page.locator('#ta-arc')).toHaveValue('250');
  await expect(page.locator('#tl-cav')).toHaveValue('210');
  // someone who edited theirs keeps their numbers
  const mine = { ...old, sq: { a: 47.2, l: 8.8 } }, p2 = await page.context().newPage();
  await open(p2, guild({ leaderStats: mine }), { advanced: true });
  await expect(p2.locator('#ta-sq')).toHaveValue('47.2');
  await expect(p2.locator('#ta-inf')).toHaveValue('311');
});

test('only rotating marches share a preset: pins and shared marches each keep their own, within Formations to use', async ({ page }) => {
  for (const formations of [2, 3, 4, 6]) {
    const pg = await page.context().newPage();
    await open(pg, guild({ formations, marches: 6 }), { advanced: true });
    page = pg;
    const kinds = await page.evaluate(() => {
      const t = window.__plannerTest;
      return Object.values(t.last.kinds).map(k => ({ mixes: k.mixes.length }));
    });
    const groups = await page.evaluate(() => window.__plannerTest.last.groups.filter(g => g.role !== 'home').map(g => ({ role: g.role, m: g.m })));
    expect(groups.length).toBeLessThanOrEqual(formations);
    expect(groups.some(g => g.role === 'mix')).toBe(false);
    for (const k of kinds) expect(k.mixes).toBe(0);
    expect(groups.filter(g => g.role === 'rot').length).toBeLessThanOrEqual(1);
  }
});

test('the plan says which marches carry joiner heroes, and Formations to use stops at the game limit of 8', async ({ page }) => {
  await open(page, guild({ marches: 6, formations: 4 }), { advanced: true });
  const cards = page.locator('#marchCards .march');
  const rot = cards.filter({ hasText: 'Rotating' });
  if (await rot.count()) {
    const m = await page.evaluate(() => (window.__plannerTest.last.groups.find(g => g.role === 'rot') || {}).m);
    if (m > 1) await expect(rot).toContainText(`All ${m} share this preset, so they go without heroes`);
  }
  const pins = cards.filter({ hasText: 'Pinned' });
  for (let i = 0; i < await pins.count(); i++) await expect(pins.nth(i)).toContainText('Own preset: put a joiner hero first');
  await tab(page, 'setup');
  await page.fill('#formations', '10');
  await page.locator('#formations').dispatchEvent('input');
  await expect.poll(async () => (await saved(page)).profiles.T.formations).toBe(8);
});

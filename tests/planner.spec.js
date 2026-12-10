const { test, expect } = require('@playwright/test');
const { open, guild, troops } = require('./helpers');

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
  await expect(page.locator('#presetTable tr').nth(1)).toBeVisible();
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
  await expect(page.locator('#hitsNote')).toContainText('up to 5 rallies per leader');
  await expect(page.locator('#hitsNote')).toContainText('up to 7 hits per rotating march');
});

test('Simple view hides advanced settings and Advanced shows them', async ({ page }) => {
  const errors = await open(page, guild(), { advanced: false });
  await expect(page.locator('#orderList')).toBeHidden();
  await page.click('#viewAdv');
  await expect(page.locator('#orderList')).toBeVisible();
  expect(errors).toEqual([]);
});

// regression: merging plans down to the number of formations used to put a 70k leader into a 45k joiner preset
test('fitting into fewer formations never squeezes a 70k leader into a 45k preset here (any listed plan)', async ({ page }) => {
  const st = guild({ marches: 6 });
  for (const n of ['Raistlin', 'MAGVAI', 'Dipa']) st.leaders.find(l => l.name === n).early = true;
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

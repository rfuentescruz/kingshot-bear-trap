const { test, expect } = require('@playwright/test');
const { open, guild, saved, tab, rallyRows: rows, rallyRow, moveRally } = require('./helpers');

const START = ['30:00: Raistlin, MAGVAI', '29:15: You', '28:30: Jorgen', '27:45: Winza', '27:00: Ferox', '26:15: Dipa', '25:30: Kohljupp', '–: Rahell'];

for (const viewport of [{ width: 1280, height: 1000 }, { width: 390, height: 844 }]) {
  test.describe(`rallies this bear at ${viewport.width}px`, () => {
    test('one list in launch order; Give a time, Same time as above, Own time, Earlier and No set time move a leader', async ({ page }) => {
      const errors = await open(page, guild(), { viewport });
      expect(await rows(page)).toEqual(START);
      await expect(rallyRow(page, 'Jorgen').locator('.rsub')).toHaveText(/joins at open · cap 70k/);
      await moveRally(page, 'Rahell', 'time');
      expect((await rows(page)).at(-1)).toBe('24:45: Rahell');
      await moveRally(page, 'Rahell', 'with');
      expect((await rows(page)).at(-1)).toBe('25:30: Kohljupp, Rahell');
      await moveRally(page, 'Rahell', 'own');
      expect((await rows(page)).slice(-2)).toEqual(['25:30: Kohljupp', '24:45: Rahell']);
      await moveRally(page, 'Rahell', 'up');
      expect((await rows(page)).slice(-2)).toEqual(['25:30: Rahell', '24:45: Kohljupp']);
      await moveRally(page, 'Rahell', 'any');
      expect((await rows(page)).slice(-2)).toEqual(['25:30: Kohljupp', '–: Rahell']);
      // the order is saved and drives the leaders' times
      const s = await saved(page);
      expect(s.profiles.T.order.filter(o => o.sched).length).toBe(8);
      expect(s.profiles.T.leaders.find(l => l.name === 'Jorgen').at).toBe('28:30');
      expect(errors).toEqual([]);
    });
  });
}

test('Earlier and Later swap a leader with the slot next to it, and focus stays on the button', async ({ page }) => {
  await open(page, guild());
  await moveRally(page, 'Dipa', 'up');
  expect((await rows(page)).slice(4, 6)).toEqual(['27:00: Dipa', '26:15: Ferox']);
  await expect(rallyRow(page, 'Dipa').locator('[data-mv=up]')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');                       // Later
  expect((await rows(page)).slice(4, 6)).toEqual(['27:00: Ferox', '26:15: Dipa']);
  expect((await saved(page)).profiles.T.leaders.find(l => l.name === 'Dipa').at).toBe('26:15');
});

test('the order survives a reload', async ({ page }) => {
  await open(page, guild());
  await moveRally(page, 'Kohljupp', 'up');
  const before = await rows(page);
  await page.reload();
  expect(await rows(page)).toEqual(before);
});

test('a row opens to edit name, strength, cap and min; typing updates its summary without closing it', async ({ page }) => {
  await open(page, guild());
  const r = rallyRow(page, 'Winza');
  await r.locator('.rmain').click();
  await expect(r.locator('.rmain')).toHaveAttribute('aria-expanded', 'true');
  const i = await page.evaluate(() => window.__plannerTest.S.leaders.findIndex(l => l.name === 'Winza'));
  await page.fill(`#lp-${i}`, '60000');
  await page.fill(`#lk-${i}`, '0.5');
  await expect(r.locator('.rsub')).toContainText('cap 60k');
  await expect(r.locator('.rk')).toHaveText('0.50');
  await expect(page.locator(`#lk-${i}`)).toBeFocused();
  await expect.poll(async () => (await saved(page)).profiles.T.leaders.find(l => l.name === 'Winza').cap).toBe('60000');
});

test('switching a leader off takes them off the timer and later slots move up; their chip brings them back at the end', async ({ page }) => {
  await open(page, guild());
  await rallyRow(page, 'Jorgen').locator('.jtog').click();
  expect(await rows(page)).toEqual(['30:00: Raistlin, MAGVAI', '29:15: You', '28:30: Winza', '27:45: Ferox', '27:00: Dipa', '26:15: Kohljupp', '–: Rahell']);
  await expect(page.locator('#rOut .rchip')).toHaveText(['＋ Jorgen']);
  await expect(page.locator('#rCount')).toHaveText('7 of 8 leaders joining');
  let s = await saved(page);
  expect(s.profiles.T.leaders.find(l => l.name === 'Jorgen').on).toBe(false);
  expect(s.profiles.T.leaders.find(l => l.name === 'Winza').at).toBe('28:30');
  expect(s.profiles.T.order.some(o => o.empty)).toBe(false);
  // a leader sharing a slot leaves, the slot stays for the other
  await rallyRow(page, 'MAGVAI').locator('.jtog').click();
  expect((await rows(page))[0]).toBe('30:00: Raistlin');
  await page.locator('#rOut .rchip', { hasText: 'Jorgen' }).click();
  expect((await rows(page)).slice(-2)).toEqual(['25:30: Jorgen', '–: Rahell']);
  await expect(rallyRow(page, 'Jorgen').locator('.jtog')).toBeFocused();
});

test('Remove takes a leader out, with Undo to put them back where they were', async ({ page }) => {
  await open(page, guild());
  await rallyRow(page, 'Winza').locator('.rmain').click();
  await rallyRow(page, 'Winza').locator('[data-del]').click();
  expect(await rows(page)).not.toContain('27:45: Winza');
  await expect(page.locator('#rUndo')).toBeFocused();
  expect((await saved(page)).profiles.T.leaders.some(l => l.name === 'Winza')).toBe(false);
  await page.click('#rUndo');
  expect(await rows(page)).toEqual(START);
  expect((await saved(page)).profiles.T.leaders.find(l => l.name === 'Winza').at).toBe('27:45');
});

test('Add leader adds an open row at the end of the order with its name ready to type', async ({ page }) => {
  await open(page, guild());
  await page.click('#addLeader');
  expect((await rows(page)).slice(-2)).toEqual(['24:45: Leader 9', '–: Rahell']);
  await expect(page.locator('#ln-8')).toBeFocused();
  await page.keyboard.type('Nova');
  await expect(rallyRow(page, 'Nova').locator('.rname')).toHaveText('Nova');
});

test('an old save with an empty slot loads with the slot closed up', async ({ page }) => {
  const g = guild();
  await open(page, { ...g, order: [{ id: 'x1', sched: true, withPrev: false }, { empty: true, was: 'x2', sched: true }, { id: 'x3', sched: true, withPrev: false }],
    leaders: [{ ...g.leaders[0], id: 'x1' }, { ...g.leaders[1], id: 'x2', on: false }, { ...g.leaders[2], id: 'x3' }], leading: false });
  expect((await rows(page)).slice(0, 2)).toEqual(['30:00: Raistlin', '29:15: Jorgen']);
});

test('tabs by moment: Setup holds the set-once settings, the tab is kept in the address, arrow keys move between tabs', async ({ page }) => {
  await open(page, guild());
  await expect(page.locator('#viewAdv')).toHaveCount(0);           // one view: every setting counts
  await expect(page.locator('#oFirst')).toBeHidden();
  await expect(page.locator('#h-plan')).toBeVisible();             // wide screens: the plan stays on the right
  await expect(page.locator('#t-presets')).toBeHidden();
  await tab(page, 'setup');
  await expect(page.locator('#oFirst')).toBeVisible();
  await expect(page.locator('#rallies')).toBeHidden();
  await expect(page.locator('#t-setup')).toHaveAttribute('aria-selected', 'true');
  expect(page.url()).toMatch(/#setup$/);
  await page.reload();
  await expect(page.locator('#oFirst')).toBeVisible();
  await page.locator('#t-setup').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#t-after')).toBeFocused();
  await expect(page.locator('#mGrid')).toBeVisible();
  // a phone shows one tab at a time, Presets included
  await page.setViewportSize({ width: 390, height: 844 });
  await tab(page, 'presets');
  await expect(page.locator('#h-plan')).toBeVisible();
  await expect(page.locator('#mGrid')).toBeHidden();
});

test('no sideways scrolling on a phone', async ({ page }) => {
  await open(page, guild(), { viewport: { width: 390, height: 844 } });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
});

test('Your rally shows in Setup when leading; Typical leader stats can be edited and reset', async ({ page }) => {
  await open(page, guild());
  await tab(page, 'setup');
  const yours = page.locator('#statsGrid'), typical = page.locator('#tStatsGrid');
  await expect(yours).toBeVisible();
  await expect(typical).toBeVisible();
  await page.click('#leadNo');
  await expect(yours).toBeHidden();
  await expect(typical).toBeVisible();
  await page.fill('#ta-arc', '400');
  await page.locator('#ta-arc').dispatchEvent('input');
  await expect.poll(async () => (await saved(page)).profiles.T.leaderStats.arc.a).toBe(400);
  await page.click('#tStatsReset');
  await expect(page.locator('#ta-arc')).toHaveValue('250');
});

test('Clear all empties the hit grid and presets after a second click', async ({ page }) => {
  const st = guild();
  st.mPresets = 'Lead (120,000)\n  T9 Archers: 120,000';
  st.mGrid = { me: ['10,000,000', '11,000,000', '', '', ''] };
  await open(page, st);
  await tab(page, 'after');
  await page.click('#mClear');
  await expect(page.locator('#mClear')).toHaveText('Click again to clear hits and presets');
  await expect(page.locator('#mGrid input[data-mid="me"][data-n="0"]')).toHaveValue('10,000,000');
  await page.click('#mClear');
  await expect(page.locator('#mGrid input[data-mid="me"][data-n="0"]')).toHaveValue('');
  await expect(page.locator('#mPresets')).toHaveValue('');
  const s = await saved(page);
  expect(s.profiles.T.mGrid).toEqual({});
  expect(s.profiles.T.mPresets).toBe('');
});

test('formation cards: tap a count to copy it, tick each once saved in the game, and After fills in those presets', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, guild());
  const f2 = page.locator('#marchCards .fcard[data-f="2"]');
  await expect(f2.locator('.fnum')).toHaveText('F2');
  const btn = f2.locator('.cp').first(), shown = await btn.textContent();
  await btn.click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(shown.replace(/,/g, ''));
  await expect(page.locator('#toast')).toHaveText(`Copied ${shown}`);
  await expect(page.locator('#setCount')).toHaveText('0 of 4 saved in the game');
  await f2.locator('[data-set]').check();
  await expect(f2).toHaveClass(/done/);
  await expect(page.locator('#setCount')).toHaveText('1 of 4 saved in the game');
  await expect(page.locator('#bearSteps li').first()).toContainText('Join Raistlin\'s rally with F2');
  const plan = await page.evaluate(() => window.__plannerTest.S.runPresets);
  expect(plan).toContain('Raistlin (70,000)');
  // marks are kept for these presets, and cleared once the presets change
  await page.reload();
  await expect(page.locator('#marchCards .fcard[data-f="2"]')).toHaveClass(/done/);
  await tab(page, 'after');
  await expect(page.locator('#mFillNote')).toHaveText('The presets you marked as saved in the game.');
  await page.click('#mFill');
  await expect(page.locator('#mPresets')).toHaveValue(plan);
  await expect(page.locator('#mFillRow')).toBeHidden();
  await tab(page, 'bear');
  await page.fill('#tr-arc-9', '200000');
  await expect(page.locator('#setCount')).toHaveText('0 of 4 saved in the game');
});

// Phone layout: the whole page, not just the guide, has to work on a 360px screen.
const PHONE = { width: 360, height: 740 };
test('at 360px nothing sticks out sideways, inputs are 16px and controls are big enough to tap, on every tab', async ({ page }) => {
  const st = guild();
  st.mPresets = 'Lead (119,350)\n  T9 Archers: 119,350';
  st.mGrid = { me: ['10,415,137', '10,200,000', '', '', ''] };
  await open(page, st, { viewport: PHONE });
  await rallyRow(page, 'Winza').locator('.rmain').click();
  for (const t of ['bear', 'presets', 'after', 'setup']) {
    await tab(page, t);
    const r = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth, shown = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('#guide');
      // a table may scroll inside its own box; anything else wider than the screen is a bug
      const scroller = e => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return true; return false; };
      const wide = [...document.querySelectorAll('.wrap *')].filter(e => shown(e) && e.getBoundingClientRect().right > vw + 1 && !scroller(e)).map(e => e.id || e.className);
      const fonts = [...document.querySelectorAll('.wrap input:not([type=checkbox]), .wrap select, .wrap textarea')].filter(shown).filter(e => parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id || e.getAttribute('aria-label'));
      const sel = '#marches, #formations, #guideBtn, #addLeader, .tabs [role=tab], #rallies .rmain, #rallies [data-mv], #rallies [data-del], #rallies input:not([type=checkbox]), #marchCards .cp, .fset, #copyBtn, #troopAll, #mGrid input, #oFirst, #tWait, summary';
      const small = [...document.querySelectorAll(sel)].filter(shown).filter(e => e.getBoundingClientRect().height < 44).map(e => (e.id || e.className || e.tagName) + ' ' + Math.round(e.getBoundingClientRect().height));
      // the joining switch is drawn smaller than its tap area
      const sw = [...document.querySelectorAll('#rallies .jtog')].filter(shown).filter(e => { const b = e.getBoundingClientRect(), a = getComputedStyle(e, '::after'); return b.height - 2 * parseFloat(a.top) < 44; }).length;
      return { over: document.documentElement.scrollWidth - vw, wide, fonts, small, sw };
    });
    expect(r.over, t).toBeLessThanOrEqual(0);
    expect(r.wide, t).toEqual([]);
    expect(r.fonts, t).toEqual([]);
    expect(r.small, t).toEqual([]);
    expect(r.sw, t).toBe(0);
  }
  // the hit grid is a card per leader here: the strength sits beside the name, inside the screen
  await tab(page, 'after');
  const k = await page.locator('#mGrid tr[data-row="me"] [data-k]').boundingBox();
  expect(k.x + k.width).toBeLessThanOrEqual(PHONE.width);
});

test('on a phone the plan is one tap away: the dock shows the result and See plan opens Presets', async ({ page }) => {
  await open(page, guild(), { viewport: PHONE });
  const dock = page.locator('#planDock');
  await expect(dock).toBeVisible();
  await expect(page.locator('#dockGain')).toHaveText(await page.locator('#gain').textContent());
  await expect(page.locator('#dockLabel')).toHaveText('Recommended');
  await page.click('#dockGo');
  await expect(page.locator('#h-plan')).toBeFocused();
  await expect(page.locator('#h-plan')).toBeInViewport();
  await expect(page.locator('#t-presets')).toHaveAttribute('aria-selected', 'true');
  await expect(dock).toBeHidden();                       // the plan itself is on screen now
  // picking another plan shows in the dock
  await page.locator('#alts .altbtn').first().click();
  await tab(page, 'bear');
  await expect(dock).toBeVisible();
  await expect(page.locator('#dockGain')).toHaveText(await page.locator('#gain').textContent());
  // wide screens have the plan beside the inputs and no dock
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(dock).toBeHidden();
});

test('on a touch screen a tap opens a rally and Earlier moves it', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await open(page, guild());
  await rallyRow(page, 'Dipa').locator('.rmain').tap();
  await expect(rallyRow(page, 'Dipa').locator('.rmain')).toHaveAttribute('aria-expanded', 'true');
  await rallyRow(page, 'Dipa').locator('[data-mv=up]').tap();
  expect((await rows(page)).slice(4, 6)).toEqual(['27:00: Dipa', '26:15: Ferox']);
  expect((await saved(page)).profiles.T.leaders.find(l => l.name === 'Dipa').at).toBe('27:00');
  await ctx.close();
});

test('info bubbles: tap the i for help and where to find it in the game; a sheet on phones, closes with Escape or a tap outside', async ({ page }) => {
  for (const [vp, sheet] of [[{ width: 390, height: 844 }, true], [{ width: 1280, height: 900 }, false]]) {
    const p = await page.context().newPage();
    await open(p, guild(), { advanced: true, viewport: vp });
    await tab(p, 'after');
    const tip = p.locator('.tip[data-tip=measure]');
    await tip.scrollIntoViewIfNeeded();
    await tip.click();
    const pop = p.locator('#tipPop');
    await expect(pop).toBeVisible();
    await expect(p.locator('#tipTitle')).toHaveText('Where to find your damage');
    await expect(pop.locator('img')).toHaveCount(3);
    await expect(tip).toHaveAttribute('aria-expanded', 'true');
    await expect(pop).toHaveClass(sheet ? /sheet/ : /^tippop$/);
    const b = await pop.boundingBox();
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(vp.width + 1);
    await p.keyboard.press('Escape');
    await expect(pop).toBeHidden();
    await expect(tip).toBeFocused();
    await tab(p, 'setup');
    await p.locator('.tip[data-tip=formations]').click();
    await expect(p.locator('#tipTitle')).toHaveText('Formations to use');
    await p.locator('#h-you').click();
    await expect(pop).toBeHidden();
    await p.close();
  }
});

const { test, expect } = require('@playwright/test');
const { open, guild, saved, tab, rallyRows: rows, rallyRow, moveRally } = require('./helpers');

const START = ['30:00: Tamsin, OSRIC', '29:15: You', '28:30: Torvald', '27:45: Pella', '27:00: Quill', '26:15: Nessa', '25:30: Halvard', '–: Ysolde'];

for (const viewport of [{ width: 1280, height: 1000 }, { width: 390, height: 844 }]) {
  test.describe(`rallies this bear at ${viewport.width}px`, () => {
    test('one list in launch order; Give a time, Same time as above, Own time, Earlier and No set time move a leader', async ({ page }) => {
      const errors = await open(page, guild(), { viewport });
      expect(await rows(page)).toEqual(START);
      await expect(rallyRow(page, 'Torvald').locator('.rsub')).toHaveText(/joins at open · cap 70k/);
      await moveRally(page, 'Ysolde', 'time');
      expect((await rows(page)).at(-1)).toBe('24:45: Ysolde');
      await moveRally(page, 'Ysolde', 'with');
      expect((await rows(page)).at(-1)).toBe('25:30: Halvard, Ysolde');
      await moveRally(page, 'Ysolde', 'own');
      expect((await rows(page)).slice(-2)).toEqual(['25:30: Halvard', '24:45: Ysolde']);
      await moveRally(page, 'Ysolde', 'up');
      expect((await rows(page)).slice(-2)).toEqual(['25:30: Ysolde', '24:45: Halvard']);
      await moveRally(page, 'Ysolde', 'any');
      expect((await rows(page)).slice(-2)).toEqual(['25:30: Halvard', '–: Ysolde']);
      // the order is saved and drives the leaders' times
      const s = await saved(page);
      expect(s.profiles.T.order.filter(o => o.sched).length).toBe(8);
      expect(s.profiles.T.leaders.find(l => l.name === 'Torvald').at).toBe('28:30');
      expect(errors).toEqual([]);
    });
  });
}

// drag a leader's ⠿ to a point on another row: 'mid' opens with it, 'top' / 'bottom' a slot of its own before / after
async function drag(page, name, onto, where = 'mid') {
  await page.evaluate(() => document.getElementById('rallies').scrollIntoView({ block: 'center' }));  // away from the edges that scroll the page
  const g = await rallyRow(page, name).locator('.rgrip').boundingBox(), t = await rallyRow(page, onto).boundingBox();
  const y = t.y + (where === 'top' ? 4 : where === 'bottom' ? t.height - 4 : t.height / 2);
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2 + (y - g.y - g.height / 2) * i / 8);
  await page.mouse.up();
}

for (const viewport of [{ width: 1280, height: 1000 }, { width: 390, height: 844 }]) {
  test(`drag ⠿ to reorder at ${viewport.width}px: onto a row, between rows, and to No set time`, async ({ page }) => {
    const errors = await open(page, guild(), { viewport });
    await drag(page, 'Halvard', 'You', 'top');                 // a slot of its own before You
    expect((await rows(page)).slice(0, 3)).toEqual(['30:00: Tamsin, OSRIC', '29:15: Halvard', '28:30: You']);
    await expect(page.locator('#rLive')).toHaveText('Halvard: opens at 29:15');
    await drag(page, 'Nessa', 'Torvald');                        // opens together with Torvald
    expect(await rows(page)).toContain('27:45: Torvald, Nessa');
    await drag(page, 'Ysolde', 'Quill', 'bottom');               // from no set time to a slot right after Quill
    expect((await rows(page)).slice(-1)).toEqual(['25:30: Ysolde']);
    await rallyRow(page, 'Quill').locator('.rmain').click();
    await rallyRow(page, 'Quill').locator('[data-mv=any]').click();
    await drag(page, 'Torvald', 'Quill');                         // onto a row with no set time
    expect((await rows(page)).filter(r => r.startsWith('–'))).toEqual(['–: Quill', '–: Torvald']);
    const s = await saved(page);
    expect(s.profiles.T.leaders.find(l => l.name === 'Halvard').at).toBe('29:15');
    expect(s.profiles.T.leaders.find(l => l.name === 'Torvald').at).toBe('');
    expect(errors).toEqual([]);
  });
}

test('a drag that ends where it started, or a plain click on ⠿, changes nothing; Escape cancels a drag', async ({ page }) => {
  await open(page, guild());
  await drag(page, 'Pella', 'Pella');
  await rallyRow(page, 'Quill').locator('.rgrip').click();
  expect(await rows(page)).toEqual(START);
  const g = await rallyRow(page, 'Nessa').locator('.rgrip').boundingBox(), t = await rallyRow(page, 'Torvald').boundingBox();
  await page.mouse.move(g.x + 5, g.y + 5); await page.mouse.down(); await page.mouse.move(g.x + 5, t.y + t.height / 2, { steps: 5 });
  await expect(page.locator('.rrow.drop-into')).toHaveCount(1);
  await page.keyboard.press('Escape'); await page.mouse.up();
  await expect(page.locator('.rghost')).toHaveCount(0);
  expect(await rows(page)).toEqual(START);
});

test('holding a drag near the edge of the screen scrolls the page', async ({ page }) => {
  await open(page, guild(), { viewport: { width: 390, height: 600 } });
  await page.evaluate(() => document.getElementById('rallies').scrollIntoView({ block: 'end' }));
  const sy = await page.evaluate(() => scrollY), g = await rallyRow(page, 'Ysolde').locator('.rgrip').boundingBox();
  await page.mouse.move(g.x + 5, g.y + 5); await page.mouse.down(); await page.mouse.move(g.x + 5, 60, { steps: 6 });
  // the page scrolls frame by frame, so a busy machine takes longer
  await expect.poll(() => page.evaluate(() => scrollY), { timeout: 3000 }).toBeLessThan(sy - 40);
  await page.keyboard.press('Escape'); await page.mouse.up();
});

test('on a touch screen, dragging ⠿ moves a rally and doesn\'t scroll the page', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await open(page, guild());
  await page.evaluate(() => document.getElementById('rallies').scrollIntoView({ block: 'center' }));
  const g = await rallyRow(page, 'Halvard').locator('.rgrip').boundingBox(), t = await rallyRow(page, 'You').boundingBox();
  const x = g.x + g.width / 2, y0 = g.y + g.height / 2, y1 = t.y + 4, sy = await page.evaluate(() => scrollY);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + (y1 - y0) * i / 10 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => (await rows(page))[1]).toBe('29:15: Halvard');
  expect(Math.abs(await page.evaluate(() => scrollY) - sy)).toBeLessThan(80);
  await ctx.close();
});

test('Earlier and Later swap a leader with the slot next to it, and focus stays on the button', async ({ page }) => {
  await open(page, guild());
  await moveRally(page, 'Nessa', 'up');
  expect((await rows(page)).slice(4, 6)).toEqual(['27:00: Nessa', '26:15: Quill']);
  await expect(rallyRow(page, 'Nessa').locator('[data-mv=up]')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');                       // Later
  expect((await rows(page)).slice(4, 6)).toEqual(['27:00: Quill', '26:15: Nessa']);
  expect((await saved(page)).profiles.T.leaders.find(l => l.name === 'Nessa').at).toBe('26:15');
});

test('the order survives a reload', async ({ page }) => {
  await open(page, guild());
  await moveRally(page, 'Halvard', 'up');
  const before = await rows(page);
  await page.reload();
  expect(await rows(page)).toEqual(before);
});

test('a row opens to edit name, strength, cap and min; typing updates its summary without closing it', async ({ page }) => {
  await open(page, guild());
  const r = rallyRow(page, 'Pella');
  await r.locator('.rmain').click();
  await expect(r.locator('.rmain')).toHaveAttribute('aria-expanded', 'true');
  const i = await page.evaluate(() => window.__plannerTest.S.leaders.findIndex(l => l.name === 'Pella'));
  await page.fill(`#lp-${i}`, '60000');
  await page.fill(`#lk-${i}`, '0.5');
  await expect(r.locator('.rsub')).toContainText('cap 60k');
  await expect(r.locator('.rk')).toHaveText('0.50');
  await expect(page.locator(`#lk-${i}`)).toBeFocused();
  await expect.poll(async () => (await saved(page)).profiles.T.leaders.find(l => l.name === 'Pella').cap).toBe('60000');
});

test('switching a leader off takes them off the timer and later slots move up; their chip brings them back at the end', async ({ page }) => {
  await open(page, guild());
  await rallyRow(page, 'Torvald').locator('.jtog').click();
  expect(await rows(page)).toEqual(['30:00: Tamsin, OSRIC', '29:15: You', '28:30: Pella', '27:45: Quill', '27:00: Nessa', '26:15: Halvard', '–: Ysolde']);
  await expect(page.locator('#rOut .rchip')).toHaveText(['＋ Torvald']);
  await expect(page.locator('#rCount')).toHaveText('7 of 8 leaders joining');
  let s = await saved(page);
  expect(s.profiles.T.leaders.find(l => l.name === 'Torvald').on).toBe(false);
  expect(s.profiles.T.leaders.find(l => l.name === 'Pella').at).toBe('28:30');
  expect(s.profiles.T.order.some(o => o.empty)).toBe(false);
  // a leader sharing a slot leaves, the slot stays for the other
  await rallyRow(page, 'OSRIC').locator('.jtog').click();
  expect((await rows(page))[0]).toBe('30:00: Tamsin');
  await page.locator('#rOut .rchip', { hasText: 'Torvald' }).click();
  expect((await rows(page)).slice(-2)).toEqual(['25:30: Torvald', '–: Ysolde']);
  await expect(rallyRow(page, 'Torvald').locator('.jtog')).toBeFocused();
});

test('Remove takes a leader out, with Undo to put them back where they were', async ({ page }) => {
  await open(page, guild());
  await rallyRow(page, 'Pella').locator('.rmain').click();
  await rallyRow(page, 'Pella').locator('[data-del]').click();
  expect(await rows(page)).not.toContain('27:45: Pella');
  await expect(page.locator('#rUndo')).toBeFocused();
  expect((await saved(page)).profiles.T.leaders.some(l => l.name === 'Pella')).toBe(false);
  await page.click('#rUndo');
  expect(await rows(page)).toEqual(START);
  expect((await saved(page)).profiles.T.leaders.find(l => l.name === 'Pella').at).toBe('27:45');
});

test('Add leader adds an open row at the end of the order with its name ready to type', async ({ page }) => {
  await open(page, guild());
  await page.click('#addLeader');
  expect((await rows(page)).slice(-2)).toEqual(['24:45: Leader 9', '–: Ysolde']);
  await expect(page.locator('#ln-8')).toBeFocused();
  await page.keyboard.type('Nova');
  await expect(rallyRow(page, 'Nova').locator('.rname')).toHaveText('Nova');
});

test('an old save with an empty slot loads with the slot closed up', async ({ page }) => {
  const g = guild();
  await open(page, { ...g, order: [{ id: 'x1', sched: true, withPrev: false }, { empty: true, was: 'x2', sched: true }, { id: 'x3', sched: true, withPrev: false }],
    leaders: [{ ...g.leaders[0], id: 'x1' }, { ...g.leaders[1], id: 'x2', on: false }, { ...g.leaders[2], id: 'x3' }], leading: false });
  expect((await rows(page)).slice(0, 2)).toEqual(['30:00: Tamsin', '29:15: Torvald']);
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
  await expect(page.locator('#bearSteps li').first()).toContainText('Join Tamsin\'s rally with F2');
  await expect(page.locator('#bearSteps li').last()).toContainText('Send all 3 F4 marches to whichever rally leaves next and still has room. Each time one comes back, send it to the next one.');
  const plan = await page.evaluate(() => window.__plannerTest.S.runPresets);
  expect(plan).toContain('Tamsin (70,000)');
  // marks are kept for these presets, and cleared once the presets change
  await page.reload();
  await expect(page.locator('#marchCards .fcard[data-f="2"]')).toHaveClass(/done/);
  await tab(page, 'after');
  await expect(page.locator('#mFillNote')).toHaveText('These are the presets you marked as saved in the game.');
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
  await rallyRow(page, 'Pella').locator('.rmain').click();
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
  await rallyRow(page, 'Nessa').locator('.rmain').tap();
  await expect(rallyRow(page, 'Nessa').locator('.rmain')).toHaveAttribute('aria-expanded', 'true');
  await rallyRow(page, 'Nessa').locator('[data-mv=up]').tap();
  expect((await rows(page)).slice(4, 6)).toEqual(['27:00: Nessa', '26:15: Quill']);
  expect((await saved(page)).profiles.T.leaders.find(l => l.name === 'Nessa').at).toBe('27:00');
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

const { test, expect } = require('@playwright/test');
const { open, guild, saved } = require('./helpers');

// launch order rows as "time: names", e.g. "30:00: Raistlin, MAGVAI"
const rows = page => page.$$eval('#orderList .oslot:not(.onew):not(.oout)', rs => rs.map(r =>
  r.querySelector('.otime').textContent + ': ' + [...r.querySelectorAll('.ochip')].map(c => c.textContent).join(', ')));
const chip = (page, name) => page.locator('#orderList .ochip', { hasText: name });

async function drag(page, name, target) {
  await page.locator('#orderList').scrollIntoViewIfNeeded();
  const a = await chip(page, name).boundingBox(), [x, y] = await target();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 20, a.y + 10, { steps: 3 });
  await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
}
const slot = (page, i) => page.locator('#orderList .oslot').nth(i).boundingBox();

for (const viewport of [{ width: 1280, height: 1000 }, { width: 390, height: 844 }]) {
  test.describe(`launch order at ${viewport.width}px`, () => {
    test('drag onto a row, between rows and off the timer', async ({ page }) => {
      const errors = await open(page, guild(), { viewport });
      expect(await rows(page)).toEqual(['30:00: Raistlin, MAGVAI', '29:15: You', '28:30: Jorgen', '27:45: Winza', '27:00: Ferox', '26:15: Dipa', '25:30: Kohljupp', '–: Rahell']);

      await drag(page, 'Rahell', async () => { const b = await slot(page, 2); return [b.x + b.width - 30, b.y + b.height / 2]; });
      expect((await rows(page))[2]).toBe('28:30: Jorgen, Rahell');

      await drag(page, 'Rahell', async () => { const b = await slot(page, 1); return [b.x + 100, b.y + 3]; });
      expect((await rows(page)).slice(0, 4)).toEqual(['30:00: Raistlin, MAGVAI', '29:15: Rahell', '28:30: You', '27:45: Jorgen']);

      await drag(page, 'Rahell', async () => { const b = await page.locator('#orderList .ooff').boundingBox(); return [b.x + 100, b.y + b.height / 2]; });
      expect((await rows(page)).at(-1)).toBe('–: Rahell');
      expect((await rows(page))[1]).toBe('29:15: You');

      // the order is saved and drives the leaders' times
      const s = await saved(page);
      expect(s.profiles.T.order.filter(o => o.sched).length).toBe(8);
      expect(s.profiles.T.leaders.find(l => l.name === 'Jorgen').at).toBe('28:30');
      expect(errors).toEqual([]);
    });
  });
}

test('arrow keys step a leader through slots', async ({ page }) => {
  await open(page, guild());
  await chip(page, 'Dipa').focus();
  await page.keyboard.press('ArrowUp');   // joins Ferox's row
  expect(await rows(page)).toContain('27:00: Ferox, Dipa');
  await page.keyboard.press('ArrowUp');   // own slot above Ferox
  expect((await rows(page)).slice(4, 6)).toEqual(['27:00: Dipa', '26:15: Ferox']);
  await expect(chip(page, 'Dipa')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  expect((await rows(page)).slice(4, 6)).toEqual(['27:00: Ferox', '26:15: Dipa']);
});

test('the order survives a reload', async ({ page }) => {
  await open(page, guild());
  await chip(page, 'Kohljupp').focus();
  await page.keyboard.press('ArrowUp');
  const before = await rows(page);
  await page.reload();
  expect(await rows(page)).toEqual(before);
});

for (const advanced of [false, true]) {
  test(`no sideways scrolling on a phone (${advanced ? 'Advanced' : 'Simple'})`, async ({ page }) => {
    await open(page, guild(), { advanced, viewport: { width: 390, height: 844 } });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over).toBeLessThanOrEqual(0);
  });
}

test('Your stats shows in Advanced when leading; Typical leader stats shows in Advanced', async ({ page }) => {
  await open(page, guild(), { advanced: false });
  const yours = page.locator('details:has(#statsGrid) > summary'), typical = page.locator('details:has(#tStatsGrid) > summary');
  await expect(yours).toBeHidden();
  await expect(typical).toBeHidden();
  await page.click('#viewAdv');
  await expect(yours).toBeVisible();
  await expect(typical).toBeVisible();
  await page.click('#leadNo');
  await expect(yours).toBeHidden();
  await expect(typical).toBeVisible();
  // edits are saved and reset restores the average
  await typical.click();
  await page.fill('#ta-arc', '400');
  await page.locator('#ta-arc').dispatchEvent('input');
  await expect.poll(async () => (await saved(page)).profiles.T.leaderStats.arc.a).toBe(400);
  await page.click('#tStatsReset');
  await expect(page.locator('#ta-arc')).toHaveValue('250');
});

test('unticking Joining takes a leader off the timer and later slots move up; ticking them again adds a slot at the end', async ({ page }) => {
  await open(page, guild());
  const lrow = name => page.locator('#leaders .lrow', { has: page.locator(`input[value="${name}"]`) });
  await lrow('Jorgen').locator('.jtog').click();
  expect(await rows(page)).toEqual(['30:00: Raistlin, MAGVAI', '29:15: You', '28:30: Winza', '27:45: Ferox', '27:00: Dipa', '26:15: Kohljupp', '–: Rahell']);
  await expect(page.locator('#orderList .oout .ochip')).toHaveText(['Jorgen']);
  let s = await saved(page);
  expect(s.profiles.T.leaders.find(l => l.name === 'Winza').at).toBe('28:30');
  expect(s.profiles.T.order.some(o => o.empty)).toBe(false);
  // a leader sharing a slot leaves, the slot stays for the other
  await lrow('MAGVAI').locator('.jtog').click();
  expect((await rows(page))[0]).toBe('30:00: Raistlin');
  await lrow('Jorgen').locator('.jtog').click();
  expect((await rows(page)).slice(-2)).toEqual(['25:30: Jorgen', '–: Rahell']);
});

test('dragging a leader to Not joining unticks them, and dragging them back ticks them', async ({ page }) => {
  await open(page, guild());
  await drag(page, 'Winza', async () => { const b = await page.locator('#orderList .oout').boundingBox(); return [b.x + 100, b.y + b.height / 2]; });
  await expect(page.locator('#orderList .oout .ochip')).toHaveText(['Winza']);
  const cb = page.locator('#leaders .lrow', { has: page.locator('input[value="Winza"]') }).locator('.jtog');
  await expect(cb).toHaveAttribute('aria-pressed', 'false');
  expect((await rows(page))[3]).toBe('27:45: Ferox');
  await drag(page, 'Winza', async () => { const b = await page.locator('#orderList .oslot[data-slot="3"]').boundingBox(); return [b.x + 100, b.y + b.height / 2]; });
  await expect(cb).toHaveAttribute('aria-pressed', 'true');
  expect((await rows(page))[3]).toBe('27:45: Ferox, Winza');
});

test('an old save with an empty slot loads with the slot closed up', async ({ page }) => {
  const g = guild();
  await open(page, { ...g, order: [{ id: 'x1', sched: true, withPrev: false }, { empty: true, was: 'x2', sched: true }, { id: 'x3', sched: true, withPrev: false }],
    leaders: [{ ...g.leaders[0], id: 'x1' }, { ...g.leaders[1], id: 'x2', on: false }, { ...g.leaders[2], id: 'x3' }], leading: false });
  expect((await rows(page)).slice(0, 2)).toEqual(['30:00: Raistlin', '29:15: Jorgen']);
});

test('arrow keys move a leader on into Not joining and back', async ({ page }) => {
  await open(page, guild());
  await chip(page, 'Rahell').focus();           // Rahell is not on the timer
  await page.keyboard.press('ArrowDown');        // next step: Not joining
  await expect(page.locator('#orderList .oout .ochip')).toHaveText(['Rahell']);
  const cb = page.locator('#leaders .lrow', { has: page.locator('input[value="Rahell"]') }).locator('.jtog');
  await expect(cb).toHaveAttribute('aria-pressed', 'false');
  await chip(page, 'Rahell').focus();
  await page.keyboard.press('ArrowUp');          // back to Not on the timer, joining again
  await expect(cb).toHaveAttribute('aria-pressed', 'true');
  expect((await rows(page)).at(-1)).toBe('–: Rahell');
});

test('Clear all empties the hit grid and presets after a second click', async ({ page }) => {
  const st = guild();
  st.mPresets = 'Lead (120,000)\n  T9 Archers: 120,000';
  st.mGrid = { me: ['10,000,000', '11,000,000', '', '', ''] };
  await open(page, st);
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

// Phone layout: the whole page, not just the guide, has to work on a 360px screen.
const PHONE = { width: 360, height: 740 };
for (const advanced of [false, true]) {
  test(`at 360px nothing sticks out sideways, inputs are 16px and controls are big enough to tap (${advanced ? 'Advanced' : 'Simple'})`, async ({ page }) => {
    const st = guild();
    st.mPresets = 'Lead (119,350)\n  T9 Archers: 119,350';
    st.mGrid = { me: ['10,415,137', '10,200,000', '', '', ''] };
    await open(page, st, { advanced, viewport: PHONE });
    const r = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth, shown = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('#guide');
      // a table may scroll inside its own box; anything else wider than the screen is a bug
      const scroller = e => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return true; return false; };
      const wide = [...document.querySelectorAll('.wrap *')].filter(e => shown(e) && e.getBoundingClientRect().right > vw + 1 && !scroller(e)).map(e => e.id || e.className);
      const fonts = [...document.querySelectorAll('.wrap input:not([type=checkbox]), .wrap select, .wrap textarea')].filter(shown).filter(e => parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id || e.getAttribute('aria-label'));
      const sel = '#marches, #formations, #viewAdv, #viewSimple, #guideBtn, #addLeader, #leaders .jtog, #leaders [data-del], #leaders input:not([type=checkbox]), #leaders label.lf, #copyBtn, #troopAll, #orderList .ochip, #mGrid input, #oFirst, #tWait, summary';
      const small = [...document.querySelectorAll(sel)].filter(shown).filter(e => e.getBoundingClientRect().height < (e.matches('label.lf') ? 40 : 44)).map(e => (e.id || e.className || e.tagName) + ' ' + Math.round(e.getBoundingClientRect().height));
      return { over: document.documentElement.scrollWidth - vw, wide, fonts, small };
    });
    expect(r.over).toBeLessThanOrEqual(0);
    expect(r.wide).toEqual([]);
    expect(r.fonts).toEqual([]);
    expect(r.small).toEqual([]);
    // the hit grid is a card per leader here: the strength sits beside the name, inside the screen
    const k = await page.locator('#mGrid tr[data-row="me"] [data-k]').boundingBox();
    if (advanced) expect(k.x + k.width).toBeLessThanOrEqual(PHONE.width);
  });
}

test('on a phone the plan is one tap away: the dock shows the result and See plan scrolls to it', async ({ page }) => {
  await open(page, guild(), { viewport: PHONE });
  const dock = page.locator('#planDock');
  await expect(dock).toBeVisible();
  await expect(page.locator('#dockGain')).toHaveText(await page.locator('#gain').textContent());
  await expect(page.locator('#dockLabel')).toHaveText('Recommended');
  await page.click('#dockGo');
  await expect(page.locator('#h-plan')).toBeFocused();
  await expect(page.locator('#h-plan')).toBeInViewport();
  await expect(dock).toBeHidden();                       // the plan itself is on screen now
  // picking another plan shows in the dock
  await page.locator('#alts .altbtn').first().click();
  await page.evaluate(() => scrollTo(0, 0));
  await expect(dock).toBeVisible();
  await expect(page.locator('#dockGain')).toHaveText(await page.locator('#gain').textContent());
  // wide screens have the plan beside the inputs and no dock
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(dock).toBeHidden();
});

test('on a touch screen a leader moves without dragging: tap it, then Earlier / Later; swiping the pill scrolls the page', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await open(page, guild());
  await chip(page, 'Dipa').tap();
  await expect(chip(page, 'Dipa')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#oMoveName')).toHaveText('Moving Dipa');
  await page.locator('#oUp').tap();                      // joins Ferox's row, like ArrowUp
  expect(await rows(page)).toContain('27:00: Ferox, Dipa');
  await page.locator('#oUp').tap();
  expect((await rows(page)).slice(4, 6)).toEqual(['27:00: Dipa', '26:15: Ferox']);
  await page.locator('#oDone').tap();
  await expect(page.locator('#oMove')).toBeHidden();
  expect((await saved(page)).profiles.T.leaders.find(l => l.name === 'Dipa').at).toBe('27:00');
  // only the grip drags on touch: a swipe that starts on the rest of the pill scrolls the page
  const cdp = await ctx.newCDPSession(page);
  await chip(page, 'Jorgen').scrollIntoViewIfNeeded();
  const b = await chip(page, 'Jorgen').boundingBox(), y0 = await page.evaluate(() => scrollY), x = b.x + b.width - 12, y = b.y + b.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 20 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y0 + 50);
  expect(await rows(page)).toContain('28:30: Jorgen');
  await ctx.close();
});

test('info bubbles: tap the i for help and where to find it in the game; a sheet on phones, closes with Escape or a tap outside', async ({ page }) => {
  for (const [vp, sheet] of [[{ width: 390, height: 844 }, true], [{ width: 1280, height: 900 }, false]]) {
    const p = await page.context().newPage();
    await open(p, guild(), { advanced: true, viewport: vp });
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
    await p.locator('.tip[data-tip=formations]').click();
    await expect(p.locator('#tipTitle')).toHaveText('Formations to use');
    await p.locator('#h-troops').click();
    await expect(pop).toBeHidden();
    await p.close();
  }
});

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
  await expect(page.locator('#ta-arc')).toHaveValue('309');
});

test('unticking Joining takes a leader off the timer and later slots move up; ticking them again adds a slot at the end', async ({ page }) => {
  await open(page, guild());
  const lrow = name => page.locator('#leaders .lrow', { has: page.locator(`input[value="${name}"]`) });
  await lrow('Jorgen').locator('input[type=checkbox]').first().uncheck();
  expect(await rows(page)).toEqual(['30:00: Raistlin, MAGVAI', '29:15: You', '28:30: Winza', '27:45: Ferox', '27:00: Dipa', '26:15: Kohljupp', '–: Rahell']);
  await expect(page.locator('#orderList .oout .ochip')).toHaveText(['Jorgen']);
  let s = await saved(page);
  expect(s.profiles.T.leaders.find(l => l.name === 'Winza').at).toBe('28:30');
  expect(s.profiles.T.order.some(o => o.empty)).toBe(false);
  // a leader sharing a slot leaves, the slot stays for the other
  await lrow('MAGVAI').locator('input[type=checkbox]').first().uncheck();
  expect((await rows(page))[0]).toBe('30:00: Raistlin');
  await lrow('Jorgen').locator('input[type=checkbox]').first().check();
  expect((await rows(page)).slice(-2)).toEqual(['25:30: Jorgen', '–: Rahell']);
});

test('dragging a leader to Not joining unticks them, and dragging them back ticks them', async ({ page }) => {
  await open(page, guild());
  await drag(page, 'Winza', async () => { const b = await page.locator('#orderList .oout').boundingBox(); return [b.x + 100, b.y + b.height / 2]; });
  await expect(page.locator('#orderList .oout .ochip')).toHaveText(['Winza']);
  const cb = page.locator('#leaders .lrow', { has: page.locator('input[value="Winza"]') }).locator('input[type=checkbox]').first();
  await expect(cb).not.toBeChecked();
  expect((await rows(page))[3]).toBe('27:45: Ferox');
  await drag(page, 'Winza', async () => { const b = await page.locator('#orderList .oslot[data-slot="3"]').boundingBox(); return [b.x + 100, b.y + b.height / 2]; });
  await expect(cb).toBeChecked();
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
  const cb = page.locator('#leaders .lrow', { has: page.locator('input[value="Rahell"]') }).locator('input[type=checkbox]').first();
  await expect(cb).not.toBeChecked();
  await chip(page, 'Rahell').focus();
  await page.keyboard.press('ArrowUp');          // back to Not on the timer, joining again
  await expect(cb).toBeChecked();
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

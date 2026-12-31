// The mini view (a small window over the game), the home screen app and screenshots shared, pasted or dropped in.
const { test, expect } = require('@playwright/test');
const { open, guild, saved, rallyRows } = require('./helpers');
const path = require('path'), fs = require('fs');
const SMALL = { width: 320, height: 480 };
const fixture = (f) => fs.readFileSync(path.join(__dirname, 'fixtures', f)).toString('base64');

test('a small window opens the mini view: Troops, then Leaders, then Presets', async ({ page }) => {
  const errors = await open(page, guild(), { viewport: SMALL });
  await expect(page.locator('body')).toHaveClass(/mini/);
  await expect(page.locator('.minitabs [data-mtab=troops]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-ocr=troops]')).toBeVisible();
  await expect(page.locator('#troopGrid')).toBeVisible();
  await expect(page.locator('#rallies')).toBeHidden();
  await expect(page.locator('.tabs')).toBeHidden();
  await expect(page.locator('#planDock')).toBeHidden();
  await page.locator('#p-bear section[aria-labelledby=h-troops] .mininext').click();
  await expect(page.locator('.minitabs [data-mtab=leaders]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#rallies')).toBeVisible();
  await expect(page.locator('#troopGrid')).toBeHidden();
  await expect(page.locator('#h-buffs')).toBeHidden();
  // a new leader can be added here, opened with the name ready to type
  await page.click('#addLeader');
  expect((await rallyRows(page)).slice(-2)).toEqual(['24:45: Leader 9', '–: Rahell']);
  await expect(page.locator('#ln-8')).toBeFocused();
  await page.locator('#ralliesCard .mininext').click();
  await expect(page.locator('#marchCards')).toBeVisible();
  await expect(page.locator('#alts')).toBeHidden();
  await expect(page.locator('#tableView')).toBeHidden();
  expect(errors).toEqual([]);
});

test('in the mini view the formation cards fold open one at a time, and ticking one as saved opens the next', async ({ page }) => {
  await open(page, guild(), { viewport: SMALL });
  await page.click('.minitabs [data-mtab=presets]');
  const card = (n) => page.locator(`#marchCards .fcard[data-f="${n}"]`);
  await expect(card(1)).toHaveClass(/open/);
  await expect(card(1).locator('.cp').first()).toBeVisible();
  await expect(card(2).locator('.cp').first()).toBeHidden();
  await card(2).locator('.fhead').click();
  await expect(card(2)).toHaveClass(/open/);
  await expect(card(1)).not.toHaveClass(/open/);
  await expect(card(2).locator('.ftog')).toHaveAttribute('aria-expanded', 'true');
  await card(2).locator('[data-set]').check();
  await expect(card(2)).toHaveClass(/done/);
  await expect(card(3)).toHaveClass(/open/);
  await expect(page.locator('#setCount')).toHaveText('1 of 4 saved in the game');
  // a copy button inside an open card copies, and doesn't fold it
  await card(3).locator('.cp').first().click();
  await expect(card(3)).toHaveClass(/open/);
});

test('the mini view picks a plan from a list; new troop counts go back to the recommended plan', async ({ page }) => {
  await open(page, guild(), { viewport: SMALL });
  await page.click('.minitabs [data-mtab=presets]');
  const pick = page.locator('#planPick');
  await expect(pick).toBeVisible();
  await expect(page.locator('#backBest')).toBeHidden();
  const opts = await pick.locator('option').allTextContents();
  expect(opts.length).toBeGreaterThan(1);
  expect(opts.filter((o) => o.endsWith(' · recommended'))).toHaveLength(1);
  const other = await pick.locator('option:not([selected])').first().getAttribute('value');
  await pick.selectOption(other);
  await expect(page.locator('#h-plan')).toHaveText('Chosen plan');
  await expect(pick).toHaveValue(other);
  expect((await saved(page)).profiles.T.planChoice).toBe(other);
  // the warning about empty marches never argues against the recommended plan
  await expect(page.locator('#warnings')).not.toContainText('thinner');
  // a new troop count: back to the recommended plan
  await page.click('.minitabs [data-mtab=troops]');
  await page.locator('#troopGrid input:visible').first().fill('120000');
  await page.locator('#troopGrid input:visible').first().blur();
  await page.click('.minitabs [data-mtab=presets]');
  await expect(page.locator('#h-plan')).toHaveText('Recommended plan');
  expect((await saved(page)).profiles.T.planChoice).toBe('');
});

test('Full planner leaves the mini view for windows this size, and Mini view comes back', async ({ page }) => {
  await open(page, guild(), { viewport: SMALL });
  await page.click('#miniMenu summary'); await page.click('#miniOff');
  await expect(page.locator('body')).not.toHaveClass(/mini/);
  await expect(page.locator('.tabs')).toBeVisible();
  await expect(page.locator('#marchCards .fcard[data-f="2"] .cp').first()).toBeAttached();
  await page.reload();
  await expect(page.locator('body')).not.toHaveClass(/mini/);
  await page.click('#miniOn');
  await expect(page.locator('body')).toHaveClass(/mini/);
  // a full-size window never starts in the mini view
  const p = await page.context().newPage();
  await open(p, guild(), { viewport: { width: 1280, height: 900 } });
  await expect(p.locator('body')).not.toHaveClass(/mini/);
  await expect(p.locator('#miniOn')).toBeHidden();
});

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
async function androidPage(browser, viewport, screen) {
  const ctx = await browser.newContext({ userAgent: ANDROID, viewport, screen, isMobile: true, hasTouch: true, deviceScaleFactor: 2.625 });
  return ctx.newPage();
}

test('an Android pop-up window well short of the screen opens the mini view', async ({ browser }) => {
  const page = await androidPage(browser, { width: 384, height: 672 }, { width: 411, height: 914 });
  await open(page, guild());
  await expect(page.locator('body')).toHaveClass(/mini/);
});

test('a pop-up window that reports itself as the screen gets a Mini view button, and the choice stays', async ({ browser }) => {
  const page = await androidPage(browser, { width: 384, height: 672 }, { width: 384, height: 672 });
  const errors = await open(page, guild());
  await expect(page.locator('body')).not.toHaveClass(/mini/);
  await expect(page.locator('#miniOn')).toBeVisible();
  const [sel, guide, mini] = await Promise.all(['#profileSel', '#guideBtn', '#miniOn'].map((q) => page.locator(q).boundingBox()));
  expect(mini.y).toBeLessThan(sel.y + sel.height);            // it fits on the header row
  await page.click('#miniOn');
  await expect(page.locator('body')).toHaveClass(/mini/);
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/mini/);
  expect(errors).toEqual([]);
});

test('a phone browser tab at full height stays in the full planner, with a Mini view button', async ({ browser }) => {
  const page = await androidPage(browser, { width: 411, height: 780 }, { width: 411, height: 914 });
  await open(page, guild());
  await expect(page.locator('body')).not.toHaveClass(/mini/);
  await expect(page.locator('#miniOn')).toBeVisible();
});

test('the home screen app: a manifest with icons and a share target for screenshots', async ({ page, request }) => {
  await open(page, guild());
  const href = await page.locator('link[rel=manifest]').getAttribute('href');
  const m = await (await request.get('/bear-trap/' + href)).json();
  expect(m.share_target).toMatchObject({ action: 'share', method: 'POST', enctype: 'multipart/form-data' });
  expect(m.share_target.params.files[0].accept).toContain('image/*');
  for (const i of m.icons) expect((await request.get('/bear-trap/' + i.src)).status()).toBe(200);
  expect(m.start_url).toBe('./?app');
});

test('a screenshot shared to the planner opens it and reads the screen, through the service worker', async ({ page }) => {
  await open(page, guild());
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();                                       // now the service worker controls the page
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  // what Android's share menu does: a form POST of the image to the share target
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), dt = new DataTransfer();
    dt.items.add(new File([bytes], 'Screenshot.webp', { type: 'image/webp' }));
    const f = document.createElement('form'); f.method = 'POST'; f.action = 'share'; f.enctype = 'multipart/form-data';
    const input = document.createElement('input'); input.type = 'file'; input.name = 'shots'; input.files = dt.files;
    f.append(input); document.body.append(f); f.submit();
  }, fixture('troops-small.webp'));
  await page.waitForURL(/\/bear-trap\/(\?.*)?$/);
  await expect(page.locator('#ocrDlg')).toBeVisible({ timeout: 30000 });
  await page.waitForFunction(() => !document.querySelector('#ocrBody .ocrbar'), null, { timeout: 80000 });
  await expect(page.locator('#ocrTitle')).toContainText('Troops from a screenshot');
  await expect(page.locator('#ocrBody .ocrrow')).toHaveCount(5);
  expect(page.url()).not.toContain('shared=');                // a reload doesn't read it again
});

async function drop(page, files) {
  await page.evaluate(async (list) => {
    const dt = new DataTransfer();
    for (const [name, b64] of list) dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name, { type: 'image/webp' }));
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, files.map((f) => [f, fixture(f)]));
  await expect(page.locator('#ocrDlg')).toBeVisible();
  await page.waitForFunction(() => !document.querySelector('#ocrBody .ocrbar'), null, { timeout: 80000 });
}

test('dropped screenshots of different screens: the planner asks which to fill in, Rally Bonus as yours or typical', async ({ page }) => {
  test.setTimeout(120000);
  await open(page, guild());
  await drop(page, ['troops-small.webp', 'bonus.webp', 'wrong-screen.webp']);
  await expect(page.locator('#ocrBody [data-use]')).toHaveText([/^Troops/, /^Your Rally Bonus/, /^Typical leader stats/]);
  await expect(page.locator('#ocrBody')).toContainText('1 screenshot isn\'t a screen the planner reads.');
  await page.click('[data-use=bonus]');
  await expect(page.locator('#ocrTitle')).toContainText('Your Rally Bonus');
  await expect(page.locator('#ob-arc-l')).toHaveValue('305.46');
  await page.click('#ocrUse');
  expect((await saved(page)).profiles.T.stats.arc.l).toBe(305.46);
});

test('dropped screenshots of one screen go straight to its check', async ({ page }) => {
  test.setTimeout(120000);
  const g = guild(); g.leaders = g.leaders.map((l, i) => ({ ...l, name: ['Aldric', 'Brannoc', 'Corvina', 'Dagny', 'Eldric', 'Fenna', 'Gorm', 'Hilde'][i] })); g.meName = 'Nines';
  await open(page, g);
  await drop(page, ['history-top.webp', 'history-bottom.webp']);
  await expect(page.locator('#ocrTitle')).toContainText('Hits from My Damage History');
  await expect(page.locator('#ocrBody .ocrrow')).toHaveCount(7);
});

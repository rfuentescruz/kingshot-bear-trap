// The guided setup: its three paths, what Skip does on each step, and that answers land in the planner's settings.
const { test, expect } = require('@playwright/test');
const { open, guild, saved } = require('./helpers');

const label = page => page.locator('#gLabel');
const next = page => page.click('#gNext');
const skip = page => page.click('#gSkip');
const heading = page => page.locator('#gBody h2');
const profile = async page => { const s = await saved(page); return s.profiles[s.current]; };
const navSteps = page => page.$$eval('#gNav button', bs => bs.map(b => b.textContent.replace(/^[▸✓–]/, '').replace('Skipped', '').trim()));

test('Set up my planner from the example: a new account, troops required, everyone equal, then this bear', async ({ page }) => {
  const errors = await open(page, null);
  // nothing saved yet, so the guide opens by itself, straight into setting up
  await expect(page.locator('#guide')).toBeVisible();
  await expect(heading(page)).toHaveText("What's your in-game name?");
  await page.fill('#g-name', 'Nines');
  await next(page);

  // troops can't be skipped on a new account, and Next asks for at least one count
  await expect(heading(page)).toHaveText('How many troops do you have?');
  await expect(page.locator('#gSkip')).toBeHidden();
  await next(page);
  await expect(page.locator('.gerr')).toHaveText('Enter at least one troop count.');
  await page.fill('#g-t-inf-9', '116,000');
  await page.fill('#g-t-cav-9', '109211');
  await page.fill('#g-t-arc-9', '253k');
  await next(page);

  await page.click('[data-act="q:1"]');                     // 6 queues
  await next(page);
  await page.click('[data-act="lead:1"]');
  await next(page);
  await page.fill('#g-cap', '120,310');
  await next(page);
  await expect(heading(page)).toHaveText('Your Rally Bonus');
  await expect(page.locator('#gBody img')).toHaveCount(2);
  await skip(page);

  await page.fill('#g-l-0', 'Jorgen');
  await page.click('[data-act="add:1"]');
  await page.fill('#g-l-1', 'Winza');
  await page.click('[data-act="add:1"]');
  await page.fill('#g-l-2', 'Kitex');
  await next(page);
  await skip(page);                                           // fill up early
  await page.fill('#g-jcap', '45000');
  await next(page);
  await page.click('[data-act="str:equal"]');
  await next(page);
  await expect(heading(page)).toHaveText('How many presets will you set up?');
  await next(page);

  // this bear: Kitex sits out, so the order (you first) leaves Kitex off the timer
  await page.click('.gpill:has-text("Kitex")');
  await expect(page.locator('.gpill:has-text("Kitex")')).toHaveAttribute('aria-pressed', 'false');
  await next(page);
  await expect(heading(page)).toHaveText('What order do rallies open in?');
  const rows = await page.$$eval('#gOrderHost .oslot', rs => rs.filter(r => /^\d+$/.test(r.dataset.slot))
    .map(r => r.querySelector('.otime').textContent + ': ' + [...r.querySelectorAll('.ochip')].map(c => c.textContent).join(', ')));
  expect(rows).toEqual(['30:00: You', '29:15: Jorgen', '28:30: Winza']);
  await next(page);
  await page.fill('#g-c-' + (await profile(page)).leaders[0].id, '110,000');
  await next(page);
  await expect(page.locator('#gSkip')).toBeHidden();         // buffs are decided every run
  await page.click('[data-act="ba:10"]');
  await next(page);
  await expect(heading(page)).toHaveText("You're all set");
  await expect(page.locator('#gBody')).toContainText('Recommended plan');
  await next(page);
  await expect(page.locator('#guide')).toBeHidden();

  const s = await saved(page), p = s.profiles.Nines;
  expect(s.current).toBe('Nines');
  expect(s.profiles['Example account']).toBeTruthy();
  expect(p.troops.arc[8]).toBe(253000);
  expect(p.marches).toBe(6);
  expect(p.leadCap).toBe('120310');
  expect(p.leaders.map(l => [l.name, l.k, l.on, l.cap])).toEqual([['Jorgen', 1, true, '110000'], ['Winza', 1, true, ''], ['Kitex', 1, false, '']]);
  expect(p.joinCap).toBe('45000');
  expect(p.buffA).toBe(10);
  expect(s.advanced).toBe(true);
  expect(p.runPresets).toContain('Lead');
  expect(errors).toEqual([]);
});

test('step totals stay put, and skipping the leaders drops every step about them', async ({ page }) => {
  await open(page, null);
  await expect(label(page)).toHaveText('You · Step 1 of 20');
  await next(page);                                           // "My account"
  await page.fill('#g-t-arc-9', '100000');
  await next(page);
  await next(page);
  await page.click('[data-act="lead:1"]');
  await next(page);
  await skip(page);
  await skip(page);
  await expect(heading(page)).toHaveText('Who leads bear rallies in your guild?');
  await expect(label(page)).toHaveText('Leaders · Step 7 of 20');
  await skip(page);
  await expect(heading(page)).toHaveText('How many presets will you set up?');
  const steps = await navSteps(page);
  expect(steps).not.toContain('Fill up early');
  expect(steps).not.toContain("Who's joining");
  await next(page);
  await expect(heading(page)).toHaveText('Which buffs are you running?');
});

test('with damage but the presets skipped, everyone starts equal and the measuring steps drop out', async ({ page }) => {
  await open(page, guild({ leaders: guild().leaders.map(l => ({ ...l, k: 0.4 })) }));
  await page.click('#guideBtn');
  await page.click('[data-act="path:full"]');
  for (let k = 0; k < 8; k++) await next(page);              // troops … joiner size (none of it skipped)
  await expect(heading(page)).toHaveText('How strong is each rally?');
  await next(page);                                           // damage from a past bear
  await expect(heading(page)).toHaveText('Which presets did you use?');
  await expect(page.locator('#gNote')).toContainText('everyone starts equal (1.00)');
  await skip(page);
  await expect(heading(page)).toHaveText('How many presets will you set up?');
  expect((await profile(page)).leaders.every(l => l.k === 1)).toBe(true);
});

test('guessing without leading compares everyone with a baseline leader', async ({ page }) => {
  await open(page, guild({ leading: false }));
  await page.click('#guideBtn');
  await page.click('[data-act="path:full"]');
  for (let k = 0; k < 2; k++) await next(page);
  await page.click('[data-act="lead:0"]');
  await next(page);
  for (let k = 0; k < 3; k++) await next(page);              // leaders, fill up early, joiner size
  await page.click('[data-act="str:guess"]');
  await next(page);
  await expect(page.locator('#gBody')).toContainText('pick one leader as the baseline');
  await page.selectOption('#g-base', { label: 'Jorgen' });
  await expect(page.locator('#gBody label:has-text("Jorgen") select')).toHaveCount(1);   // only the baseline picker
  const id = n => page.evaluate(n => window.__plannerTest.S.leaders.find(l => l.name === n).id, n);
  await page.selectOption('#g-g-' + await id('Winza'), '0.6');
  await page.selectOption('#g-g-' + await id('Raistlin'), '1.2');
  await next(page);
  const ls = (await profile(page)).leaders;
  expect(ls.find(l => l.name === 'Jorgen').k).toBe(1);
  expect(ls.find(l => l.name === 'Winza').k).toBe(0.6);
  expect(ls.find(l => l.name === 'Raistlin').k).toBe(1.2);
});

test('After a bear: presets come from the plan, buffs then are kept apart, and Use these strengths updates leaders', async ({ page }) => {
  const errors = await open(page, guild({ buffA: 10, buffL: 10 }));
  const planPresets = await page.evaluate(() => window.__plannerTest.last.presets.length);
  await page.click('#mClear'); await page.click('#mClear');
  await page.click('[data-guide=measure]');
  await expect(heading(page)).toHaveText('Which presets did you use?');
  await expect(page.locator('#gBody')).toContainText('Filled in from the plan showing now');
  const n = await page.locator('.gpre').count();
  expect(n).toBeGreaterThan(1);
  expect(n).toBeLessThanOrEqual(planPresets);
  await next(page);
  await expect(heading(page)).toHaveText('Were buffs running then?');
  await expect(page.locator('[data-act="mba:10"]')).toHaveAttribute('aria-pressed', 'true');   // starts as planned
  await page.click('[data-act="mba:0"]');
  await page.click('[data-act="mbl:0"]');
  await next(page);
  await expect(page.locator('#gBody img')).toHaveCount(3);
  const ids = await page.evaluate(() => Object.fromEntries(window.__plannerTest.S.leaders.map(l => [l.name, l.id])));
  for (const [k, v] of ['10m', '10.4m', '9.8m'].entries()) await page.fill(`#g-h-me-${k}`, v);
  for (const [k, v] of ['3,000,000', '3.1m', '2.9m'].entries()) await page.fill(`#g-h-${ids.Winza}-${k}`, v);
  await next(page);
  await expect(heading(page)).toHaveText("Here's how strong each rally is");
  await expect(page.locator('.gres')).toContainText('Winza');
  await expect(page.locator('#gNext')).toHaveText('Use these strengths');
  await next(page);
  await expect(heading(page)).toHaveText('Strengths updated');
  await next(page);
  const p = await profile(page);
  expect(p.mBuffA).toBe(0);
  expect(p.buffA).toBe(10);                                   // planning buffs untouched
  expect(p.leaders.find(l => l.name === 'Winza').k).not.toBe(0.34);
  expect(p.calScale).toBeGreaterThan(0);
  // the same hits measured as if buffs had been running give a lower calibration
  const cal0 = p.calScale;
  await page.click('[data-guide=measure]');
  await next(page);
  await page.click('[data-act="mba:10"]');
  await page.click('[data-act="mbl:10"]');
  await next(page); await next(page); await next(page); await next(page);
  expect((await profile(page)).calScale).toBeLessThan(cal0);
  expect(errors).toEqual([]);
});

test('Before a bear: troops can be skipped, Joining and caps carry into the plan, then Enter damage', async ({ page }) => {
  await open(page, guild());
  await page.click('#guideBtn');
  await page.click('[data-act="path:before"]');
  await expect(page.locator('#gNote')).toHaveText('Skip keeps your current troop counts.');
  await skip(page);
  await page.click('.gpill:has-text("Winza")');
  await next(page);
  const timed = await page.$$eval('#gOrderHost .oslot', rs => rs.filter(r => /^\d+$/.test(r.dataset.slot)).flatMap(r => [...r.querySelectorAll('.ochip')].map(c => c.textContent)));
  expect(timed).not.toContain('Winza');
  expect(timed).toContain('You');
  await next(page);
  await expect(heading(page)).toHaveText('Any caps this run?');
  await next(page);
  await expect(page.locator('#gSkip')).toBeHidden();
  await next(page);
  await expect(heading(page)).toHaveText('Ready for this bear');
  const p = await profile(page);
  expect(p.leaders.find(l => l.name === 'Winza').on).toBe(false);
  expect(p.runPresets).toBeTruthy();
  await page.click('#gBody [data-act="path:measure"]');
  await expect(heading(page)).toHaveText('Which presets did you use?');
  await expect(page.locator('#gBody')).toContainText('Filled in from the plan saved before the bear');
  await expect(page.locator('#gBody .warnbox')).toHaveCount(0);
  await expect(page.locator('#gNav')).toContainText('After a bear');
});

test('Close keeps the steps already answered; Escape closes too', async ({ page }) => {
  await open(page, guild());
  await page.click('#guideBtn');
  await page.click('[data-act="path:full"]');
  await page.fill('#g-t-arc-9', '300,000');
  await next(page);
  await page.click('[data-act="q:-1"]');                    // not confirmed with Next
  await page.click('#guide [data-g=close]');
  await expect(page.locator('#guide')).toBeHidden();
  const p = await profile(page);
  expect(p.troops.arc[8]).toBe(300000);
  expect(p.marches).toBe(5);
  await expect(page.locator('#tr-arc-9')).toHaveValue('300000');
  await page.click('#guideBtn');
  await page.keyboard.press('Escape');
  await expect(page.locator('#guide')).toBeHidden();
});

test('on a phone the guide fills the screen and its step list is hidden', async ({ page }) => {
  await open(page, guild(), { viewport: { width: 390, height: 844 } });
  await page.click('#guideBtn');
  await page.click('[data-act="path:measure"]');
  await expect(page.locator('#gNav')).toBeHidden();
  const b = await page.locator('.gbox').boundingBox();
  expect(Math.round(b.width)).toBe(390);
  const sideways = await page.evaluate(() => document.querySelector('.gbody').scrollWidth > document.querySelector('.gbody').clientWidth);
  expect(sideways).toBe(false);
});

test('tapping Joining in a leader row switches them off and takes them off the timer', async ({ page }) => {
  await open(page, guild());
  const t = page.locator('#leaders .lrow', { has: page.locator('input[value="Winza"]') }).locator('.jtog');
  await expect(t).toHaveAttribute('aria-pressed', 'true');
  await t.click();
  await expect(t).toHaveAttribute('aria-pressed', 'false');
  await expect(t).toHaveText('No');
  await expect(page.locator('#orderList .oout .ochip')).toHaveText(['Winza']);
  expect((await profile(page)).leaders.find(l => l.name === 'Winza').on).toBe(false);
});

test('After a bear warns when the presets are likely stale', async ({ page }) => {
  const text = 'Lead (100,000)\n  T9 Archers: 100,000\nJoiner ×4 (45,000)\n  T9 Archers: 45,000';
  const warn = () => page.locator('#gBody .warnbox');
  // nothing saved before the bear: the plan showing now
  await open(page, guild());
  await page.click('[data-guide=measure]');
  await expect(warn()).toContainText('No plan was saved before this bear');
  // saved three days ago: probably an earlier bear
  await page.evaluate(t => { const S = window.__plannerTest.S; S.runPresets = t; S.runAt = Date.now() - 3 * 864e5; }, text);
  await page.click('#guide [data-g=close]');
  await page.click('[data-guide=measure]');
  await expect(warn()).toContainText('saved 3 days ago, probably for an earlier bear');
  await expect(page.locator('.gpre')).toHaveCount(2);         // still filled in from that saved plan
  // saved an hour ago: no warning
  await page.evaluate(() => { window.__plannerTest.S.runAt = Date.now() - 3600e3; });
  await page.click('#guide [data-g=close]');
  await page.click('[data-guide=measure]');
  await expect(warn()).toHaveCount(0);
  await expect(page.locator('#gBody')).toContainText('Filled in from the plan saved before the bear');
});

test('the Guide button sits next to the View switch', async ({ page }) => {
  await open(page, guild());
  const v = await page.locator('#viewAdv').boundingBox(), g = await page.locator('#guideBtn').boundingBox();
  expect(g.x).toBeGreaterThan(v.x + v.width - 1);
  expect(g.x - (v.x + v.width)).toBeLessThan(24);
  expect(Math.abs((g.y + g.height) - (v.y + v.height))).toBeLessThan(4);
});

test('the guide opens by itself only when nothing is saved yet', async ({ page }) => {
  await open(page, null);
  await expect(page.locator('#guide')).toBeVisible();
  await page.click('#guide [data-g=close]');
  await expect(page.locator('#newbie')).toBeHidden();
  await page.reload();
  await expect(page.locator('#gain')).not.toHaveText('–');
  await expect(page.locator('#guide')).toBeHidden();
  // someone with saved settings never gets it unasked
  const p2 = await page.context().newPage();
  await open(p2, guild());
  await expect(p2.locator('#guide')).toBeHidden();
});

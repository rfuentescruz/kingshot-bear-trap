// KvK Buffs Planner in the browser, against the real server code on port 4174. Each test uses a kingdom of its own.
const { test, expect } = require('@playwright/test');
const { KEY, guild } = require('./helpers');
test.use({ baseURL: 'http://127.0.0.1:4174/' });

let next = 0;
const phone = { width: 390, height: 844 };
const visitor = async (browser, opts = {}) => {
  const n = test.info().workerIndex * 1000 + ++next;
  const c = await browser.newContext({ viewport: { width: 1200, height: 900 }, baseURL: 'http://127.0.0.1:4174/', extraHTTPHeaders: { 'cf-connecting-ip': `10.0.${n >> 8}.${n & 255}` }, ...opts });
  const p = await c.newPage();
  p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
  return p;
};
const signIn = (p, id, name, to) => p.goto(`/test/login?id=${id}&name=${name}&next=${encodeURIComponent(to)}`);
const pathOf = async (loc) => (await loc.textContent()).replace(/^[^/]+/, '');

// The admin seeds a King, who starts a KvK far enough ahead that every slot is open, and adds three players
async function kingdom(browser) {
  const k = 10000 + test.info().workerIndex * 100 + ++next, uid = `u${k}`;
  const admin = await visitor(browser);
  await signIn(admin, '1', 'Lando', '/buffs/');
  await admin.fill('[name=id]', String(k));
  await admin.click('[data-act=add] button');
  await admin.click(`[data-act=kingLink][data-k="${k}"]`);
  const link = await pathOf(admin.locator('.linkbox code'));
  const king = await visitor(browser);
  await king.goto(link);
  await expect(king.locator('h1')).toHaveText(`Take the crown of Kingdom ${k}`);
  await signIn(king, uid, 'Pat', link);
  await king.click('[data-act=accept]');
  const start = new Date(Date.now() + 7 * 864e5); start.setUTCDate(start.getUTCDate() + ((8 - start.getUTCDay()) % 7));
  await king.fill('[name=start]', start.toISOString().slice(0, 10));
  await king.click('[data-act=start] button');
  await king.fill('[name=text]', 'ABC, Nines\nABC, Raistlin\nXYZ, <b>Jorgen</b>');
  await king.click('[data-act=addPlayers] button.primary');
  await king.click('[data-act=links] button');
  await expect(king.locator('text=Copy link')).toHaveCount(3);
  const links = Object.fromEntries((await king.locator('[data-act=copy]').evaluateAll((els) => els.map((e) => [e.getAttribute('aria-label').replace(/^Copy |.s link$/g, ''), e.dataset.text.replace(/^[^/]+/, '')]))));
  const player = async (name, alliance, opts) => {
    const p = await visitor(browser, opts);
    await p.goto(links[name]);
    await p.fill('[name=alliance]', alliance); await p.fill('[name=name]', name); await p.fill('[name=pin]', '2580');
    await p.click('button.primary');
    await expect(p.locator('.grid48')).toBeVisible();
    return p;
  };
  return { k, king, admin, links, player, uid };
}

test('from the King link to a published slot, with a conflict the King settles', async ({ browser }) => {
  const { king, player } = await kingdom(browser);
  await expect(king.locator('#roster')).toContainText('<b>Jorgen</b>');          // names are text, never markup
  const a = await player('Nines', 'abc', { viewport: phone, hasTouch: true, isMobile: true, timezoneId: 'Asia/Manila' });
  await expect(a.locator('[data-slot="32"]')).toContainText('Tue 00:00');        // 16:00 UTC Monday is Tuesday in Manila
  await a.tap('[data-slot="20"]');
  await expect(a.locator('[data-slot="20"]')).toHaveAttribute('aria-pressed', 'true');
  await a.click('[data-act=save]');
  await expect(a.locator('[data-day="1"]')).toContainText('1 time');
  const b = await player('Raistlin', 'ABC');
  await b.selectOption('[name=from]', '20'); await b.selectOption('[name=to]', '21');
  await b.click('text=Add these times'); await b.click('[data-act=save]');
  await expect(b.locator('#toast')).toHaveText('Saved Monday');

  await king.fill('[aria-label="Private note about Raistlin"]', 'Saving 200 days');
  await king.click('[data-tab=schedule]');                                       // leaving the note and tapping a tab does both
  await king.click('[data-act=generate]');
  await expect(king.locator('.alert h2')).toHaveText('2 players, 1 slot: Chief Minister');
  await expect(king.locator('.alert')).toContainText('Note: Saving 200 days');
  await king.locator('.alert li', { hasText: 'Raistlin' }).getByText('Give a slot').click();
  await expect(king.locator('.panel h2', { hasText: 'Settled' })).toBeVisible();
  await expect(king.locator('.lane li', { hasText: '10:00' })).toContainText('Raistlin');
  await king.click('[data-act=publish]');
  await b.reload(); await expect(b.locator('.slot-mine')).toContainText('10:00 UTC');
  await a.reload(); await expect(a.locator('body')).toContainText('You don\u2019t have a slot on Monday');
  for (const p of [king, a, b]) expect(p.errors).toEqual([]);
});

test('the King moves, pins, clears and marks slots appointed', async ({ browser }) => {
  const { king } = await kingdom(browser);
  await king.click('[data-tab=schedule]'); await king.click('[data-act=generate]');
  const row = (t) => king.locator('.lane li').filter({ has: king.locator('.t', { hasText: t }) });
  await expect(row('00:00')).toContainText('Never answered');
  await row('12:30').getByText('Fill').click();
  await king.selectOption('.edit [data-act=assign]', { label: '[ABC] Nines (moves from 00:00)' });
  await expect(row('12:30')).toContainText('Nines');
  await expect(row('12:30')).toContainText('Pinned');
  await expect(row('00:00')).toContainText('Free');
  await row('12:30').locator('input[type=checkbox]').check();
  await expect(king.locator('text=1 of 3 appointed in the game')).toBeVisible();
  await king.click('[data-act=generate]');
  await expect(row('12:30')).toContainText('Nines');
  await row('12:30').getByText('Change').click(); await king.click('[data-act=cancelSlot]'); await king.click('[data-act=cancelSlot]');
  await expect(row('12:30')).toContainText('Free');
  await expect(king.locator('#toast')).toHaveText('Cancelled. Change it in the game too.');
  await king.click('[data-act=restore]'); await expect(row('12:30')).toContainText('Nines');
});

test('preview, publish, then reorder, cancel and type someone in on a phone', async ({ browser }) => {
  const { king, player } = await kingdom(browser);
  const a = await player('Nines', 'ABC', { viewport: phone });
  await a.click('[data-slot="20"]'); await a.click('[data-act=save]');
  await king.setViewportSize(phone);
  await king.click('[data-tab=schedule]'); await king.reload(); await king.click('[data-act=generate]');
  const row = (t) => king.locator('.lane li').filter({ has: king.locator('.t', { hasText: t }) });
  const flat = async (p) => expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  await king.click('[data-act=preview]');
  await expect(king.locator('h2').first()).toHaveText('Preview: Monday');
  await expect(king.locator('.lane li')).toHaveCount(3);
  await expect(king.locator('main')).not.toContainText('Never answered');
  await a.reload(); await expect(a.locator('body')).toContainText('closed while your King makes the schedule');      // a preview publishes nothing
  await king.click('[data-act=publish]');
  await expect(king.locator('h2').first()).toHaveText('Monday: published');
  await a.reload(); await expect(a.locator('.slot-mine')).toContainText('10:00 UTC');

  await row('10:00').getByText('Change').click(); await flat(king);
  await king.click('[data-act=nudge][data-by="1"]');
  await expect(row('10:30')).toContainText('Nines');
  await king.click('[data-act=nudge][data-by="1"]');                              // the open row follows the player
  await expect(row('11:00')).toContainText('Nines');
  await king.selectOption('[data-act=moveTo]', '0');
  await expect(king.locator('#toast')).toContainText('Nines is now at 00:00, ');
  await a.reload(); await expect(a.locator('.slot-mine')).toContainText('00:00 UTC');
  await expect(a.locator('.slot-mine')).toContainText('Your King changed this. It was 10:00 UTC');

  await king.click('[data-act=cancelSlot]'); await king.click('[data-act=cancelSlot]');
  await expect(row('00:00')).toContainText('Free');
  await a.reload(); await expect(a.locator('body')).toContainText('Your King cancelled your 00:00 UTC slot on Monday.');

  await row('06:00').getByText('Fill').click();
  await king.selectOption('[data-act=assign]', 'new');
  await king.fill('[data-act=addNew] [name=alliance]', 'NEW'); await king.fill('[data-act=addNew] [name=name]', 'Zed'); await king.click('[data-act=addNew] button');
  await expect(row('06:00')).toContainText('Zed');
  await king.click('text=Make a link for Zed');
  await expect(king.locator('.edit .linkbox code')).toContainText('/b/'); await flat(king);

  await king.click('text=Change Monday\u2019s buff'); await king.selectOption('[data-act=changeBuff] select', 'noble'); await king.click('[data-act=changeBuff] button');
  await expect(king.locator('.lane').first().locator('..').locator('h3')).toHaveText('Noble Advisor');
  await expect(row('06:00')).toContainText('Zed');
  for (const p of [king, a]) expect(p.errors).toEqual([]);
});

test('building a day by hand before anyone answers', async ({ browser }) => {
  const { king } = await kingdom(browser);
  await king.click('[data-tab=schedule]'); await king.click('[data-day="3"]');
  await king.click('text=Put someone in a slot yourself');
  await king.selectOption('[data-act=addSlot] [name=slot]', '8'); await king.selectOption('[data-act=addSlot] [name=player]', 'new');
  await king.fill('[data-act=addSlot] [name=alliance]', 'NEW'); await king.fill('[data-act=addSlot] [name=name]', 'Zed'); await king.click('[data-act=addSlot] button');
  await expect(king.locator('.lane li')).toHaveText(/04:00.*\[NEW\] Zed/s);
  await king.click('[data-act=generate]'); await king.click('[data-act=preview]'); await king.click('[data-act=publish]');
  await expect(king.locator('h2').first()).toHaveText('Wednesday: published');
});

test('a second phone needs the PIN, and the King can reset it', async ({ browser }) => {
  const { king, links, player } = await kingdom(browser);
  await player('Nines', 'ABC');
  const other = await visitor(browser);
  await other.goto(links.Nines.toLowerCase());
  await expect(other.locator('h1')).toHaveText('Enter your PIN');
  await expect(other.locator('body')).not.toContainText('Nines');
  await other.fill('[name=pin]', '0000'); await other.click('button.primary');
  await expect(other.locator('#toast')).toHaveText('Wrong PIN. 4 tries left.');
  await other.fill('[name=pin]', '2580'); await other.click('button.primary');
  await expect(other.locator('h1')).toContainText('Nines');
  await king.reload(); await king.click('[data-tab=players]');
  await king.click('[aria-label="More for Nines"]'); await king.click('[data-act=resetPin]');
  await expect(king.locator('#toast')).toContainText('PIN reset');
  await other.reload(); await expect(other.locator('h1')).toHaveText('Pick your KvK buff times');
});

test('the crown passes to the next King, and the old one is out', async ({ browser }) => {
  const { king, k } = await kingdom(browser);
  await king.click('[data-tab=people]'); await king.click('[data-act=roleLink][data-role=king]');
  const link = await pathOf(king.locator('.linkbox code'));
  const heir = await visitor(browser);
  await signIn(heir, `heir${k}`, 'Sam', link);
  await expect(heir.locator('body')).toContainText('Pat is King now and loses access when you accept.');
  await heir.click('[data-act=accept]');
  await expect(heir.locator('[data-tab=schedule]')).toBeVisible();
  await king.reload(); await expect(king.locator('h1')).toHaveText('You can\u2019t open this');
});

test('a King without Discord sets a password, signs in on a phone and changes it', async ({ browser }) => {
  const { king, k } = await kingdom(browser);
  await king.click('[data-tab=people]'); await king.click('[data-act=roleLink][data-role=king]');
  const link = await pathOf(king.locator('.linkbox code'));
  const heir = await visitor(browser);
  await heir.goto(link);
  await heir.fill('[name=name]', 'Sam'); await heir.fill('[name=password]', 'correct horse 42'); await heir.fill('[name=again]', 'correct horse 43');
  await heir.click('[data-act=acceptWithPassword] button');
  await expect(heir.locator('#toast')).toHaveText('The two passwords aren\u2019t the same.');
  await heir.fill('[name=again]', 'correct horse 42');
  await heir.click('[data-act=acceptWithPassword] button');
  await expect(heir.locator('[data-tab=schedule]')).toBeVisible();

  const mobile = await visitor(browser, { viewport: phone });
  await mobile.goto(`/buffs/king?k=${k}`);                                        // signed out, so it asks, with the kingdom filled in
  await expect(mobile.locator('[name=kingdom]')).toHaveValue(String(k));
  expect(await mobile.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await mobile.fill('[name=name]', 'Sam'); await mobile.fill('[name=password]', 'wrong horse 42'); await mobile.click('[data-act=login] button');
  await expect(mobile.locator('#toast')).toContainText('don\'t match');
  await mobile.fill('[name=password]', 'correct horse 42'); await mobile.click('[data-act=login] button');
  await expect(mobile.locator('[data-tab=schedule]')).toBeVisible();

  await heir.click('[data-tab=people]');
  await heir.fill('[name=current]', 'correct horse 42'); await heir.fill('[name=next]', 'another horse 77'); await heir.fill('[name=again]', 'another horse 77');
  await heir.click('[data-act=changePassword] button');
  await expect(heir.locator('#toast')).toHaveText('Password changed');
  await mobile.reload(); await expect(mobile.locator('[data-act=login]')).toBeVisible();
  await heir.click('#signout'); await expect(heir.locator('[data-act=login]')).toBeVisible();
  for (const p of [heir, mobile]) expect(p.errors).toEqual([]);
});

test('public and shared schedules, and dead links', async ({ browser }) => {
  const { king, k } = await kingdom(browser);
  await king.click('[data-act=generate], [data-tab=schedule]'); await king.click('[data-act=generate]'); await king.click('[data-act=publish]');
  await king.click('[data-tab=sharing]'); await king.click('[data-act=share] button');
  const link = await pathOf(king.locator('.linkbox code'));
  const v = await visitor(browser, { viewport: phone });
  await v.goto(link); await expect(v.locator('.lane li')).toHaveCount(3);
  await v.goto(`/buffs/k/${k}`); await expect(v.locator('h1')).toHaveText('This link doesn\u2019t work');
  await king.click('[data-act=public]'); await expect(king.locator('#toast')).toHaveText('Published days are public');
  await v.reload(); await expect(v.locator('.lane li')).toHaveCount(3);
});

test('no sideways scrolling on a phone, on any page', async ({ browser }) => {
  const { king, player } = await kingdom(browser);
  const a = await player('Nines', 'ABC', { viewport: phone });
  await king.setViewportSize(phone);
  const flat = async (p) => expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await flat(a);
  for (const t of ['players', 'sharing', 'people', 'schedule']) { await king.click(`[data-tab=${t}]`); await flat(king); }
  await king.click('[data-act=generate]'); await expect(king.locator('.lane').first()).toBeVisible(); await flat(king);
  const name = king.locator('.lane li', { hasText: 'Raistlin' }).locator('.who');
  expect((await name.boundingBox()).width).toBeGreaterThan(150);                 // names aren't squeezed by the buttons
  await a.goto('/'); await flat(a);
});

test('the home page leads to both tools', async ({ page }) => {
  await page.goto('/');
  await page.click('text=Bear Trap March Planner'); await expect(page).toHaveURL(/\/bear-trap\/$/);
  await expect(page.locator('h1')).toHaveText('Bear Trap March Planner');
  await page.goto('/'); await page.click('text=KvK Buffs Planner'); await expect(page.locator('h1')).toHaveText('KvK Buffs Planner');
});

test('planner settings saved at the old address are still there after the move', async ({ page }) => {
  await page.goto('/');                                                          // same site, so same browser storage as the old home page
  await page.evaluate(([key, state]) => localStorage.setItem(key, JSON.stringify({ current: 'Main', profiles: { Main: state } })), [KEY, guild({ marches: 6 })]);
  await page.goto('/bear-trap/');
  await expect(page.locator('#marches')).toHaveValue('6');
  await expect(page.locator('#profileSel')).toHaveValue('Main');
});

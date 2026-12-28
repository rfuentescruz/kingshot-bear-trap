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
  await king.click('[data-act=asList]');
  await king.fill('[name=text]', 'ABC, Nines\nABC, Raistlin\nXYZ, <b>Jorgen</b>');
  await king.click('[data-act=addPlayers] button.primary');
  await king.click('[data-act=links] button');
  await expect(king.locator('#roster [data-act=copy]')).toHaveCount(3);
  const links = Object.fromEntries((await king.locator('#roster [data-act=copy]').evaluateAll((els) => els.map((e) => [e.getAttribute('aria-label').replace(/^Copy |.s link$/g, ''), e.dataset.text.replace(/^[^/]+/, '')]))));
  const player = async (name, alliance, opts) => {
    const p = await visitor(browser, opts);
    await p.goto(links[name]);
    await p.fill('[name=alliance]', alliance); await p.fill('[name=name]', name); await p.fill('[name=pin]', '2580');
    await p.click('button.primary');
    await expect(p.locator('.cells').first()).toBeVisible();
    return p;
  };
  return { k, king, admin, links, player, uid };
}

// A slot's row starts with its time; free half hours in a row share one line, like "01:30 to 24:00"
const rowOf = (p) => (t) => p.locator('ol.slots li').filter({ has: p.locator('.t', { hasText: new RegExp(`^${t}`) }) });
const openSlot = (p, t) => rowOf(p)(t).locator('[data-act=slot]').click();
const publish = async (p) => { await p.click('[data-act=preview]'); await p.click('[data-act=publish]'); };
const more = async (p, act) => { await p.click('[data-act=options]'); await p.click(`#sheet [data-act=${act}]`); };
const flat = async (p) => expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
// Pretend it's a given time on the first prep day. The page takes the time from the server's answers, so change it there.
const itIs = (p, hhmm) => p.route('**/api/buffs/**', async (route) => {
  const res = await route.fetch(), body = await res.json().catch(() => null);
  if (body && body.cycle) body.now = Date.parse(`${body.cycle.start}T${hhmm}:00Z`);
  await route.fulfill({ response: res, json: body });
});

test('from the King link to a published slot, with a conflict the King settles', async ({ browser }) => {
  const { king, player } = await kingdom(browser);
  await expect(king.locator('#roster')).toContainText('<b>Jorgen</b>');          // names are text, never markup
  const a = await player('Nines', 'abc', { viewport: phone, hasTouch: true, isMobile: true, timezoneId: 'Asia/Manila' });
  await expect(a.locator('[data-slot="32"]')).toContainText('00:00');            // 16:00 UTC Monday is Tuesday in Manila
  await expect(a.locator('.block', { has: a.locator('[data-slot="32"]') }).locator('header')).toContainText('20:00 to Tue 02:00 your time');
  await a.tap('[data-slot="20"]');
  await expect(a.locator('[data-slot="20"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(a.locator('.dock')).toContainText('1 time, not saved');
  await a.click('[data-act=save]');
  await expect(a.locator('[data-day="1"]').first()).toContainText('1 time');
  await expect(a.locator('.dock')).toContainText('Saved');
  const b = await player('Raistlin', 'ABC');
  await b.click('text=Add a range');
  await b.selectOption('[name=from]', '20'); await b.selectOption('[name=to]', '21');
  await b.click('[data-act=range] button:has-text("Add")'); await b.click('[data-act=save]');
  await expect(b.locator('#toast')).toHaveText('Saved Monday');

  await king.click('[data-act=player]:has-text("Raistlin")');
  await king.fill('[aria-label="Private note about Raistlin"]', 'Saving 200 days');
  await king.click('#sheet [data-act=close]');                                   // leaving the note and tapping something does both
  await king.click('[data-tab=schedule]');
  await king.click('[data-act=generate]');
  await expect(king.locator('.clash h3')).toHaveText('2 players want 10:00');
  await expect(king.locator('.clash')).toContainText('Saving 200 days');
  await king.locator('.clash li', { hasText: 'Raistlin' }).getByText('Choose').click();
  await expect(king.locator('.clash h3')).toHaveText('Settled: Chief Minister');
  await expect(rowOf(king)('10:00')).toContainText('Raistlin');
  await publish(king);
  await b.reload(); await expect(b.locator('.slot-mine')).toContainText('10:00 UTC');
  await a.reload(); await a.click('[data-day="1"]'); await expect(a.locator('body')).toContainText('You don\u2019t have a slot on Monday');
  for (const p of [king, a, b]) expect(p.errors).toEqual([]);
});

test('the King moves, pins, clears and marks slots appointed', async ({ browser }) => {
  const { king } = await kingdom(browser);
  await king.click('[data-tab=schedule]'); await king.click('[data-act=generate]');
  const row = rowOf(king);
  await expect(row('00:00')).toContainText('Never answered');
  await openSlot(king, '01:30');
  await king.click('.times [data-slot="25"]');                                   // any time in a run of free ones
  await king.fill('#pick', 'nin');
  await expect(king.locator('.pick li')).toHaveText([/Nines ABC\s*moves from 00:00/]);
  await king.click('.pick li button');
  await expect(row('12:30')).toContainText('Nines');
  await expect(row('12:30')).toContainText('Pinned');
  await expect(row('00:00')).toContainText('Free');
  await openSlot(king, '12:30'); await king.click('#sheet [data-act=appointed]');
  await expect(king.locator('#sheet [data-act=appointed]')).toHaveAttribute('aria-pressed', 'true');
  await king.keyboard.press('Escape');
  await expect(king.locator('.lanehead').first()).toHaveText(/3 players, 1 appointed/);
  await more(king, 'generate');
  await expect(king.locator('#toast')).toHaveText('Draft made');
  await expect(row('12:30')).toContainText('Nines');
  await openSlot(king, '12:30'); await king.click('[data-act=cancelSlot]');
  await expect(king.locator('[data-act=cancelSlot]')).toContainText('Tap again to cancel it');
  await king.click('[data-act=cancelSlot]');
  await expect(king.locator('.slots').first()).not.toContainText('Nines');
  await expect(king.locator('#toast')).toHaveText('Cancelled Nines\u2019s slot. Change it in the game too.');
  await king.click('[data-act=restore]'); await expect(row('12:30')).toContainText('Nines');
  await openSlot(king, '12:30'); await king.click('[data-act=pin]'); await expect(king.locator('#toast')).toHaveText('Unpinned');
  await king.keyboard.press('Escape'); await expect(row('12:30')).not.toContainText('Pinned');
});

test('preview, publish, then reorder, cancel and type someone in on a phone', async ({ browser }) => {
  const { king, player } = await kingdom(browser);
  const a = await player('Nines', 'ABC', { viewport: phone });
  await a.click('[data-slot="20"]'); await a.click('[data-act=save]');
  await king.setViewportSize(phone);
  await king.click('[data-tab=schedule]'); await king.reload(); await king.click('[data-act=generate]');
  const row = rowOf(king);

  await king.click('[data-act=preview]');
  await expect(king.locator('h2').first()).toHaveText('Preview: Monday');
  await expect(king.locator('.slots li')).toHaveCount(3);
  await expect(king.locator('main')).not.toContainText('Never answered');
  await a.reload(); await a.click('[data-day="1"]'); await expect(a.locator('body')).toContainText('closed while your King makes the schedule');      // a preview publishes nothing
  await king.click('[data-act=publish]');
  await expect(king.locator('h2').first()).toHaveText('Monday is published');
  await a.reload(); await expect(a.locator('.slot-mine')).toContainText('10:00 UTC');

  await openSlot(king, '10:00'); await flat(king);
  await king.click('[data-act=nudge][data-by="1"]');
  await expect(king.locator('#sheet .sheethead')).toContainText('Monday 10:30 UTC');
  await king.click('[data-act=nudge][data-by="1"]');                              // the sheet follows the player
  await expect(king.locator('#sheet .sheethead')).toContainText('Monday 11:00 UTC');
  await expect(row('11:00')).toContainText('Nines');
  await king.selectOption('[data-act=moveTo]', '0');
  await expect(king.locator('#toast')).toContainText('Nines is now at 00:00, ');
  await a.reload(); await expect(a.locator('.slot-mine')).toContainText('00:00 UTC');
  await expect(a.locator('.slot-mine')).toContainText('Your King changed this. It was 10:00 UTC');

  await king.click('[data-act=cancelSlot]'); await king.click('[data-act=cancelSlot]');
  await expect(row('00:00')).toContainText('Free');
  await a.reload(); await expect(a.locator('body')).toContainText('Your King cancelled your 00:00 UTC slot on Monday.');

  await king.locator('.gap [data-act=slot]', { hasText: 'to 11:00' }).click();
  await king.click('.times [data-slot="12"]');
  await king.click('[data-act=typeNew]');
  await king.fill('[data-act=addNew] [name=alliance]', 'NEW'); await king.fill('[data-act=addNew] [name=name]', 'Zed'); await king.click('[data-act=addNew] button');
  await expect(row('06:00')).toContainText('Zed');
  await king.click('text=Make a link for Zed');
  await expect(king.locator('#sheet .linkbox code')).toContainText('/b/'); await flat(king);
  await king.keyboard.press('Escape');

  await more(king, 'changing'); await king.selectOption('[data-act=changeBuff] select', 'noble'); await king.click('[data-act=changeBuff] button');
  await expect(king.locator('.lanehead h3').first()).toHaveText('Noble Advisor');
  await expect(row('06:00')).toContainText('Zed');
  for (const p of [king, a]) expect(p.errors).toEqual([]);
});

test('building a day by hand before anyone answers', async ({ browser }) => {
  const { king } = await kingdom(browser);
  await king.click('[data-tab=schedule]'); await king.click('[data-day="3"]');
  await king.click('text=Put someone in a slot yourself');
  await king.selectOption('#sheet [name=buff]', 'noble'); await king.selectOption('#sheet [name=slot]', '8');
  await king.fill('#pick', 'Zed'); await expect(king.locator('.pick')).toContainText('Nobody on your roster matches');
  await king.click('[data-act=typeNew]');
  await expect(king.locator('[data-act=addNew] [name=name]')).toHaveValue('Zed');                                  // what was searched for is the name
  await king.fill('[data-act=addNew] [name=alliance]', 'NEW'); await king.click('[data-act=addNew] button');
  await king.keyboard.press('Escape');
  await expect(king.locator('.slots li')).toHaveText(/04:00.*Zed NEW/s);
  await expect(king.locator('.lanehead h3')).toHaveText('Noble Advisor');
  await king.click('[data-act=generate]'); await publish(king);
  await expect(king.locator('h2').first()).toHaveText('Wednesday is published');
});

test('on the day: now and next, earlier slots folded away, and one tap to tick someone off', async ({ browser }) => {
  const { king, k } = await kingdom(browser);
  await king.click('[data-tab=schedule]'); await king.click('[data-act=generate]'); await publish(king);           // 00:00, 00:30 and 01:00
  await king.click('[data-tab=sharing]'); await king.click('[data-act=public]');
  await itIs(king, '00:48'); await king.setViewportSize(phone); await king.goto(`/buffs/king?k=${k}`); await king.reload();
  const ticket = king.locator('.ticket');
  await expect(ticket).toContainText('00:30 Now, 12 minutes left');
  await expect(ticket.locator('.name')).toHaveText('Raistlin ABC');
  await expect(ticket.locator('.next').first()).toContainText('Next01:00<b>Jorgen</b>');
  let sent = 0; king.on('request', (r) => { if (r.url().endsWith('/appointed')) sent++; });
  await ticket.getByText('Mark as appointed').dblclick();                                                            // a double tap counts once
  await expect(ticket.locator('[data-act=appointed]')).toHaveAttribute('aria-pressed', 'true');
  expect(sent).toBe(1);
  await expect(rowOf(king)('00:30').locator('.tick')).toHaveAttribute('aria-pressed', 'true');
  await expect(rowOf(king)('01:30')).toContainText('01:30 to 24:00');                                               // 45 free half hours, one line
  await expect(king.locator('.slots li')).toHaveCount(4);

  await itIs(king, '14:12'); await king.reload();
  await expect(ticket).toContainText('Nobody has this slot');
  await expect(king.locator('.fold')).toContainText('3 earlier slots, 2 not ticked');
  await expect(king.locator('.slots li')).toHaveCount(2);                                                            // the fold, and what's left of today
  await king.click('.fold'); await expect(rowOf(king)('00:00')).toContainText('Nines');
  await expect(rowOf(king)('01:30')).toContainText('Nobody');                                                        // gone by, so there's nothing to fill
  await expect(rowOf(king)('01:30').locator('button')).toHaveCount(0);
  await ticket.getByText('Give it to someone').click();
  await expect(king.locator('#sheet-title')).toHaveText('Give 14:00 to');

  const v = await visitor(browser, { viewport: phone });
  await itIs(v, '00:10'); await v.goto(`/buffs/k/${k}`);
  await expect(v.locator('.ticket')).toContainText('Now, 20 minutes left'); await expect(v.locator('.ticket')).toContainText('Nines');
  for (const p of [king, v]) expect(p.errors).toEqual([]);
});

test('what takes a published day back to a draft asks first', async ({ browser }) => {
  const { king, player } = await kingdom(browser);
  for (const n of ['Nines', 'Raistlin']) { const p = await player(n, 'ABC'); await p.click('[data-slot="20"]'); await p.click('[data-act=save]'); await expect(p.locator('#toast')).toHaveText('Saved Monday'); }
  await king.click('[data-tab=schedule]'); await king.reload(); await king.click('[data-act=generate]');
  await king.click('[data-act=preview]'); await expect(king.locator('.callout')).toContainText('whoever answered first keeps the slot');
  await king.click('[data-act=publish]'); const title = king.locator('h2').first();
  const second = king.locator('.clash li', { hasText: 'Raistlin' }).locator('button');
  await second.click(); await expect(second).toContainText('Tap again: back to a draft'); await expect(title).toHaveText('Monday is published');
  await more(king, 'generate'); await expect(king.locator('#sheet [data-act=generate]')).toContainText('Tap again: Monday becomes a draft');
  await expect(title).toHaveText('Monday is published');
  await king.click('#sheet [data-act=generate]'); await expect(title).toHaveText('Monday is a draft');
  await more(king, 'reopen'); await king.click('#sheet [data-act=reopen]');
  await expect(title).toHaveText('Monday is collecting answers');
});

test('a sheet keeps focus inside, closes on Escape and gives focus back', async ({ browser }) => {
  const { king } = await kingdom(browser);
  await king.setViewportSize(phone);
  const opener = king.locator('[data-act=player]', { hasText: 'Nines' });
  await opener.focus(); await king.keyboard.press('Enter');
  await expect(king.locator('#sheet')).toBeVisible(); await expect(king.locator('#sheet-title')).toBeFocused();
  for (let i = 0; i < 25; i++) {
    await king.keyboard.press('Tab');
    expect(await king.evaluate(() => document.activeElement === document.body || !!document.activeElement.closest('#sheet'))).toBe(true);
  }
  await king.fill('[aria-label="Private note about Nines"]', 'Late riser');
  await king.keyboard.press('Escape');                                                                               // a half-finished note is still saved
  await expect(king.locator('#sheet')).toBeHidden(); await expect(opener).toBeFocused();
  await expect(king.locator('#roster li', { hasText: 'Nines' })).toContainText('Late riser');
  await opener.click(); await king.mouse.click(195, 12); await expect(king.locator('#sheet')).toBeHidden();           // tapping beside it closes it too
  await opener.click(); await king.click('[data-act=rename]');
  await king.fill('[data-act=savePlayer] [name=name]', 'Nines, the 2nd'); await king.click('[data-act=savePlayer] button');
  await expect(king.locator('#sheet-title')).toHaveText('Nines, the 2nd ABC');
  await king.click('[data-act=removePlayer]'); await king.click('[data-act=removePlayer]');
  await expect(king.locator('#sheet')).toBeHidden(); await expect(king.locator('#roster [data-act=player]')).toHaveCount(2);
  expect(king.errors).toEqual([]);
});

test('finding players, and seeing whose link was already copied', async ({ browser }) => {
  const { king, player } = await kingdom(browser);
  const a = await player('Nines', 'ABC'); await a.click('[data-slot="20"]'); await a.click('[data-act=save]'); await expect(a.locator('#toast')).toHaveText('Saved Monday');
  await king.reload();
  await king.click('[data-act=only][data-to=unopened]'); await expect(king.locator('#roster li')).toHaveCount(2);
  await king.locator('#find').pressSequentially('rai'); await expect(king.locator('#roster li')).toHaveCount(1);
  await expect(king.locator('#find')).toBeFocused();
  await king.fill('#find', 'zzz'); await king.click('text=Show everyone'); await expect(king.locator('#roster li')).toHaveCount(3);
  await king.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const button = king.locator('#roster li', { hasText: 'Raistlin' }).locator('[data-act=copy]');
  await button.click(); await expect(king.locator('#toast')).toHaveText('Copied Raistlin\u2019s link');
  expect(await king.evaluate(() => navigator.clipboard.readText())).toMatch(/^127\.0\.0\.1:4174\/b\/[2-9A-Z]{8}$/);
  await king.reload(); await expect(button).toHaveText('Copied');
  await king.click('[data-act=copyLinks][data-alliance=ABC]'); await expect(king.locator('#toast')).toHaveText('Copied 2 links for ABC');
});

test('adding players: type them in rows, or paste a list', async ({ browser }) => {
  const { king } = await kingdom(browser);
  await king.setViewportSize(phone);
  await king.click('[data-tab=players]'); await king.click('[data-act=adding]');
  const rows = king.locator('dialog [data-row]'), add = king.locator('dialog button.primary'), cell = (i, name) => rows.nth(i).locator(`[name=${name}]`);
  await expect(rows).toHaveCount(3);
  await add.click(); await expect(king.locator('#toast')).toHaveText('Type at least one name.');

  // Enter walks along, the alliance carries down, and there's always an empty row left
  await cell(0, 'alliance').click(); await king.keyboard.type('NEW'); await king.keyboard.press('Enter'); await king.keyboard.type('Zed'); await king.keyboard.press('Enter');
  await king.keyboard.type('Yan'); await expect(cell(1, 'alliance')).toHaveValue('NEW'); await king.keyboard.press('Enter');
  await king.keyboard.type('Xi'); await expect(rows).toHaveCount(4);
  await expect(add).toHaveText('Add 3 players');
  await cell(0, 'alliance').fill('NEO'); await expect(cell(2, 'alliance')).toHaveValue('NEO');          // fixing the first fixes the ones that followed it
  await cell(2, 'alliance').fill('OLD'); await cell(3, 'name').fill('Wim'); await expect(cell(3, 'alliance')).toHaveValue('OLD');
  await rows.nth(1).getByRole('button').click(); await expect(rows).toHaveCount(4); await expect(cell(1, 'name')).toHaveValue('Xi');
  expect(await king.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  // what's missing is named, and nothing typed is lost
  await cell(2, 'alliance').fill(''); await add.click();
  await expect(king.locator('#toast')).toHaveText('Wim needs an alliance.'); await expect(cell(2, 'alliance')).toBeFocused();
  await cell(2, 'alliance').fill('[OLD]');
  await king.locator('[data-act=withIds]').check(); await cell(0, 'id').fill('12x'); await add.click();
  await expect(king.locator('#toast')).toHaveText('Zed has a Player ID that isn\u2019t a number.');
  await cell(0, 'id').fill('87654321'); await add.click();
  await expect(king.locator('#toast')).toHaveText('3 players added'); await expect(king.locator('dialog')).toBeHidden();
  await expect(king.locator('#roster')).toContainText('Wim');
  await king.fill('#find', '87654321'); await expect(king.locator('#roster li')).toHaveCount(1); await king.fill('#find', '');

  // a whole list pasted into a row moves to the list box, with what was typed; bare names take the alliance
  await king.click('[data-act=adding]'); await expect(cell(0, 'name')).toHaveValue('');
  await cell(0, 'alliance').fill('PHX'); await cell(0, 'name').fill('First'); await cell(1, 'name').click();
  await king.evaluate(() => { const data = new DataTransfer(); data.setData('text', 'Bituin\nKOR, Minho\nAling Nena\n'); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); });
  await expect(king.locator('dialog textarea')).toHaveValue('PHX, First\nBituin\nKOR, Minho\nAling Nena');
  await expect(king.locator('dialog [name=alliance]')).toHaveValue('PHX');
  await king.locator('dialog button.primary').click();
  await expect(king.locator('#toast')).toHaveText('4 players added');
  await expect(king.locator('#roster section', { has: king.locator('h3', { hasText: 'PHX' }) }).locator('li')).toHaveCount(3);
  expect(king.errors).toEqual([]);
});

test('picking times: slide, whole blocks, skipping, and on to the next day', async ({ browser }) => {
  const { player } = await kingdom(browser);
  const a = await player('Nines', 'ABC');
  const mid = async (s) => { const b = await a.locator(`[data-slot="${s}"]`).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await a.mouse.move(...await mid(2)); await a.mouse.down(); await a.mouse.move(...await mid(4)); await a.mouse.move(...await mid(8)); await a.mouse.move(...await mid(7)); await a.mouse.up();
  await expect(a.locator('.cells [aria-pressed=true]')).toHaveCount(6);                                              // 01:00 to 04:00, over two rows, with the overshoot undone
  await a.click('[data-slot="7"]'); await expect(a.locator('.cells [aria-pressed=true]')).toHaveCount(5);
  await a.click('[data-act=block][data-from="24"]'); await expect(a.locator('.dock')).toContainText('17 times, not saved');
  await expect(a.locator('[data-day="1"]').first()).toContainText('Not saved');
  await a.click('[data-act=save]'); await a.click('.dock >> text=Next: Tuesday');
  await expect(a.locator('h2').first()).toHaveText('When are you free on Tuesday?');
  await a.click('text=I don\u2019t need a buff on Tuesday');
  await expect(a.locator('h2').first()).toHaveText('You\u2019re skipping Tuesday'); await expect(a.locator('[data-day="2"]').first()).toContainText('Skipping');
  await a.click('[data-day="1"]'); await a.click('[data-act=same]');
  await expect(a.locator('[data-act=same]')).toContainText('Tap again: replaces your times');                         // Tuesday was already answered
  await a.click('[data-act=same]'); await expect(a.locator('#toast')).toHaveText('Saved the same times for Tuesday and Thursday and Friday');
  await expect(a.locator('.dock')).toContainText('Every day is answered');
  expect(a.errors).toEqual([]);
});

test('on a phone, sliding across picks times and sliding up still scrolls', async ({ browser }) => {
  const { player } = await kingdom(browser);
  const a = await player('Nines', 'ABC', { viewport: phone, hasTouch: true, isMobile: true });
  const touch = await a.context().newCDPSession(a), send = (type, touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints });
  const slide = async (slot, dx, dy) => {
    const b = await a.locator(`[data-slot="${slot}"]`).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
    await send('touchStart', [{ x, y }]);
    for (let i = 1; i <= 10; i++) { await send('touchMove', [{ x: x + dx * i / 10, y: y + dy * i / 10 }]); await a.waitForTimeout(16); }
    await send('touchEnd', []);
  };
  const cell = (await a.locator('[data-slot="1"]').boundingBox()).x - (await a.locator('[data-slot="0"]').boundingBox()).x;
  await slide(1, cell * 3, 4);
  await expect(a.locator('.cells [aria-pressed=true]')).toHaveCount(4);
  await slide(8, 2, -160);
  await expect.poll(() => a.evaluate(() => scrollY)).toBeGreaterThan(80);
  await expect(a.locator('.cells [aria-pressed=true]')).toHaveCount(4);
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
  await king.click('[data-act=player]:has-text("Nines")'); await king.click('[data-act=resetPin]');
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
  await heir.click('[data-act=account]'); await heir.click('#signout'); await expect(heir.locator('[data-act=login]')).toBeVisible();
  for (const p of [heir, mobile]) expect(p.errors).toEqual([]);
});

test('public and shared schedules, and dead links', async ({ browser }) => {
  const { king, k } = await kingdom(browser);
  await king.click('[data-tab=schedule]'); await king.click('[data-act=generate]'); await publish(king);
  await king.click('[data-tab=sharing]'); await king.click('[data-act=share] button');
  const link = await pathOf(king.locator('.linkbox code'));
  const v = await visitor(browser, { viewport: phone });
  await v.goto(link); await expect(v.locator('.slots li')).toHaveCount(3);
  await v.goto(`/buffs/k/${k}`); await expect(v.locator('h1')).toHaveText('This link doesn\u2019t work');
  await king.click('[data-act=public]'); await expect(king.locator('#toast')).toHaveText('Published days are public');
  await v.reload(); await expect(v.locator('.slots li')).toHaveCount(3);
});

test('no sideways scrolling, with long and unusual names, on any page', async ({ browser }) => {
  const { king, player } = await kingdom(browser);
  const small = { width: 320, height: 640 };
  await king.click('[data-act=adding]'); await king.click('[data-act=asList]'); await king.fill('[name=text]', `LONGALLIANCE, ${'W'.repeat(40)}\nABC, \u{1F525}Inferno\u{1F525}\nKOR, \uAE40\uBBFC\uC900\nABC, \u0645\u062D\u0645\u062F \u0627\u0644\u0641\u0627\u0631\u0633`); await king.click('[data-act=addPlayers] button');
  await expect(king.locator('#roster li')).toHaveCount(7);
  const a = await player('Nines', 'ABC', { viewport: small });
  await king.setViewportSize(small);
  await flat(a); await a.click('text=Add a range'); await flat(a);
  for (const t of ['players', 'sharing', 'people', 'schedule']) { await king.click(`[data-tab=${t}]`); await flat(king); }
  await king.click('[data-act=generate]'); await expect(king.locator('.slots').first()).toBeVisible(); await flat(king);
  await king.click('.slots [data-act=slot]:has-text("WWWW")'); await flat(king);
  expect(await king.evaluate(() => { const b = document.querySelector('.sheetbody'); return b.scrollWidth - b.clientWidth; })).toBeLessThanOrEqual(0);
  await king.keyboard.press('Escape'); await king.click('[data-act=preview]'); await flat(king); await king.click('[data-act=preview]');
  await king.setViewportSize({ width: 390, height: 844 });
  const name = king.locator('.slots li', { hasText: 'Raistlin' }).locator('.who');
  expect((await name.boundingBox()).width).toBeGreaterThan(150);                 // names aren't squeezed by the buttons
  for (const [w, h] of [[768, 1024], [1280, 850]]) { await king.setViewportSize({ width: w, height: h }); for (const t of ['players', 'schedule']) { await king.click(`[data-tab=${t}]`); await flat(king); } }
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

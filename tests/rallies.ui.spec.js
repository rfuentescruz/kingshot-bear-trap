// KvK Rally Command in the browser, against the real server code on port 4174. Each test makes a board of its own.
const { test, expect: base } = require('@playwright/test');
const expect = base.configure({ timeout: 8000 });                // pages here ask every 5 seconds, so news can take that long
test.use({ baseURL: 'http://127.0.0.1:4174/' });

let next = 0;
const phone = { width: 390, height: 844 };
const visitor = async (browser, opts = {}) => {
  const n = test.info().workerIndex * 1000 + test.info().retry * 500 + ++next;
  const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, baseURL: 'http://127.0.0.1:4174/', permissions: ['clipboard-read', 'clipboard-write'], extraHTTPHeaders: { 'cf-connecting-ip': `10.1.${n >> 8}.${n & 255}` }, ...opts });
  await c.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const p = await c.newPage();
  p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message));
  return p;
};
const post = async (path, body) => (await fetch(`http://127.0.0.1:4174/api/rallies/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': `10.2.${test.info().workerIndex}.${++next}` }, body: JSON.stringify(body || {}) })).json();
const stateOf = async (code) => (await (await fetch(`http://127.0.0.1:4174/api/rallies/b/${code}`)).json()).state;
const landing = async (code) => { const r = (await stateOf(code)).rallies[0]; return r.open + (300 + r.march) * 1000; };
const change = async (code, ...ops) => { const r = await post(`b/${code}/ops`, { ops }); if (!r.state) throw new Error(r.message); return r; };
const idOf = (name) => name.replace(/\W/g, '');
const ally = (name, castle, extra = {}) => ({ type: 'leader', side: 'ally', id: idOf(name), name, march: { castle }, group: 'g1', ...extra });
const foe = (name, castle) => ({ type: 'leader', side: 'enemy', id: idOf(name), name, march: { castle } });
async function board(...ops) { const b = await post('boards', { title: 'Test board' }); if (ops.length) await change(b.edit, ...ops); return b; }

// Phones have a tab for each page; a computer shows the board with the others beside it
const tab = (p, id) => p.click(`#nav [data-id=${id}]`);
const leaders = async (p, adding) => { await p.locator('.quick').waitFor(); if (await p.locator('#nav').isVisible()) await tab(p, 'leaders'); if (adding && !(await p.locator('#ally-name').isVisible())) await p.click('[data-act=adding]'); };
const settings = async (p) => { await p.locator('.quick').waitFor(); if (await p.locator('#nav').isVisible()) await tab(p, 'settings'); else await p.click('[data-act=roster][data-id=settings]'); };
const call = async (p, when) => { await p.click('[data-act=plan]'); if (when) await p.click(`[data-act=when][data-id="${when}"]`); await p.click('[data-act=call]'); };     // the first group with someone free is already picked
const left = (p, box) => p.locator(`#left-${box}`);                                              // the rally's timer or the march's. The running time is its placeholder.
const shows = (p, box, t) => expect(left(p, box)).toHaveAttribute('placeholder', t);
const nudge = (p, box, by) => p.click(`[data-act=nudge][data-box=${box}][data-by="${by}"]`);
const save = (p) => p.locator('.acts .primary').click();
const done = (p) => expect(p.locator('#sheet')).toBeHidden();
const off = async (p, id) => (await p.locator(`.rows [data-part="r-${id}"]`).getAttribute('class')).split(' ');
const chat = (p) => p.evaluate(() => navigator.clipboard.readText());
const secs = (hms) => hms.split(':').reduce((t, v) => t * 60 + Number(v), 0);
const clockOf = async (p) => secs(await p.locator('[data-clock]').first().textContent());
const flat = async (p) => expect(await p.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth) - screen.width)).toBeLessThanOrEqual(0);
// The clock is on screen, and nothing is drawn over it
const clockInSight = (p) => p.evaluate(() => [...document.querySelectorAll('[data-clock]')].some((el) => {
  const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && [[x, y], [r.left + 4, y], [r.right - 4, y]].every(([a, b]) => { const top = document.elementFromPoint(a, b); return top && (el.contains(top) || top.contains(el)); });
}));

test('from an empty board to times in chat', async ({ browser }) => {
  const p = await visitor(browser);
  await p.goto('/rallies/');
  await p.fill('#title', 'K1 vs K2');
  await p.click('[data-act=make] button.primary');
  await expect(p).toHaveURL(/\/r\/[2-9A-Z]{12}$/);
  await expect(p.locator('h1')).toHaveText('K1 vs K2');
  await expect(p.locator('.quick [data-act=spot]')).toBeVisible();                                // ready for an enemy before anything is set up
  await leaders(p, true);
  for (const [name, march] of [['Slow', '65'], ['Quick', '0:20'], ['<b>Mid</b>', '041']]) {     // 65 seconds, and digits only
    await p.fill('#ally-name', name); await p.fill('#ally-march', march); await p.press('#ally-march', 'Enter');
    await expect(p.locator('#ally-name')).toHaveValue('');
    await expect(p.locator('#ally-name')).toBeFocused();                                       // ready for the next one
  }
  const now = await clockOf(p);
  await call(p, '15');
  await expect(p.locator('#toast')).toContainText('Group 1 copied');
  const text = await chat(p), times = [...text.matchAll(/^(\d\d:\d\d:\d\d) (.+)$/gm)].map((m) => [secs(m[1]), m[2]]), lands = secs(/Lands (\S+)/.exec(text)[1]);
  expect(text.split('\n')[0]).toBe('Castle rally, Group 1. Open at (UTC):');
  expect(times.map((t) => t[1])).toEqual(['Slow', '<b>Mid</b>', 'Quick']);
  expect(times.map((t) => (lands - t[0] + 86400) % 86400)).toEqual([365, 341, 320]);
  expect((times[0][0] - now + 86400) % 86400).toBeGreaterThanOrEqual(15);
  expect((times[0][0] - now + 86400) % 86400).toBeLessThanOrEqual(18);
  await expect(p.locator('.rows')).toContainText('Slow');
  expect(p.errors).toEqual([]);
});

test('an enemy opens: line up the timer, and nobody else sees it until you put it on the board', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), w = await visitor(browser, { viewport: phone }), { edit, view } = await board();
  await p.goto(`/r/${edit}`); await w.goto(`/r/${view}`);
  await p.click('[data-act=spot]');
  await expect(p.locator('[data-part=t-rally]')).toContainText('running now'); await expect(p.locator('[data-part=t-march]')).toContainText('unknown');
  await left(p, 'rally').pressSequentially('437', { delay: 60 }); const typed = Date.now();
  await expect(left(p, 'rally')).toHaveValue('', { timeout: 4000 }); await shows(p, 'rally', /4:3\d/);      // once you stop typing, it runs
  for (const by of ['-1', '-1', '1']) await nudge(p, 'rally', by);
  await p.waitForTimeout(3500);                                                                  // longer than it takes a board to refresh
  expect((await stateOf(edit)).rallies).toEqual([]); await expect(w.locator('.rows')).toHaveCount(0);
  await p.fill('#foe-name', 'Vex'); await save(p); await done(p);
  await expect(w.locator('.rows')).toContainText('Vex', { timeout: 8000 });
  await expect(w.locator('.rows .eta')).toContainText('march unknown');                         // posted without it, and everybody can see that
  const r = (await stateOf(edit)).rallies[0];
  expect(Math.abs(r.open + 300e3 - (typed + 276e3))).toBeLessThan(1200);                          // 4:37, less the one second
  await p.click('[data-act=undo]'); await expect(p.locator('.rows')).toHaveCount(0);
  // cancelling leaves nothing behind
  await p.click('[data-act=spot]'); await p.locator('.acts [data-act=close]').click(); await done(p);
  await expect.poll(async () => (await stateOf(edit)).rallies).toEqual([]);
  for (const x of [p, w]) expect(x.errors).toEqual([]);
});

test('no march time: it says so, never says hit or landed, and is synced once they march', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), { edit } = await board(), wrong = /landed|\bhit\b|0:17|guess/i, row = p.locator('.rows .foe').first(), march = p.locator('[data-part=t-march]');
  await p.goto(`/r/${edit}`);
  await p.click('[data-act=spot]'); await shows(p, 'march', '–:––'); await expect(march).toContainText('You can put the rally on the board now'); await expect(march.locator('button:enabled')).toHaveText(['+1', '+10']);
  await expect(p.locator('.lands')).toContainText('Marches at');
  await save(p); await done(p);                                                                  // and that's all it takes
  await expect(row).toContainText('march unknown'); await expect(row).toContainText('+'); await expect(row).toContainText('marches in'); await expect(row).not.toContainText(wrong);
  expect((await stateOf(edit)).rallies[0].march).toBe(null);
  await row.locator('.line').click(); await expect(march).toContainText('Sync this once they’re marching');
  // it runs out while the panel is open
  await left(p, 'rally').fill('3'); await expect(march).toContainText('Tap the timer and type the time left', { timeout: 6000 }); await expect(p.locator('[data-part=t-rally]')).toContainText('set off');
  await shows(p, 'rally', '0:00'); await shows(p, 'march', '–:––'); await expect(p.locator('#sheet')).not.toContainText(/landed|0:17|guess/i); await expect(p.locator('.lands')).toHaveText('Sync the march timer to see when they hit.');
  await save(p); await done(p);
  await expect(row).toContainText('Enter march time'); await expect(row).toContainText('set off'); await expect(row).not.toContainText(wrong);
  expect((await stateOf(edit)).rallies[0].march).toBe(null);                                     // saving doesn't make one up
  await row.locator('.line').click(); await expect(left(p, 'march')).toBeFocused();
  for (const [key, says] of [['0', '0'], [':', '0'], ['3', '0:03'], ['7', '0:37']]) {            // one digit at a time, 0:37 is never zero
    await p.keyboard.type(key); await expect(left(p, 'march')).toHaveValue(says); await expect(march).not.toContainText(/landed|\bhit\b/);
  }
  const typed = Date.now(); await expect(march.locator('button:enabled')).toHaveCount(4);
  await save(p); await done(p);
  await expect.poll(async () => Math.abs(await landing(edit) - (typed + 37e3))).toBeLessThan(1600);
  await expect(row).toContainText('On the way'); await expect(row).toContainText('0:3'); await expect(p.locator('.askfor')).toHaveCount(0);
  expect(p.errors).toEqual([]);
});

test('the march time can also go in before they set off', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), { edit } = await board();
  await p.goto(`/r/${edit}`);
  await p.click('[data-act=spot]'); for (const [by, says] of [['10', '0:10'], ['10', '0:20'], ['1', '0:21']]) { await nudge(p, 'march', by); await shows(p, 'march', says); }      // the buttons work from empty
  await left(p, 'march').fill('24'); await nudge(p, 'march', '1'); await shows(p, 'march', '0:25'); await expect(p.locator('.lands')).toContainText('Hits at');
  await p.fill('#foe-name', 'Vex'); await save(p); await done(p);
  await expect.poll(async () => { const s = await stateOf(edit); return [s.rallies[0].march, s.enemies[0].march.castle]; }).toEqual([25, 25]);
  // and once they're on the way, +10 means ten seconds left
  await change(edit, { type: 'track', id: 't2', target: 'castle', leader: 'x2', name: 'Orm', leaves: Date.now() - 20e3 });
  await p.locator('[data-part=r-t2] .line').click(); await nudge(p, 'march', '10'); await shows(p, 'march', /0:(10|09)/); await p.keyboard.press('Escape'); await done(p);
  expect(p.errors).toEqual([]);
});

test('enemy names are red, and a color blind mode changes the colors on this device only', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), w = await visitor(browser, { viewport: phone }), { edit, view } = await board(ally('Ashford', 40), foe('Vex', 52));
  await change(edit, { type: 'track', id: 't1', target: 'castle', leader: 'Vex', leaves: Date.now() + 200e3 });
  const color = (x, sel) => x.locator(sel).first().evaluate((el) => getComputedStyle(el).color), name = '.rows .foe .name';
  await p.goto(`/r/${edit}`); await w.goto(`/r/${view}`); await expect(p.locator(name)).toBeVisible(); await expect(w.locator(name)).toBeVisible();
  const red = await color(p, name); expect(red).toBe('rgb(255, 154, 125)'); expect(red).toBe(await color(p, '.rows .foe .eta .n'));
  await settings(p); await p.click('[data-act=sight][data-id=rg]'); await expect(p.locator('[data-act=sight][data-id=rg]')).toHaveAttribute('aria-pressed', 'true'); await tab(p, 'board');
  expect(await color(p, name)).toBe('rgb(255, 145, 34)'); expect(await color(w, name)).toBe(red);
  await p.reload(); await expect(p.locator(name)).toBeVisible(); expect(await color(p, name)).toBe('rgb(255, 145, 34)');       // remembered
  await w.click('.extras [data-act=colors]'); await w.click('#sheet [data-act=sight][data-id=by]'); await w.keyboard.press('Escape'); await done(w);       // people who only watch can pick one too
  expect(await color(w, name)).toBe('rgb(255, 107, 124)'); await flat(w);
  for (const x of [p, w]) expect(x.errors).toEqual([]);
});

test('light and dark: it follows the device until you pick one, and it is set before the page draws', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone, colorScheme: 'dark' }), { edit } = await board(ally('Ashford', 40));
  const back = () => p.evaluate(() => getComputedStyle(document.body).backgroundColor), dark = 'rgb(16, 21, 28)', light = 'rgb(243, 245, 249)', pick = (id) => p.click(`[data-act=theme][data-id="${id}"]`);
  await p.goto(`/r/${edit}`); await settings(p); expect(await back()).toBe(dark);
  await pick('light'); expect(await back()).toBe(light);
  await p.route('**/rallies/app.js', (r) => r.abort()); await p.reload({ waitUntil: 'domcontentloaded' }); expect(await back()).toBe(light); await p.unroute('**/rallies/app.js');       // no flash of the other one
  await p.goto(`/r/${edit}`); await settings(p); await p.emulateMedia({ colorScheme: 'light' }); await pick('dark'); expect(await back()).toBe(dark);
  await pick(''); expect(await back()).toBe(light); await p.emulateMedia({ colorScheme: 'dark' }); await expect.poll(back).toBe(dark);
});

test('the shared stylesheet has the same dark colors whether the device or the page asks for them', () => {
  const css = require('fs').readFileSync(require('path').join(__dirname, '../buffs/style.css'), 'utf8'), lists = [...css.matchAll(/:root(?::not\(\[data-theme=light\]\)|\[data-theme=dark\])\{([^}]*)\}/g)].map((m) => m[1].trim());
  expect(lists).toHaveLength(2); expect(lists[0]).toBe(lists[1]);
});

test('posting a new enemy copies its ETA, syncing the march copies the new one, and every row can be copied', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), w = await visitor(browser, { viewport: phone }), { edit, view } = await board(), head = 'Enemy rally on the castle\\n', at = '\\d\\d:\\d\\d:\\d\\d', main = p.locator('.acts .primary'), toast = p.locator('#toast');
  const says = async (x, text) => expect.poll(() => chat(x)).toMatch(new RegExp(`^${head}${text}$`));
  await p.goto(`/r/${edit}`); await p.click('[data-act=spot]'); await p.fill('#foe-name', 'Vex'); await expect(main).toHaveText('Post and copy'); await save(p); await done(p);
  await says(p, `Vex - marches in [45]:\\d\\d\\. ETA TBD`); await expect(toast).toContainText('Vex is on the board. ETA copied'); await expect(toast.locator('[data-act=undo]')).toBeVisible();
  // the button only promises a copy when there's a new ETA to copy
  const id = (await stateOf(edit)).rallies[0].id, row = p.locator('.rows .foe');
  await change(edit, { type: 'retime', id, open: Date.now() - 305e3 }); await expect(row).toContainText('set off'); await row.locator('.line').click(); await expect(main).toHaveText('Save');
  await left(p, 'march').fill('37'); await expect(main).toHaveText('Save and copy'); await save(p); await done(p);
  await says(p, `Vex - marching\\. ETA ${at} UTC`); await expect(toast).toContainText('ETA copied');
  await p.evaluate(() => navigator.clipboard.writeText('x')); await row.locator('.line').click(); await expect(main).toHaveText('Save'); await nudge(p, 'march', '1'); await expect(main).toHaveText('Save'); await save(p); await done(p); expect(await chat(p)).toBe('x');
  await row.locator('.one').click(); await says(p, `Vex - marching\\. ETA ${at} UTC`); await expect(p.locator('#sheet')).toBeHidden();                 // it copies and doesn't open the panel
  await w.goto(`/r/${view}`); await w.locator('.rows .foe .one').click(); await says(w, `Vex - marching\\. ETA ${at} UTC`);          // watchers can too
  // a browser that won't copy says where to tap instead
  await p.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('no')); document.execCommand = () => false; });
  await p.click('[data-act=spot]'); await p.fill('#foe-name', 'Orm'); await save(p); await done(p); await expect(toast).toContainText('Orm is on the board, but the ETA wasn’t copied'); await expect(p.locator('.rows .foe')).toHaveCount(2);
  for (const x of [p, w]) { await flat(x); expect(x.errors).toEqual([]); }
});

test('the copy button sits in the icon column at every size, clear of the numbers', async ({ browser }) => {
  for (const view of [{ viewport: phone }, onAndroid({ width: 360, height: 520 }), { viewport: { width: 1200, height: 760 } }]) {
    const p = await visitor(browser, view), { edit } = await board(foe('Vex', 52));
    await change(edit, { type: 'track', id: 't1', target: 'castle', leader: 'Vex', leaves: Date.now() + 200e3 }); await p.goto(`/r/${edit}`);
    const [icon, slot, eta, hit] = await Promise.all(['.foe .one svg', '.foe .glyph', '.foe .eta', '.foe .one'].map((x) => p.locator(x).boundingBox()));
    expect(Math.abs(icon.x + icon.width / 2 - slot.x - slot.width / 2)).toBeLessThan(4); expect(icon.x).toBeGreaterThan(eta.x + eta.width); expect(hit.width).toBeGreaterThanOrEqual(38); expect(hit.height).toBeGreaterThanOrEqual(44);
  }
});

test('times need no colon: they fill in from the right, and tapping one replaces it', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), { edit } = await board();
  await p.goto(`/r/${edit}`); await leaders(p, true);
  const box = p.locator('#ally-march');
  for (const [keys, says] of [['3', '0:03'], ['37', '0:37'], ['120', '1:20'], ['1:20', '1:20'], ['0:37', '0:37'], ['045', '0:45']]) {
    await box.fill(''); await box.pressSequentially(keys); await expect(box).toHaveValue(says);
  }
  for (const says of ['0:04', '']) { await box.press('Backspace'); await expect(box).toHaveValue(says); }
  await box.pressSequentially('75'); await p.fill('#ally-name', 'Ashford'); await expect(box).toHaveValue('1:15');          // 75 seconds
  await p.press('#ally-name', 'Enter');
  await expect.poll(async () => (await stateOf(edit)).allies.map((l) => l.march.castle)).toEqual([75]);
  await p.locator('.roll [data-act=edit]').first().click(); await p.locator('#e-castle').click();
  await p.keyboard.type('41'); await expect(p.locator('#e-castle')).toHaveValue('0:41');
  await p.locator('#sheet form button.primary').click(); await done(p);
  await expect.poll(async () => (await stateOf(edit)).allies.map((l) => l.march.castle)).toEqual([41]);
  // a time of day fills in from the left
  await tab(p, 'board'); await p.click('[data-act=plan]'); await p.click('[data-act=when][data-id=at]');
  await p.fill('#at', ''); await p.locator('#at').pressSequentially('140530'); await expect(p.locator('#at')).toHaveValue('14:05:30');
  expect(p.errors).toEqual([]);
});

test('they have only just set off: 0 left on the rally', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), { edit } = await board();
  await p.goto(`/r/${edit}`);
  await p.click('[data-act=spot]'); await left(p, 'rally').fill('0'); await p.waitForTimeout(1800);
  await expect(p.locator('.legs .flag')).toHaveCount(0); await expect(p.locator('[data-part=t-rally]')).toContainText('running now');
  await save(p); await done(p);
  await expect(p.locator('.rows')).toContainText('Enter march time');
  expect(p.errors).toEqual([]);
});

test('changing the march while it counts down changes the full march, and the panel shows what gets saved', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), { edit } = await board(foe('Vex', 52)), full = p.locator('.legs .full');
  await change(edit, { type: 'track', id: 't1', target: 'castle', leader: 'Vex', leaves: Date.now() - 5000 });
  await p.goto(`/r/${edit}`);
  const was = await landing(edit);
  await p.locator('[data-part=r-t1] [data-act=adjust]').click(); await expect(full).toHaveText('Full march: 0:52');
  for (const by of ['1', '1', '1', '-10']) await nudge(p, 'march', by);
  await expect(full).toHaveText('Full march: 0:45');
  await save(p); await done(p);
  await expect.poll(async () => { const s = await stateOf(edit); return [s.enemies[0].march.castle, await landing(edit) - was]; }).toEqual([45, -7000]);
  // while the rally is still waiting, the timer is the full march, so there's nothing more to say
  await p.click('[data-act=spot]'); await left(p, 'march').fill('30'); await expect(full).toHaveCount(0);
  expect(p.errors).toEqual([]);
});

test('typing a rally\u2019s time slowly never turns into a march time', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board();
  await p.goto(`/r/${edit}`);
  await p.click('[data-act=spot]');
  await left(p, 'rally').pressSequentially('0:14', { delay: 700 }); const typed = Date.now() - 700;      // it waits after the last one too
  await expect(p.locator('[data-part=t-rally]')).toContainText('running now');
  await save(p); await done(p);
  await expect.poll(async () => { const r = (await stateOf(edit)).rallies[0]; return r && r.march === null && Math.abs(r.open + 300e3 - (typed + 14e3)) < 1200; }).toBe(true);
  // emptying the box puts it back to how it was
  await p.click('[data-act=spot]'); await left(p, 'rally').fill('12'); await shows(p, 'rally', /0:1\d/);
  await left(p, 'rally').fill(''); await shows(p, 'rally', /5:00|4:5\d/);
  expect(p.errors).toEqual([]);
});

test('an enemy who opened before is one tap in the panel, with their last march time', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), { edit } = await board(foe('Vex', 52), foe('Orm', 30));
  await p.goto(`/r/${edit}`);
  await p.click('[data-act=spot]'); await p.click('.names [data-id=Vex]');
  await shows(p, 'march', '0:52'); await expect(p.locator('.lands')).not.toContainText('about');
  await save(p); await done(p);
  await expect.poll(async () => (await stateOf(edit)).rallies.map((r) => [r.name, r.march])).toEqual([['Vex', 52]]);
  await p.click('[data-act=spot]'); await expect(p.locator('.names button')).toHaveText(['Orm']);        // Vex is out already
  await p.fill('#foe-name', 'orm'); await shows(p, 'march', '0:30');                // typing a name we know is the same as tapping it
  await save(p); await done(p);
  await expect.poll(async () => (await stateOf(edit)).enemies.map((l) => l.name)).toEqual(['Vex', 'Orm']);
  expect(p.errors).toEqual([]);
});

test('correcting a rally on the board: nothing changes until you save, and Remove takes a mistake off', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board(foe('Vex', 52));
  await change(edit, { type: 'track', id: 't1', target: 'castle', leader: 'Vex', leaves: Date.now() + 290e3 });
  await p.goto(`/r/${edit}`);
  const was = await landing(edit), open = () => p.locator('[data-part=r-t1] [data-act=adjust]').click();
  await open();
  for (const by of ['-1', '-1', '1']) await nudge(p, 'rally', by);
  await p.waitForTimeout(500); expect(await landing(edit)).toBe(was);
  await p.keyboard.press('Escape'); await done(p); expect(await landing(edit)).toBe(was);          // closing it changes nothing
  await open(); await left(p, 'rally').fill('437'); const typed = Date.now(); await save(p); await done(p);
  await expect.poll(async () => Math.abs(await landing(edit) - (typed + (277 + 52) * 1000))).toBeLessThan(1200);
  await open(); await p.locator('.acts [data-act=cancel]').click(); await done(p);
  await expect(p.locator('.rows')).toHaveCount(0);
  await p.click('[data-act=undo]'); await expect(p.locator('.rows')).toContainText('Vex');
  expect(p.errors).toEqual([]);
});

test('two commanders track the same rally: naming the second one merges them', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board(foe('Vex', 52));
  await change(edit, { type: 'track', id: 't1', target: 'castle', leader: 'Vex', leaves: Date.now() + 280e3 });
  await p.goto(`/r/${edit}`);
  await p.click('[data-act=spot]'); await save(p); await done(p);                                // put on the board without a name
  await p.locator('.rows .foe', { hasText: 'Enemy 1' }).locator('.line').click();
  await p.fill('#foe-name', 'vex'); await p.press('#foe-name', 'Enter');
  await expect(p.locator('#toast')).toContainText('already on the board'); await done(p);
  await expect.poll(async () => (await stateOf(edit)).rallies.map((r) => r.id)).toEqual(['t1']);
  expect(p.errors).toEqual([]);
});

test('you can tell a rally that is waiting from one that is on its way', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), { edit } = await board(foe('Vex', 52), foe('Orm', 40));
  await change(edit, { type: 'track', id: 't1', target: 'castle', leader: 'Vex', leaves: Date.now() + 2500 }, { type: 'track', id: 't2', target: 'castle', leader: 'Orm', leaves: Date.now() + 90e3 });
  await p.goto(`/r/${edit}`);
  await expect(p.locator('[data-part=r-t1]')).toContainText('Waiting');
  expect(await off(p, 't1')).toContain('waits');
  await expect(p.locator('[data-part=r-t1]')).toContainText('On the way', { timeout: 5000 });
  expect(await off(p, 't1')).toContain('off');
  await expect(p.locator('[data-part=r-t2]')).toContainText('Waiting');
});

test('from the board: call the group you called last in two taps, undo it, and copy when enemies hit', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), w = await visitor(browser, { viewport: phone }), { edit, view } = await board({ type: 'group', id: 'g2', name: 'Second' }, ally('Ashford', 40, { group: 'g2' }), ally('Brannoc', 30, { group: 'g2' }), ally('Celeste', 20), foe('Vex', 52), foe('Orm', 30));
  await p.goto(`/r/${edit}`); await w.goto(`/r/${view}`);
  await p.click('[data-act=plan]'); await p.click('[data-act=pickGroup][data-id=g2]'); await p.click('[data-act=call]'); await done(p);
  await expect(p.locator('#toast')).toContainText('Second copied');
  expect(await chat(p)).toMatch(/^Castle rally, Second\. Open at \(UTC\):\n\S+ Ashford\n\S+ Brannoc\nLands \S+$/);
  await expect(p.locator('.crew')).toContainText('Brannoc');                                     // unfolded for whoever called it
  await expect(w.locator('.crew')).toContainText('Brannoc', { timeout: 8000 });                  // and for the leaders watching
  await p.click('[data-act=undo]'); await expect(p.locator('.rows')).toHaveCount(0);
  await call(p); await expect(p.locator('#toast')).toContainText('Second copied');               // still the one that's picked
  await change(edit, ...['Vex', 'Orm'].map((n) => ({ type: 'track', id: `t${n}`, target: 'castle', leader: n, leaves: Date.now() + 200e3 })));
  await expect(p.locator('.rows')).toContainText('Orm', { timeout: 8000 });
  await expect(p.locator('.quick button')).toHaveText(['Call a rally', 'Enemy opened']);         // always the same two
  await p.click('.field [data-act=copyEta]');
  const etas = await chat(p); expect(etas).toMatch(/^Enemy rallies on the castle\. They hit at \(UTC\):\n\S+ \(in \d+:\d\d\) - Orm\n\S+ \(in \d+:\d\d\) - Vex$/);
  const secs = (t) => t.split(':').reduce((a, b) => a * 60 + Number(b), 0), [x, y] = [...etas.matchAll(/^(\S+) \(in (\S+)\)/gm)].map((m) => (secs(m[1]) - secs(m[2]) + 86400) % 86400);
  expect(x).toBe(y);                                                                            // both lines count from the same second
  await w.locator('[data-act=copyEta]').click({ timeout: 8000 });                                // watchers can copy them too
  await expect.poll(() => chat(w)).toContain('Vex');
  await expect(w.locator('.quick, #nav, [data-act=adjust]')).toHaveCount(0);
  for (const x of [p, w]) expect(x.errors).toEqual([]);
});

test('calling a group from the board leaves alone anyone who already has a rally out', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board(ally('Ashford', 40), ally('Brannoc', 30), ally('Celeste', 20));
  await change(edit, { type: 'call', id: 'c1', target: 'castle', group: 'g1', leaders: ['Ashford'], mode: 'open', at: Date.now() + 5000 });
  await p.goto(`/r/${edit}`);
  await p.click('[data-act=plan]'); await expect(p.locator('[data-act=pickGroup]')).toHaveText(/Group 1\s*2/);
  await p.click('[data-act=call]');
  await expect.poll(async () => (await stateOf(edit)).rallies.map((r) => r.leader)).toEqual(['Ashford', 'Brannoc', 'Celeste']);
});

test('moving leaders: tap and pick, or drag', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board({ type: 'group', id: 'g2', name: 'Second' }, ...['Ashford', 'Brannoc', 'Celeste', 'Dunmore'].map((n, i) => ally(n, 20 + i)));
  const groups = async () => (await stateOf(edit)).allies.map((l) => l.group);
  await p.goto(`/r/${edit}`);
  await leaders(p);
  for (const n of ['Ashford', 'Brannoc']) await p.click(`[data-act=sel][data-id=${n}]`);
  await p.click('[data-act=move][data-id=g2]');
  await expect.poll(groups).toEqual(['g2', 'g2', 'g1', 'g1']);
  await expect(p.locator('[data-act=move]')).toHaveCount(0);
  await expect(p.locator('[data-who=Celeste] .grip')).toBeVisible();
  await p.locator('[data-who=Celeste]').dragTo(p.locator('[data-drop=g2]'));
  await expect.poll(groups).toEqual(['g2', 'g2', 'g2', 'g1']);
  await p.click('[data-act=sel][data-id=Ashford]'); await p.click('[data-act=moveNew]');
  await expect(p.locator('.box').nth(2)).toContainText('Group 3');
  await expect(p.locator('.box').nth(2)).toContainText('Ashford');
  await p.click('[data-act=sel][data-id=Brannoc]'); await p.click('[data-act=unsel]'); await expect(p.locator('[data-act=move]')).toHaveCount(0);
  expect(p.errors).toEqual([]);
});

test('planning a call: tick a group, leave one out, add another, and it goes back to the board', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), { edit } = await board({ type: 'group', id: 'g2', name: 'Second' }, ally('Ashford', 40), ally('Brannoc', 30), ally('Celeste', 20, { group: 'g2' }), ally('Dunmore', 50, { group: null }));
  const own = (n) => p.locator(`[data-act=own][data-id=${n}]`);
  await p.goto(`/r/${edit}`);
  await p.click('[data-act=plan]');
  await p.click('[data-act=pickGroup][data-id=g1]'); await expect(p.locator('[data-act=call]')).toBeDisabled();      // it was picked already, so that lets go of it
  await p.click('[data-act=pickGroup][data-id=g1]'); await expect(own('Brannoc')).toContainText('10 s later');
  await own('Brannoc').click(); await own('Celeste').click(); await own('Dunmore').click();
  await expect(own('Dunmore')).toContainText('opens first'); await expect(own('Celeste')).toContainText('30 s later');
  await p.click('[data-act=call]'); await done(p);
  await expect(p.locator('#toast')).toContainText('Copied. Paste it in chat.');
  expect(await chat(p)).toMatch(/^Castle rally\. Open at \(UTC\):\n\S+ Dunmore\n\S+ Ashford\n\S+ Celeste\nLands \S+$/);
  await expect(p.locator('.rows .line').first()).toContainText('Dunmore +2');
  const s = await stateOf(edit);
  expect([s.groups.length, s.allies[2].group]).toEqual([2, 'g2']);                               // nobody was moved, and no group was made
  // cancelling leaves nothing behind
  await p.click('[data-act=plan]'); await own('Brannoc').click(); await p.locator('.go [data-act=close]').click(); await done(p);
  await p.click('[data-act=plan]'); await expect(own('Dunmore')).toHaveAttribute('aria-pressed', 'false');
  await p.keyboard.press('Escape'); await done(p);
  expect((await stateOf(edit)).rallies.length).toBe(3);
  expect(p.errors).toEqual([]);
});

test('a leader whose rally is out is left out of the group, and calling them anyway can be undone', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board(ally('Ashford', 40), ally('Brannoc', 30));
  await change(edit, { type: 'call', id: 'c1', target: 'castle', group: 'g1', leaders: ['Ashford'], mode: 'open', at: Date.now() + 3000 });
  await p.goto(`/r/${edit}`);
  await p.click('[data-act=plan]');
  const ash = p.locator('[data-act=own][data-id=Ashford]');
  await expect(ash).toHaveAttribute('aria-pressed', 'false'); await expect(ash).toContainText('out until');
  await ash.click(); await expect(p.locator('.go .note')).toContainText('Ashford’s rally that’s already out will come off the board.');
  await p.click('[data-act=call]');
  await expect.poll(async () => (await stateOf(edit)).rallies.map((r) => r.call === 'c1')).toEqual([false, false]);
  await p.click('[data-act=undo]');
  await expect.poll(async () => (await stateOf(edit)).rallies.map((r) => r.id)).toEqual(['c1-0']);
  expect(p.errors).toEqual([]);
});

test('someone can’t make it: take them out of the call, and the times under it are ready to copy', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), { edit } = await board(ally('Ashford', 40), ally('Brannoc', 30), ally('Celeste', 20));
  await p.goto(`/r/${edit}`);
  await call(p); await expect(p.locator('#toast')).toContainText('copied'); const before = await chat(p);
  await p.locator('.crew button').filter({ hasText: 'Brannoc' }).click(); await expect(p.locator('[data-act=drop]')).toHaveText('Take out'); await p.click('[data-act=drop]'); await done(p);
  await expect(p.locator('#toast')).toContainText('Brannoc is out of the call'); expect(await chat(p)).toBe(before);      // it copies only when asked
  await p.locator('.call [data-act=recopy]').click();
  await expect.poll(() => chat(p)).toBe(before.split('\n').filter((l) => !l.includes('Brannoc')).join('\n'));      // nobody else's time changed
  await expect(p.locator('.crew')).not.toContainText('Brannoc');
  // the whole call, with something to tell the leaders
  await p.locator('.call [data-act=cancel]').click(); await p.click('[data-act=sayOff]');
  await expect.poll(() => chat(p)).toBe('Group 1: the castle rally is cancelled. Don\u2019t open.');
  expect(p.errors).toEqual([]);
});

test('panels slide up, and back down when they close', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), { edit } = await board(ally('Ashford', 40));
  await p.goto(`/r/${edit}`);
  const moving = () => p.evaluate(() => document.getElementById('sheet').getAnimations().length);
  await p.click('[data-act=plan]'); expect(await moving()).toBe(1);
  await expect.poll(moving).toBe(0);
  await p.locator('.go [data-act=close]').click(); expect(await moving()).toBe(1); await done(p);
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await p.click('[data-act=plan]'); expect(await moving()).toBe(0);
  await p.locator('.go [data-act=close]').click(); await done(p);
});

test('a time that makes no sense says so and can’t be saved', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board(foe('Vex', 52));
  await change(edit, { type: 'track', id: 't1', target: 'castle', leader: 'Vex', leaves: Date.now() + 290e3 });
  await p.goto(`/r/${edit}`);
  const was = await landing(edit);
  await p.locator('[data-part=r-t1] [data-act=adjust]').click();
  for (const bad of ['475', '530', '1234']) {
    await left(p, 'rally').fill(bad); await save(p);
    await expect(p.locator('.legs .flag')).toBeVisible(); await expect(p.locator('#sheet')).toBeVisible();
  }
  await left(p, 'rally').fill('460'); await expect(p.locator('.legs .flag')).toHaveCount(0);             // still typing, so no nagging yet
  await expect(p.locator('.legs .flag')).toBeVisible({ timeout: 4000 });
  expect(await landing(edit)).toBe(was);
  await left(p, 'rally').fill(''); await left(p, 'rally').pressSequentially('215', { delay: 60 }); const typed = Date.now();
  await shows(p, 'rally', /2:1\d/); await save(p); await done(p);
  await expect.poll(async () => Math.abs(await landing(edit) - (typed + (135 + 52) * 1000))).toBeLessThan(1200);
  expect(p.errors).toEqual([]);
});

test('spotted late: once they are marching, the time left gives their march time, and it is remembered', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board(foe('Vex', 90));
  await change(edit, { type: 'track', id: 't1', target: 'castle', leader: 'x1', name: 'Orm', leaves: Date.now() - 20000 }, { type: 'track', id: 't2', target: 'castle', leader: 'Vex', leaves: Date.now() - 20000 });
  const of = async (n) => { const s = await stateOf(edit); return [s.rallies.find((r) => r.name === n).march, s.enemies.find((l) => l.name === n).march.castle]; };
  await p.goto(`/r/${edit}`);
  await expect(p.locator('[data-part=r-t1]')).toContainText('set off');
  await p.locator('[data-part=r-t1] [data-act=adjust]').click(); await left(p, 'march').fill('41'); await save(p); await done(p);
  await expect.poll(async () => { const [a, b] = await of('Orm'); return a === b && a >= 60 && a <= 66; }).toBe(true);
  await expect(p.locator('.askfor')).toHaveCount(0);                                             // answered, so it's a row like any other
  await p.locator('[data-part=r-t2] [data-act=adjust]').click(); await left(p, 'march').fill('30'); await save(p);     // Vex teleported, so it's shorter now
  await expect.poll(async () => { const [a, b] = await of('Vex'); return a === b && a >= 49 && a <= 58; }).toBe(true);
  expect(p.errors).toEqual([]);
});

test('with towers on, each target is a tab: you launch on the one you are looking at and see the next hit on the others', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), { edit } = await board(ally('Ashford', 40, { march: { castle: 40, north: 55 } }), foe('Vex', 50));
  await p.goto(`/r/${edit}`);
  await expect(p.locator('.targets')).toHaveCount(0);
  await settings(p); await p.locator('[data-act=towers]').click(); await tab(p, 'board');
  await p.click('.targets [data-id=north]');
  await p.click('[data-act=spot]');
  await expect(p.locator('#sheet')).toContainText('North Tower');                                // no need to ask which one
  await p.fill('#foe-name', 'Orm'); await left(p, 'march').fill('33'); await save(p); await done(p);
  await expect.poll(async () => { const s = await stateOf(edit); const o = s.enemies.find((l) => l.name === 'Orm'); return [s.rallies[0].target, o.march]; }).toEqual(['north', { north: 33 }]);
  await call(p); await expect.poll(() => chat(p)).toContain('North Tower rally');
  await expect(p.locator('.targets button > span')).toHaveText(['Castle', 'North Tower', 'East Tower', 'South Tower', 'West Tower']);
  for (const el of await p.locator('.targets button > span').all()) expect(await el.evaluate((x) => x.scrollWidth <= x.parentElement.clientWidth)).toBe(true);        // none of the names spill over
  await p.click('.targets [data-id=castle]');
  await expect(p.locator('.rows')).toHaveCount(0);
  await expect(p.locator('.targets [data-id=north]')).toContainText('+1');                       // still in sight from here
  await p.click('[data-act=spot]'); await p.click('.names [data-id=Vex]'); await save(p); await expect(p.locator('.rows')).toContainText('Vex');
  expect(p.errors).toEqual([]);
});

test('a rally you just added is brought into view, and the castle panel keeps its heading', async ({ browser }) => {
  const p = await visitor(browser, { viewport: { width: 390, height: 640 } }), { edit } = await board(...['A', 'B', 'C', 'D', 'E'].map((n, i) => foe(n, 20 + i)));
  await change(edit, ...['A', 'B', 'C', 'D', 'E'].map((n, i) => ({ type: 'track', id: `t${n}`, target: 'castle', leader: n, leaves: Date.now() + 100e3 + i * 9e3 })));
  await p.goto(`/r/${edit}`);
  await p.click('[data-act=spot]'); await save(p); await done(p);
  await expect(p.locator('.rows > li').last()).toBeInViewport({ ratio: 0.9 });
  expect(await p.locator('.field').evaluate((el) => el.scrollTop)).toBe(0);
});

test('phones have a tab for the board, the leaders and the settings', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), { edit } = await board(ally('Ashford', 40));
  await p.goto(`/r/${edit}`);
  await expect(p.locator('#nav button')).toHaveText(['Board', 'Leaders', 'Settings']);
  await tab(p, 'settings'); await expect(p.locator('[data-act=towers]')).toBeVisible(); await expect(p.locator('.linkbox')).toHaveCount(2);
  await tab(p, 'leaders'); await expect(p.locator('.roll')).toContainText('Ashford'); await expect(p.locator('[data-act=towers]')).toHaveCount(0);
  await tab(p, 'board'); await expect(p.locator('.quick')).toBeVisible();
});

test('the settings decide which delays a call offers, for everyone on the board', async ({ browser }) => {
  const [p, q] = [await visitor(browser, { viewport: phone }), await visitor(browser, { viewport: { width: 360, height: 740 } })], { edit } = await board(ally('Ashford', 40));
  const when = (x) => x.locator('#sheet [data-act=when]');
  await p.goto(`/r/${edit}`); await q.goto(`/r/${edit}`);
  await p.click('[data-act=plan]'); await expect(when(p)).toHaveText(['In 15 s', 'In 30 s', 'At a time']); await p.keyboard.press('Escape'); await done(p);
  await settings(p); for (const x of [15, 45]) await p.click(`[data-act=delay][data-secs="${x}"]`);
  await tab(p, 'board'); await p.click('[data-act=plan]'); await expect(when(p)).toHaveText(['In 30 s', 'In 45 s', 'At a time']);
  await expect(when(p).first()).toHaveAttribute('aria-pressed', 'true');                         // 15 was picked before, and it's gone
  await when(p).nth(1).click(); await p.click('[data-act=call]'); await done(p);
  const r = (await stateOf(edit)).rallies[0]; expect(Math.abs(r.open - Date.now() - 45e3)).toBeLessThan(2500);
  await settings(p); for (const x of [15, 20, 60]) await p.click(`[data-act=delay][data-secs="${x}"]`);
  await expect.poll(async () => (await stateOf(edit)).delays).toEqual([15, 20, 30, 45, 60]);
  await q.reload(); await q.click('[data-act=plan]'); await expect(when(q)).toHaveText(['15 s', '20 s', '30 s', '45 s', '60 s', 'At a time']); await flat(q);
  for (const b of await when(q).all()) expect(await b.evaluate((x) => x.scrollWidth <= x.clientWidth + 1)).toBe(true);       // all six fit on a small phone
  for (const x of [p, q]) expect(x.errors).toEqual([]);
});

test('every page has a way back to the other tools', async ({ browser }) => {
  const p = await visitor(browser), { edit, view } = await board();
  for (const to of [`/r/${edit}`, `/r/${view}`, '/rallies/']) { await p.goto(to); await expect(p.locator('#bar a[href="/"]')).toBeVisible(); }
});

test('a form keeps what you picked while the board changes behind it', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board({ type: 'group', id: 'g2', name: 'Second' }, ally('Ashford', 40));
  await p.goto(`/r/${edit}`);
  await leaders(p); await p.locator('.roll [data-act=edit]').first().click();
  await p.fill('#e-castle', '1:05'); await p.selectOption('#e-group', 'g2');
  await change(edit, ally('Brannoc', 30));
  await expect(p.locator('.box').first()).toContainText('Brannoc', { timeout: 8000 });
  await expect(p.locator('#e-group')).toHaveValue('g2');
  await p.locator('#sheet form button.primary').click();
  await expect.poll(async () => { const l = (await stateOf(edit)).allies[0]; return [l.group, l.march.castle]; }).toEqual(['g2', 65]);
});

test('two commanders: each sees what the other does, and neither loses their place', async ({ browser }) => {
  const { edit, view } = await board(ally('Ashford', 40), ally('Brannoc', 30), foe('Vex', 50));
  const [a, b, w] = [await visitor(browser), await visitor(browser, { viewport: phone }), await visitor(browser, { viewport: phone })];
  await a.goto(`/r/${edit}`); await b.goto(`/r/${edit}`); await w.goto(`/r/${view}`);
  await tab(b, 'leaders'); await b.click('[data-act=roster][data-id=enemy]');
  await b.fill('#enemy-name', 'Half typed');
  await call(a);
  await expect(w.locator('.rows')).toContainText('Ashford', { timeout: 8000 });
  await change(edit, foe('Orm', 20));
  await expect(b.locator('.foes')).toContainText('Orm', { timeout: 8000 });
  await expect(b.locator('#enemy-name')).toHaveValue('Half typed');
  await expect(w.locator('[data-act=plan],[data-act=spot],[data-act=adjust],[data-act=cancel],[data-act=share]')).toHaveCount(0);       // watching only
  for (const p of [a, b, w]) expect(p.errors).toEqual([]);
});

test('cancel and undo', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board(ally('Ashford', 40), ally('Brannoc', 30));
  await change(edit, { type: 'call', id: 'c1', target: 'castle', group: 'g1', leaders: ['Ashford', 'Brannoc'], mode: 'open', at: Date.now() + 20000 });
  await p.goto(`/r/${edit}`);
  await p.click('.call .line'); await p.locator('[data-act=cancel]').first().click();
  await expect(p.locator('.rows')).toHaveCount(0);
  await p.click('[data-act=undo]');
  await expect(p.locator('.rows')).toContainText('Brannoc');
  await expect.poll(async () => (await (await fetch(`http://127.0.0.1:4174/api/rallies/b/${edit}`)).json()).state.rallies.length).toBe(2);
});

test('landing at a set time, sitting a leader out, and a time that is too soon', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board(ally('Ashford', 40), ally('Brannoc', 30), ally('Newcomer', 10, { march: {} }));
  await p.goto(`/r/${edit}`);
  await p.click('[data-act=plan]');
  await expect(p.locator('.opts [data-id=Newcomer]')).toContainText('add a march time');
  await p.click('[data-act=when][data-id=at]'); await p.click('[data-act=mode][data-id=land]');
  const soon = new Date(Date.now() + 200e3).toISOString().slice(11, 19);
  await p.fill('#at', soon);
  await expect(p.locator('[data-act=call]')).toBeDisabled();
  await expect(p.locator('.go')).toContainText('too soon');
  const land = new Date(Date.now() + 600e3).toISOString().slice(11, 19);
  await p.fill('#at', land.replace(/:/g, ''));                                                   // digits are enough
  await p.click('[data-act=own][data-id=Ashford]');
  await p.click('[data-act=call]');
  await expect.poll(() => chat(p)).toContain(`Lands ${land}`);
  expect(await chat(p)).not.toContain('Ashford');
});

test('changes made offline show at once and are sent when the connection is back', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board(ally('Ashford', 40));
  await p.goto(`/r/${edit}`);
  await leaders(p, true);
  await p.context().setOffline(true);
  await p.fill('#ally-name', 'Offline'); await p.fill('#ally-march', '33'); await p.press('#ally-march', 'Enter');
  await expect(p.locator('.roll').first()).toContainText('Offline');
  await expect(p.locator('.status').first()).toContainText('Offline');
  await p.context().setOffline(false);
  await expect.poll(async () => (await (await fetch(`http://127.0.0.1:4174/api/rallies/b/${edit}`)).json()).state.allies.map((l) => l.name), { timeout: 15000 }).toEqual(['Ashford', 'Offline']);
  await expect(p.locator('.status').first()).not.toContainText('Offline');
});

test('a phone whose clock is wrong still shows the right time and calls at the right time', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board(ally('Ashford', 40));
  await p.addInitScript(() => { const real = Date.now; Date.now = () => real() - 97_000; });       // a minute and a half slow
  await p.goto(`/r/${edit}`);
  await expect.poll(async () => { const d = Math.abs(await clockOf(p) - secs(new Date().toISOString().slice(11, 19))); return Math.min(d, 86400 - d); }).toBeLessThanOrEqual(1);
  await call(p, '30');
  await expect.poll(async () => { const r = (await (await fetch(`http://127.0.0.1:4174/api/rallies/b/${edit}`)).json()).state.rallies[0]; return r && Math.round((r.open - Date.now()) / 1000); }).toBeGreaterThan(26);
});

test('replacing the commander link keeps this page working and says the old one is dead', async ({ browser }) => {
  const [p, old] = [await visitor(browser), await visitor(browser)], { edit } = await board(ally('Ashford', 40));
  await p.goto(`/r/${edit}`); await old.goto(`/r/${edit}`);
  await settings(p);
  await p.click('[data-act=replace][data-id=edit]'); await p.click('[data-act=replace][data-id=edit]');
  await expect(p).not.toHaveURL(new RegExp(edit));
  await expect(old.locator('h1')).toHaveText('This link stopped working', { timeout: 8000 });
  await p.click('[data-act=roster][data-id=ally]'); await leaders(p, true);
  await p.fill('#ally-name', 'After'); await p.press('#ally-name', 'Enter');
  await p.reload();
  await expect(p.locator('.roll').first()).toContainText('After');
});

test('replacing the commander link survives this page asking for the board on the old link meanwhile', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board(ally('Ashford', 40));
  await p.goto(`/r/${edit}`);
  // the server has already swapped the link, but the answer takes five seconds to get here
  await p.route('**/links', async (route) => { const res = await route.fetch(); await new Promise((r) => setTimeout(r, 5000)); await route.fulfill({ response: res }); });
  await settings(p);
  await p.click('[data-act=replace][data-id=edit]'); await p.click('[data-act=replace][data-id=edit]');
  await expect(p).not.toHaveURL(new RegExp(edit), { timeout: 9000 });
  await p.click('[data-act=roster][data-id=ally]'); await leaders(p, true);
  await p.fill('#ally-name', 'After'); await p.press('#ally-name', 'Enter');
  await expect.poll(async () => (await stateOf(new URL(p.url()).pathname.slice(3))).allies.length).toBe(2);
  expect(p.errors).toEqual([]);
});

test('a board that fails to load keeps trying', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board(ally('Ashford', 40));
  await p.route('**/api/rallies/**', (route) => route.abort());
  await p.goto(`/r/${edit}`);
  await expect(p.locator('h1')).toHaveText('The board didn\u2019t load');
  await p.unroute('**/api/rallies/**');
  await expect(p.locator('h1')).toHaveText('Test board', { timeout: 8000 });
});

test('on a phone the clock is always in sight and nothing scrolls sideways', async ({ browser }) => {
  const p = await visitor(browser, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true }), long = 'Wwwwwwwwwwww Mmmmmmmmmmm';
  const { edit } = await board({ type: 'towers', on: true }, ally(long, 40, { march: { castle: 40, north: 700 } }), ...['B', 'C', 'D'].map((n, i) => ally(n, 20 + i)), foe('Vex', 50), foe(`${long.slice(1)}`, 60), foe('Orm', 10), foe('Ulf', 5), foe('Zed', 25));
  await change(edit, { type: 'call', id: 'c1', target: 'castle', group: 'g1', leaders: [idOf(long), 'B', 'C', 'D'], mode: 'open', at: Date.now() + 9000 }, { type: 'track', id: 't1', target: 'castle', leader: 'Vex', leaves: Date.now() + 4000 },
    { type: 'track', id: 't2', target: 'castle', leader: idOf(long.slice(1)), leaves: Date.now() + 290e3 }, { type: 'track', id: 't3', target: 'castle', leader: 'Orm', leaves: Date.now() + 60e3 }, { type: 'track', id: 't4', target: 'castle', leader: 'Ulf', leaves: Date.now() + 1000 });
  await p.goto(`/r/${edit}`);
  const check = async () => { await flat(p); expect(await clockInSight(p)).toBe(true); };
  await expect(p.locator('.rows')).toBeVisible(); await check();
  await p.locator('.rows [data-act=adjust]').first().click(); await check(); await p.keyboard.press('Escape');
  await done(p);
  await p.click('[data-act=plan]'); await check(); await p.click('[data-act=when][data-id=at]'); await check(); await p.locator('[data-act=own]').first().click(); await check();
  await p.keyboard.press('Escape'); await done(p);
  await p.click('[data-act=spot]'); await check(); await p.locator('.names button').first().click(); await check(); await save(p); await done(p); await check();
  await tab(p, 'leaders'); await p.click('[data-act=adding]'); await check(); await p.locator('[data-act=sel]').first().click(); await check();
  await p.evaluate(() => scrollTo(0, 1e5)); await check();
  await p.locator('.roll [data-act=edit]').first().click(); await check(); await p.keyboard.press('Escape'); await done(p);
  await p.click('[data-act=roster][data-id=enemy]'); await check();
  await tab(p, 'settings'); await check();
  await tab(p, 'board'); await p.click('[data-act=watch][data-id=north]'); await check();
  expect(p.errors).toEqual([]);
});

/* ---------- over the game: a small window, and the home screen icon ---------- */

const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Mobile Safari/537.36';
const onAndroid = (viewport) => ({ viewport, screen: { width: 412, height: 915 }, isMobile: true, hasTouch: true, userAgent: ANDROID });
// The window changes and the screen doesn't, as when a bubble opens or the keyboard comes up
const resize = async (p, height) => { p.cdp ||= await p.context().newCDPSession(p); await p.cdp.send('Emulation.setDeviceMetricsOverride', { width: 412, height, deviceScaleFactor: 1, mobile: true, screenWidth: 412, screenHeight: 915 }); };
const isMini = (p) => expect(p.locator('[data-part=mini]')).toBeVisible();
const isFull = async (p) => { await expect(p.locator('[data-part=war]')).toBeVisible(); await expect(p.locator('[data-part=mini]')).toHaveCount(0); };

test('a small floating window gets the mini view by itself, and typing never switches it', async ({ browser }) => {
  const p = await visitor(browser, onAndroid({ width: 412, height: 780 })), { edit } = await board(ally('Ashford', 40), foe('Vex', 52));
  await p.goto(`/r/${edit}`); await isFull(p);                                                   // a normal browser window
  await resize(p, 600); await isMini(p);                         // a bubble
  await resize(p, 780); await isFull(p);
  await settings(p); await p.locator('#title').focus();
  await resize(p, 430); await p.waitForTimeout(1500); await isFull(p);      // that's the keyboard
  await resize(p, 780); await p.locator('#title').blur(); await p.waitForTimeout(900); await isFull(p);
  expect(p.errors).toEqual([]);
});

for (const [width, height] of [[412, 600], [300, 430], [240, 400]]) {
  test(`the mini view does the whole job at ${width} by ${height}: call, track, correct and copy`, async ({ browser }) => {
    const p = await visitor(browser, onAndroid({ width, height })), { edit } = await board(ally('Ashford', 40), ally('Brannoc', 28), foe('Vex', 52));
    const fits = async () => { expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width); expect(await clockInSight(p)).toBe(true); };
    await p.goto(`/r/${edit}`); await isMini(p); await fits();
    await p.click('[data-act=spot]'); await fits(); await expect(p.locator('.acts .primary')).toBeInViewport({ ratio: 0.95 });
    await left(p, 'rally').fill('90'); await p.locator('.names button').first().click(); await save(p); await done(p);
    await expect(p.locator('.glance .enemy')).toContainText('Vex'); await expect(p.locator('.glance .enemy')).toContainText('until they hit'); await fits();
    await p.click('[data-act=plan]'); await fits(); await expect(p.locator('[data-act=call]')).toBeInViewport({ ratio: 0.95 });
    await p.click('[data-act=call]'); await done(p);
    await expect(p.locator('.glance .ally')).toContainText('until Ashford opens'); await fits();
    expect(await chat(p)).toContain('Ashford');
    await p.click('[data-act=copyEta]'); await expect.poll(() => chat(p)).toMatch(/Enemy rallies on the castle.*Vex/s);
    await p.locator('.rows .foe .line').click(); await left(p, 'march').fill('41'); await save(p); await done(p);
    await expect.poll(async () => (await stateOf(edit)).enemies[0].march).toEqual({ castle: 41 });
    expect(p.errors).toEqual([]);
  });
}

test('in the mini view a leader picks their name once and sees when to open', async ({ browser }) => {
  const w = await visitor(browser, onAndroid({ width: 360, height: 460 })), { edit, view } = await board(ally('Ashford', 40), ally('Brannoc', 28)), mine = w.locator('.glance .ally');
  await w.goto(`/r/${view}`); await isMini(w);
  await expect(w.locator('.quick, #nav')).toHaveCount(0);                                        // a watcher has nothing to launch
  await w.locator('.glance select').selectOption({ label: 'Brannoc' }); await expect(mine).toContainText('no rally');
  await change(edit, { type: 'call', id: 'c1', target: 'castle', group: null, leaders: ['Ashford', 'Brannoc'], mode: 'open', at: Date.now() + 1000 });      // Brannoc marches 12 s less, so opens 12 s later
  await expect(mine).toContainText('until you open', { timeout: 8000 }); await expect(mine).toHaveClass(/near/);
  await w.reload(); await expect(w.locator('.glance select')).toHaveValue('Brannoc');            // remembered on this phone
  await expect(mine).toContainText('Now', { timeout: 16000 }); await expect(mine).toContainText('open your rally');
  await expect(mine).toContainText('until you march', { timeout: 8000 }); await expect(mine).toContainText('4:5');
  expect(w.errors).toEqual([]);
});

test('with towers on, the mini view says which target each rally is for and launches on the one you pick', async ({ browser }) => {
  const p = await visitor(browser, onAndroid({ width: 320, height: 520 })), { edit } = await board({ type: 'towers', on: true }, ally('Ashford', 40, { march: { castle: 40, north: 31 } }), foe('Vex', 52));
  await change(edit, { type: 'track', id: 't1', target: 'south', leader: 'Vex', leaves: Date.now() + 90e3 });
  await p.goto(`/r/${edit}`); await isMini(p);
  await expect(p.locator('.glance .enemy')).toContainText('South Tower, march ?'); await expect(p.locator('.rows')).toContainText('South Tower');
  await change(edit, { type: 'track', id: 't2', target: 'south', leader: 'Vex', leaves: Date.now() + 90e3, march: 20 }); await expect(p.locator('.glance .enemy')).toContainText('hits South Tower', { timeout: 8000 });
  await p.locator('.dock select').selectOption({ label: 'North Tower' });
  await p.click('[data-act=spot]'); await expect(p.locator('#sheet')).toContainText('North Tower'); await save(p); await done(p);
  await expect.poll(async () => (await stateOf(edit)).rallies.map((x) => x.target).sort()).toEqual(['north', 'south']);
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(p.errors).toEqual([]);
});

test('the mini view can be switched on by hand, and one look at the full board doesn’t switch it off for good', async ({ browser }) => {
  const p = await visitor(browser, onAndroid({ width: 412, height: 780 })), { edit, view } = await board();
  await p.goto(`/r/${edit}`); await settings(p); await p.click('[data-act=mini]'); await isMini(p);
  await p.reload(); await isMini(p);                                                             // remembered
  await p.click('[data-act=full]'); await isFull(p); await p.reload(); await isFull(p);
  // in a bubble it comes back next time, and a trip to another page returns to it
  await resize(p, 560); await isMini(p);
  await p.click('[data-act=tab]'); await expect(p.locator('#ally-name')).toBeFocused(); await tab(p, 'board'); await isMini(p);
  await p.click('[data-act=full]'); await isFull(p); await p.reload(); await isMini(p);
  // people who only watch get there from the board
  await resize(p, 780); await p.goto(`/r/${view}`); await isFull(p);
  await p.click('[data-act=floatHelp]'); await expect(p.locator('#sheet')).toContainText('Bubble'); await p.click('#sheet [data-act=mini]'); await isMini(p);
  expect(p.errors).toEqual([]);
});

test('the home screen icon opens the last board, and the browser accepts it as an app', async ({ browser }) => {
  const p = await visitor(browser, onAndroid({ width: 412, height: 780 })), a = await board(), b = await board();
  await p.goto('/rallies/?app'); await expect(p.locator('#title')).toBeVisible();                // no board yet, so it offers to make one
  await p.goto(`/r/${a.edit}`); await isFull(p); await p.goto(`/r/${b.view}`); await isFull(p);
  const href = await p.locator('link[rel=manifest]').getAttribute('href'), res = await p.request.get(href), m = await res.json();
  expect(res.headers()['content-type']).toContain('application/manifest+json');
  for (const i of m.icons) expect((await p.request.get(i.src)).headers()['content-type']).toBe('image/png');
  for (const path of [m.start_url, `/r/${a.edit}`]) expect(path.startsWith(m.scope)).toBe(true);   // board links from chat open in it too
  await p.goto(m.start_url); await p.waitForURL(`**/r/${b.view}`);
  const cdp = await p.context().newCDPSession(p), { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  expect(installabilityErrors.filter((e) => e.errorId !== 'in-incognito')).toEqual([]);
  // iPhones open the page that was added, so they get no manifest
  const i = await visitor(browser, { viewport: { width: 390, height: 660 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1' });
  await i.goto(`/r/${a.edit}`); await settings(i); await expect(i.locator('link[rel=manifest]')).toHaveCount(0); await expect(i.locator('[data-part=s-float]')).toContainText('tap Share');
  expect(p.errors).toEqual([]);
});

test('every timer changes on the same beat as the UTC clock, whenever the enemy was added', async ({ browser }) => {
  const p = await visitor(browser, onAndroid({ width: 412, height: 600 })), { edit } = await board(ally('Ashford', 40), foe('Vex', 52), foe('Orm', 30));
  await p.goto(`/r/${edit}`); await isMini(p);
  for (const [name, part] of [['Vex', 350], ['Orm', 780]]) {                                     // tapped at two different points within a second
    await p.waitForFunction((x) => Math.abs((Date.now() % 1000) - x) < 60, part, { polling: 20 });
    await p.click('[data-act=spot]'); await p.locator('.names button', { hasText: name }).click(); await save(p); await done(p);
  }
  await call(p, '30'); await done(p);
  // an older copy of the page may still send fractions, and those are dropped too
  await change(edit, { type: 'track', id: 't9', target: 'castle', leader: 'x9', name: 'Late', leaves: Date.now() + 100123 });
  await expect(p.locator('.rows')).toContainText('Late', { timeout: 8000 });
  expect((await stateOf(edit)).rallies.map((r) => r.open % 1000)).toEqual([0, 0, 0, 0]);
  const beats = await p.evaluate(() => new Promise((done) => {
    const at = {}, watch = new MutationObserver((list) => { for (const m of list) { const el = (m.target.nodeType === 3 ? m.target.parentElement : m.target).closest('[data-clock],[data-until]'); if (el) (at[el.dataset.until || 'utc'] ||= []).push(performance.now()); } });
    watch.observe(document.body, { subtree: true, childList: true, characterData: true });
    setTimeout(() => { watch.disconnect(); done(at); }, 4300);
  }));
  const utc = beats.utc; delete beats.utc;
  expect(utc.length).toBeGreaterThanOrEqual(4); expect(Object.keys(beats).length).toBeGreaterThanOrEqual(5);
  for (const times of Object.values(beats)) for (const t of times) expect(Math.min(...utc.map((u) => Math.abs(u - t)))).toBeLessThan(40);
  expect(p.errors).toEqual([]);
});

/* ---------- the clock stays right, and an idle page does next to nothing ---------- */

// The test server and this test share a clock, so that's the real time. The page's own can be set wrong with window.shift.
const wrongClock = (p, ms) => p.addInitScript((off) => { const real = Date.now.bind(Date); window.realNow = real; window.shift = off; Date.now = () => real() + window.shift; }, ms);
// How far into a real second the UTC clock changes, and whether it says the right one, over a few seconds
const ticks = (p) => p.evaluate(() => new Promise((done) => {
  const out = [], el = document.querySelector('[data-clock]'), watch = new MutationObserver(() => { const t = window.realNow(), [h, m, s] = el.textContent.split(':').map(Number), day = Math.floor(t / 1000) % 86400; out.push({ late: t % 1000, off: h * 3600 + m * 60 + s - day }); });
  watch.observe(el, { childList: true, characterData: true, subtree: true });
  setTimeout(() => { watch.disconnect(); done(out); }, 3300);
}));

test('the clock is right whatever the phone thinks, and stays right when the phone’s clock is changed', async ({ browser }) => {
  const p = await visitor(browser, onAndroid({ width: 412, height: 780 })), { edit } = await board(foe('Vex', 52));
  await change(edit, { type: 'track', id: 't1', target: 'castle', leader: 'Vex', leaves: Date.now() + 200e3 });
  await wrongClock(p, 187654); await p.goto(`/r/${edit}`); await p.waitForTimeout(800);          // three minutes fast
  const right = async () => { const seen = await ticks(p); expect(seen.length).toBeGreaterThanOrEqual(3); for (const x of seen) { expect(x.off).toBe(0); expect(x.late).toBeLessThan(150); } };
  await right();
  for (const jump of [-4321, 65432]) {                                                           // corrected backwards, then forwards
    await p.evaluate((ms) => { window.shift += ms; }, jump); await p.waitForTimeout(1800);
    await right();
    const left = await p.evaluate(() => { const [m, s] = document.querySelector('.rows .eta .n').textContent.split(':').map(Number); return m * 60 + s; });
    expect(Math.abs(left - (await landing(edit) - Date.now()) / 1000)).toBeLessThan(1.3);        // and so are the countdowns
  }
  expect(p.errors).toEqual([]);
});

test('a board nobody can see stops working, and is up to date the moment it’s back', async ({ browser }) => {
  const p = await visitor(browser, onAndroid({ width: 412, height: 600 })), { edit } = await board(foe('Vex', 52)), show = (yes) => p.evaluate((on) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => !on }); document.dispatchEvent(new Event('visibilitychange')); }, yes);
  await change(edit, { type: 'track', id: 't1', target: 'castle', leader: 'Vex', leaves: Date.now() + 200e3 });
  await p.goto(`/r/${edit}`); await isMini(p); await show(false);
  const read = () => p.locator('[data-clock]').textContent(), was = await read(); await p.waitForTimeout(2500); expect(await read()).toBe(was);
  await change(edit, { type: 'track', id: 't2', target: 'castle', leader: 'x2', name: 'Orm', leaves: Date.now() + 100e3 });
  await show(true); expect(await read()).not.toBe(was); await expect(p.locator('.rows')).toContainText('Orm', { timeout: 1500 });
  expect(p.errors).toEqual([]);
});

// Skips ahead and counts what a page asks the server meanwhile: during() counts questions about the board, any() counts clock checks too.
const counted = async (p) => {
  let board = 0, all = 0; await p.clock.install(); p.on('request', (q) => { if (/\/api\/rallies\//.test(q.url())) { all++; if (/\/rallies\/b\//.test(q.url())) board++; } });
  const skip = async (ms) => { await p.clock.fastForward(ms); await p.waitForTimeout(500); };
  return { during: async (ms) => { const was = board; await skip(ms); return board - was; }, any: async (ms) => { const was = all; await skip(ms); return all - was; } };
};
const MIN = 60e3;
// A rally planned for hours from now. Skipping ahead moves the page's clock and not the server's, so one that's out now would look long gone.
const planned = () => ({ type: 'call', id: 'c1', target: 'castle', group: 'g1', leaders: ['Ashford'], mode: 'open', at: Date.now() + 11 * 60 * MIN });

test('a page nobody uses asks less and less, then pauses, and one tap brings it back', async ({ browser }) => {
  const p = await visitor(browser, { viewport: phone }), { edit, view } = await board(ally('Ashford', 40)), ask = await counted(p), status = p.locator('.status'), note = p.locator('.cutoff');
  await p.goto(`/r/${view}`); await expect(status).toHaveText('Watch only'); await p.waitForTimeout(800);
  expect(await ask.during(5100)).toBe(1);                                                        // every 5 seconds without instant updates
  await ask.during(10 * MIN); expect(await ask.during(27e3)).toBe(0); expect(await ask.during(3500)).toBe(1);      // quiet now: every 30
  await change(edit, { type: 'track', id: 't1', target: 'castle', leader: 'x1', name: 'Vex', leaves: Date.now() + 200e3 });
  await ask.during(30500); await expect(p.locator('.rows')).toContainText('Vex'); expect(await ask.during(5100)).toBe(1);      // something happened, so it's back to every 5
  // it never pauses with a rally on the board
  await change(edit, planned()); await ask.during(5100); await ask.during(190 * MIN); await ask.during(31e3); await expect(status).toHaveText('Watch only'); await expect(note).toHaveCount(0);
  await change(edit, { type: 'cancel', ids: (await stateOf(edit)).rallies.map((x) => x.id) }); await ask.during(31e3); await expect(p.locator('.rows')).toHaveCount(0); await expect(note).toHaveCount(0);
  await ask.during(181 * MIN); await expect(status).toHaveText('Paused'); await expect(note).toContainText('Tap anywhere to reconnect');
  expect(await ask.any(60 * MIN)).toBe(0); expect(await ask.any(600 * MIN)).toBe(0);
  await change(edit, { type: 'track', id: 't2', target: 'castle', leader: 'x2', name: 'Orm', leaves: Date.now() + 200e3 });
  await note.click(); await expect(note).toHaveCount(0); await expect(status).toHaveText('Watch only'); await expect(p.locator('.rows')).toContainText('Orm', { timeout: 2000 });
  expect(await ask.during(5100)).toBe(1); await flat(p);
  expect(p.errors).toEqual([]);
});

test('a paused page comes back by itself when you return to it, and works if the first tap is a button', async ({ browser }) => {
  for (const back of ['return', 'button']) {
    const p = await visitor(browser, { viewport: phone }), { edit } = await board(ally('Ashford', 40)), ask = await counted(p), note = p.locator('.cutoff');
    await p.goto(`/r/${edit}`); await p.locator('.quick').waitFor(); await ask.during(181 * MIN); await ask.during(31e3); await expect(note).toBeVisible();
    await change(edit, { type: 'track', id: 't1', target: 'castle', leader: 'x1', name: 'Vex', leaves: Date.now() + 200e3 });
    if (back === 'return') await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    else { await p.click('[data-act=spot]'); await expect(p.locator('#sheet')).toContainText('Enemy opened a rally'); }
    await expect(note).toHaveCount(0); await expect(p.locator('.rows')).toContainText('Vex', { timeout: 2000 });
    expect(p.errors).toEqual([]);
  }
});

test('with instant updates a quiet page hardly asks, still hears news at once, and a blocked connection is tried less and less', async ({ browser }) => {
  const go = async (onSocket) => {
    const p = await visitor(browser, { viewport: phone }), b = await board(ally('Ashford', 40)), ask = await counted(p), tries = { n: 0 };
    await p.route(`**/api/rallies/b/${b.view}*`, async (r) => { const a = await r.fetch(), j = await a.json(); await r.fulfill({ response: a, json: { ...j, live: true } }); });
    await p.routeWebSocket(/\/live$/, (ws) => { tries.n++; onSocket(ws, tries); });
    await p.goto(`/r/${b.view}`); await expect(p.locator('.status')).toHaveText('Watch only'); await p.waitForTimeout(1200);
    return { p, ask, tries, ...b };
  };
  const a = await go((ws, t) => { t.ws = ws; ws.onMessage((m) => { if (m === 'ping') ws.send('pong'); }); });
  await expect(a.p.locator('.status')).toHaveClass(/ok/); await a.ask.during(3 * MIN); expect(await a.ask.any(50e3)).toBe(0);
  await a.ask.during(10 * MIN); await a.ask.during(1 * MIN); expect(await a.ask.any(8 * MIN)).toBe(0); expect(a.tries.n).toBe(1);
  const { version, state } = await change(a.edit, planned());
  a.tries.ws.send(JSON.stringify({ version, state, now: Date.now() })); await expect(a.p.locator('.rows')).toContainText('Ashford', { timeout: 1000 });      // told, not asked
  // blocked: the waits double up to a minute, and a page nobody can see doesn't try at all
  const b = await go((ws) => ws.close());
  for (let i = 0; i < 8; i++) await b.ask.during(61e3);
  const was = b.tries.n; for (let i = 0; i < 6; i++) await b.ask.during(20e3);
  expect(b.tries.n - was).toBeLessThanOrEqual(3);
  await b.p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  const hid = b.tries.n; for (let i = 0; i < 4; i++) expect(await b.ask.any(61e3)).toBe(0); expect(b.tries.n).toBe(hid);
  for (const x of [a.p, b.p]) expect(x.errors).toEqual([]);
});

test('opening a board asks for it once, and shows it before the clock checks are done', async ({ browser }) => {
  const p = await visitor(browser), { edit } = await board(ally('Ashford', 40)), asked = [];
  p.on('request', (q) => { if (/\/api\/rallies\/b\//.test(q.url())) asked.push(q.url()); });
  await p.route('**/api/rallies/time', async (r) => { await new Promise((x) => setTimeout(x, 4000)); r.continue().catch(() => {}); });
  await p.goto(`/r/${edit.toLowerCase()}`); await expect(p.locator('.roll')).toContainText('Ashford', { timeout: 2500 });
  expect(asked.length).toBe(1);
  // half-typed text is still there after a look at another page
  const q = await visitor(browser, { viewport: phone }); await q.goto(`/r/${edit}`); await leaders(q, true); await q.fill('#ally-name', 'Brann'); await tab(q, 'board'); await expect(q.locator('.quick')).toBeVisible(); await tab(q, 'leaders');
  await expect(q.locator('#ally-name')).toHaveValue('Brann');
  for (const x of [p, q]) expect(x.errors).toEqual([]);
});

/* ---------- "Join FAE!" now and then ---------- */

const eager = (p) => p.addInitScript(() => { Math.random = () => 0; });                          // always greets you, as soon as it may
const settled = (p) => p.waitForFunction(() => document.documentElement.style.getPropertyValue('--bar') === `${document.getElementById('bar').offsetHeight}px`);      // the page has measured its own bar
const places = async (p) => { await settled(p); return p.evaluate(() => [...document.querySelectorAll('.rows > li, .quick, .glance, .full, .field')].map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); })); };

test('the sprite says his line in empty space, moves nothing, lets taps through and leaves again', async ({ browser }) => {
  for (const viewport of [{ width: 412, height: 600 }, { width: 412, height: 780 }]) {
    const p = await visitor(browser, onAndroid(viewport)), { edit } = await board(foe('Vex', 52)), sprite = p.locator('.adspace .sprite'), says = p.locator('.says');
    await change(edit, { type: 'track', id: 't1', target: 'castle', leader: 'Vex', leaves: Date.now() + 200e3 });
    await eager(p); await p.goto(`/r/${edit}`); await expect(p.locator('.rows')).toContainText('Vex'); await expect(sprite).toBeHidden();
    const was = await places(p);
    await expect(says).toBeVisible({ timeout: 6000 }); await expect(says).toHaveText('Love the tools? Want more? Join FAE!'); await p.waitForTimeout(1500);
    expect(await places(p)).toEqual(was);
    const at = await sprite.boundingBox(), rows = await p.locator('.field').boundingBox(), dock = await p.locator('.quick').boundingBox();
    expect(at.y).toBeGreaterThanOrEqual(rows.y + rows.height); expect(at.y + at.height).toBeLessThanOrEqual(dock.y + 1); expect(at.x).toBeGreaterThanOrEqual(0);
    expect(await p.evaluate(([x, y]) => !document.elementFromPoint(x, y).closest('.adspace'), [at.x + at.width - 30, at.y + 40])).toBe(true);
    await expect(sprite).toBeHidden({ timeout: 12000 });
    expect(p.errors).toEqual([]);
  }
});

test('he’s gone the moment a form opens, and doesn’t come while one is open or a rally is about to land', async ({ browser }) => {
  const p = await visitor(browser, onAndroid({ width: 412, height: 600 })), { edit } = await board(ally('Ashford', 40), foe('Vex', 52)), space = p.locator('.adspace');
  await eager(p); await p.goto(`/r/${edit}`); await expect(p.locator('.sprite')).toBeVisible({ timeout: 6000 });
  await p.click('[data-act=plan]'); await expect(p.locator('.sprite')).toBeHidden({ timeout: 200 }); await p.keyboard.press('Escape'); await done(p);
  // on a fresh page, with the form open before he would have come
  const q = await visitor(browser, onAndroid({ width: 412, height: 600 })); await eager(q); await q.goto(`/r/${edit}`); await q.click('[data-act=spot]');
  await q.waitForTimeout(5000); await expect(q.locator('.adspace')).not.toHaveClass(/big|small/); await q.keyboard.press('Escape');
  await expect(q.locator('.adspace')).toHaveClass(/big/, { timeout: 4000 });
  // an enemy lands within 20 seconds, so this is no time for it
  await change(edit, { type: 'track', id: 't1', target: 'castle', leader: 'Vex', leaves: Date.now() - 36e3 });
  await expect(q.locator('.adspace')).not.toHaveClass(/big|small/, { timeout: 5000 });
  const w = await visitor(browser, onAndroid({ width: 412, height: 600 })); await eager(w); await w.goto(`/r/${edit}`); await expect(w.locator('.rows')).toContainText('Vex');
  await w.waitForTimeout(4000); await expect(w.locator('.adspace')).not.toHaveClass(/big|small/);
  for (const x of [p, q, w]) expect(x.errors).toEqual([]);
});

test('with no room for him it’s a small label: in the bar of the mini view, under the list otherwise', async ({ browser }) => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
  for (const [viewport, where] of [[{ width: 360, height: 430 }, '.bar .ad'], [{ width: 412, height: 780 }, '.adspace .ad']]) {
    const p = await visitor(browser, onAndroid(viewport)), { edit } = await board(...names.map((n, i) => foe(n, 30 + i)));
    await change(edit, ...names.map((n, i) => ({ type: 'track', id: `t${n}`, target: 'castle', leader: n, leaves: Date.now() + 150e3 + i * 9e3 })));
    await eager(p); await p.goto(`/r/${edit}`); await expect(p.locator('.rows > li')).toHaveCount(9); const was = await places(p);
    await expect(p.locator(where)).toBeVisible({ timeout: 6000 }); await expect(p.locator('.sprite')).toBeHidden(); expect(await places(p)).toEqual(was);
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    expect(p.errors).toEqual([]);
  }
});

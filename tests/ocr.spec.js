// Read a screenshot (experimental): real OCR in the browser on screenshots in tests/fixtures. The troops and Rally
// Bonus ones are the guide's screenshots at several sizes and crops; My Damage History is a stand-in with made-up
// names, because the real screen shows players' names. history-real-* are two real screenshots with the names
// painted over with made-up ones (one with a ø) and the avatars blurred; the damage numbers are as the game showed them.
const { test, expect } = require('@playwright/test');
const { open, guild, tab, saved } = require('./helpers');
const path = require('path');
test.setTimeout(90000);
const NAMES = ['Aldric', 'Brannoc', 'Corvina', 'Dagny', 'Eldric', 'Fenna', 'Gorm', 'Hilde'];
const state = () => { const g = guild(); g.leaders = g.leaders.map((l, i) => ({ ...l, name: NAMES[i] })); g.meName = 'Nines'; return g; };

async function readShots(page, mode, files) {
  await page.click(`[data-ocr=${mode}]`);                 // the guide to which screenshots opens first
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#ocrPick')]);
  await fc.setFiles(files.map(f => path.join(__dirname, 'fixtures', f)));
  await expect(page.locator('#ocrDlg')).toBeVisible();
  await page.waitForFunction(() => !document.querySelector('#ocrBody .ocrbar'), null, { timeout: 80000 });
}
// each row of the review: its values, and whether it asks for a check
// (in the order they were read: My Damage History lists the hits to check first)
const reviewRows = page => page.$$eval('#ocrBody .ocrrow', rs => rs.map((r, k) => ({
  vals: [...r.querySelectorAll('select,input')].map(e => e.tagName === 'SELECT' ? e.selectedOptions[0].textContent : e.value),
  label: (r.querySelector('label') || {}).textContent || '', unsure: r.classList.contains('unsure'),
  chk: !!r.querySelector('.chk'), i: +((r.querySelector('[data-i]') || {}).dataset || {}).i || 0, k })).sort((a, b) => a.i - b.i || a.k - b.k));

test('troops from a screenshot: every count read, checked in a dialog, then put into Troops', async ({ page }) => {
  await open(page, state());
  await expect(page.locator('[data-ocr=troops] .exp')).toHaveText('Experimental');
  await readShots(page, 'troops', ['troops-small.webp']);
  await expect(page.locator('#ocrDlg .ocrtop .exp')).toHaveText('Experimental');
  await expect(page.locator('.ocrpriv')).toHaveText('Screenshots are read on this device and never uploaded.');
  const rows = (await reviewRows(page)).map(r => r.vals.join(' '));
  expect(rows).toEqual(['T10 Cavalry 125', 'T9 Infantry 162,014', 'T9 Cavalry 133,340', 'T9 Archers 287,196', 'T5 Archers 125']);
  await page.click('#ocrUse');
  await expect(page.locator('#ocrDlg')).toBeHidden();
  const t = (await saved(page)).profiles.T.troops;
  expect([t.inf[8], t.cav[8], t.arc[8], t.cav[9], t.arc[4], t.inf[9]]).toEqual([162014, 133340, 287196, 125, 125, 0]);
  await expect(page.locator('.ocrdone b')).toHaveText('The planner filled in your troops from 1 screenshot.');
  await expect(page.locator('#tr-inf-9')).toHaveClass(/justset/);
  await page.click('.ocrdone button');
  await expect(page.locator('.ocrdone')).toHaveCount(0);
  expect((await saved(page)).profiles.T.troops).toEqual(state().troops);
});

test('a troop whose portrait runs into its tier word is still read: the tier comes from a second look at that strip', async ({ page }) => {
  // troops-archer: a real Troops Preview with the counts swapped for made-up ones; "Apex" before Archer merges with the portrait
  await open(page, state());
  const need = await page.evaluate(async (b64) => {
    const { OCR, parseTroops } = window.__plannerTest.ocr;
    const r = await OCR.read(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/webp' }));
    return parseTroops(r.a).need.map(x => x.t);
  }, require('fs').readFileSync(path.join(__dirname, 'fixtures', 'troops-archer.webp')).toString('base64'));
  expect(need).toEqual(['arc']);
  await readShots(page, 'troops', ['troops-archer.webp']);
  expect((await reviewRows(page)).map(r => r.vals.join(' '))).toEqual(['T10 Infantry 391,205', 'T10 Cavalry 268,451', 'T10 Archers 140,936']);
});

for (const [file, want] of [['troops-large.webp', 5], ['troops-crop.webp', 2]]) {
  test(`troops from a ${file.includes('crop') ? 'cropped' : 'large'} screenshot read the same counts`, async ({ page }) => {
    await open(page, state());
    await readShots(page, 'troops', [file]);
    const rows = await reviewRows(page);
    expect(rows.length).toBe(want);
    const truth = { 'T10 Cavalry': '125', 'T9 Infantry': '162,014', 'T9 Cavalry': '133,340', 'T9 Archers': '287,196', 'T5 Archers': '125' };
    for (const r of rows) expect(r.vals[2]).toBe(truth[r.vals[0] + ' ' + r.vals[1]]);
  });
}

test('Rally Bonus from a screenshot: all eight values, a misread % fixed and shown to check', async ({ page }) => {
  await open(page, state());
  await tab(page, 'setup');
  await readShots(page, 'bonus', ['bonus.webp']);
  const rows = await reviewRows(page);
  expect(rows.map(r => r.vals[0])).toEqual(['62.95', '46.5', '276.15', '208.2', '275.54', '184.52', '393.06', '305.46']);
  for (const r of rows.filter(r => r.unsure)) expect(r.chk).toBe(true);     // every doubtful reading has a Check button
  await page.click('#ocrUse');
  const st = (await saved(page)).profiles.T.stats;
  expect([st.sq.a, st.inf.l, st.arc.l]).toEqual([62.95, 208.2, 305.46]);
  await expect(page.locator('#sa-arc')).toHaveValue('393.06');
});

test('a cropped or wrong screenshot says what to do', async ({ page }) => {
  await open(page, state());
  await tab(page, 'setup');
  await readShots(page, 'bonus', ['bonus-crop.webp']);
  await expect(page.locator('#ocrBody .warnbox').first()).toContainText('4 values weren\'t found. Is the screenshot cropped?');
  await page.click('#ocrCancel');
  await tab(page, 'bear');
  await readShots(page, 'troops', ['wrong-screen.webp']);
  await expect(page.locator('#ocrBody .warnbox')).toContainText('Is the screenshot cropped? Keep each troop name together with its count');
  await expect(page.locator('#ocrUse')).toBeHidden();
});

test('typical leader stats: several leaders averaged and rounded to 10s, a repeated screenshot counted once', async ({ page }) => {
  await open(page, state());
  await tab(page, 'setup');
  await readShots(page, 'typical', ['bonus.webp', 'bonus-crop.webp', 'bonus.webp']);
  await expect(page.locator('#ocrBody')).toContainText('1 screenshot is a copy of another one, so it\'s counted once.');
  await expect(page.locator('#ocrBody')).toContainText('The average of 2 screenshots, rounded to 10s.');
  const avg = await page.$$eval('#ocrAvg input', es => es.map(e => e.value));
  expect(avg).toEqual(['60', '50', '280', '210', '280', '180', '390', '310']);
  await page.click('#ocrUse');
  await expect(page.locator('#ta-arc')).toHaveValue('390');
});

test('My Damage History: overlapping screenshots give each hit once, matched to its leader, and no misread slips through unflagged', async ({ page }) => {
  await open(page, state());
  await tab(page, 'after');
  await readShots(page, 'history', ['history-top.webp', 'history-bottom.webp']);
  const truth = [[12577824, 'Aldric'], [12158787, 'You'], [12143554, 'Brannoc'], [11953952, 'Aldric'], [11765127, 'Corvina'], [10415137, 'You'], [9874210, 'Brannoc']];
  const rows = await reviewRows(page);
  expect(rows.length).toBe(7);
  rows.forEach((r, i) => {
    expect(r.vals[1]).toBe(truth[i][1]);
    const n = +r.vals[0].replace(/,/g, '');
    if (n !== truth[i][0]) { expect(r.unsure).toBe(true); expect(r.chk).toBe(true); }
  });
  // The first hit to check opens by itself, right in the list: its piece of the screenshot, why, and the number.
  // Tapping the right reading moves on; otherwise type it and press Enter, which keeps the keyboard on the next one.
  // Escape closes only the open check. The hits that read fine are folded away.
  const unsure = rows.filter(r => r.unsure).length;
  const chk = page.locator('#ocrCheck');
  await expect(chk).toBeVisible();
  await expect(chk.locator('img')).toHaveCount(1);
  await expect(chk.locator('.ochead .hint')).toHaveText(`1 of ${rows.filter(r => r.chk).length}`);
  await expect(page.locator('#ocrLeft')).toHaveText(`${unsure} left to check`);
  await expect(page.locator('#ocrBody .ocrgroup')).toHaveText(`To check · ${rows.filter(r => r.chk).length}`);
  await expect(page.locator('#ocrBody .ocrfine summary')).toHaveText((n => `Show the ${n} hit${n === 1 ? '' : 's'} that read fine`)(7 - rows.filter(r => r.chk).length));
  await page.keyboard.press('Escape');
  await expect(chk).toHaveCount(0);
  await expect(page.locator('#ocrDlg')).toBeVisible();
  await page.locator('#ocrBody .ocrrow.unsure .chk').first().click();
  for (let k = 0; k < unsure; k++) {
    await expect(chk).toBeVisible();
    const i = await page.$eval('#ocrBody .ocrrow.open [data-i]', e => +e.dataset.i);
    const pick = chk.locator(`[data-pick="${truth[i][0]}"]`);
    if (await pick.count()) await pick.click();
    else { await chk.locator('#opIn').fill(String(truth[i][0])); await chk.locator('#opIn').press('Enter'); }
  }
  await expect(chk).toHaveCount(0);
  await expect(page.locator('#ocrLeft')).toHaveText('All checked');
  await expect(page.locator('#ocrUse')).toBeFocused();
  const fixed = await reviewRows(page);
  expect(fixed.map(r => +r.vals[0].replace(/,/g, ''))).toEqual(truth.map(t => t[0]));
  await page.click('#ocrUse');
  const ids = await page.evaluate(() => Object.fromEntries(window.__plannerTest.S.leaders.map(l => [l.name, l.id])));
  const grid = (await saved(page)).profiles.T.mGrid;
  expect(grid[ids.Aldric].slice(0, 2)).toEqual(['12,577,824', '11,953,952']);
  expect(grid.me.slice(0, 2)).toEqual(['12,158,787', '10,415,137']);
  expect(grid[ids.Corvina][0]).toBe('11,765,127');
  await expect(page.locator(`#mGrid input[data-mid="${ids.Brannoc}"][data-n="1"]`)).toHaveValue('9,874,210');
  await expect(page.locator('.ocrdone b')).toHaveText('The planner filled in 7 hits from 2 screenshots.');
});

test('real My Damage History screenshots: every name matched (ø included), and every number right or flagged', async ({ page }) => {
  const g = state(); g.meName = 'Vesper';
  g.leaders = ['Aldric', 'Brannoc', 'Bjørn'].map((name, i) => ({ name, k: 1, count: 1, on: true, id: 'h' + i }));
  await open(page, g);
  await tab(page, 'after');
  await readShots(page, 'history', ['history-real-1.webp', 'history-real-2.webp']);
  const truth = [[2403746, 'Aldric'], [2376772, 'Aldric'], [2054129, 'Aldric'], [1291841, 'Brannoc'], [1265189, 'Brannoc'],
    [12577824, 'Bjørn'], [12158787, 'You'], [12143554, 'Bjørn'], [11953952, 'Bjørn'], [11765127, 'Bjørn']];
  const rows = await reviewRows(page);
  expect(rows.map(r => r.vals[1])).toEqual(truth.map(t => t[1]));
  rows.forEach((r, i) => { if (+r.vals[0].replace(/,/g, '') !== truth[i][0]) expect(r.unsure, `row ${i}`).toBe(true); });
  await expect(page.locator('#ocrBody .warnbox', { hasText: 'didn\'t match a leader' })).toHaveCount(0);
});

test('scraps of junk never match a leader, and a lost separator still reads', async ({ page }) => {
  const g = state();
  g.leaders = ['Aldric', 'Norben'].map((name, i) => ({ name, k: 1, count: 1, on: true, id: 'h' + i }));
  await open(page, g);
  // "or" is inside Norben, but two letters read off an avatar frame are no name
  expect(await page.evaluate(() => ['oR', 'en', 'Norben', 'Norb'].map(n => window.__plannerTest.ocr.matchLeader(n)))).toEqual([null, null, 'h1', 'h1']);
  // "2.741136" is 2,741,136
  expect(await page.evaluate(() => ['2.741136', '2,744,272', '27411,36'].map(t => (window.__plannerTest.ocr.ocrNum(t) || {}).n ?? null))).toEqual([2741136, 2744272, null]);
});

test('the guide says which screenshots to take before picking them, can be skipped next time, and comes back when nothing reads', async ({ page }) => {
  await open(page, state());
  await tab(page, 'after');
  await page.click('[data-ocr=history]');
  await expect(page.locator('#ocrDlg')).toBeVisible();
  await expect(page.locator('#ocrBody .ocrsteps li')).toHaveCount(3);
  await expect(page.locator('#ocrBody .ocrsteps li').first()).toContainText('Tap the Hunting Trap, then Rewards');
  await expect(page.locator('#ocrBody .tshots img')).toHaveCount(3);
  await expect(page.locator('#ocrPick')).toBeFocused();
  await expect(page.locator('#ocrUse')).toBeHidden();
  await page.check('#ocrSkip');
  await page.click('#ocrCancel');
  // skipped: the photo picker opens straight away
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-ocr=history]')]);
  await fc.setFiles(path.join(__dirname, 'fixtures', 'wrong-screen.webp'));
  await page.waitForFunction(() => !document.querySelector('#ocrBody .ocrbar'), null, { timeout: 80000 });
  await expect(page.locator('#ocrBody .warnbox')).toContainText('Is the screenshot cropped?');
  await page.click('#ocrHow');
  await expect(page.locator('#ocrBody .ocrsteps')).toBeVisible();
  await expect(page.locator('#ocrSkip')).toBeChecked();
  // other screens keep their own guide
  await page.click('#ocrCancel');
  await tab(page, 'bear');
  await page.click('[data-ocr=troops]');
  await expect(page.locator('#ocrBody .ocrsteps li').first()).toContainText('Open Troops Preview and stay on the All tab');
  await expect(page.locator('#ocrBody .tshots img')).toHaveCount(1);
});

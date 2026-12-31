// KvK Rally Command on Cloudflare's own local runtime: the site's functions, D1 and the live-updates Worker in live/.
// Checks that a change reaches everyone else without them asking for it.
const { test, expect } = require('@playwright/test');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');

const root = path.join(__dirname, '..'), port = 4200 + Number(process.env.TEST_WORKER_INDEX || 0) % 90, base = `http://127.0.0.1:${port}/`;
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' };
const wrangler = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
let server, dir;

test.use({ baseURL: base });
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rally-live-'));
  execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'ignore' });
  execFileSync(process.execPath, [wrangler, 'd1', 'migrations', 'apply', 'kingshot-bear-trap', '--local', '--persist-to', dir], { cwd: root, env, stdio: 'ignore' });
  server = spawn(process.execPath, [wrangler, 'pages', 'dev', '-c', 'wrangler.jsonc', '-c', 'live/wrangler.jsonc', '--do', 'LIVE=RallyLive@kingshot-live', '--binding', 'SESSION_SECRET=test', '--persist-to', dir, '--port', String(port), '--ip', '127.0.0.1', '--inspector-port', '0'], { cwd: root, env, detached: true, stdio: 'ignore' });
  await expect.poll(() => fetch(`${base}api/rallies/time`).then((r) => r.status, () => 0), { timeout: 90_000 }).toBe(200);
});
test.afterAll(() => { try { process.kill(-server.pid); } catch { /* already stopped */ } fs.rmSync(dir, { recursive: true, force: true }); });

test('a call shows up for everyone at once, and a replaced link cuts people off', async ({ browser }) => {
  const visit = async (to) => {
    const p = await (await browser.newContext({ baseURL: base })).newPage();
    p.asked = 0; p.on('request', (r) => { if (/\/api\/rallies\/b\/\w+\?v=/.test(r.url())) p.asked++; });
    await p.goto(to); return p;
  };
  const { edit, view } = await (await fetch(`${base}api/rallies/boards`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
  const change = (...ops) => fetch(`${base}api/rallies/b/${edit}/ops`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ops }) });
  await change({ type: 'leader', side: 'ally', id: 'A', name: 'Ashford', march: { castle: 40 }, group: 'g1' });
  const [boss, watcher] = [await visit(`/r/${edit}`), await visit(`/r/${view}`)];
  await expect(boss.locator('.status')).toHaveText('Live');
  await expect(watcher.locator('.status')).toHaveClass(/ok/);              // it says Watch only; the green dot means connected
  await watcher.waitForTimeout(500);                                       // the look that follows joining
  const before = watcher.asked;
  await change({ type: 'call', id: 'c1', target: 'castle', group: 'g1', leaders: ['A'], mode: 'open', at: Date.now() + 15000 });
  await expect(watcher.locator('.rows')).toContainText('Ashford', { timeout: 2000 });
  await expect(boss.locator('.rows')).toContainText('Ashford', { timeout: 2000 });
  expect(watcher.asked).toBe(before);                                      // it was told; it didn't ask

  await fetch(`${base}api/rallies/b/${edit}/links`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"which":"view"}' });
  await expect(watcher.locator('h1')).toHaveText('This link stopped working', { timeout: 5000 });
  await expect(boss.locator('.status')).toHaveText('Live', { timeout: 10_000 });

  await boss.click('[data-act=roster][data-id=settings]');                                    // the one who replaces the commander link stays in
  await boss.click('[data-act=replace][data-id=edit]'); await boss.click('[data-act=replace][data-id=edit]');
  await expect(boss).not.toHaveURL(new RegExp(edit));
  await boss.waitForTimeout(1500);
  await expect(boss.locator('.status')).toHaveText('Live', { timeout: 10_000 });
});

// Sign-in and saved settings: the server code in lib/app.js against an in-memory SQLite stand-in for D1 and a fake
// Discord, plus the page's sync behaviour with the API mocked in the browser.
const { test, expect } = require('@playwright/test');
const fakeD1 = require('./d1');
const { open, guild } = require('./helpers');

const ORIGIN = 'https://kingshot.example';
const env = () => {
  const { DB, db } = fakeD1();
  return { DB, db, DISCORD_CLIENT_ID: 'cid', DISCORD_CLIENT_SECRET: 'csecret', SESSION_SECRET: 'test-session-secret' };
};
const cookiesOf = (res) => (res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')])
  .filter(Boolean).map((c) => c.split(';')[0]);
const req = (p, { method = 'GET', cookie = '', body, origin } = {}) => new Request(ORIGIN + p, {
  method,
  headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...(origin ? { origin } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});

let handle;
test.beforeAll(async () => { ({ handle } = await import('../lib/app.js')); });

// Discord's token and user endpoints, faked
async function signIn(e, { id = '1234', name = 'Nines' } = {}) {
  const real = global.fetch;
  global.fetch = async (url, init) => {
    if (String(url).endsWith('/oauth2/token')) {
      const b = new URLSearchParams(init.body);
      expect(b.get('client_secret')).toBe('csecret');
      expect(b.get('redirect_uri')).toBe(`${ORIGIN}/auth/discord/callback`);
      return Response.json({ access_token: 'tok' });
    }
    if (String(url).endsWith('/users/@me')) return Response.json({ id, global_name: name });
    throw new Error('unexpected fetch ' + url);
  };
  try {
    const login = await handle(req('/auth/discord/login'), e);
    const state = new URL(login.headers.get('location')).searchParams.get('state');
    const res = await handle(req(`/auth/discord/callback?code=abc&state=${state}`, { cookie: cookiesOf(login).join('; ') }), e);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`${ORIGIN}/`);
    return cookiesOf(res).find((c) => c.startsWith('ks_session='));
  } finally { global.fetch = real; }
}

test.describe('server', () => {
  test('login sends you to Discord with a state cookie', async () => {
    const res = await handle(req('/auth/discord/login'), env());
    expect(res.status).toBe(302);
    const to = new URL(res.headers.get('location'));
    expect(to.origin + to.pathname).toBe('https://discord.com/oauth2/authorize');
    expect(to.searchParams.get('client_id')).toBe('cid');
    expect(to.searchParams.get('scope')).toBe('identify');
    expect(to.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/auth/discord/callback`);
    const set = res.headers.get('set-cookie');
    expect(set).toContain(`ks_oauth_state=${to.searchParams.get('state')}`);
    expect(set).toMatch(/HttpOnly/);
    expect(set).toMatch(/Secure/);
  });

  test('a callback whose state does not match is refused', async () => {
    const res = await handle(req('/auth/discord/callback?code=abc&state=forged', { cookie: 'ks_oauth_state=real' }), env());
    expect(res.headers.get('location')).toBe(`${ORIGIN}/?signin=failed`);
    expect(cookiesOf(res).some((c) => c.startsWith('ks_session='))).toBe(false);
  });

  test('signing in from a tool brings you back to it, and only ever to this site', async () => {
    const back = async (next) => {
      const login = await handle(req(`/auth/discord/login?next=${encodeURIComponent(next)}`), env());
      const state = new URL(login.headers.get('location')).searchParams.get('state');
      const res = await handle(req(`/auth/discord/callback?state=${state}`, { cookie: cookiesOf(login).join('; ') }), env());   // no code: fails, but still returns
      return res.headers.get('location');
    };
    expect(await back('/bear-trap/')).toBe(`${ORIGIN}/bear-trap/?signin=failed`);
    expect(await back('/buffs/king?k=2546')).toBe(`${ORIGIN}/buffs/king?k=2546&signin=failed`);
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)']) expect(await back(bad)).toBe(`${ORIGIN}/?signin=failed`);
  });

  test('signing in stores only the Discord id and name, and /api/me knows you', async () => {
    const e = env();
    const session = await signIn(e);
    expect(session).toBeTruthy();
    expect(e.db.prepare('SELECT id, name FROM users').all().map((r) => ({ ...r }))).toEqual([{ id: '1234', name: 'Nines' }]);
    const me = await (await handle(req('/api/me', { cookie: session }), e)).json();
    expect(me.user).toEqual({ id: '1234', name: 'Nines' });
    const anon = await (await handle(req('/api/me'), e)).json();
    expect(anon.user).toBeNull();
  });

  test('a tampered session cookie is rejected', async () => {
    const e = env();
    const session = await signIn(e);
    const [body, sig] = session.slice('ks_session='.length).split('.');
    const forged = Buffer.from(JSON.stringify({ uid: '999', name: 'x', exp: Date.now() + 1e9 })).toString('base64url');
    for (const c of [`ks_session=${forged}.${sig}`, `ks_session=${body}.AAAA`]) {
      expect((await handle(req('/api/settings', { cookie: c }), e)).status).toBe(401);
    }
  });

  test('settings save with versions, and a stale save gets the stored copy back', async () => {
    const e = env();
    const session = await signIn(e);
    expect((await handle(req('/api/settings'), e)).status).toBe(401);
    expect(await (await handle(req('/api/settings', { cookie: session }), e)).json()).toEqual({ data: null, version: 0 });

    const a = { profiles: { Main: { marches: 5 } }, current: 'Main' };
    let r = await handle(req('/api/settings', { method: 'PUT', cookie: session, body: { data: a, version: 0 } }), e);
    expect(await r.json()).toEqual({ version: 1 });
    const b = { profiles: { Main: { marches: 6 } }, current: 'Main' };
    r = await handle(req('/api/settings', { method: 'PUT', cookie: session, body: { data: b, version: 1 } }), e);
    expect(await r.json()).toEqual({ version: 2 });

    // another device still on version 1
    r = await handle(req('/api/settings', { method: 'PUT', cookie: session, body: { data: a, version: 1 } }), e);
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: 'conflict', data: b, version: 2 });
    // a second first-upload doesn't overwrite either
    r = await handle(req('/api/settings', { method: 'PUT', cookie: session, body: { data: a, version: 0 } }), e);
    expect(r.status).toBe(409);

    expect(await (await handle(req('/api/settings', { cookie: session }), e)).json()).toEqual({ data: b, version: 2 });
  });

  test('each player only sees their own settings', async () => {
    const e = env();
    const one = await signIn(e, { id: '1', name: 'One' });
    const two = await signIn(e, { id: '2', name: 'Two' });
    await handle(req('/api/settings', { method: 'PUT', cookie: one, body: { data: { profiles: { A: {} } }, version: 0 } }), e);
    expect(await (await handle(req('/api/settings', { cookie: two }), e)).json()).toEqual({ data: null, version: 0 });
  });

  test('saves from another site, bad bodies and oversized saves are refused', async () => {
    const e = env();
    const session = await signIn(e);
    const ok = { data: { profiles: {} }, version: 0 };
    expect((await handle(req('/api/settings', { method: 'PUT', cookie: session, body: ok, origin: 'https://evil.example' }), e)).status).toBe(403);
    expect((await handle(req('/api/settings', { method: 'PUT', cookie: session, body: { data: {}, version: 0 } }), e)).status).toBe(400);
    expect((await handle(req('/api/settings', { method: 'PUT', cookie: session, body: { data: { profiles: {} }, version: -1 } }), e)).status).toBe(400);
    const big = { data: { profiles: { A: { x: 'y'.repeat(300 * 1024) } } }, version: 0 };
    expect((await handle(req('/api/settings', { method: 'PUT', cookie: session, body: big }), e)).status).toBe(413);
    expect((await handle(req('/auth/logout', { method: 'POST', cookie: session, origin: 'https://evil.example' }), e)).status).toBe(403);
    const out = await handle(req('/auth/logout', { method: 'POST', cookie: session }), e);
    expect(out.status).toBe(204);
    expect(out.headers.get('set-cookie')).toMatch(/ks_session=;.*Max-Age=0/);
  });
});

test.describe('page', () => {
  test('without the server, there is no sign-in button', async ({ page }) => {
    await open(page, guild());
    await page.waitForTimeout(300);
    await expect(page.locator('#syncBox')).toBeHidden();
  });

  test('first sign-in uploads this device, and edits save after a pause', async ({ page }) => {
    const puts = [];
    await page.route('**/api/me', (r) => r.fulfill({ json: { user: { id: '1', name: 'Nines' } } }));
    await page.route('**/api/settings', async (r) => {
      if (r.request().method() === 'GET') return r.fulfill({ json: { data: null, version: 0 } });
      const b = r.request().postDataJSON();
      puts.push(b);
      return r.fulfill({ json: { version: b.version + 1 } });
    });
    await open(page, guild());
    await expect(page.locator('#syncWho')).toHaveText('Nines');
    await expect(page.locator('#syncStatus')).toHaveText('Saved');
    expect(puts).toHaveLength(1);
    expect(puts[0].version).toBe(0);
    expect(Object.keys(puts[0].data.profiles).length).toBeGreaterThan(0);

    await page.click('#t-setup');
    await page.fill('#marches', '6');
    await expect.poll(() => puts.length, { timeout: 5000 }).toBe(2);
    expect(puts[1].version).toBe(1);
    expect(puts[1].data.profiles[puts[1].data.current].marches).toBe(6);
    await expect(page.locator('#syncStatus')).toHaveText('Saved');
  });

  test('when both this device and the saved copy changed, it asks which to keep', async ({ page }) => {
    const saved = { profiles: { 'Saved account': { ...guild(), marches: 3 } }, current: 'Saved account' };
    let put = null;
    await page.route('**/api/me', (r) => r.fulfill({ json: { user: { id: '1', name: 'Nines' } } }));
    await page.route('**/api/settings', (r) => {
      if (r.request().method() === 'GET') return r.fulfill({ json: { data: saved, version: 4 } });
      put = r.request().postDataJSON();
      return r.fulfill({ json: { version: put.version + 1 } });
    });
    await open(page, guild());
    await expect(page.locator('#syncConflict')).toBeVisible();
    await expect(page.locator('#syncStatus')).toHaveText('Not saved');
    await page.click('#useSaved');
    await expect(page.locator('#syncConflict')).toBeHidden();
    await expect(page.locator('#marches')).toHaveValue('3');
    await expect(page.locator('#syncStatus')).toHaveText('Saved');
    expect(put).toBeNull();
  });
});

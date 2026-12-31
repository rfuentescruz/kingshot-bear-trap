// Kingshot tools: sign in with Discord, and the Bear Trap planner's saved settings in D1.
// Cloudflare Pages serves the static pages; functions/api/[[path]].js and functions/auth/[[path]].js call handle().
// The KvK Buffs Planner's API lives in lib/buffs.js, and KvK Rally Command's in lib/rallies.js.

import { handleBuffs } from './buffs.js';
import { handleRallies } from './rallies.js';
import { b64url, cookie, fromB64url, json, PASSWORD_COOKIE, randomHex, readCookie, readSession, redirect, sameOrigin, SESSION_COOKIE, signSession } from './http.js';

const STATE_COOKIE = 'ks_oauth_state';
const SESSION_DAYS = 30;
const MAX_SETTINGS_BYTES = 256 * 1024;

export async function handle(req, env, waitUntil) {
  const url = new URL(req.url);
  try {
    if (url.pathname === '/auth/discord/login') return login(url, env);
    if (url.pathname === '/auth/discord/callback') return await callback(req, url, env);
    if (url.pathname === '/auth/logout') return logout(req, url);
    if (url.pathname === '/api/me') return await me(req, env);
    if (url.pathname === '/api/settings') return await settings(req, url, env);
    if (url.pathname.startsWith('/api/buffs/')) return await handleBuffs(req, url, env);
    if (url.pathname.startsWith('/api/rallies/')) return await handleRallies(req, url, env, waitUntil);
    return json({ error: 'not_found' }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: 'server_error' }, 500);
  }
}

/* ---------- Discord OAuth ---------- */

// ?next=/buffs/ brings you back to the tool you signed in from. It travels in the state cookie.
function login(url, env) {
  const state = randomHex(16);
  const next = safePath(url.searchParams.get('next'));
  const auth = new URL('https://discord.com/oauth2/authorize');
  auth.search = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    redirect_uri: `${url.origin}/auth/discord/callback`,
    response_type: 'code',
    scope: 'identify',
    state,
    prompt: 'none',
  });
  return new Response(null, {
    status: 302,
    headers: { location: auth.toString(), 'set-cookie': cookie(STATE_COOKIE, `${state}.${b64url(new TextEncoder().encode(next))}`, 600, url) },
  });
}

// Only paths on this site, so a crafted sign-in link can't send anyone elsewhere.
function safePath(p) {
  return p && /^\/(?![/\\])[\w\-./?=&%]*$/.test(p) ? p : '/';
}

async function callback(req, url, env) {
  const [expected, packed] = (readCookie(req, STATE_COOKIE) || '').split('.');
  let next = '/';
  try { if (packed) next = safePath(new TextDecoder().decode(fromB64url(packed))); } catch { /* keep the home page */ }
  const fail = (why) => {
    console.warn('sign-in failed:', why);
    return redirect(url, `${next}${next.includes('?') ? '&' : '?'}signin=failed`, cookie(STATE_COOKIE, '', 0, url));
  };
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state || state !== expected) return fail('state');

  const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID,
      client_secret: env.DISCORD_CLIENT_SECRET,
      grant_type: 'authorization_code',
      code,
      redirect_uri: `${url.origin}/auth/discord/callback`,
    }),
  });
  if (!tokenRes.ok) return fail(`token ${tokenRes.status}`);
  const { access_token } = await tokenRes.json();

  const userRes = await fetch('https://discord.com/api/users/@me', {
    headers: { authorization: `Bearer ${access_token}` },
  });
  if (!userRes.ok) return fail(`user ${userRes.status}`);
  const du = await userRes.json();
  const user = { id: String(du.id), name: String(du.global_name || du.username || 'Discord user').slice(0, 64) };

  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO users (id, name, created_at, last_login) VALUES (?1, ?2, ?3, ?3)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, last_login = excluded.last_login`
  ).bind(user.id, user.name, now).run();

  const token = await signSession({ uid: user.id, name: user.name, exp: now + SESSION_DAYS * 864e5 }, env);
  const res = redirect(url, next, cookie(SESSION_COOKIE, token, SESSION_DAYS * 86400, url));
  res.headers.append('set-cookie', cookie(STATE_COOKIE, '', 0, url));
  res.headers.append('set-cookie', cookie(PASSWORD_COOKIE, '', 0, url));   // the newest sign-in is the one that counts
  return res;
}

function logout(req, url) {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!sameOrigin(req, url)) return json({ error: 'origin' }, 403);
  const res = new Response(null, { status: 204, headers: { 'set-cookie': cookie(SESSION_COOKIE, '', 0, url) } });
  res.headers.append('set-cookie', cookie(PASSWORD_COOKIE, '', 0, url));
  return res;
}

/* ---------- API ---------- */

async function me(req, env) {
  const s = await readSession(req, env);
  return json({ user: s ? { id: s.uid, name: s.name } : null });
}

async function settings(req, url, env) {
  const s = await readSession(req, env);
  if (!s) return json({ error: 'signed_out' }, 401);

  if (req.method === 'GET') {
    const row = await env.DB.prepare('SELECT data, version FROM settings WHERE user_id = ?1').bind(s.uid).first();
    return json(row ? { data: JSON.parse(row.data), version: row.version } : { data: null, version: 0 });
  }

  if (req.method === 'PUT') {
    if (!sameOrigin(req, url)) return json({ error: 'origin' }, 403);
    if (!(req.headers.get('content-type') || '').includes('application/json')) return json({ error: 'content_type' }, 415);
    const text = await req.text();
    if (text.length > MAX_SETTINGS_BYTES) return json({ error: 'too_large' }, 413);
    let body;
    try { body = JSON.parse(text); } catch { return json({ error: 'bad_json' }, 400); }
    const { data, version } = body || {};
    if (!data || typeof data !== 'object' || !data.profiles || typeof data.profiles !== 'object' || !Number.isInteger(version) || version < 0)
      return json({ error: 'bad_request' }, 400);

    // Only write if the client saw the latest version; otherwise hand back what's stored.
    const now = Date.now();
    const stored = JSON.stringify(data);
    const result = version === 0
      ? await env.DB.prepare(
          `INSERT INTO settings (user_id, data, version, updated_at) VALUES (?1, ?2, 1, ?3)
           ON CONFLICT(user_id) DO NOTHING`
        ).bind(s.uid, stored, now).run()
      : await env.DB.prepare(
          `UPDATE settings SET data = ?2, version = version + 1, updated_at = ?3 WHERE user_id = ?1 AND version = ?4`
        ).bind(s.uid, stored, now, version).run();

    if (result.meta.changes === 1) return json({ version: version + 1 });
    const row = await env.DB.prepare('SELECT data, version FROM settings WHERE user_id = ?1').bind(s.uid).first();
    return json({ error: 'conflict', data: row ? JSON.parse(row.data) : null, version: row ? row.version : 0 }, 409);
  }

  return json({ error: 'method' }, 405);
}

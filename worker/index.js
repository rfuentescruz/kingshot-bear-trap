// Bear Trap March Planner: sign in with Discord and keep each user's saved settings in D1.
// Everything outside /api/* and /auth/* is served from the static files (see wrangler.jsonc).

const SESSION_COOKIE = 'ks_session';
const STATE_COOKIE = 'ks_oauth_state';
const SESSION_DAYS = 30;
const MAX_SETTINGS_BYTES = 256 * 1024;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname === '/auth/discord/login') return login(url, env);
      if (url.pathname === '/auth/discord/callback') return await callback(req, url, env);
      if (url.pathname === '/auth/logout') return logout(req, url);
      if (url.pathname === '/api/me') return await me(req, env);
      if (url.pathname === '/api/settings') return await settings(req, url, env);
      if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return json({ error: 'not_found' }, 404);
    } catch (e) {
      console.error(e);
      return json({ error: 'server_error' }, 500);
    }
    return env.ASSETS.fetch(req);
  },
};

/* ---------- Discord OAuth ---------- */

function login(url, env) {
  const state = randomHex(16);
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
    headers: { location: auth.toString(), 'set-cookie': cookie(STATE_COOKIE, state, 600, url) },
  });
}

async function callback(req, url, env) {
  const fail = (why) => {
    console.warn('sign-in failed:', why);
    return redirect(url, '/?signin=failed', cookie(STATE_COOKIE, '', 0, url));
  };
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state || state !== readCookie(req, STATE_COOKIE)) return fail('state');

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
  const res = redirect(url, '/', cookie(SESSION_COOKIE, token, SESSION_DAYS * 86400, url));
  res.headers.append('set-cookie', cookie(STATE_COOKIE, '', 0, url));
  return res;
}

function logout(req, url) {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!sameOrigin(req, url)) return json({ error: 'origin' }, 403);
  return new Response(null, { status: 204, headers: { 'set-cookie': cookie(SESSION_COOKIE, '', 0, url) } });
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

/* ---------- sessions: signed cookie, no server-side session table ---------- */

async function hmacKey(env) {
  if (!env.SESSION_SECRET) throw new Error('SESSION_SECRET is not set');
  return crypto.subtle.importKey('raw', new TextEncoder().encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function signSession(payload, env) {
  const body = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), new TextEncoder().encode(body));
  return `${body}.${b64url(new Uint8Array(sig))}`;
}

async function readSession(req, env) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  let ok = false;
  try {
    ok = await crypto.subtle.verify('HMAC', await hmacKey(env), fromB64url(sig), new TextEncoder().encode(body));
  } catch { return null; }
  if (!ok) return null;
  try {
    const p = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    return p && p.uid && p.exp > Date.now() ? p : null;
  } catch { return null; }
}

/* ---------- helpers ---------- */

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function redirect(url, path, setCookie) {
  return new Response(null, { status: 302, headers: { location: new URL(path, url.origin).toString(), 'set-cookie': setCookie } });
}

function cookie(name, value, maxAge, url) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function readCookie(req, name) {
  const header = req.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

// Writes must come from the page itself; browsers always send Origin on cross-site POST/PUT.
function sameOrigin(req, url) {
  const origin = req.headers.get('origin');
  return !origin || origin === url.origin;
}

function randomHex(n) {
  return [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

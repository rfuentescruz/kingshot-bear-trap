// Shared by lib/app.js and lib/buffs.js: signed cookies, JSON replies and small helpers.

/* ---------- sessions: signed cookie, no server-side session table ---------- */

export const SESSION_COOKIE = 'ks_session';      // signed in with Discord
export const PASSWORD_COOKIE = 'ks_pw';           // signed in with a password, KvK Buffs Planner only

async function hmacKey(env) {
  if (!env.SESSION_SECRET) throw new Error('SESSION_SECRET is not set');
  return crypto.subtle.importKey('raw', new TextEncoder().encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function signSession(payload, env) {
  const body = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), new TextEncoder().encode(body));
  return `${body}.${b64url(new Uint8Array(sig))}`;
}

// The Discord session, or null.
export async function readSession(req, env) {
  const p = await readSigned(readCookie(req, SESSION_COOKIE), env);
  return p && p.uid ? p : null;
}

export async function readSigned(token, env) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  let ok = false;
  try {
    ok = await crypto.subtle.verify('HMAC', await hmacKey(env), fromB64url(sig), new TextEncoder().encode(body));
  } catch { return null; }
  if (!ok) return null;
  try {
    const p = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    return p && p.exp > Date.now() ? p : null;
  } catch { return null; }
}

// A keyed hash, for things the database should be able to check but not reveal (PINs, one-time codes, IP addresses).
export async function keyedHash(text, env) {
  const mac = await crypto.subtle.sign('HMAC', await hmacKey(env), new TextEncoder().encode(text));
  return b64url(new Uint8Array(mac));
}

// iterations$salt$hash. Workers' free plan allows 10 ms of CPU a request and this many rounds take about 3, so the result is
// also keyed with SESSION_SECRET: a copy of the database alone isn't enough to start guessing.
const ROUNDS = 20000;
export async function hashPassword(password, env, salt = randomHex(16), rounds = ROUNDS) {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', text.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: text.encode(salt), iterations: rounds }, key, 256);
  return `${rounds}$${salt}$${await keyedHash(`password:${b64url(new Uint8Array(bits))}`, env)}`;
}
export async function checkPassword(password, stored, env) {
  const [rounds, salt] = stored.split('$');
  return await hashPassword(password, env, salt, Number(rounds)) === stored;
}

/* ---------- helpers ---------- */

export function json(obj, status = 200, setCookie = null) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(setCookie ? { 'set-cookie': setCookie } : {}) },
  });
}

export function redirect(url, path, setCookie) {
  return new Response(null, { status: 302, headers: { location: new URL(path, url.origin).toString(), 'set-cookie': setCookie } });
}

export function cookie(name, value, maxAge, url) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function readCookie(req, name) {
  const header = req.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

// Writes must come from the page itself; browsers always send Origin on cross-site POST/PUT.
export function sameOrigin(req, url) {
  const origin = req.headers.get('origin');
  return !origin || origin === url.origin;
}

export function randomHex(n) {
  return [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

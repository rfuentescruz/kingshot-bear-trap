// KvK Buffs Planner: the King's roster and schedules, and the page each player answers on.
//
// Trust runs down from one place. The site admin (ADMIN_DISCORD_IDS) sends a one-time King link through in-game mail to
// whoever holds the crown; that King can pass it on the same way, and vouches for the players on the roster by sending
// each one a short link in-game. Nothing here can check who someone is in Kingshot by itself.
//
// Kings and officers sign in with Discord, or with a password they set when they accept their link.

import { checkPassword, cookie, hashPassword, json, keyedHash, PASSWORD_COOKIE, randomHex, readCookie, readSession, readSigned, sameOrigin, signSession } from './http.js';
import { buildSchedule, findConflicts, SLOTS } from './schedule.js';

export const BUFFS = ['chief', 'noble', 'justice', 'interior', 'field', 'marshal'];
const DEFAULT_BUFFS = { 1: 'chief', 2: 'chief', 3: null, 4: 'noble', 5: 'chief' };

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const ROLE_CODE_TTL = DAY;
const MAX_FAILS = 5;                              // wrong PINs or names in a row before a link locks
const MAX_GUESSES = 30, GUESS_WINDOW = 10 * MIN;  // wrong codes per visitor
const MAX_LOGIN_TRIES = 10;                       // wrong passwords per visitor in that window
const PASSWORD_SESSION = 30 * DAY;
const MAX_ROSTER = 600, MAX_BODY = 200 * 1024;
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0 O 1 I L; people type these by hand

export class Refuse extends Error {
  constructor(status, error, message) { super(message); Object.assign(this, { status, error }); }
}
export const refuse = (status, error, message) => { throw new Refuse(status, error, message); };

export async function handleBuffs(req, url, env) {
  try {
    if (req.method !== 'GET') {
      if (!sameOrigin(req, url)) refuse(403, 'origin', 'That request came from another site.');
      if (!(req.headers.get('content-type') || '').includes('application/json')) refuse(415, 'content_type', 'Expected JSON.');
    }
    const c = { req, url, env, db: env.DB, now: Date.now(), method: req.method, path: url.pathname.split('/').slice(3).map(decodeURIComponent) };
    if (req.method !== 'GET') {
      const text = await req.text();
      if (text.length > MAX_BODY) refuse(413, 'too_large', 'That\'s too much to send at once.');
      try { c.body = JSON.parse(text || '{}') || {}; } catch { refuse(400, 'bad_json', 'Expected JSON.'); }
    }
    const [area] = c.path;
    if (area === 'me') return json(await whoAmI(c), 200, c.setCookie);
    if (area === 'admin') return json(await admin(c), 200, c.setCookie);
    if (area === 'role') return json(await roleCode(c), 200, c.setCookie);
    if (area === 'kingdom') return json(await kingdom(c), 200, c.setCookie);
    if (area === 'login') return json(await passwordLogin(c), 200, c.setCookie);
    if (area === 'password') return json(await changePassword(c), 200, c.setCookie);
    if (area === 'link') return await playerLink(c);
    if (area === 'view') return json(await viewPublic(c));
    if (area === 'share') return json(await viewShared(c));
    refuse(404, 'not_found', 'Nothing here.');
  } catch (e) {
    if (e instanceof Refuse) return json({ error: e.error, message: e.message }, e.status);
    throw e;
  }
}

/* ---------- small helpers ---------- */

const all = async (st) => (await st.all()).results;
const is = (c, method) => c.method === method;
const noRoute = () => refuse(404, 'not_found', 'Nothing here.');
const integer = (v, lo, hi) => { const n = v === null || v === '' ? NaN : Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };

export const alliKey = (s) => String(s || '').normalize('NFKC').replace(/[[\]()\s]/g, '').toLowerCase();
export const nameKey = (s) => String(s || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function newCode(n = 8) {
  let out = '';
  while (out.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) {
    if (b < 248 && out.length < n) out += ALPHABET[b % 31];   // 248 = 8 × 31, so every character is equally likely
  }
  return out;
}
const readCode = (s) => { const v = String(s || '').toUpperCase().replace(/[\s-]/g, ''); return /^[2-9A-HJKMNP-Z]{8}$/.test(v) ? v : null; };

const dayStart = (cycle, day) => Date.parse(`${cycle.start_date}T00:00:00Z`) + (day - 1) * DAY;
const cycleEnd = (cycle) => dayStart(cycle, 6);
// The first half hour that hasn't started yet on that day.
const firstOpenSlot = (cycle, day, now) => {
  const into = now - dayStart(cycle, day);
  return into < 0 ? 0 : Math.min(SLOTS, Math.floor(into / (30 * MIN)) + 1);
};

// Short codes can be guessed at, so wrong ones are counted per visitor.
export async function guard(c) {
  const visitor = await keyedHash(`ip:${c.req.headers.get('cf-connecting-ip') || 'local'}`, c.env);
  const bucket = Math.floor(c.now / GUESS_WINDOW);
  const row = await c.db.prepare('SELECT n FROM attempts WHERE visitor = ?1 AND bucket = ?2').bind(visitor, bucket).first();
  if (row && row.n >= MAX_GUESSES) refuse(429, 'slow_down', 'Too many wrong links from here. Wait ten minutes and try again.');
  return async (message) => {
    await c.db.batch([
      c.db.prepare('DELETE FROM attempts WHERE bucket < ?1').bind(bucket - 1),
      c.db.prepare('INSERT INTO attempts (visitor, bucket, n) VALUES (?1, ?2, 1) ON CONFLICT(visitor, bucket) DO UPDATE SET n = n + 1').bind(visitor, bucket),
    ]);
    refuse(404, 'bad_code', message);
  };
}

/* ---------- who you are ---------- */

// Discord only: this role reaches every kingdom.
const isAdmin = (c, s) => !s.password && (c.env.ADMIN_DISCORD_IDS || '').split(/[\s,]+/).filter(Boolean).includes(s.uid);

// { uid, name } from Discord, or { uid, name, password: true, kingdom } from a password; null when signed out. The password
// kind is looked up every time, so changing the password or losing the role ends it everywhere at once.
async function session(c) {
  const p = await readSigned(readCookie(c.req, PASSWORD_COOKIE), c.env);
  const l = p && p.pw && await c.db.prepare('SELECT l.kingdom_id, l.epoch, u.name FROM password_logins l JOIN users u ON u.id = l.user_id WHERE l.user_id = ?1').bind(p.pw).first();
  if (l && l.epoch === p.v) return { uid: p.pw, name: l.name, password: true, kingdom: l.kingdom_id };
  return readSession(c.req, c.env);
}
const publicUser = (s) => (s ? { id: s.uid, name: s.name, password: !!s.password } : null);

async function signedIn(c) {
  const s = await session(c);
  return s || refuse(401, 'signed_out', 'Sign in first.');
}

async function startPasswordSession(c, uid, epoch) {
  c.setCookie = cookie(PASSWORD_COOKIE, await signSession({ pw: uid, v: epoch, exp: c.now + PASSWORD_SESSION }, c.env), PASSWORD_SESSION / 1000, c.url);
}

function goodPassword(v) {
  const password = String(v ?? '');
  if (password.length < 10 || password.length > 128) refuse(400, 'weak_password', 'Use at least 10 characters for the password.');
  if (new Set(password).size < 5) refuse(400, 'weak_password', 'That password is too easy to guess. Mix in more different characters.');
  return password;
}

// Counts the try before checking it, so many at once can't get past the limit. Blocks the visitor, never the account:
// anyone can know a kingdom's number and its King's name, and mustn't be able to lock the King out.
async function countLogin(c) {
  const visitor = await keyedHash(`login:${c.req.headers.get('cf-connecting-ip') || 'local'}`, c.env);
  const bucket = Math.floor(c.now / GUESS_WINDOW);
  await c.db.prepare('DELETE FROM attempts WHERE bucket < ?1').bind(bucket - 1).run();
  const { n } = await c.db.prepare('INSERT INTO attempts (visitor, bucket, n) VALUES (?1, ?2, 1) ON CONFLICT(visitor, bucket) DO UPDATE SET n = n + 1 RETURNING n').bind(visitor, bucket).first();
  if (n > MAX_LOGIN_TRIES) refuse(429, 'slow_down', 'Too many wrong passwords from here. Wait ten minutes and try again.');
  return () => c.db.prepare('UPDATE attempts SET n = n - 1 WHERE visitor = ?1 AND bucket = ?2').bind(visitor, bucket).run();   // it was right, so it wasn't a guess
}

async function passwordLogin(c) {
  if (!is(c, 'POST')) noRoute();
  const right = await countLogin(c);
  const id = integer(c.body.kingdom, 1, 99999), password = String(c.body.password ?? '').slice(0, 200);
  const l = id && await c.db.prepare('SELECT user_id, password_hash, epoch FROM password_logins WHERE kingdom_id = ?1 AND name_key = ?2').bind(id, nameKey(c.body.name)).first();
  // Do the same work when there's no such name, so neither the answer nor its timing says which part was wrong.
  const ok = l ? await checkPassword(password, l.password_hash, c.env) : (await hashPassword(password, c.env), false);
  if (!ok) refuse(403, 'no_match', 'That kingdom, name and password don\'t match.');
  await right();
  await c.db.prepare('UPDATE users SET last_login = ?2 WHERE id = ?1').bind(l.user_id, c.now).run();
  await startPasswordSession(c, l.user_id, l.epoch);
  return { kingdom: id };
}

async function changePassword(c) {
  if (!is(c, 'POST')) noRoute();
  const s = await signedIn(c);
  if (!s.password) refuse(409, 'discord', 'You sign in with Discord, so there\'s no password to change.');
  const next = goodPassword(c.body.next);
  const right = await countLogin(c);
  const l = await c.db.prepare('SELECT password_hash, epoch FROM password_logins WHERE user_id = ?1').bind(s.uid).first();
  if (!l || !await checkPassword(String(c.body.current ?? '').slice(0, 200), l.password_hash, c.env)) refuse(403, 'no_match', 'Your current password isn\'t right.');
  await right();
  const saved = await c.db.prepare('UPDATE password_logins SET password_hash = ?2, epoch = epoch + 1 WHERE user_id = ?1 AND epoch = ?3').bind(s.uid, await hashPassword(next, c.env), l.epoch).run();
  if (saved.meta.changes !== 1) refuse(409, 'changed', 'The password was just changed somewhere else. Sign in again.');
  await startPasswordSession(c, s.uid, l.epoch + 1);
  return { ok: true };
}

// A password only works while its owner has a role in that kingdom.
const dropLogins = (c, kingdomId) => c.db.prepare('DELETE FROM password_logins WHERE kingdom_id = ?1 AND user_id NOT IN (SELECT user_id FROM kingdom_members WHERE kingdom_id = ?1)').bind(kingdomId);

async function whoAmI(c) {
  const s = await session(c);
  if (!s) return { user: null, admin: false, kingdoms: [] };
  const kingdoms = await all(c.db.prepare('SELECT kingdom_id AS id, role FROM kingdom_members WHERE user_id = ?1 ORDER BY kingdom_id').bind(s.uid));
  return { user: publicUser(s), admin: isAdmin(c, s), kingdoms };
}

/* ---------- site admin: the trusted seeder ---------- */

async function admin(c) {
  const s = await signedIn(c);
  if (!isAdmin(c, s)) refuse(403, 'not_admin', 'Only the site admin can do that.');
  const [, what, k, sub] = c.path;
  if (!what && is(c, 'GET')) return adminState(c);
  if (what !== 'kingdoms') noRoute();
  const id = integer(k ?? c.body?.id, 1, 99999) ?? refuse(400, 'bad_kingdom', 'Enter the kingdom\'s number, like 2546.');
  if (!k && is(c, 'POST')) {
    await c.db.prepare('INSERT INTO kingdoms (id, created_at) VALUES (?1, ?2) ON CONFLICT(id) DO NOTHING').bind(id, c.now).run();
    return adminState(c);
  }
  await c.db.prepare('SELECT id FROM kingdoms WHERE id = ?1').bind(id).first() || refuse(404, 'no_kingdom', 'That kingdom isn\'t set up yet.');
  if (sub === 'king' && is(c, 'POST')) return { ...(await issueRoleCode(c, id, 'king', s.uid, true)), ...(await adminState(c)) };
  if (sub === 'king' && is(c, 'DELETE')) {
    await c.db.batch([
      c.db.prepare('DELETE FROM kingdom_members WHERE kingdom_id = ?1 AND role = \'king\'').bind(id),
      dropLogins(c, id),
      c.db.prepare('UPDATE role_codes SET cancelled_at = ?2 WHERE kingdom_id = ?1 AND by_admin = 0 AND claimed_at IS NULL AND cancelled_at IS NULL').bind(id, c.now),
    ]);
    return adminState(c);
  }
  if (sub === 'code' && is(c, 'DELETE')) { await cancelCodes(c, id, 'king', true); return adminState(c); }
  noRoute();
}

async function adminState(c) {
  const kingdoms = await all(c.db.prepare(
    `SELECT k.id, u.name AS king, m.since,
       (SELECT MAX(expires_at) FROM role_codes r WHERE r.kingdom_id = k.id AND r.role = 'king' AND r.claimed_at IS NULL AND r.cancelled_at IS NULL AND r.expires_at > ?1) AS pendingUntil,
       (SELECT COUNT(*) FROM players p WHERE p.kingdom_id = k.id) AS players
     FROM kingdoms k LEFT JOIN kingdom_members m ON m.kingdom_id = k.id AND m.role = 'king' LEFT JOIN users u ON u.id = m.user_id ORDER BY k.id`
  ).bind(c.now));
  const history = await all(c.db.prepare(
    `SELECT r.kingdom_id AS kingdom, r.claimed_at AS at, u.name AS king, b.name AS fromName, r.by_admin AS byAdmin
     FROM role_codes r JOIN users u ON u.id = r.claimed_by LEFT JOIN users b ON b.id = r.created_by
     WHERE r.role = 'king' ORDER BY r.claimed_at DESC, r.id DESC LIMIT 30`));
  return { kingdoms, history };
}

/* ---------- one-time King and officer links ---------- */

// One unused King link at a time: a new one replaces the last. A King can't replace one the admin made.
async function cancelCodes(c, kingdomId, role, byAdmin) {
  await c.db.prepare(
    `UPDATE role_codes SET cancelled_at = ?3 WHERE kingdom_id = ?1 AND role = ?2 AND claimed_at IS NULL AND cancelled_at IS NULL AND (?4 = 1 OR by_admin = 0)`
  ).bind(kingdomId, role, c.now, byAdmin ? 1 : 0).run();
}

async function issueRoleCode(c, kingdomId, role, uid, byAdmin) {
  await cancelCodes(c, kingdomId, role, byAdmin);
  const code = newCode();
  await c.db.prepare(
    'INSERT INTO role_codes (kingdom_id, role, code_hash, created_by, by_admin, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)'
  ).bind(kingdomId, role, await keyedHash(`role:${code}`, c.env), uid, byAdmin ? 1 : 0, c.now, c.now + ROLE_CODE_TTL).run();
  return { code, role, kingdom: kingdomId, expiresAt: c.now + ROLE_CODE_TTL };
}

async function roleCode(c) {
  const [, raw, action] = c.path;
  const wrong = await guard(c);
  const code = readCode(raw);
  const row = code && await c.db.prepare(
    `SELECT id, kingdom_id, role, expires_at FROM role_codes WHERE code_hash = ?1 AND claimed_at IS NULL AND cancelled_at IS NULL AND expires_at > ?2`
  ).bind(await keyedHash(`role:${code}`, c.env), c.now).first();
  if (!row) await wrong('This link has been used, cancelled or has expired. Ask for a new one.');
  let s = await session(c);
  if (s && s.password && s.kingdom !== row.kingdom_id) s = null;      // a password belongs to one kingdom
  if (!action && is(c, 'GET')) {
    const king = await c.db.prepare('SELECT u.name FROM kingdom_members m JOIN users u ON u.id = m.user_id WHERE m.kingdom_id = ?1 AND m.role = \'king\'').bind(row.kingdom_id).first();
    return { kingdom: row.kingdom_id, role: row.role, expiresAt: row.expires_at, replaces: row.role === 'king' && king ? king.name : null, user: publicUser(s) };
  }
  if (action !== 'claim' || !is(c, 'POST')) noRoute();

  let fresh = null;                                                   // a new name and password, instead of Discord
  if (c.body.password !== undefined) {
    const name = clean(c.body.name, 30);
    if (name.length < 2) refuse(400, 'bad_name', 'Enter the name you want to sign in with.');
    fresh = { name, key: nameKey(name), hash: await hashPassword(goodPassword(c.body.password), c.env) };
    s = { uid: `p:${randomHex(12)}`, name };
    // The King being replaced gives up their name, so a King who forgot their password can take it again.
    const taken = await c.db.prepare(
      `SELECT 1 AS y FROM password_logins l JOIN kingdom_members m ON m.kingdom_id = l.kingdom_id AND m.user_id = l.user_id
       WHERE l.kingdom_id = ?1 AND l.name_key = ?2 AND NOT (?3 = 'king' AND m.role = 'king')`).bind(row.kingdom_id, fresh.key, row.role).first();
    if (taken) refuse(409, 'name_taken', 'Someone who helps run this kingdom already signs in with that name. If it\'s you, sign in first and open this link again. Otherwise pick another name.');
  }
  if (!s) refuse(401, 'signed_out', 'Sign in with Discord or set a password first.');
  if (row.role === 'officer' && await c.db.prepare('SELECT 1 AS y FROM kingdom_members WHERE kingdom_id = ?1 AND user_id = ?2').bind(row.kingdom_id, s.uid).first())
    refuse(409, 'already', 'You already help run this kingdom, so this link is still unused.');

  // All or nothing: if someone else claimed the link a moment ago, the later statements find no matching claim.
  const won = 'EXISTS (SELECT 1 FROM role_codes WHERE id = ?1 AND claimed_by = ?2 AND claimed_at = ?3)';
  const king = row.role === 'king', at = [row.id, s.uid, c.now];
  const [claimed] = await c.db.batch([
    c.db.prepare('UPDATE role_codes SET claimed_by = ?2, claimed_at = ?3 WHERE id = ?1 AND claimed_at IS NULL AND cancelled_at IS NULL AND expires_at > ?3').bind(...at),
    ...(king ? [
      c.db.prepare(`DELETE FROM password_logins WHERE kingdom_id = ?4 AND user_id <> ?2 AND user_id IN (SELECT user_id FROM kingdom_members WHERE kingdom_id = ?4 AND role = 'king') AND ${won}`).bind(...at, row.kingdom_id),
      c.db.prepare(`DELETE FROM kingdom_members WHERE kingdom_id = ?4 AND (role = 'king' OR user_id = ?2) AND ${won}`).bind(...at, row.kingdom_id),
      // links the previous King left behind stop working
      c.db.prepare(`UPDATE role_codes SET cancelled_at = ?3 WHERE kingdom_id = ?4 AND by_admin = 0 AND claimed_at IS NULL AND cancelled_at IS NULL AND ${won}`).bind(...at, row.kingdom_id),
    ] : []),
    ...(fresh ? [
      c.db.prepare(`INSERT INTO users (id, name, created_at, last_login) SELECT ?2, ?4, ?3, ?3 WHERE ${won}`).bind(...at, fresh.name),
      c.db.prepare(`INSERT INTO password_logins (user_id, kingdom_id, name_key, password_hash, created_at) SELECT ?2, ?4, ?5, ?6, ?3 WHERE ${won}`).bind(...at, row.kingdom_id, fresh.key, fresh.hash),
    ] : []),
    c.db.prepare(`INSERT INTO kingdom_members (kingdom_id, user_id, role, since) SELECT ?4, ?2, ?5, ?3 WHERE ${won}`).bind(...at, row.kingdom_id, row.role),
  ]);
  if (claimed.meta.changes !== 1) refuse(409, 'taken', 'Someone just used this link. Ask for a new one.');
  if (fresh) await startPasswordSession(c, s.uid, 0);
  return { kingdom: row.kingdom_id, role: row.role };
}

/* ---------- the King's side ---------- */

async function kingdom(c) {
  const s = await signedIn(c);
  const id = integer(c.path[1], 1, 99999);
  const member = id && await c.db.prepare('SELECT role FROM kingdom_members WHERE kingdom_id = ?1 AND user_id = ?2').bind(id, s.uid).first();
  if (!member) refuse(403, 'not_yours', 'You don\'t run this kingdom. If the crown just changed hands, ask for a King link.');
  const [, , what, a, b] = c.path;
  const king = () => member.role === 'king' || refuse(403, 'king_only', 'Only the King can do that.');
  const done = () => kingdomState(c, id, s, member.role);
  const cycle = await currentCycle(c, id);
  const needCycle = () => cycle || refuse(409, 'no_cycle', 'Start a KvK first.');

  if (!what && is(c, 'GET')) return done();
  if (what === 'cycles' && is(c, 'POST')) { king(); await startCycle(c, id); return done(); }

  if (what === 'codes' && is(c, 'POST')) {
    king();
    const role = c.body.role === 'king' ? 'king' : c.body.role === 'officer' ? 'officer' : refuse(400, 'bad_role', 'Pick King or officer.');
    const issued = await issueRoleCode(c, id, role, s.uid, false);
    return { ...(await done()), issued };
  }
  if (what === 'codes' && is(c, 'DELETE')) { king(); await cancelCodes(c, id, a === 'officer' ? 'officer' : 'king', false); return done(); }
  if (what === 'officers' && a && is(c, 'DELETE')) {
    king();
    await c.db.batch([c.db.prepare('DELETE FROM kingdom_members WHERE kingdom_id = ?1 AND user_id = ?2 AND role = \'officer\'').bind(id, a), dropLogins(c, id)]);
    return done();
  }

  if (what === 'players' && !a && is(c, 'POST')) { const result = await addPlayers(c, id, cycle); return { ...(await done()), result }; }
  if (what === 'players' && a) {
    const pid = integer(a, 1, 1e9);
    const player = pid && await c.db.prepare('SELECT * FROM players WHERE id = ?1 AND kingdom_id = ?2').bind(pid, id).first();
    if (!player) refuse(404, 'no_player', 'That player isn\'t on the roster any more.');
    if (!b && is(c, 'DELETE')) { await c.db.prepare('DELETE FROM players WHERE id = ?1').bind(pid).run(); return done(); }
    if (!b && is(c, 'PATCH')) { await editPlayer(c, id, needCycle, player); return done(); }
    if (b === 'reset' && is(c, 'POST')) {
      // Same person, forgotten PIN or locked: keep the link. Link in the wrong hands: replace it. Either way every device is signed out.
      const cy = needCycle();
      await c.db.prepare(
        `UPDATE cycle_players SET pin_hash = NULL, fails = 0, epoch = epoch + 1, opened_at = NULL,
           code = CASE WHEN ?3 = 1 THEN ?4 ELSE code END,
           code_expires_at = CASE WHEN ?3 = 1 AND COALESCE(code_expires_at, 0) <= ?5 THEN ?6 ELSE code_expires_at END
         WHERE cycle_id = ?1 AND player_id = ?2`
      ).bind(cy.id, pid, c.body.newLink ? 1 : 0, newCode(), c.now, cycleEnd(cy)).run();
      return done();
    }
    noRoute();
  }
  if (what === 'links' && is(c, 'POST')) { await makeLinks(c, needCycle()); return done(); }

  if (what === 'public' && is(c, 'PUT')) {
    await c.db.prepare('UPDATE kingdoms SET public_schedule = ?2 WHERE id = ?1').bind(id, c.body.on ? 1 : 0).run();
    return done();
  }
  if (what === 'shares' && !a && is(c, 'POST')) {
    const cy = needCycle();
    const hours = integer(c.body.hours, 1, 24 * 14) ?? refuse(400, 'bad_hours', 'Pick how long the link should work.');
    await c.db.prepare('INSERT INTO share_links (cycle_id, code, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)').bind(cy.id, newCode(), c.now, c.now + hours * HOUR).run();
    return done();
  }
  if (what === 'shares' && a && is(c, 'DELETE')) {
    await c.db.prepare('DELETE FROM share_links WHERE id = ?1 AND cycle_id = ?2').bind(integer(a, 1, 1e9), needCycle().id).run();
    return done();
  }

  if (what === 'days') {
    const cy = needCycle();
    const day = integer(a, 1, 5) ?? noRoute();
    await changeDay(c, id, cy, day, b);
    return done();
  }
  noRoute();
}

const currentCycle = (c, kingdomId) => c.db.prepare('SELECT * FROM cycles WHERE kingdom_id = ?1 ORDER BY start_date DESC LIMIT 1').bind(kingdomId).first();

async function startCycle(c, kingdomId) {
  const start = String(c.body.start || '');
  const at = Date.parse(`${start}T00:00:00Z`);
  if (!/^\d{4}-\d\d-\d\d$/.test(start) || !Number.isFinite(at) || new Date(at).getUTCDay() !== 1) refuse(400, 'bad_date', 'Prep starts on a Monday. Pick the Monday it starts.');
  if (at + 5 * DAY <= c.now) refuse(400, 'past', 'That KvK is already over.');
  const last = await currentCycle(c, kingdomId);
  if (last && start <= last.start_date) refuse(409, 'exists', 'You already have a KvK that starts then or later.');
  const find = '(SELECT id FROM cycles WHERE kingdom_id = ?1 AND start_date = ?2)';
  await c.db.batch([
    c.db.prepare('INSERT INTO cycles (kingdom_id, start_date, created_at) VALUES (?1, ?2, ?3)').bind(kingdomId, start, c.now),
    c.db.prepare(`INSERT INTO cycle_days (cycle_id, day, buff) SELECT ${find}, json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?3)`)
      .bind(kingdomId, start, JSON.stringify(Object.entries(DEFAULT_BUFFS).map(([d, buff]) => [Number(d), buff]))),
    c.db.prepare(`INSERT INTO cycle_players (cycle_id, player_id) SELECT ${find}, id FROM players WHERE kingdom_id = ?1`).bind(kingdomId, start),
  ]);
}

/* roster */

// One player per line, pasted from a sheet or typed: "ABC, Nines, 12345678", tabs instead of commas, or "[ABC] Nines".
export function parseRoster(text) {
  const rows = [], skipped = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let alliance, name, gameId = '';
    const m = line.match(/^[[(]\s*([^\])]+?)\s*[\])][\s,]*(.+?)(?:(?:\s*[,\t]\s*(\d{4,12}))|(?:\s+(\d{7,12})))?$/);
    const cells = (line.includes('\t') ? line.split('\t') : line.split(',')).map((x) => x.trim()).filter((x, i, a) => x || i < a.length - 1);
    if (m) { [, alliance, name] = m; gameId = m[3] || m[4] || ''; }
    else if (cells.length >= 2) [alliance, name, gameId = ''] = cells;
    alliance = clean(alliance, 12).replace(/[[\]()\s]/g, '');
    name = clean(name, 40);
    gameId = String(gameId || '').trim();
    if (rows.length === 0 && /^(alliance|tag)$/i.test(alliance || '') && /^((player|governor|in-game|nick) ?)?name|^(player|governor)$/i.test(name || '')) continue;    // a header row, not someone in an alliance called TAG
    if (!alliance || !name) { skipped.push({ line: line.slice(0, 80), why: 'needs an alliance and a name' }); continue; }
    if (gameId && !/^\d{4,12}$/.test(gameId)) { skipped.push({ line: line.slice(0, 80), why: 'the Player ID should be a number' }); continue; }
    rows.push({ alliance, name, ak: alliKey(alliance), nk: nameKey(name), gameId: gameId || null });
  }
  return { rows, skipped };
}

async function addPlayers(c, kingdomId, cycle) {
  const { rows, skipped } = parseRoster(c.body.text);
  const have = await all(c.db.prepare('SELECT id, alliance_key AS ak, name_key AS nk, game_id AS gameId FROM players WHERE kingdom_id = ?1').bind(kingdomId));
  const byName = new Map(have.map((p) => [`${p.ak}|${p.nk}`, p]));
  const byGame = new Map(have.filter((p) => p.gameId).map((p) => [p.gameId, p]));
  const add = [], update = [];
  for (const r of rows) {
    const key = `${r.ak}|${r.nk}`;
    const known = (r.gameId && byGame.get(r.gameId)) || byName.get(key);
    if (known && known.isNew) { skipped.push({ line: `[${r.alliance}] ${r.name}`, why: 'listed twice' }); continue; }
    const clash = byName.get(key);
    if (known && clash && clash !== known) { skipped.push({ line: `[${r.alliance}] ${r.name}`, why: 'another player already has this name' }); continue; }
    if (known) { if (`${known.ak}|${known.nk}` !== key || (r.gameId && r.gameId !== known.gameId)) update.push({ ...r, id: known.id }); continue; }
    const p = { ...r, isNew: true };
    byName.set(key, p); if (r.gameId) byGame.set(r.gameId, p);
    add.push(r);
  }
  if (have.length + add.length > MAX_ROSTER) refuse(400, 'too_many', `A roster can hold ${MAX_ROSTER} players.`);
  await c.db.batch([
    c.db.prepare(
      `UPDATE players SET alliance = j.alliance, name = j.name, alliance_key = j.ak, name_key = j.nk, game_id = COALESCE(j.gameId, game_id)
       FROM (SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.alliance') AS alliance, json_extract(value, '$.name') AS name,
               json_extract(value, '$.ak') AS ak, json_extract(value, '$.nk') AS nk, json_extract(value, '$.gameId') AS gameId FROM json_each(?1)) AS j
       WHERE players.id = j.id`).bind(JSON.stringify(update)),
    c.db.prepare(
      `INSERT INTO players (kingdom_id, alliance, name, alliance_key, name_key, game_id, created_at)
       SELECT ?1, json_extract(value, '$.alliance'), json_extract(value, '$.name'), json_extract(value, '$.ak'), json_extract(value, '$.nk'), json_extract(value, '$.gameId'), ?3 FROM json_each(?2)`
    ).bind(kingdomId, JSON.stringify(add), c.now),
    ...(cycle ? [c.db.prepare('INSERT INTO cycle_players (cycle_id, player_id) SELECT ?1, id FROM players WHERE kingdom_id = ?2 ON CONFLICT DO NOTHING').bind(cycle.id, kingdomId)] : []),
  ]);
  return { added: add.length, updated: update.length, skipped };
}

async function editPlayer(c, kingdomId, needCycle, player) {
  const { note, alliance, name, gameId } = c.body;
  if (note !== undefined) {
    await c.db.prepare('UPDATE cycle_players SET note = ?3 WHERE cycle_id = ?1 AND player_id = ?2')
      .bind(needCycle().id, player.id, String(note).replace(/\u0000/g, '').trim().slice(0, 500)).run();
  }
  if (alliance === undefined && name === undefined && gameId === undefined) return;
  const next = {
    alliance: alliance === undefined ? player.alliance : clean(alliance, 12).replace(/[[\]()\s]/g, ''),
    name: name === undefined ? player.name : clean(name, 40),
    gameId: gameId === undefined ? player.game_id : String(gameId || '').trim() || null,
  };
  if (!next.alliance || !next.name) refuse(400, 'bad_player', 'A player needs an alliance and a name.');
  if (next.gameId && !/^\d{4,12}$/.test(next.gameId)) refuse(400, 'bad_player', 'The Player ID should be a number.');
  const twin = await c.db.prepare('SELECT 1 AS y FROM players WHERE kingdom_id = ?1 AND id <> ?2 AND ((alliance_key = ?3 AND name_key = ?4) OR (?5 IS NOT NULL AND game_id = ?5))')
    .bind(kingdomId, player.id, alliKey(next.alliance), nameKey(next.name), next.gameId).first();
  if (twin) refuse(409, 'exists', 'Another player on the roster already has that name or Player ID.');
  await c.db.prepare('UPDATE players SET alliance = ?2, name = ?3, alliance_key = ?4, name_key = ?5, game_id = ?6 WHERE id = ?1')
    .bind(player.id, next.alliance, next.name, alliKey(next.alliance), nameKey(next.name), next.gameId).run();
}

// Creates links for players without a working one, or for the ids asked for. Working links are left alone, PINs are kept.
async function makeLinks(c, cycle) {
  if (cycleEnd(cycle) <= c.now) refuse(409, 'over', 'This KvK is over.');
  const expires = c.body.ttl === 'day' ? c.now + DAY : cycleEnd(cycle);
  const ids = Array.isArray(c.body.ids) ? new Set(c.body.ids.map(Number)) : null;
  const rows = await all(c.db.prepare('SELECT player_id AS id, code, code_expires_at AS x FROM cycle_players WHERE cycle_id = ?1').bind(cycle.id));
  const need = rows.filter((r) => (!ids || ids.has(r.id)) && !(r.code && r.x > c.now)).map((r) => ({ id: r.id, code: newCode() }));
  if (!need.length) return;
  await c.db.prepare(
    `UPDATE cycle_players SET code = j.code, code_expires_at = ?3
     FROM (SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.code') AS code FROM json_each(?2)) AS j
     WHERE cycle_id = ?1 AND player_id = j.id`
  ).bind(cycle.id, JSON.stringify(need), expires).run();
}

/* days and schedules */

const loadDay = (c, cycle, day) => c.db.prepare('SELECT * FROM cycle_days WHERE cycle_id = ?1 AND day = ?2').bind(cycle.id, day).first();

async function changeDay(c, kingdomId, cycle, day, action) {
  const row = await loadDay(c, cycle, day);
  const over = () => c.now >= dayStart(cycle, day) + DAY && refuse(409, 'day_over', 'That day is over.');
  const { body } = c;
  if (!action && is(c, 'PATCH')) {
    if (body.buff !== null && !BUFFS.includes(body.buff)) refuse(400, 'bad_buff', 'Pick a buff from the list.');
    if (row.generated_at && !body.buff) refuse(409, 'generated', 'This day has a schedule. Cancel its slots or reopen answers instead.');
    return changeDayBuff(c, cycle, day, row, body.buff);
  }
  if (action === 'generate' && is(c, 'POST')) { over(); return generate(c, kingdomId, cycle, day, row); }
  if (action === 'reopen' && is(c, 'POST')) {
    over();
    return c.db.batch([
      c.db.prepare('DELETE FROM assignments WHERE cycle_id = ?1 AND day = ?2 AND pinned = 0 AND appointed_at IS NULL AND slot >= ?3').bind(cycle.id, day, firstOpenSlot(cycle, day, c.now)),
      c.db.prepare('DELETE FROM cancellations WHERE cycle_id = ?1 AND day = ?2').bind(cycle.id, day),
      c.db.prepare('UPDATE cycle_days SET generated_at = NULL, published_at = NULL WHERE cycle_id = ?1 AND day = ?2').bind(cycle.id, day),
    ]);
  }
  if ((action === 'publish' || action === 'choose') && !row.generated_at) refuse(409, 'not_generated', 'Make the schedule for this day first.');
  if (action === 'publish' && is(c, 'POST'))
    return c.db.prepare('UPDATE cycle_days SET published_at = ?3 WHERE cycle_id = ?1 AND day = ?2').bind(cycle.id, day, body.on === false ? null : c.now).run();
  if (action === 'choose' && is(c, 'POST')) {
    over();
    await c.db.prepare('UPDATE availability SET priority = ?4 WHERE cycle_id = ?1 AND day = ?2 AND player_id = ?3').bind(cycle.id, day, integer(body.playerId, 1, 1e9), body.on === false ? 0 : 1).run();
    return generate(c, kingdomId, cycle, day, row);
  }
  if (action === 'restore' && is(c, 'POST')) {
    over();
    const x = await c.db.prepare('SELECT * FROM cancellations WHERE cycle_id = ?1 AND day = ?2 AND player_id = ?3').bind(cycle.id, day, integer(body.playerId, 1, 1e9)).first();
    if (!x) refuse(409, 'not_cancelled', 'That player isn\'t cancelled any more. Reload the page to see the latest.');
    // Back to the same time if it's still free and hasn't gone by; otherwise just no longer cancelled
    return c.db.batch([
      c.db.prepare('DELETE FROM cancellations WHERE cycle_id = ?1 AND day = ?2 AND player_id = ?3').bind(cycle.id, day, x.player_id),
      ...(x.slot >= firstOpenSlot(cycle, day, c.now) - 1 ? [c.db.prepare('INSERT INTO assignments (cycle_id, day, buff, slot, player_id, source, pinned) VALUES (?1, ?2, ?3, ?4, ?5, \'manual\', 1) ON CONFLICT DO NOTHING').bind(cycle.id, day, x.buff, x.slot, x.player_id)] : []),
    ]);
  }

  const buff = BUFFS.includes(body.buff) ? body.buff : refuse(400, 'bad_buff', 'Pick a buff from the list.');
  const slot = integer(body.slot, 0, SLOTS - 1) ?? refuse(400, 'bad_slot', 'Pick a time from the list.');
  const at = [cycle.id, day, buff, slot];
  // By hand, before or after the schedule is made or published. Whatever the King places this way is pinned.
  if (action === 'assign' && is(c, 'PUT')) { over(); return assign(c, kingdomId, cycle, day, row, buff, slot); }
  if (action === 'move' && is(c, 'PUT')) {
    over();
    const from = await slotAt(c, cycle, day, buff, slot);
    if (!from) refuse(409, 'empty', 'That slot is empty now. Reload the page to see the latest.');
    return move(c, cycle, day, row, from, BUFFS.includes(body.toBuff) ? body.toBuff : buff, integer(body.toSlot, 0, SLOTS - 1) ?? refuse(400, 'bad_slot', 'Pick a time from the list.'));
  }
  if (action === 'cancel' && is(c, 'PUT')) {
    const gone = await slotAt(c, cycle, day, buff, slot);
    if (!gone) refuse(409, 'empty', 'That slot is empty now. Reload the page to see the latest.');
    return c.db.batch([
      c.db.prepare('DELETE FROM assignments WHERE cycle_id = ?1 AND day = ?2 AND player_id = ?3').bind(cycle.id, day, gone.player_id),
      c.db.prepare('INSERT INTO cancellations (cycle_id, day, player_id, buff, slot, cancelled_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(cycle_id, day, player_id) DO UPDATE SET buff = excluded.buff, slot = excluded.slot, cancelled_at = excluded.cancelled_at')
        .bind(cycle.id, day, gone.player_id, buff, slot, c.now),
    ]);
  }
  if (action === 'pin' && is(c, 'PUT')) return c.db.prepare('UPDATE assignments SET pinned = ?5 WHERE cycle_id = ?1 AND day = ?2 AND buff = ?3 AND slot = ?4').bind(...at, body.on ? 1 : 0).run();
  if (action === 'appointed' && is(c, 'PUT')) return c.db.prepare('UPDATE assignments SET appointed_at = ?5 WHERE cycle_id = ?1 AND day = ?2 AND buff = ?3 AND slot = ?4').bind(...at, body.on ? c.now : null).run();
  noRoute();
}

const slotAt = (c, cycle, day, buff, slot) => c.db.prepare('SELECT * FROM assignments WHERE cycle_id = ?1 AND day = ?2 AND buff = ?3 AND slot = ?4').bind(cycle.id, day, buff, slot).first();

// Moves a player to another time or buff. If someone is already there, the two swap, so nobody loses their slot.
async function move(c, cycle, day, row, from, toBuff, toSlot) {
  if (from.buff === toBuff && from.slot === toSlot) return;
  const running = firstOpenSlot(cycle, day, c.now) - 1;                // the half hour going on now still counts
  if (toSlot < running) refuse(409, 'past', 'That time has already gone by.');
  const other = await slotAt(c, cycle, day, toBuff, toSlot);
  if (other && from.slot < running) refuse(409, 'past', 'That would move someone into a time that has already gone by. Pick a free time.');
  const put = (a, buff, slot) => {
    // Remember where a published player was, until they're back there
    const was = a.moved_from_slot != null ? [a.moved_from_buff, a.moved_from_slot] : row.published_at ? [a.buff, a.slot] : [null, null];
    const home = was[0] === buff && was[1] === slot;
    return c.db.prepare('INSERT INTO assignments (cycle_id, day, buff, slot, player_id, source, pinned, moved_from_buff, moved_from_slot) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7, ?8)')
      .bind(cycle.id, day, buff, slot, a.player_id, a.source === 'leftover' ? 'leftover' : 'manual', home ? null : was[0], home ? null : was[1]);
  };
  await c.db.batch([
    c.db.prepare('DELETE FROM assignments WHERE cycle_id = ?1 AND day = ?2 AND player_id IN (?3, ?4)').bind(cycle.id, day, from.player_id, other ? other.player_id : from.player_id),
    put(from, toBuff, toSlot),
    ...(other ? [put(other, from.buff, from.slot)] : []),
  ]);
}

// Gives a slot to someone from the roster, or to someone typed in, who joins the roster. A player who already has a slot
// that day moves or swaps; otherwise they replace whoever was there.
async function assign(c, kingdomId, cycle, day, row, buff, slot) {
  if (slot < firstOpenSlot(cycle, day, c.now) - 1) refuse(409, 'past', 'That time has already gone by.');
  let id = integer(c.body.playerId, 1, 1e9);
  if (c.body.player) {
    const alliance = clean(c.body.player.alliance, 12).replace(/[[\]()\s]/g, ''), name = clean(c.body.player.name, 40);
    if (!alliance || !name) refuse(400, 'bad_player', 'A player needs an alliance and a name.');
    const { n } = await c.db.prepare('SELECT COUNT(*) AS n FROM players WHERE kingdom_id = ?1').bind(kingdomId).first();
    if (n >= MAX_ROSTER) refuse(400, 'too_many', `A roster can hold ${MAX_ROSTER} players.`);
    const keys = [kingdomId, alliKey(alliance), nameKey(name)];
    await c.db.prepare('INSERT INTO players (kingdom_id, alliance_key, name_key, alliance, name, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT DO NOTHING').bind(...keys, alliance, name, c.now).run();
    ({ id } = await c.db.prepare('SELECT id FROM players WHERE kingdom_id = ?1 AND alliance_key = ?2 AND name_key = ?3').bind(...keys).first());
    await c.db.prepare('INSERT INTO cycle_players (cycle_id, player_id) VALUES (?1, ?2) ON CONFLICT DO NOTHING').bind(cycle.id, id).run();
  } else if (!id || !await c.db.prepare('SELECT id FROM players WHERE id = ?1 AND kingdom_id = ?2').bind(id, kingdomId).first()) refuse(404, 'no_player', 'That player isn\'t on the roster any more.');

  const has = await c.db.prepare('SELECT * FROM assignments WHERE cycle_id = ?1 AND day = ?2 AND player_id = ?3').bind(cycle.id, day, id).first();
  if (has) return move(c, cycle, day, row, has, buff, slot);
  await c.db.batch([
    c.db.prepare('DELETE FROM assignments WHERE cycle_id = ?1 AND day = ?2 AND buff = ?3 AND slot = ?4').bind(cycle.id, day, buff, slot),
    c.db.prepare('DELETE FROM cancellations WHERE cycle_id = ?1 AND day = ?2 AND player_id = ?3').bind(cycle.id, day, id),
    c.db.prepare('INSERT INTO assignments (cycle_id, day, buff, slot, player_id, source, pinned) VALUES (?1, ?2, ?3, ?4, ?5, \'manual\', 1)').bind(cycle.id, day, buff, slot, id),
  ]);
}

// Changes which buff a day is for. Everyone on the old default follows at the same time, answers included, except slots
// already appointed or gone by, and any whose time is taken on the new buff.
async function changeDayBuff(c, cycle, day, row, buff) {
  if (c.now >= dayStart(cycle, day) + DAY) refuse(409, 'day_over', 'That day is over.');
  if (buff === row.buff) return;
  const follow = row.buff && buff;
  const where = 'cycle_id = ?1 AND day = ?2 AND buff = ?3';
  const wasBuff = 'COALESCE(moved_from_buff, buff)', wasSlot = 'COALESCE(moved_from_slot, slot)';
  const note = (was) => `CASE WHEN (?6 = 0 AND moved_from_slot IS NULL) OR (${wasBuff} = ?4 AND ${wasSlot} = slot) THEN NULL ELSE ${was} END`;
  await c.db.batch([
    c.db.prepare('UPDATE cycle_days SET buff = ?3 WHERE cycle_id = ?1 AND day = ?2').bind(cycle.id, day, buff),
    ...(follow ? [
      c.db.prepare(`UPDATE availability SET buff = ?4 WHERE ${where}`).bind(cycle.id, day, row.buff, buff),
      c.db.prepare(
        `UPDATE assignments SET buff = ?4, moved_from_buff = ${note(wasBuff)}, moved_from_slot = ${note(wasSlot)}
         WHERE ${where} AND appointed_at IS NULL AND slot >= ?5 AND slot NOT IN (SELECT slot FROM assignments WHERE cycle_id = ?1 AND day = ?2 AND buff = ?4)`
      ).bind(cycle.id, day, row.buff, buff, firstOpenSlot(cycle, day, c.now), row.published_at ? 1 : 0),
    ] : []),
  ]);
}

const isFixed = (a, firstOpen) => !!(a.pinned || a.appointed_at || a.slot < firstOpen);

async function generate(c, kingdomId, cycle, day, row) {
  const out = "player_id NOT IN (SELECT player_id FROM cancellations WHERE cycle_id = ?1 AND day = ?2)";
  const [players, answers, current] = await Promise.all([
    all(c.db.prepare('SELECT id FROM players WHERE kingdom_id = ?3 AND id NOT IN (SELECT player_id FROM cancellations WHERE cycle_id = ?1 AND day = ?2) ORDER BY id').bind(cycle.id, day, kingdomId)),
    all(c.db.prepare(`SELECT * FROM availability WHERE cycle_id = ?1 AND day = ?2 AND ${out}`).bind(cycle.id, day)),
    all(c.db.prepare('SELECT * FROM assignments WHERE cycle_id = ?1 AND day = ?2').bind(cycle.id, day)),
  ]);
  if (!row.buff && !answers.some((a) => a.buff) && !current.length) refuse(409, 'nothing', 'Pick a default buff for this day first, or put someone in a slot.');
  const firstOpen = firstOpenSlot(cycle, day, c.now);
  const had = new Map(current.map((a) => [a.player_id, a]));
  const answered = new Set(answers.map((a) => a.player_id));
  const prev = (id, buff) => { const a = had.get(id); return a && a.buff === buff ? a.slot : null; };
  const { assignments } = buildSchedule({
    requests: requestsOf(answers).map((r) => ({ ...r, prev: prev(r.id, r.buff) })),
    leftovers: players.filter((p) => !answered.has(p.id)).map((p) => ({ id: p.id, prev: prev(p.id, row.buff) })),
    fixed: current.filter((a) => isFixed(a, firstOpen)).map((a) => ({ id: a.player_id, buff: a.buff, slot: a.slot })),
    firstOpen, defaultBuff: row.buff,
  });
  await c.db.batch([
    c.db.prepare('DELETE FROM assignments WHERE cycle_id = ?1 AND day = ?2 AND pinned = 0 AND appointed_at IS NULL AND slot >= ?3').bind(cycle.id, day, firstOpen),
    c.db.prepare(
      `INSERT INTO assignments (cycle_id, day, buff, slot, player_id, source)
       SELECT ?1, ?2, json_extract(value, '$.buff'), json_extract(value, '$.slot'), json_extract(value, '$.id'), json_extract(value, '$.source') FROM json_each(?3)`
    ).bind(cycle.id, day, JSON.stringify(assignments)),
    // a new schedule is a draft until the King publishes it again
    c.db.prepare('UPDATE cycle_days SET generated_at = ?3, published_at = NULL WHERE cycle_id = ?1 AND day = ?2').bind(cycle.id, day, c.now),
  ]);
}

const requestsOf = (answers) => answers.filter((a) => a.buff)
  .map((a) => ({ id: a.player_id, buff: a.buff, slots: a.slots, priority: a.priority, at: a.answered_at }));

async function kingdomState(c, id, s, role) {
  const cycle = await currentCycle(c, id);
  const [k, members, codes] = await Promise.all([
    c.db.prepare('SELECT public_schedule FROM kingdoms WHERE id = ?1').bind(id).first(),
    all(c.db.prepare('SELECT m.user_id AS id, u.name, m.role, m.since, EXISTS (SELECT 1 FROM password_logins l WHERE l.user_id = m.user_id) AS password FROM kingdom_members m JOIN users u ON u.id = m.user_id WHERE m.kingdom_id = ?1 ORDER BY m.role, m.since').bind(id)),
    all(c.db.prepare('SELECT role, expires_at AS expiresAt, by_admin AS byAdmin FROM role_codes WHERE kingdom_id = ?1 AND claimed_at IS NULL AND cancelled_at IS NULL AND expires_at > ?2').bind(id, c.now)),
  ]);
  const base = { kingdom: id, role, me: publicUser(s), now: c.now, public: !!k.public_schedule, members, codes, cycle: null, players: [], days: [], shares: [] };
  const roster = await all(c.db.prepare('SELECT id, alliance, name, game_id AS gameId FROM players WHERE kingdom_id = ?1 ORDER BY alliance_key, name_key').bind(id));
  if (!cycle) return { ...base, players: roster };

  const [links, answers, days, slots, shares, cancelled] = await Promise.all([
    all(c.db.prepare('SELECT * FROM cycle_players WHERE cycle_id = ?1').bind(cycle.id)),
    all(c.db.prepare('SELECT * FROM availability WHERE cycle_id = ?1').bind(cycle.id)),
    all(c.db.prepare('SELECT * FROM cycle_days WHERE cycle_id = ?1 ORDER BY day').bind(cycle.id)),
    all(c.db.prepare('SELECT * FROM assignments WHERE cycle_id = ?1 ORDER BY slot').bind(cycle.id)),
    all(c.db.prepare('SELECT id, code, expires_at AS expiresAt FROM share_links WHERE cycle_id = ?1 AND expires_at > ?2 ORDER BY id').bind(cycle.id, c.now)),
    all(c.db.prepare('SELECT day, player_id, buff, slot FROM cancellations WHERE cycle_id = ?1 ORDER BY slot').bind(cycle.id)),
  ]);
  const linkOf = new Map(links.map((l) => [l.player_id, l]));
  const answersOf = new Map();
  for (const a of answers) (answersOf.get(a.player_id) || answersOf.set(a.player_id, {}).get(a.player_id))[a.day] = { buff: a.buff, slots: a.slots, priority: a.priority, at: a.updated_at };
  return {
    ...base,
    cycle: { start: cycle.start_date, end: cycleEnd(cycle) },
    shares,
    players: roster.map((p) => {
      const l = linkOf.get(p.id) || {};
      const live = l.code && l.code_expires_at > c.now;
      return { ...p, note: l.note || '', code: live ? l.code : null, codeExpiresAt: live ? l.code_expires_at : null, expired: !!(l.code && !live), opened: !!l.pin_hash, locked: l.fails >= MAX_FAILS, answers: answersOf.get(p.id) || {} };
    }),
    days: days.map((d) => {
      const firstOpen = firstOpenSlot(cycle, d.day, c.now);
      const assigned = slots.filter((a) => a.day === d.day);
      const off = cancelled.filter((x) => x.day === d.day), isOff = new Set(off.map((x) => x.player_id));
      const requests = requestsOf(answers.filter((a) => a.day === d.day && !isOff.has(a.player_id)));
      const has = new Set(assigned.map((a) => a.player_id));
      const answered = new Set(answers.filter((a) => a.day === d.day).map((a) => a.player_id));
      return {
        day: d.day, buff: d.buff, generatedAt: d.generated_at, publishedAt: d.published_at, firstOpen,
        slots: assigned.map((a) => ({ buff: a.buff, slot: a.slot, playerId: a.player_id, source: a.source, pinned: !!a.pinned, appointed: !!a.appointed_at })),
        cancelled: off.map((x) => ({ playerId: x.player_id, buff: x.buff, slot: x.slot })),
        conflicts: d.generated_at ? findConflicts({ requests, firstOpen, assigned: assigned.map((a) => ({ id: a.player_id, buff: a.buff, slot: a.slot, source: a.source, fixed: isFixed(a, firstOpen) })) }) : [],
        leftOut: d.generated_at && d.buff ? roster.filter((p) => !answered.has(p.id) && !has.has(p.id) && !isOff.has(p.id)).map((p) => p.id) : [],
      };
    }),
  };
}

/* ---------- a player's own page ---------- */

const playerCookie = (cycleId, playerId) => `ks_p_${cycleId}_${playerId}`;    // one per link: people run alts from one phone
const pinHash = (l, pin, env) => keyedHash(`pin:${l.cycle_id}:${l.player_id}:${l.epoch}:${pin}`, env);

async function playerLink(c) {
  const [, raw, what, d] = c.path;
  const wrong = await guard(c);
  const code = readCode(raw);
  const l = code && await c.db.prepare(
    `SELECT cp.*, p.alliance, p.name, p.alliance_key, p.name_key, p.game_id, p.kingdom_id, cy.start_date
     FROM cycle_players cp JOIN players p ON p.id = cp.player_id JOIN cycles cy ON cy.id = cp.cycle_id WHERE cp.code = ?1 AND cp.code_expires_at > ?2`
  ).bind(code, c.now).first();
  if (!l) await wrong('This link doesn\'t work. Check you typed it right, or ask your King for a new one.');
  const cycle = { id: l.cycle_id, start_date: l.start_date };

  const s = await readSigned(readCookie(c.req, playerCookie(l.cycle_id, l.player_id)), c.env);
  const inside = l.pin_hash && s && s.pl === l.player_id && s.cy === l.cycle_id && s.v === l.epoch;
  const enter = async (epoch) => json(await playerState(c, cycle, l), 200, cookie(
    playerCookie(l.cycle_id, l.player_id), await signSession({ pl: l.player_id, cy: l.cycle_id, v: epoch, exp: cycleEnd(cycle) + DAY }, c.env),
    Math.ceil((cycleEnd(cycle) + DAY - c.now) / 1000), c.url));

  if (!what && is(c, 'GET')) {
    if (inside) return json(await playerState(c, cycle, l));
    // Never say whose link it is: that's what the visitor has to know.
    return json({ step: l.fails >= MAX_FAILS ? 'locked' : l.pin_hash ? 'pin' : 'claim', kingdom: l.kingdom_id });
  }

  if ((what === 'claim' || what === 'unlock') && is(c, 'POST')) {
    const claim = what === 'claim';
    if (claim && l.pin_hash) refuse(409, 'claimed', 'This link already has a PIN. Enter it, or ask your King to reset it.');
    if (!claim && !l.pin_hash) refuse(409, 'unclaimed', 'This link was reset. Reload the page to set it up again.');
    const pin = String(c.body.pin || '');
    if (!/^\d{4,8}$/.test(pin)) refuse(400, 'bad_pin', 'A PIN is 4 to 8 digits.');
    // Count the try before checking it, so trying many at once doesn't get past the limit.
    const counted = await c.db.prepare('UPDATE cycle_players SET fails = fails + 1 WHERE cycle_id = ?1 AND player_id = ?2 AND epoch = ?3 AND fails < ?4')
      .bind(l.cycle_id, l.player_id, l.epoch, MAX_FAILS).run();
    if (counted.meta.changes !== 1) refuse(423, 'locked', 'Too many wrong tries, so this link is locked. Ask your King to reset it.');
    const who = nameKey(c.body.name);
    const ok = claim
      ? alliKey(c.body.alliance) === l.alliance_key && (who === l.name_key || (!!l.game_id && who === l.game_id))
      : await pinHash(l, pin, c.env) === l.pin_hash;
    if (!ok) {
      const left = MAX_FAILS - l.fails - 1;
      const tries = left > 0 ? ` ${left} ${left === 1 ? 'try' : 'tries'} left.` : ' The link is now locked. Ask your King to reset it.';
      refuse(left > 0 ? 403 : 423, left > 0 ? 'no_match' : 'locked', (claim ? 'That alliance and name don\'t match this link.' : 'Wrong PIN.') + tries);
    }
    const saved = await c.db.prepare(
      claim ? 'UPDATE cycle_players SET fails = 0, pin_hash = ?4, opened_at = ?5 WHERE cycle_id = ?1 AND player_id = ?2 AND epoch = ?3 AND pin_hash IS NULL'
        : 'UPDATE cycle_players SET fails = 0 WHERE cycle_id = ?1 AND player_id = ?2 AND epoch = ?3 AND pin_hash = ?4'
    ).bind(...[l.cycle_id, l.player_id, l.epoch, await pinHash(l, pin, c.env)].concat(claim ? [c.now] : [])).run();
    if (saved.meta.changes !== 1) refuse(409, 'claimed', 'This link was just set up somewhere else. If that wasn\'t you, ask your King to reset it.');
    return enter(l.epoch);
  }

  if (!inside) refuse(401, 'locked_out', 'Enter your PIN again.');
  if (what === 'days' && is(c, 'PUT')) {
    const day = integer(d, 1, 5) ?? noRoute();
    const row = await loadDay(c, cycle, day);
    if (row.generated_at) refuse(409, 'generated', 'The schedule for that day is already made. Message your King to change it.');
    if (!row.buff) refuse(409, 'no_buffs', 'No buffs are planned for that day.');
    if (c.now >= dayStart(cycle, day) + DAY) refuse(409, 'day_over', 'That day is over.');
    const { buff, slots } = c.body;
    if (buff !== null && !BUFFS.includes(buff)) refuse(400, 'bad_buff', 'Pick a buff from the list.');
    if (!/^[01]{48}$/.test(slots || '')) refuse(400, 'bad_slots', 'Pick your times again.');
    if (buff && !slots.includes('1', firstOpenSlot(cycle, day, c.now))) refuse(400, 'no_times', 'Pick at least one time that hasn\'t passed, or say you don\'t need a buff.');
    // The day may have been generated since the check above, so the write checks again.
    const saved = await c.db.prepare(
      `INSERT INTO availability (cycle_id, player_id, day, buff, slots, answered_at, updated_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?6 WHERE EXISTS (SELECT 1 FROM cycle_days WHERE cycle_id = ?1 AND day = ?3 AND generated_at IS NULL)
       ON CONFLICT(cycle_id, player_id, day) DO UPDATE SET buff = excluded.buff, slots = excluded.slots, updated_at = excluded.updated_at`
    ).bind(l.cycle_id, l.player_id, day, buff, buff ? slots : '0'.repeat(SLOTS), c.now).run();
    if (saved.meta.changes !== 1) refuse(409, 'generated', 'The schedule for that day is already made. Message your King to change it.');
    return json(await playerState(c, cycle, l));
  }
  noRoute();
}

async function playerState(c, cycle, l) {
  const mine = await all(c.db.prepare('SELECT day, buff, slots FROM availability WHERE cycle_id = ?1 AND player_id = ?2').bind(l.cycle_id, l.player_id));
  const slot = await all(c.db.prepare('SELECT day, buff, slot, moved_from_buff, moved_from_slot FROM assignments WHERE cycle_id = ?1 AND player_id = ?2').bind(l.cycle_id, l.player_id));
  const off = await all(c.db.prepare('SELECT day, buff, slot FROM cancellations WHERE cycle_id = ?1 AND player_id = ?2').bind(l.cycle_id, l.player_id));
  const v = await schedule(c, l.kingdom_id, cycle);
  return {
    step: 'in', ...v, player: { alliance: l.alliance, name: l.name },
    days: v.days.map((d) => ({
      ...d,
      answer: (({ buff, slots } = {}) => slots ? { buff, slots } : null)(mine.find((a) => a.day === d.day)),
      mine: d.published ? ((a) => a ? { buff: a.buff, slot: a.slot, was: a.moved_from_slot == null ? null : { buff: a.moved_from_buff, slot: a.moved_from_slot } } : null)(slot.find((a) => a.day === d.day)) : null,
      cancelled: d.published ? ((x) => x ? { buff: x.buff, slot: x.slot } : null)(off.find((x) => x.day === d.day)) : null,
    })),
  };
}

/* ---------- the schedule other people see: published days only, names and times only ---------- */

async function schedule(c, kingdomId, cycle) {
  const days = await all(c.db.prepare('SELECT day, buff, generated_at, published_at FROM cycle_days WHERE cycle_id = ?1 ORDER BY day').bind(cycle.id));
  const slots = await all(c.db.prepare(
    `SELECT a.day, a.buff, a.slot, p.alliance, p.name FROM assignments a JOIN players p ON p.id = a.player_id
     JOIN cycle_days d ON d.cycle_id = a.cycle_id AND d.day = a.day WHERE a.cycle_id = ?1 AND d.published_at IS NOT NULL ORDER BY a.slot`).bind(cycle.id));
  return {
    kingdom: kingdomId, now: c.now, cycle: { start: cycle.start_date },
    days: days.map((d) => ({
      day: d.day, buff: d.buff, made: !!d.generated_at, published: !!d.published_at, firstOpen: firstOpenSlot(cycle, d.day, c.now),
      slots: slots.filter((s) => s.day === d.day).map(({ buff, slot, alliance, name }) => ({ buff, slot, alliance, name })),
    })),
  };
}

async function viewPublic(c) {
  const id = integer(c.path[1], 1, 99999);
  const k = id && await c.db.prepare('SELECT public_schedule FROM kingdoms WHERE id = ?1').bind(id).first();
  const cycle = k && k.public_schedule && await currentCycle(c, id);
  if (!cycle) refuse(404, 'not_public', 'This kingdom hasn\'t made its buff schedule public.');
  return schedule(c, id, cycle);
}

async function viewShared(c) {
  const wrong = await guard(c);
  const code = readCode(c.path[1]);
  const row = code && await c.db.prepare('SELECT cy.*, s.expires_at FROM share_links s JOIN cycles cy ON cy.id = s.cycle_id WHERE s.code = ?1 AND s.expires_at > ?2').bind(code, c.now).first();
  if (!row) await wrong('This link has expired or was removed. Ask whoever sent it for a new one.');
  return { ...(await schedule(c, row.kingdom_id, row)), expiresAt: row.expires_at };
}

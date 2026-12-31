// KvK Rally Command: shared boards. A board has two links, one that can change it and one that can only watch; whoever has
// a link is trusted with it, and a commander can replace either one. There's no sign-in.
//
// The database holds the board. The live-updates Worker (live/) only passes each new version on to everyone who has the
// board open. Without it, pages ask for the board every few seconds instead.

import { apply, blank, OpError } from '../rallies/core.js';
import { guard, newCode, Refuse, refuse } from './buffs.js';
import { json, keyedHash, sameOrigin } from './http.js';

const DAY = 864e5, MAX_BODY = 64 * 1024, MAX_OPS = 20, TRIES = 6;
const CODE = 12;                               // 31^12 links, so nobody finds one by guessing
const NEW_BOARDS = 10, WINDOW = 600e3;         // per visitor in ten minutes
const UNUSED = 90 * DAY;                       // boards nobody has changed for this long are deleted

export async function handleRallies(req, url, env, waitUntil) {
  try {
    if (req.method !== 'GET') {
      if (!sameOrigin(req, url)) refuse(403, 'origin', 'That request came from another site.');
      if (!(req.headers.get('content-type') || '').includes('application/json')) refuse(415, 'content_type', 'Expected JSON.');
    }
    const c = { req, url, env, db: env.DB, now: Date.now(), method: req.method, waitUntil, path: url.pathname.split('/').slice(3).map(decodeURIComponent) };
    if (req.method !== 'GET') {
      const text = await req.text();
      if (text.length > MAX_BODY) refuse(413, 'too_large', 'That\u2019s too much to send at once.');
      try { c.body = JSON.parse(text || '{}') || {}; } catch { refuse(400, 'bad_json', 'Expected JSON.'); }
    }
    const [area] = c.path;
    if (area === 'time' && c.method === 'GET') return json({ now: c.now });
    if (area === 'boards' && c.method === 'POST') return json(await createBoard(c));
    if (area === 'b') return await board(c);
    refuse(404, 'not_found', 'Nothing here.');
  } catch (e) {
    if (e instanceof Refuse) return json({ error: e.error, message: e.message, now: Date.now() }, e.status);
    throw e;
  }
}

async function createBoard(c) {
  const visitor = await keyedHash(`board:${c.req.headers.get('cf-connecting-ip') || 'local'}`, c.env), bucket = Math.floor(c.now / WINDOW);
  const { n } = await c.db.prepare('INSERT INTO attempts (visitor, bucket, n) VALUES (?1, ?2, 1) ON CONFLICT(visitor, bucket) DO UPDATE SET n = n + 1 RETURNING n').bind(visitor, bucket).first();
  if (n > NEW_BOARDS) refuse(429, 'slow_down', 'You\u2019ve made a lot of boards. Wait ten minutes and try again.');
  const edit = newCode(CODE), view = newCode(CODE);
  await c.db.batch([
    c.db.prepare('DELETE FROM rally_boards WHERE updated_at < ?1').bind(c.now - UNUSED),
    c.db.prepare('INSERT INTO rally_boards (edit_code, view_code, state, version, created_at, updated_at) VALUES (?1, ?2, ?3, 1, ?4, ?4)').bind(edit, view, JSON.stringify(blank(c.body.title)), c.now),
  ]);
  return { edit, view };
}

async function board(c) {
  const [, raw, what] = c.path, code = String(raw || '').toUpperCase();
  const row = /^[2-9A-HJKMNP-Z]{12}$/.test(code) && await c.db.prepare('SELECT * FROM rally_boards WHERE edit_code = ?1 OR view_code = ?1').bind(code).first();
  if (!row) await (await guard(c))('This link doesn\u2019t open a board. A commander may have replaced it, so ask them for the new one.');
  const role = row.edit_code === code ? 'edit' : 'view';

  if (!what && c.method === 'GET') {
    const seen = Number(c.url.searchParams.get('v'));
    if (seen && seen === row.version) return json({ now: Date.now(), version: row.version, same: true });
    return json({ ...reply(row), role, live: !!c.env.LIVE, ...(role === 'edit' ? { links: { edit: row.edit_code, view: row.view_code } } : {}) });
  }
  if (what === 'live' && c.method === 'GET') {
    if (!c.env.LIVE || (c.req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') refuse(404, 'not_found', 'Nothing here.');
    if (c.req.headers.get('origin') && !sameOrigin(c.req, c.url)) refuse(403, 'origin', 'That request came from another site.');
    return hub(c, row.id).fetch(new Request('https://live/join', { headers: { upgrade: 'websocket' } }));
  }
  if (role !== 'edit') refuse(403, 'view_only', 'This link can only watch the board. Ask a commander for the link that can change it.');
  if (what === 'ops' && c.method === 'POST') return json(await change(c, row));
  if (what === 'links' && c.method === 'POST') return json(await replaceLink(c, row));
  refuse(404, 'not_found', 'Nothing here.');
}

const reply = (row) => ({ now: Date.now(), version: row.version, state: JSON.parse(row.state) });

// Two commanders can tap at the same moment, so each change is made to the newest version and tried again if it moved on.
async function change(c, row) {
  const ops = Array.isArray(c.body.ops) && c.body.ops.length && c.body.ops.length <= MAX_OPS ? c.body.ops : refuse(400, 'bad_request', 'Nothing to change.');
  for (let i = 0; i < TRIES; i++) {
    let state = JSON.parse(row.state);
    try { for (const op of ops) state = apply(state, op, Date.now()); } catch (e) {
      if (e instanceof OpError) refuse(409, 'cant', e.message);
      throw e;
    }
    const next = { ...row, state: JSON.stringify(state), version: row.version + 1 };
    const saved = await c.db.prepare('UPDATE rally_boards SET state = ?2, version = ?3, updated_at = ?4 WHERE id = ?1 AND version = ?5').bind(row.id, next.state, next.version, Date.now(), row.version).run();
    if (saved.meta.changes === 1) { tell(c, row.id, 'push', JSON.stringify(reply(next))); return reply(next); }
    row = await c.db.prepare('SELECT * FROM rally_boards WHERE id = ?1').bind(row.id).first() || refuse(404, 'gone', 'This board is gone.');
  }
  refuse(503, 'busy', 'Too many changes at once. Try again.');
}

async function replaceLink(c, row) {
  const which = c.body.which === 'edit' ? 'edit' : c.body.which === 'view' ? 'view' : refuse(400, 'bad_request', 'Pick a link.');
  const code = newCode(CODE);
  await c.db.prepare(`UPDATE rally_boards SET ${which}_code = ?2 WHERE id = ?1`).bind(row.id, code).run();
  tell(c, row.id, 'kick', '');               // everyone reconnects, and the old link no longer lets anyone in
  return { links: { edit: row.edit_code, view: row.view_code, [which]: code } };
}

const hub = (c, id) => c.env.LIVE.get(c.env.LIVE.idFromName(`board-${id}`));
// A missed message only means the page finds out a little later, so it never fails the change itself.
function tell(c, id, what, body) {
  if (!c.env.LIVE) return;
  const sent = hub(c, id).fetch(`https://live/${what}`, { method: 'POST', body }).catch((e) => console.error('live update failed:', e));
  if (c.waitUntil) c.waitUntil(sent);
}

// Tiny server for the tests. Port 4173 is static files only, like GitHub Pages. With API=1 (port 4174) the real code in
// lib/ also answers /api and /auth, over an in-memory database that POST /test/reset empties.
const http = require('http'), fs = require('fs'), path = require('path');
const { Readable } = require('stream');
const root = path.join(__dirname, '..');
const planner = path.resolve(process.env.PLANNER_HTML || path.join(root, 'bear-trap', 'index.html'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const rewrites = fs.readFileSync(path.join(root, '_redirects'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(' '));
const port = +process.env.PORT || 4173;
const env = { DISCORD_CLIENT_ID: 'cid', DISCORD_CLIENT_SECRET: 'csecret', SESSION_SECRET: 'test-session-secret', ADMIN_DISCORD_IDS: '1' };
const reset = () => Object.assign(env, { DB: require('./d1')().DB });
if (process.env.API) reset();

async function api(req, res, url) {
  if (url.pathname === '/test/reset') { reset(); return res.writeHead(204).end(); }
  if (url.pathname === '/test/login') {                                     // sign in without Discord
    const { signSession } = await import('../lib/http.js');
    const [id, name] = [url.searchParams.get('id'), url.searchParams.get('name')];
    await env.DB.prepare('INSERT INTO users (id, name, created_at, last_login) VALUES (?1, ?2, 0, 0) ON CONFLICT DO NOTHING').bind(id, name).run();
    const token = await signSession({ uid: id, name, exp: Date.now() + 864e5 }, env);
    return res.writeHead(302, { location: url.searchParams.get('next') || '/buffs/', 'set-cookie': `ks_session=${token}; Path=/; HttpOnly` }).end();
  }
  const { handle } = await import('../lib/app.js');
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Readable.toWeb(req);
  const r = await handle(new Request(url, { method: req.method, headers: req.headers, body, duplex: 'half' }), env);
  res.writeHead(r.status, { ...Object.fromEntries(r.headers), ...(r.headers.getSetCookie().length ? { 'set-cookie': r.headers.getSetCookie() } : {}) });
  res.end(Buffer.from(await r.arrayBuffer()));
}

http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (process.env.API && /^\/(api|auth|test)\//.test(url.pathname)) return api(req, res, url).catch((e) => { console.error(e); res.writeHead(500).end(); });
  let p = url.pathname;
  const to = rewrites.find(([r]) => r.endsWith('*') ? p.startsWith(r.slice(0, -1)) : p === r);
  if (to) p = to[1];
  if (p.endsWith('/')) p += 'index.html';
  const file = p === '/bear-trap/index.html' ? planner : path.join(root, path.normalize(p));
  if (!/^\/(index\.html$|bear-trap\/|buffs\/|rallies\/)/.test(p) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1');

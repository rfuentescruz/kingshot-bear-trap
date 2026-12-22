// Tiny static server for the tests: serves index.html (or $PLANNER_HTML) at http://127.0.0.1:$PORT/, plus the guide's
// screenshots under /img/
const http = require('http'), fs = require('fs'), path = require('path');
const file = path.resolve(process.env.PLANNER_HTML || path.join(__dirname, '..', 'index.html'));
const imgDir = path.join(__dirname, '..', 'img');
http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  const m = p.match(/^\/img\/([\w-]+\.webp)$/);
  if (m && fs.existsSync(path.join(imgDir, m[1]))) {
    res.writeHead(200, { 'content-type': 'image/webp' });
    return fs.createReadStream(path.join(imgDir, m[1])).pipe(res);
  }
  if (p !== '/') { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}).listen(+process.env.PORT || 4173, '127.0.0.1');

// Tiny static server for the tests: serves index.html (or $PLANNER_HTML) at http://127.0.0.1:$PORT/
const http = require('http'), fs = require('fs'), path = require('path');
const file = path.resolve(process.env.PLANNER_HTML || path.join(__dirname, '..', 'index.html'));
http.createServer((req, res) => {
  if (req.url.split('?')[0] !== '/') { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}).listen(+process.env.PORT || 4173, '127.0.0.1');

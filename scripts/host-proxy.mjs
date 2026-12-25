// Forwards 5174 -> Vite on 5173, rewriting the Host header so Vite accepts tunnel host names.
import http from 'http';
const TARGET = { host: 'localhost', port: 5173 };
http.createServer((req, res) => {
  const headers = { ...req.headers, host: 'localhost:5173' };
  const up = http.request({ ...TARGET, path: req.url, method: req.method, headers }, (r) => {
    res.writeHead(r.statusCode || 502, r.headers);
    r.pipe(res);
  });
  up.on('error', () => { res.writeHead(502); res.end('upstream unavailable'); });
  req.pipe(up);
}).listen(5174, () => console.log('host proxy on 5174'));

// Local / Docker server: serves the app and the two AI functions.
// No dependencies. Run with `node server.js` or `docker compose up`.
// Works with no .env and no keys: AI features then report "key not set".
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import understand from './api/understand.js';
import readPhoto from './api/read-photo.js';
import { provider } from './api/_lib.js';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const ROUTES = { '/api/understand': understand, '/api/read-photo': readPhoto };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon' };

function wrap(res) {
  const r = {
    status(code) { res.statusCode = code; return r; },
    json(obj) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)); return r; },
  };
  return r;
}

http.createServer(async (req, res) => {
  const path = decodeURIComponent((req.url || '/').split('?')[0]);
  const handler = ROUTES[path];
  if (handler) {
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 6_000_000) { res.statusCode = 413; return res.end(); }
    }
    try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
    try { await handler(req, wrap(res)); } catch (e) { console.error(e); res.statusCode = 500; res.end(); }
    return;
  }
  // Static files: only the app itself, never server code or env files.
  const file = path === '/' ? 'index.html' : normalize(path).replace(/^([/\\])+/, '');
  if (!/^[\w.-]+\.(html|png|svg|ico|css)$/.test(file)) { res.statusCode = 404; return res.end('Not found'); }
  try {
    const data = await readFile(join(ROOT, file));
    res.setHeader('content-type', TYPES[extname(file)] || 'application/octet-stream');
    res.end(data);
  } catch {
    res.statusCode = 404; res.end('Not found');
  }
}).listen(PORT, () => {
  const p = provider();
  console.log(`Dukaan Voice running at http://localhost:${PORT}`);
  console.log(p ? `AI: on (${p})` : 'AI: key not set. The app works in basic mode; add a key to .env to turn AI on.');
});

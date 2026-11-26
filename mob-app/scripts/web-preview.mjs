/**
 * Runs the app in a browser against the Kalvi server: `npm run web`, then open http://localhost:8090.
 *
 * The server only accepts browser calls from the Kalvi web app's origin (CORS), so a browser tab on Metro's port can't
 * reach it. This starts Metro on :8081 and a small proxy on :8090 that serves the app and forwards /api to the server
 * under the trusted origin. Session cookies are renamed kalvi.* ⇄ kalvim.* on the way through, so signing in here never
 * replaces your Kalvi web login in the same browser. Phones (Expo Go) don't need any of this.
 *
 *   KALVI_API         server to forward /api to   (default http://localhost:4000)
 *   KALVI_WEB_ORIGIN  origin the server trusts    (default http://localhost:3000)
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const PORT = 8090;
/** Metro's port: 8081, or the next free one when another `expo start` (e.g. for Expo Go) already has it. */
const free = (port) =>
  new Promise((ok) => {
    const t = net.createServer().once('error', () => ok(false)).once('listening', () => t.close(() => ok(true)));
    t.listen(port);
  });
let metroPort = 8081;
while (!(await free(metroPort))) metroPort++;
const METRO = { host: 'localhost', port: metroPort };
const api = new URL(process.env.KALVI_API ?? 'http://localhost:4000');
const API = { host: api.hostname, port: Number(api.port || 80) };
const ORIGIN = process.env.KALVI_WEB_ORIGIN ?? 'http://localhost:3000';

http
  .createServer((req, res) => {
    const isApi = req.url.startsWith('/api/');
    const target = isApi ? API : METRO;
    const headers = { ...req.headers, host: `${target.host}:${target.port}` };
    if (isApi) {
      headers.origin = ORIGIN;
      delete headers.referer;
      const mine = (req.headers.cookie ?? '')
        .split(/;\s*/)
        .filter((c) => c.startsWith('kalvim.'))
        .map((c) => c.replace(/^kalvim\./, 'kalvi.'));
      if (mine.length) headers.cookie = mine.join('; ');
      else delete headers.cookie;
    }
    const up = http.request({ ...target, method: req.method, path: req.url, headers }, (r) => {
      const out = { ...r.headers };
      if (isApi && out['set-cookie']) out['set-cookie'] = out['set-cookie'].map((c) => c.replace(/^kalvi\./, 'kalvim.'));
      res.writeHead(r.statusCode ?? 502, out);
      r.pipe(res);
    });
    up.on('error', (e) => {
      res.writeHead(502, { 'content-type': 'text/plain' });
      res.end(isApi ? `Can't reach the Kalvi server at ${api.origin} — is it running?` : `Metro isn't ready yet (${e.message || e.code}). Reload in a moment.`);
    });
    req.pipe(up);
  })
  .listen(PORT, () => console.log(`\n  Kalvi Placement (web) → http://localhost:${PORT}\n`));

const metro = spawn('npx', ['expo', 'start', '--port', String(METRO.port)], {
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  shell: true,
  stdio: 'inherit',
  env: { ...process.env, EXPO_PUBLIC_API_URL: `http://localhost:${PORT}/api`, BROWSER: 'none' },
});
metro.on('exit', (code) => process.exit(code ?? 0));

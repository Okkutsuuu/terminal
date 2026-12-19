// A small web server that serves the interface the way the app bundles it, for looking at it in
// an ordinary browser with a stand-in for the native host (fakehost.js). For interface work on a
// machine with no Mac build. What it shows is not a macOS result: the app's own self-test is.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, '../../..');
const mod = path.join(app, 'node_modules');
const X = path.join(mod, '@xterm');
const J = path.join(mod, '@fontsource/jetbrains-mono');
const HG = path.join(mod, '@fontsource-variable/hanken-grotesk/files');
const FM = path.join(mod, '@fontsource/fragment-mono/files');

const vendor = {
  'xterm.js': `${X}/xterm/lib/xterm.js`, 'xterm.css': `${X}/xterm/css/xterm.css`,
  'addon-webgl.js': `${X}/addon-webgl/lib/addon-webgl.js`, 'addon-unicode11.js': `${X}/addon-unicode11/lib/addon-unicode11.js`,
  'addon-search.js': `${X}/addon-search/lib/addon-search.js`, 'addon-web-links.js': `${X}/addon-web-links/lib/addon-web-links.js`,
};
const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };

/// The settings' defaults, read from the schema in Settings.swift so the two cannot drift apart.
export function settingsDefaults() {
  const src = fs.readFileSync(path.join(app, 'Sources/OkkutsuCore/Settings.swift'), 'utf8');
  const out = {};
  // A default written as a name (`stagePlatforms`) is a list declared above the schema.
  const named = (name) => JSON.parse(src.match(new RegExp(`static let ${name} = (\\[.*\\])`))[1]);
  for (const m of src.matchAll(/^\s*"([\w.]+)": \((.+), \.\w+/gm)) {
    const raw = m[2].trim();
    if (raw === '[String: String]()') out[m[1]] = {};
    else if (raw === '[String]()') out[m[1]] = [];
    else out[m[1]] = /^[A-Za-z_]\w*$/.test(raw) && !['true', 'false'].includes(raw) ? named(raw) : JSON.parse(raw);
  }
  return out;
}

function resolve(url) {
  const u = decodeURIComponent(url.split('?')[0]);
  if (u === '/' || u === '/index.html') return { index: true };
  if (u === '/fakehost.js') return { file: path.join(here, 'fakehost.js') };
  if (u.startsWith('/vendor/')) return { file: vendor[u.slice(8)] };
  if (u === '/fonts/jetbrains-mono.css') {
    const css = ['400.css', '700.css'].map((f) => fs.readFileSync(path.join(J, f), 'utf8')).join('\n')
      .replace(/url\(\.\/files\//g, 'url(./jetbrains/').replace(/, url\([^)]*\.woff\) format\(.woff.\)/g, '');
    return { body: css, type: 'text/css' };
  }
  if (u.startsWith('/fonts/jetbrains/')) return { file: path.join(J, 'files', path.basename(u)) };
  if (u.startsWith('/fonts/hanken/')) return { file: path.join(HG, path.basename(u)) };
  if (u.startsWith('/fonts/fragment/')) return { file: path.join(FM, path.basename(u)) };
  if (u.startsWith('/config/')) return { file: path.join(app, 'config', path.basename(u)) };
  if (u.startsWith('/js/') || u.startsWith('/css/')) {
    const f = path.join(app, 'web', u);
    return f.startsWith(path.join(app, 'web')) ? { file: f } : {};
  }
  return {};
}

export function serve(port = 0) {
  const server = http.createServer((req, res) => {
    const r = resolve(req.url);
    try {
      if (r.index) {
        // The app's page, minus its content policy (which allows only the app's own scheme) and
        // with the stand-in host loaded first.
        const html = fs.readFileSync(path.join(app, 'web/index.html'), 'utf8')
          .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '')
          .replace('<title>', `<script>window.__config = ${JSON.stringify({
            settings: settingsDefaults(),
            branding: JSON.parse(fs.readFileSync(path.join(app, 'config/branding.json'), 'utf8')),
            platforms: JSON.parse(fs.readFileSync(path.join(app, 'config/platforms.json'), 'utf8')),
            commands: JSON.parse(fs.readFileSync(path.join(app, 'config/commands.json'), 'utf8')),
          })}</script><script src="fakehost.js"></script><title>`);
        res.writeHead(200, { 'content-type': 'text/html' }); res.end(html); return;
      }
      if (r.body !== undefined) { res.writeHead(200, { 'content-type': r.type }); res.end(r.body); return; }
      if (r.file && fs.existsSync(r.file)) {
        res.writeHead(200, { 'content-type': types[path.extname(r.file)] || 'application/octet-stream' });
        res.end(fs.readFileSync(r.file)); return;
      }
    } catch (e) { /* falls through to 404 */ }
    res.writeHead(404); res.end('not found');
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await serve(Number(process.env.PORT) || 4173);
  console.log(`The interface with a stand-in host: ${url}`);
}

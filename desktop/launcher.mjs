// Standalone desktop launcher:
// 1. Quietly fast-forwards from origin/main (with a short timeout so offline still works).
// 2. Automatically rebuilds dist/ if HEAD changed or any file in src/ is newer than dist/index.html.
// 3. Serves dist/ on 127.0.0.1:4179 and opens a dedicated desktop app window.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const stampFile = path.join(rootDir, '.vite', 'desktop-built-head');
const PORT = 4179;
const URL = `http://127.0.0.1:${PORT}`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function newestMtime(dir) {
  let max = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) max = Math.max(max, newestMtime(full));
    else max = Math.max(max, fs.statSync(full).mtimeMs);
  }
  return max;
}

function currentHead() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: rootDir, timeout: 2000, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function syncAndRebuildIfNeeded() {
  // Fast-forward from origin/main when online; ignore failures when offline or working on local changes.
  try {
    execFileSync('git', ['pull', '--ff-only', 'origin', 'main'], { cwd: rootDir, timeout: 4500, stdio: 'ignore' });
  } catch { /* offline or non-ff; keep local state */ }

  const distIndex = path.join(distDir, 'index.html');
  const head = currentHead();
  const prevHead = fs.existsSync(stampFile) ? fs.readFileSync(stampFile, 'utf8').trim() : '';
  const distMtime = fs.existsSync(distIndex) ? fs.statSync(distIndex).mtimeMs : 0;
  const fileMtime = (rel) => {
    const p = path.join(rootDir, rel);
    return fs.existsSync(p) ? fs.statSync(p).mtimeMs : 0;
  };
  const srcMtime = Math.max(
    newestMtime(path.join(rootDir, 'src')),
    newestMtime(path.join(rootDir, 'public')),
    fileMtime('index.html'),
    fileMtime('package.json'),
    fileMtime('vite.config.ts'),
  );

  const stale = !distMtime || srcMtime > distMtime || (head && head !== prevHead);
  if (stale) {
    const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
    if (fs.existsSync(viteBin)) {
      execFileSync(process.execPath, [viteBin, 'build'], { cwd: rootDir, stdio: 'ignore' });
    }
  }
  if (head) {
    fs.mkdirSync(path.dirname(stampFile), { recursive: true });
    fs.writeFileSync(stampFile, head);
  }
}

function startStatic() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
      let file = path.join(distDir, rel);
      if (!file.startsWith(distDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        file = path.join(distDir, 'index.html');
      }
      const ext = path.extname(file);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE') resolve(null);
      else reject(err);
    });
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

function findBrowser() {
  const candidates = [
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

syncAndRebuildIfNeeded();

const electronExe = path.join(__dirname, 'node_modules', 'electron', 'dist', 'electron.exe');
if (fs.existsSync(electronExe)) {
  const child = spawn(electronExe, [__dirname], { stdio: 'ignore', detached: false });
  child.on('exit', () => process.exit(0));
} else {
  const server = await startStatic();
  const browser = findBrowser();
  if (browser) {
    const profileDir = path.join(process.env.LOCALAPPDATA || rootDir, 'TravelPlannerDesktop');
    const child = spawn(browser, [
      `--app=${URL}`,
      `--user-data-dir=${profileDir}`,
      '--window-size=1320,880',
      '--no-first-run',
    ], { stdio: 'ignore' });
    child.on('exit', () => {
      if (server) server.close();
      process.exit(0);
    });
  } else {
    spawn('cmd', ['/c', 'start', '', URL], { stdio: 'ignore' });
  }
}

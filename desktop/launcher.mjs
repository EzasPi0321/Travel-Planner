// Standalone desktop launcher: serves dist/ on a fixed local port and opens a dedicated app window
// (Electron if its binary is installed, otherwise Edge/Chrome in --app mode with a dedicated profile).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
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
      if (err && err.code === 'EADDRINUSE') resolve(null); // already serving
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
    // Fallback: open in default browser and keep server alive
    spawn('cmd', ['/c', 'start', '', URL], { stdio: 'ignore' });
  }
}

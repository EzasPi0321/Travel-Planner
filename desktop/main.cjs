const { app, BrowserWindow, shell } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

function startStaticServer(distDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
      let file = path.join(distDir, rel);
      // inside dist only: a bare prefix test would also pass a sibling folder such as dist-old
      if (!file.startsWith(distDir + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        file = path.join(distDir, 'index.html');
      }
      const ext = path.extname(file);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

let staticSrv = null;

app.whenReady().then(async () => {
  const distDir = path.resolve(__dirname, '..', 'dist');
  const devUrl = process.env.TRAVEL_PLANNER_DEV_URL;
  let url = devUrl;
  if (!url) {
    const started = await startStaticServer(distDir);
    staticSrv = started.server;
    url = started.url;
  }

  const win = new BrowserWindow({
    width: 1320,
    height: 880,
    minWidth: 400,
    minHeight: 600,
    title: 'Travel Planner',
    backgroundColor: '#F4EDE0',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // the window only ever shows the app: a link to another site opens in the browser instead of replacing it
  const appOrigin = new URL(url).origin;
  win.webContents.on('will-navigate', (e, target) => {
    if (new URL(target).origin === appOrigin) return;
    e.preventDefault();
    if (/^https?:\/\//.test(target)) shell.openExternal(target);
  });

  win.webContents.setWindowOpenHandler(({ url: ext }) => {
    if (/^https?:\/\//.test(ext)) shell.openExternal(ext);
    return { action: 'deny' };
  });

  await win.loadURL(url);
});

app.on('window-all-closed', () => {
  if (staticSrv) staticSrv.close();
  if (process.platform !== 'darwin') app.quit();
});

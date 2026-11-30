// npm run anywhere: share the trip with friends on any network, from this computer.
// Starts a Cloudflare quick tunnel (free, no account) to the trip server, reads the public https address it gets,
// and starts the trip server with PUBLIC_URL set so share links use that address. Ctrl-C stops both.
// The address changes every time this starts, so share a fresh link after a restart. This computer must stay on.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const PORT = process.env.PORT ?? '8787';
/** Cloudflare refuses quick tunnels for a while when asked too often (429): wait and ask again, this many times. */
const TRIES = 6;
const WAIT_MS = 30_000;

function findCloudflared() {
  if (process.env.CLOUDFLARED && existsSync(process.env.CLOUDFLARED)) return process.env.CLOUDFLARED;
  const win = [
    `${process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'}\\cloudflared\\cloudflared.exe`,
    `${process.env.ProgramFiles ?? 'C:\\Program Files'}\\cloudflared\\cloudflared.exe`,
  ];
  return win.find((p) => existsSync(p)) ?? 'cloudflared';
}

const children = new Set();
const stopAll = (code = 0) => { for (const c of children) { try { c.kill(); } catch { /* already gone */ } } process.exit(code); };
process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

const LINE_BREAK = /\r?\n/;
const ADDRESS = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;
let started = false;

function startServer(url) {
  started = true;
  console.log(`\nPublic address: ${url}\nShare links from Plan with friends now use it. Open the app at that address, or anywhere you like.\n`);
  // TRUST_PROXY: requests arrive through the tunnel, so the server reads each friend's own address for its rate limits
  const server = spawn('npx tsx server/index.ts --lan', { stdio: 'inherit', shell: true, env: { ...process.env, PORT, PUBLIC_URL: url, TRUST_PROXY: '1' } });
  children.add(server);
  server.on('exit', (code) => { console.error(`The trip server stopped (exit ${code}).`); stopAll(code ?? 1); });
}

function startTunnel(attempt) {
  const tunnel = spawn(findCloudflared(), ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(tunnel);
  /** cloudflared's last lines, shown if it stops, so the reason is on screen */
  const lastLines = [];
  let busy = false;
  const onOutput = (chunk) => {
    const text = String(chunk);
    for (const l of text.split(LINE_BREAK)) if (l.trim()) { lastLines.push(l); if (lastLines.length > 8) lastLines.shift(); }
    if (/status 429/.test(text)) busy = true;
    const m = ADDRESS.exec(text);
    if (m && !started) startServer(m[0]);
  };
  tunnel.stdout.on('data', onOutput);
  tunnel.stderr.on('data', onOutput);
  tunnel.on('error', (e) => {
    console.error(`Could not start cloudflared (${e.message}). Install it with: winget install --id Cloudflare.cloudflared`);
    stopAll(1);
  });
  tunnel.on('exit', (code) => {
    children.delete(tunnel);
    if (!started && busy && attempt < TRIES) {
      console.log(`Cloudflare is busy handing out tunnels. Trying again in ${WAIT_MS / 1000} seconds (${attempt} of ${TRIES})…`);
      setTimeout(() => startTunnel(attempt + 1), WAIT_MS);
      return;
    }
    console.error(lastLines.join('\n'));
    console.error(started ? 'The tunnel stopped. Friends elsewhere can no longer reach the trip.' : `The tunnel could not start (exit ${code}).`);
    stopAll(code ?? 1);
  });
}

console.log('Starting the tunnel…');
startTunnel(1);

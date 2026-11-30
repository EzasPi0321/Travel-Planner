// npm run anywhere: share the trip with friends on any network, from this computer.
//
// With NGROK_DOMAIN and NGROK_AUTHTOKEN in .env (a free ngrok account gives one fixed address), the trip is always at
// the same https address: share links keep working after a restart, and friends' browsers remember them.
// Without them, a Cloudflare quick tunnel (free, no account) gives a new address every time it starts.
// Either way the trip server starts with PUBLIC_URL set, so share links use the public address. Ctrl-C stops both.
// This computer must stay on.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

try { process.loadEnvFile('.env'); } catch { /* no .env file: Cloudflare quick tunnel */ }

const PORT = process.env.PORT ?? '8787';
/** Cloudflare refuses quick tunnels for a while when asked too often (429): wait and ask again, this many times. */
const TRIES = 6;
const WAIT_MS = 30_000;
const LINE_BREAK = /\r?\n/;

const children = new Set();
const stopAll = (code = 0) => { for (const c of children) { try { c.kill(); } catch { /* already gone */ } } process.exit(code); };
process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

function findTool(envVar, name, extra = []) {
  if (process.env[envVar] && existsSync(process.env[envVar])) return process.env[envVar];
  const local = process.env.LOCALAPPDATA ?? '';
  const found = [`${local}\\Microsoft\\WinGet\\Links\\${name}.exe`, ...extra].find((p) => existsSync(p));
  return found ?? name;
}

let started = false;
function startServer(url) {
  started = true;
  console.log(`\nPublic address: ${url}\nShare links from Plan with friends now use it. Open the app at that address, or anywhere you like.\n`);
  // TRUST_PROXY: requests arrive through the tunnel, so the server reads each friend's own address for its rate limits
  const server = spawn('npx tsx server/index.ts --lan', { stdio: 'inherit', shell: true, env: { ...process.env, PORT, PUBLIC_URL: url, TRUST_PROXY: '1' } });
  children.add(server);
  server.on('exit', (code) => { console.error(`The trip server stopped (exit ${code}).`); stopAll(code ?? 1); });
}

/** keep a tool's last lines, so the reason is on screen if it stops */
function tail(child, onText) {
  const lastLines = [];
  const on = (chunk) => {
    const text = String(chunk);
    for (const l of text.split(LINE_BREAK)) if (l.trim()) { lastLines.push(l); if (lastLines.length > 8) lastLines.shift(); }
    onText?.(text);
  };
  child.stdout?.on('data', on);
  child.stderr?.on('data', on);
  return lastLines;
}

// ---- ngrok: the same address every time ----
function startNgrok(domain) {
  const url = `https://${domain.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  if (!process.env.NGROK_AUTHTOKEN) console.log('No NGROK_AUTHTOKEN in .env: using the token saved by "ngrok config add-authtoken", if any.');
  console.log(`Starting ngrok at ${url}…`);
  const tunnel = spawn(findTool('NGROK', 'ngrok'), ['http', PORT, `--url=${url}`, '--log=stdout'], { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
  children.add(tunnel);
  const lastLines = tail(tunnel, (text) => { if (!started && /started tunnel|url=https:/i.test(text)) startServer(url); });
  tunnel.on('error', (e) => {
    console.error(`Could not start ngrok (${e.message}). Install it with: winget install --id ngrok.ngrok`);
    stopAll(1);
  });
  tunnel.on('exit', (code) => {
    console.error(lastLines.join('\n'));
    const auth = lastLines.some((l) => /ERR_NGROK_(4018|105|107)|authtoken|authentication/i.test(l));
    console.error(auth ? 'ngrok refused the sign-in. Check NGROK_AUTHTOKEN in .env (ngrok dashboard, Your Authtoken).'
      : lastLines.some((l) => /ERR_NGROK_(15013|320|3200)|domain|reserved/i.test(l)) ? 'ngrok refused the address. Check NGROK_DOMAIN in .env matches the domain on your ngrok dashboard (Domains).'
      : started ? 'The tunnel stopped. Friends elsewhere can no longer reach the trip.' : `ngrok could not start (exit ${code}).`);
    stopAll(code ?? 1);
  });
}

// ---- Cloudflare quick tunnel: a new address every time ----
const ADDRESS = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;
function startCloudflare(attempt) {
  const cloudflared = findTool('CLOUDFLARED', 'cloudflared', [
    `${process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'}\\cloudflared\\cloudflared.exe`,
    `${process.env.ProgramFiles ?? 'C:\\Program Files'}\\cloudflared\\cloudflared.exe`,
  ]);
  const tunnel = spawn(cloudflared, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(tunnel);
  let busy = false;
  const lastLines = tail(tunnel, (text) => {
    if (/status 429/.test(text)) busy = true;
    const m = ADDRESS.exec(text);
    if (m && !started) startServer(m[0]);
  });
  tunnel.on('error', (e) => {
    console.error(`Could not start cloudflared (${e.message}). Install it with: winget install --id Cloudflare.cloudflared`);
    stopAll(1);
  });
  tunnel.on('exit', (code) => {
    children.delete(tunnel);
    if (!started && busy && attempt < TRIES) {
      console.log(`Cloudflare is busy handing out tunnels. Trying again in ${WAIT_MS / 1000} seconds (${attempt} of ${TRIES})…`);
      setTimeout(() => startCloudflare(attempt + 1), WAIT_MS);
      return;
    }
    console.error(lastLines.join('\n'));
    console.error(started ? 'The tunnel stopped. Friends elsewhere can no longer reach the trip.' : `The tunnel could not start (exit ${code}).`);
    stopAll(code ?? 1);
  });
}

if (process.env.NGROK_DOMAIN) startNgrok(process.env.NGROK_DOMAIN);
else {
  console.log('Starting a Cloudflare quick tunnel (a new address each time; set NGROK_DOMAIN in .env for a fixed one)…');
  startCloudflare(1);
}

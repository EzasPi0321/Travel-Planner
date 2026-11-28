// The server entry point must at least parse and start: round 1 shipped a quote that broke it and no test noticed.
import { describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';

describe('server entry', () => {
  it('starts and answers /api/health', async () => {
    const port = 40000 + Math.floor(Math.random() * 20000);
    const child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_FILE: `${process.env.TEMP ?? '/tmp'}/tp-entry-${port}.json` }, stdio: 'pipe' });
    let out = '';
    child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
    try {
      let ok = false;
      for (let i = 0; i < 40 && !ok; i++) {
        await new Promise((r) => setTimeout(r, 250));
        ok = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok).catch(() => false);
      }
      expect(ok, out).toBe(true);
    } finally { child.kill(); }
  }, 20000);
});

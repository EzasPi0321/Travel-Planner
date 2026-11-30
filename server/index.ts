import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { createHandler } from './app';
import { createFileStore } from './store';
import { aiReader } from '../src/import/claude';

const port = Number(process.env.PORT ?? 8787);
const emailDomain = process.env.EMAIL_DOMAIN ?? 'trips.app';
const dbPath = resolve(process.env.DATA_FILE ?? './server/data/trips.json');
const store = createFileStore(dbPath);
const anthropicKey = process.env.ANTHROPIC_API_KEY;
// Only this computer can reach the server unless HOST says otherwise (for example HOST=0.0.0.0 to sync phones on your Wi-Fi).
const lan = process.argv.includes('--lan');
const host = process.env.HOST ?? (lan ? '0.0.0.0' : '127.0.0.1');
const inboundSecret = process.env.INBOUND_SECRET || undefined;
const lanUrls = host === '0.0.0.0'
  ? Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i!.address}:${port}`)
  : [];

const server = createServer(createHandler({
  store,
  emailDomain,
  aiRead: anthropicKey ? aiReader(anthropicKey) : undefined,
  inboundSecret,
  staticDir: resolve(process.env.WEB_DIR ?? './dist'),
  lanUrls,
}));

server.listen(port, host, () => {
  console.log(`Travel Planner sync & email webhook listening on http://${host}:${port}`);
  for (const u of lanUrls) console.log(`Friends on the same Wi-Fi open: ${u}`);
  if (!inboundSecret) console.log("No INBOUND_SECRET set: anyone who knows a trip's forwarding address can add bookings to it.");
  console.log(`Forwarding domain: *@${emailDomain} (POST /api/inbound)`);
});

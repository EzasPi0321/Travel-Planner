import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { createHandler } from './app';
import { createFileStore } from './store';
import { aiReader } from '../src/import/claude';

// keys and settings from a .env file next to package.json (git-ignored), when there is one
try { process.loadEnvFile('.env'); } catch { /* no .env file */ }

const port = Number(process.env.PORT ?? 8787);
// a forwarding address is only shown when EMAIL_DOMAIN names a domain whose mail really reaches POST /api/inbound
const emailDomain = process.env.EMAIL_DOMAIN || undefined;
const dbPath = resolve(process.env.DATA_FILE ?? './server/data/trips.json');
const store = createFileStore(dbPath);
const anthropicKey = process.env.ANTHROPIC_API_KEY;
// Only this computer can reach the server unless HOST says otherwise (for example HOST=0.0.0.0 to sync phones on your Wi-Fi).
const lan = process.argv.includes('--lan');
const host = process.env.HOST ?? (lan ? '0.0.0.0' : '127.0.0.1');
const inboundSecret = process.env.INBOUND_SECRET || undefined;
// Wi-Fi addresses only for npm run friends (--lan): on a cloud host they are private addresses nobody can open
const lanUrls = lan && host === '0.0.0.0'
  ? Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i!.address}:${port}`)
  : [];

// On Fly.io the app's address is known from its name, so share links use it with no extra setting
const publicUrl = process.env.PUBLIC_URL || (process.env.FLY_APP_NAME ? `https://${process.env.FLY_APP_NAME}.fly.dev` : undefined);

const server = createServer(createHandler({
  store,
  emailDomain,
  aiRead: anthropicKey ? aiReader(anthropicKey) : undefined,
  inboundSecret,
  staticDir: resolve(process.env.WEB_DIR ?? './dist'),
  lanUrls,
  publicUrl,
  // shared with members of a group trip, so friends do not need their own
  claudeKey: anthropicKey,
  // also used here on the server for GET /api/food/nearby (Places API (New) Nearby Search), cached and capped
  googleMapsKey: process.env.GOOGLE_MAPS_KEY || undefined,
}));

server.listen(port, host, () => {
  console.log(`Travel Planner sync & email webhook listening on http://${host}:${port}`);
  for (const u of lanUrls) console.log(`Friends on the same Wi-Fi open: ${u}`);
  if (publicUrl) console.log(`Friends anywhere open: ${publicUrl}  (share links use this address)`);
  console.log(`Shared with group members: Claude key ${anthropicKey ? 'yes' : 'no (set ANTHROPIC_API_KEY in .env)'}, Google Maps key ${process.env.GOOGLE_MAPS_KEY ? 'yes' : 'no (set GOOGLE_MAPS_KEY in .env)'}`);
  console.log(`Food near a stop: ${process.env.GOOGLE_MAPS_KEY ? 'real Google ratings' : 'sample cards only (no GOOGLE_MAPS_KEY)'}`);
  if (!inboundSecret) console.log("No INBOUND_SECRET set: anyone who knows a trip's forwarding address can add bookings to it.");
  console.log(emailDomain ? `Forwarding domain: *@${emailDomain} (POST /api/inbound)` : 'No EMAIL_DOMAIN set: no forwarding addresses are shown (paste confirmation emails instead).');
});

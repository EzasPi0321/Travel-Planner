import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { createHandler } from './app';
import { createFileStore } from './store';
import { aiReader } from '../src/import/claude';

const port = Number(process.env.PORT ?? 8787);
const emailDomain = process.env.EMAIL_DOMAIN ?? 'trips.app';
const dbPath = resolve(process.env.DATA_FILE ?? './server/data/trips.json');
const store = createFileStore(dbPath);
const anthropicKey = process.env.ANTHROPIC_API_KEY;

const server = createServer(createHandler({
  store,
  emailDomain,
  aiRead: anthropicKey ? aiReader(anthropicKey) : undefined,
}));

server.listen(port, () => {
  console.log(`Travel Planner sync & email webhook listening on http://localhost:${port}`);
  console.log(`Forwarding domain: *@${emailDomain} (POST /api/inbound)`);
});

import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Booking, Trip } from '../src/types';
import { parseEmail } from '../src/import/parse';
import { toBooking } from '../src/import/toBookings';
import { addBookings } from '../src/plan/trip';
import type { StoredTrip, TripStore } from './store';

export interface ServerOptions {
  store: TripStore;
  emailDomain?: string;
  aiRead?: (text: string) => Promise<ReturnType<typeof parseEmail>>;
  /** when set, POST /api/inbound must send it in the x-inbound-secret header (set the same value in your mail provider's webhook) */
  inboundSecret?: string;
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += b.length;
    if (total > 1_000_000) throw new Error('Payload too large');
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function extractTripId(toAddress: string): string | null {
  const m = /trip-([a-z0-9]{4,24})@/i.exec(toAddress);
  return m ? m[1].toLowerCase() : null;
}

/** Merge incoming bookings into an existing trip without duplicating refs. */
function mergeBookings(base: Trip, incoming: Booking[]): Trip {
  return addBookings(base, incoming).trip;
}

/** 20 characters from a-z0-9: about 103 random bits, too many to guess or enumerate. */
export function newTripCode(): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(randomBytes(20), (b) => abc[b % abc.length]).join('');
}

export function createHandler({ store, emailDomain = 'trips.app', aiRead, inboundSecret }: ServerOptions) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === 'OPTIONS') return json(res, 204, {});
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;

    try {
      if (req.method === 'GET' && path === '/api/health') {
        return json(res, 200, { ok: true, emailDomain });
      }

      if (req.method === 'POST' && path === '/api/trips') {
        const body = JSON.parse(await readBody(req) || '{}') as { trip?: Trip; id?: string };
        if (!body.trip || body.trip.version !== 1) return json(res, 400, { error: 'Missing valid trip' });
        // The trip code is the key to the trip, so only the server makes it, from ~103 random bits; client-chosen codes are ignored.
        void body.id;
        const id = newTripCode();
        const existing = store.get(id);
        const rec: StoredTrip = existing ?? {
          id,
          inboundEmail: `trip-${id}@${emailDomain}`,
          trip: body.trip,
          forwardedLog: [],
          updatedAt: new Date().toISOString(),
        };
        store.set(rec);
        return json(res, existing ? 200 : 201, rec);
      }

      const tripMatch = /^\/api\/trips\/([a-z0-9]{4,24})$/i.exec(path);
      if (tripMatch) {
        const id = tripMatch[1].toLowerCase();
        const rec = store.get(id);
        if (!rec) return json(res, 404, { error: 'Trip not found' });
        if (req.method === 'GET') return json(res, 200, rec);
        if (req.method === 'PUT') {
          const body = JSON.parse(await readBody(req) || '{}') as { trip?: Trip };
          if (!body.trip || body.trip.version !== 1) return json(res, 400, { error: 'Invalid trip payload' });
          // Preserve any server-forwarded bookings not yet in client's copy
          const merged = mergeBookings(body.trip, rec.trip.bookings);
          const next: StoredTrip = { ...rec, trip: merged, updatedAt: new Date().toISOString() };
          store.set(next);
          return json(res, 200, next);
        }
      }

      // Standard inbound email webhook: accepts Postmark, Mailgun, Resend, Cloudflare Worker, or { to, subject, text }
      if (req.method === 'POST' && path === '/api/inbound') {
        if (inboundSecret && req.headers['x-inbound-secret'] !== inboundSecret) return json(res, 401, { error: 'Missing or wrong inbound secret' });
        const raw = await readBody(req);
        const payload = JSON.parse(raw || '{}') as Record<string, unknown>;
        const to = String(
          payload.to
          ?? payload.recipient
          ?? payload.OriginalRecipient
          ?? (Array.isArray(payload.ToFull) ? (payload.ToFull[0] as { Email?: string })?.Email : '')
          ?? ''
        );
        const tripId = extractTripId(to) ?? (typeof payload.tripId === 'string' ? payload.tripId.toLowerCase() : null);
        if (!tripId) return json(res, 400, { error: 'Could not determine tripId from recipient address' });
        const rec = store.get(tripId);
        if (!rec) return json(res, 404, { error: `Trip ${tripId} not found` });

        const subject = String(payload.subject ?? payload.Subject ?? '');
        const textBody = String(payload.text ?? payload.TextBody ?? payload['stripped-text'] ?? payload['body-plain'] ?? payload.raw ?? '');
        const fullEmail = subject ? `${subject}\n\n${textBody}` : textBody;
        if (!fullEmail.trim()) return json(res, 400, { error: 'Empty email body' });

        const parsed = aiRead ? await aiRead(fullEmail) : parseEmail(fullEmail);
        const bookings = parsed.bookings.map((b) => toBooking(b));
        const resAdd = addBookings(rec.trip, bookings);
        const added = bookings.length - resAdd.skipped;
        const next: StoredTrip = {
          ...rec,
          trip: resAdd.trip,
          forwardedLog: [
            { at: new Date().toISOString(), subject: subject || '(forwarded email)', added, skipped: resAdd.skipped },
            ...rec.forwardedLog.slice(0, 19),
          ],
          updatedAt: new Date().toISOString(),
        };
        store.set(next);
        return json(res, 200, { ok: true, tripId, added, skipped: resAdd.skipped, notes: parsed.notes, trip: next.trip });
      }

      return json(res, 404, { error: 'Not found' });
    } catch (e) {
      return json(res, 500, { error: (e as Error).message });
    }
  };
}

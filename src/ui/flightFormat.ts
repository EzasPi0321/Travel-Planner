import { fmtDay } from '../dates';
import { AIRPORTS as KNOWN } from '../import/parse';

/** Names for codes the import table does not know: the code alone ("CAN") means nothing to most people. */
const EXTRA: Record<string, string> = {
  SYD: 'Sydney', MEL: 'Melbourne', BNE: 'Brisbane', PER: 'Perth', ADL: 'Adelaide', CBR: 'Canberra', OOL: 'Gold Coast', CNS: 'Cairns',
  AKL: 'Auckland', HND: 'Tokyo Haneda', NRT: 'Tokyo Narita', KIX: 'Osaka Kansai', ITM: 'Osaka Itami', NGO: 'Nagoya',
  OKA: 'Okinawa Naha', CTS: 'Sapporo', FUK: 'Fukuoka', HIJ: 'Hiroshima', KMQ: 'Komatsu', ISG: 'Ishigaki', MMY: 'Miyako',
  CAN: 'Guangzhou', PVG: 'Shanghai Pudong', SHA: 'Shanghai Hongqiao', PEK: 'Beijing', PKX: 'Beijing Daxing', SZX: 'Shenzhen',
  HKG: 'Hong Kong', TPE: 'Taipei', ICN: 'Seoul Incheon', GMP: 'Seoul Gimpo', SIN: 'Singapore', KUL: 'Kuala Lumpur',
  BKK: 'Bangkok', MNL: 'Manila', DPS: 'Bali', DOH: 'Doha', DXB: 'Dubai', LAX: 'Los Angeles', SFO: 'San Francisco', HNL: 'Honolulu',
};
/** "Tokyo Haneda" → "Tokyo": the city for a card title */
const CITY = (name: string) => name.replace(/\s+(Haneda|Narita|Kansai|Itami|Naha|Chubu|New Chitose|Pudong|Hongqiao|Daxing|Incheon|Gimpo|Heathrow|JFK)$/, '');
const nameOf = (code: string): string | undefined => KNOWN[code]?.name ?? EXTRA[code];

export const airportName = (code: string) => nameOf(code.toUpperCase());

/** "SYD ⇄ HND" → "Sydney ⇄ Tokyo"; a code with no known city stays a code */
export function cityTitle(title: string): string {
  return title.replace(/\b[A-Z]{3}\b/g, (c) => { const n = nameOf(c); return n ? CITY(n) : c; });
}

/** "AUD 934.02", "934.02 AUD", "$934" → "A$934.02"; anything it can't read is shown as it was */
export function fmtPrice(raw: string): string {
  const s = raw.trim();
  const m = /^(AUD|A\$|USD|US\$|JPY|¥|\$)?\s*([\d,]+(?:\.\d+)?)\s*(AUD|USD|JPY|yen)?$/i.exec(s);
  if (!m) return s;
  const cur = (m[1] ?? m[3] ?? 'AUD').toUpperCase();
  const n = Number(m[2].replace(/,/g, ''));
  if (!Number.isFinite(n)) return s;
  if (cur === 'JPY' || cur === '¥' || cur === 'YEN') return `¥${Math.round(n).toLocaleString('en-AU')}`;
  const two = n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return cur === 'USD' || cur === 'US$' ? `US$${two}` : `A$${two}`;
}

export const FLIGHT_IN = /^([A-Z0-9]{2}\s?\d{1,4})\s+(?:from|lands at|to|departs|leaves)\s+/i;
export const codeOf = (where: string) => where.match(/\(([A-Z]{3})\)\s*$/)?.[1] ?? where.match(/\b([A-Z]{3})\s*$/)?.[1];
const placeOf = (where: string) => where.replace(FLIGHT_IN, '').trim() || where;

export interface LegRow { no?: string; day: string; leaves?: string; lands?: string; from: string; to: string; nextDay: boolean }

/** One row per flight: when it leaves, where from and to (codes when known), when it lands, and "+1" when that is the next day. */
export function legRows(events: { type: string; date: string; time?: string; where: string }[]): LegRow[] {
  const out: LegRow[] = [];
  for (let i = 0; i < events.length; i++) {
    const e = events[i], next = events[i + 1];
    if (e.type === 'depart' && next && next.type !== 'depart') {
      out.push({
        no: FLIGHT_IN.exec(e.where)?.[1] ?? FLIGHT_IN.exec(next.where)?.[1],
        day: fmtDay(e.date), leaves: e.time, lands: next.time,
        from: codeOf(e.where) ?? placeOf(e.where), to: codeOf(next.where) ?? placeOf(next.where),
        nextDay: next.date !== e.date,
      });
      i++;
    } else {
      const p = codeOf(e.where) ?? placeOf(e.where);
      out.push({ no: FLIGHT_IN.exec(e.where)?.[1], day: fmtDay(e.date), ...(e.type === 'depart' ? { leaves: e.time, from: p, to: '…' } : { lands: e.time, from: '…', to: p }), nextDay: false });
    }
  }
  return out;
}

/** The codes on a card that are worth naming once, under it: "CAN Guangzhou, HND Tokyo Haneda" */
export function codesNamed(rows: LegRow[]): string {
  const seen = new Set<string>();
  for (const r of rows) for (const c of [r.from, r.to]) if (/^[A-Z]{3}$/.test(c) && nameOf(c)) seen.add(c);
  return [...seen].map((c) => `${c} ${nameOf(c)}`).join(', ');
}

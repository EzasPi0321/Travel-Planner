// Local, rule-based reader for flight and hotel confirmation emails.
// It never guesses silently: every field records the text it came from (`source`)
// and whether the reader is sure of it (`sure`). Fields it cannot find are left empty.

export type Span = [number, number];
export interface Field<T> { value: T; source?: Span; sure: boolean }
export interface When { date: string; time: string } // date YYYY-MM-DD, time HH:MM ('' when unknown)

export interface ParsedLeg {
  flightNo: Field<string>;
  from: Field<string>;
  to: Field<string>;
  depart: Field<When>;
  arrive: Field<When>;
}
export interface ParsedFlight { kind: 'flight'; ref: Field<string> | null; price: Field<string> | null; legs: ParsedLeg[] }
export interface ParsedHotel {
  kind: 'hotel';
  name: Field<string>;
  ref: Field<string> | null;
  price: Field<string> | null;
  checkIn: Field<When>;
  checkOut: Field<When>;
}
export type Parsed = ParsedFlight | ParsedHotel;
export interface ParseResult { bookings: Parsed[]; notes: string[] }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WD = '(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\\.?,?\\s+)?';
const MON = '(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?';

// Airports the app knows by code. Anything else that looks like (XYZ) is still read, but marked unsure.
export const AIRPORTS: Record<string, { name: string; lat: number; lng: number } | { name: string }> = {
  HND: { name: 'Tokyo Haneda', lat: 35.5494, lng: 139.7798 },
  NRT: { name: 'Tokyo Narita', lat: 35.772, lng: 140.3929 },
  KIX: { name: 'Osaka Kansai', lat: 34.4347, lng: 135.244 },
  ITM: { name: 'Osaka Itami', lat: 34.7855, lng: 135.4382 },
  NGO: { name: 'Nagoya Chubu', lat: 34.8584, lng: 136.8054 },
  FUK: { name: 'Fukuoka', lat: 33.5859, lng: 130.4507 },
  CTS: { name: 'Sapporo New Chitose', lat: 42.7752, lng: 141.6923 },
  OKA: { name: 'Okinawa Naha', lat: 26.1958, lng: 127.6459 },
  SYD: { name: 'Sydney' }, MEL: { name: 'Melbourne' }, BNE: { name: 'Brisbane' }, PER: { name: 'Perth' },
  ADL: { name: 'Adelaide' }, AKL: { name: 'Auckland' }, LAX: { name: 'Los Angeles' }, SFO: { name: 'San Francisco' },
  SEA: { name: 'Seattle' }, JFK: { name: 'New York JFK' }, YVR: { name: 'Vancouver' }, LHR: { name: 'London Heathrow' },
  CDG: { name: 'Paris' }, SIN: { name: 'Singapore' }, HKG: { name: 'Hong Kong' }, ICN: { name: 'Seoul Incheon' },
  TPE: { name: 'Taipei' }, BKK: { name: 'Bangkok' }, MNL: { name: 'Manila' }, DXB: { name: 'Dubai' },
};
export const JAPAN_AIRPORTS = new Set(['HND', 'NRT', 'KIX', 'ITM', 'NGO', 'FUK', 'CTS', 'OKA']);

interface Tok<T> { value: T; start: number; end: number; sure: boolean }
const pad = (n: number) => String(n).padStart(2, '0');
const monthIndex = (s: string) => MONTHS.indexOf(s.slice(0, 3).toLowerCase());

function validDate(y: number, m: number, d: number): boolean {
  const dt = new Date(Date.UTC(y, m, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m && dt.getUTCDate() === d;
}

/** A year for dates written without one: a year taken from the email, or today, rolling forward past today. */
export type YearHint = number | Date;
export function resolveYear(h: YearHint, m: number, d: number): number {
  if (typeof h === 'number') return h;
  const y = h.getUTCFullYear();
  return Date.UTC(y, m, d) >= Date.UTC(y, h.getUTCMonth(), h.getUTCDate()) ? y : y + 1;
}

/** All dates in the text, in order. Dates with no year ("08DEC", "Dec 7") take it from `yearHint` and are marked unsure. */
export function findDates(text: string, yearHint: YearHint): Tok<string>[] {
  const out: Tok<string>[] = [];
  const add = (y: number, m: number, d: number, start: number, end: number, sure: boolean) => {
    if (m < 0 || !validDate(y, m, d)) return;
    if (out.some((t) => start < t.end && end > t.start)) return; // overlapping match already taken
    out.push({ value: `${y}-${pad(m + 1)}-${pad(d)}`, start, end, sure });
  };
  const scan = (re: RegExp, f: (m: RegExpExecArray) => void) => { re.lastIndex = 0; let m; while ((m = re.exec(text))) f(m); };
  scan(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m) => add(+m[1], +m[2] - 1, +m[3], m.index, m.index + m[0].length, true));
  scan(new RegExp(`\\b${WD}(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON},?\\s+(\\d{4})\\b`, 'gi'), (m) =>
    add(+m[3], monthIndex(m[2]), +m[1], m.index, m.index + m[0].length, true));
  scan(new RegExp(`\\b${WD}${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'gi'), (m) =>
    add(+m[3], monthIndex(m[1]), +m[2], m.index, m.index + m[0].length, true));
  scan(/\b(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/g, (m) =>
    add(resolveYear(yearHint, monthIndex(m[2]), +m[1]), monthIndex(m[2]), +m[1], m.index, m.index + m[0].length, false));
  // no year: "Mon, Dec 7" and "7 December" (runs last, so dates with a year win any overlap)
  scan(new RegExp(`\\b${WD}${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!,?\\s*\\d)`, 'gi'), (m) =>
    add(resolveYear(yearHint, monthIndex(m[1]), +m[2]), monthIndex(m[1]), +m[2], m.index, m.index + m[0].length, false));
  scan(new RegExp(`\\b${WD}(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}(?![a-z]|,?\\s*\\d)`, 'gi'), (m) =>
    add(resolveYear(yearHint, monthIndex(m[2]), +m[1]), monthIndex(m[2]), +m[1], m.index, m.index + m[0].length, false));
  return out.sort((a, b) => a.start - b.start);
}

/** All clock times. 12-hour times need AM/PM; 24-hour times need a colon (GDS 4-digit times are read per line). */
export function findTimes(text: string): Tok<string>[] {
  const out: Tok<string>[] = [];
  const re = /\b(\d{1,2}):(\d{2})(?:\s*(AM|PM|am|pm|a\.m\.|p\.m\.))?/g;
  let m;
  while ((m = re.exec(text))) {
    let h = +m[1]; const min = +m[2];
    const ap = m[3]?.toLowerCase().replace(/\./g, '');
    if (ap) { if (h < 1 || h > 12) continue; if (ap === 'pm' && h !== 12) h += 12; if (ap === 'am' && h === 12) h = 0; }
    if (h > 23 || min > 59) continue;
    out.push({ value: `${pad(h)}:${pad(min)}`, start: m.index, end: m.index + m[0].length, sure: true });
  }
  return out;
}

function lineOf(text: string, pos: number): [number, number] {
  const s = text.lastIndexOf('\n', pos - 1) + 1;
  const e = text.indexOf('\n', pos);
  return [s, e < 0 ? text.length : e];
}

const REF_RE = /(booking reference|booking ref|confirmation (?:code|number|no\.?)|reservation (?:code|number|no\.?)|record locator|\bPNR|booking (?:code|number))(?:\s+is)?\s*[:#]?\s*([A-Z0-9][A-Z0-9.-]{3,}[A-Z0-9])/i;
function findRef(text: string): Field<string> | null {
  const m = REF_RE.exec(text);
  if (!m) return null;
  const start = m.index + m[0].length - m[2].length;
  return { value: m[2], source: [start, start + m[2].length], sure: true };
}

const PRICE_RE = /(AUD|USD|JPY|EUR|GBP|NZD|CAD|SGD|A\$|US\$|NZ\$|\$|¥|€|£)\s?(\d[\d,]*(?:\.\d{2})?)/g;
function findPrice(text: string): Field<string> | null {
  const all: { v: string; s: number; e: number }[] = [];
  let m; PRICE_RE.lastIndex = 0;
  while ((m = PRICE_RE.exec(text))) all.push({ v: `${m[1]} ${m[2]}`.replace(/\s+/, ' '), s: m.index, e: m.index + m[0].length });
  if (!all.length) return null;
  // prefer an amount on a line that says total, charged, paid or fare
  const labelled = all.find((p) => { const [ls, le] = lineOf(text, p.s); return /total|charged|paid|fare|price/i.test(text.slice(ls, le)); });
  const pick = labelled ?? all[all.length - 1];
  return { value: pick.v, source: [pick.s, pick.e], sure: !!labelled };
}

function yearHintOf(text: string, today: Date): YearHint {
  const full = findDates(text, today).filter((d) => d.sure);
  return full.length ? +full[0].value.slice(0, 4) : today;
}

/** A GDS-style ticket line: "ZX 33   08DEC  HND 0815  ITM 0935". */
const GDS_LINE = /^[ \t]*([A-Z0-9]{2})\s?(\d{1,4})\s+(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\s+([A-Z]{3})\s+(\d{2})(\d{2})\s+([A-Z]{3})\s+(\d{2})(\d{2})(\+1)?/gm;

function parseGds(text: string, hint: YearHint): ParsedLeg[] {
  const legs: ParsedLeg[] = [];
  let m; GDS_LINE.lastIndex = 0;
  while ((m = GDS_LINE.exec(text))) {
    const base = m.index + (m[0].length - m[0].trimStart().length);
    const seg = m[0];
    const at = (s: string, from = 0) => m!.index + seg.indexOf(s, from);
    const day = +m[3], mon = monthIndex(m[4]);
    const year = resolveYear(hint, mon, day);
    if (!validDate(year, mon, day)) continue;
    const date = `${year}-${pad(mon + 1)}-${pad(day)}`;
    let arrDate = date;
    if (m[11]) { const d = new Date(Date.UTC(year, mon, day + 1)); arrDate = d.toISOString().slice(0, 10); }
    const fromAt = at(m[5], m[1].length + m[2].length + 6);
    const toAt = at(m[8], fromAt - m.index + 4);
    const depT = `${m[6]}${m[7]}`, arrT = `${m[9]}${m[10]}`;
    const depAt = at(depT, fromAt - m.index), arrAt = at(arrT, toAt - m.index);
    const known = (c: string) => c in AIRPORTS;
    legs.push({
      flightNo: { value: `${m[1]} ${m[2]}`, source: [base, base + m[1].length + m[2].length + 1], sure: true },
      from: { value: m[5], source: [fromAt, fromAt + 3], sure: known(m[5]) },
      to: { value: m[8], source: [toAt, toAt + 3], sure: known(m[8]) },
      depart: { value: { date, time: `${m[6]}:${m[7]}` }, source: [depAt, depAt + 4], sure: false },
      arrive: { value: { date: arrDate, time: `${m[9]}:${m[10]}` }, source: [arrAt, arrAt + 4], sure: false },
    });
  }
  return legs;
}

/** Prose flights: "Flight SX 121 ... Depart <date>, <time> ... (SYD) ... Arrive ... (HND)". */
function parseProseFlights(text: string, yearHint: YearHint): ParsedLeg[] {
  const FL = /\bFlight(?:[ \t]*(?:no\.?|number|#))?[ \t]*:?[ \t]*([A-Z]{2}|[A-Z]\d|\d[A-Z])[ \t]?(\d{1,4})\b/g;
  const hits: { no: string; s: number; e: number; ns: number }[] = [];
  let m;
  while ((m = FL.exec(text))) hits.push({ no: `${m[1]} ${m[2]}`, s: m.index, e: m.index + m[0].length, ns: m.index + m[0].lastIndexOf(m[1]) });
  const legs: ParsedLeg[] = [];
  const dates = findDates(text, yearHint), times = findTimes(text);
  const codes: Tok<string>[] = [];
  const CODE = /\(([A-Z]{3})\)|\b([A-Z]{3})\b/g;
  while ((m = CODE.exec(text))) {
    const c = m[1] ?? m[2];
    if (m[1] || c in AIRPORTS) {
      const s = m.index + (m[1] ? 1 : 0);
      codes.push({ value: c, start: s, end: s + 3, sure: c in AIRPORTS });
    }
  }
  hits.forEach((h, i) => {
    const segEnd = i + 1 < hits.length ? hits[i + 1].s : text.length;
    const inSeg = <T>(arr: Tok<T>[]) => arr.filter((t) => t.start >= h.s && t.start < segEnd);
    const st = inSeg(times), sc = inSeg(codes).filter((c) => !text.slice(h.s, h.e).includes(c.value)), sd = inSeg(dates);
    if (st.length < 2 || sc.length < 2) return;
    // Which time is the departure? Prefer keywords on its line, then order.
    const lineHas = (t: Tok<string>, re: RegExp) => { const [a, b] = lineOf(text, t.start); return re.test(text.slice(a, b)); };
    const depT = st.find((t) => lineHas(t, /\bdep(art|arts|arture|\.)?\b|\bleaves?\b/i)) ?? st[0];
    const arrT = st.find((t) => t !== depT && lineHas(t, /\barr(ive|ives|ival|\.)?\b|\blands?\b/i)) ?? st.find((t) => t !== depT)!;
    const dateFor = (t: Tok<string>): Tok<string> | undefined => {
      const [a, b] = lineOf(text, t.start);
      return sd.find((d) => d.start >= a && d.start < b) ?? [...sd].reverse().find((d) => d.start < t.start) ?? sd[0];
    };
    const codeFor = (t: Tok<string>, avoid?: Tok<string>): Tok<string> | undefined => {
      const [a, b] = lineOf(text, t.start);
      return sc.find((c) => c !== avoid && c.start >= a && c.start < b) ?? sc.find((c) => c !== avoid && c.start > t.start) ?? sc.find((c) => c !== avoid);
    };
    const dd = dateFor(depT), ad = dateFor(arrT);
    const fc = codeFor(depT), tc = codeFor(arrT, fc);
    if (!dd || !ad || !fc || !tc) return;
    const span = (a: Tok<unknown>, b: Tok<unknown>): Span => [Math.min(a.start, b.start), Math.max(a.end, b.end)];
    legs.push({
      flightNo: { value: h.no, source: [h.ns, h.e], sure: true },
      from: { value: fc.value, source: [fc.start, fc.end], sure: fc.sure },
      to: { value: tc.value, source: [tc.start, tc.end], sure: tc.sure },
      depart: { value: { date: dd.value, time: depT.value }, source: span(dd, depT), sure: dd.sure },
      arrive: { value: { date: ad.value, time: arrT.value }, source: span(ad, arrT), sure: ad.sure },
    });
  });
  return legs;
}

const HOTEL_WORD = /(Hotel|Ryokan|Inn|Hostel|Resort|Lodge|Guesthouse|Guest House|Apartments?|Suites)/;
function findHotelName(text: string): Field<string> | null {
  const pats = [
    new RegExp(`(?:stay at|booking at|reservation at|staying at|thanks for booking|thank you for booking|you booked)[ \\t]+([A-Z][^\\n,!.(<]*?)(?=[ \\t]+is\\b|[\\n,!.(<]|$)`, 'mi'),
    // a name around the hotel word, keeping up to two capitalised words after it ("Sakura Hotel Jimbocho")
    new RegExp(`((?:${HOTEL_WORD.source})[ \\t]+[A-Z][\\w'-]*(?:[ \\t]+[A-Z][\\w'-]*){0,4}|[A-Z][\\w'-]*(?:[ \\t]+[A-Z][\\w'-]*){0,3}[ \\t]+${HOTEL_WORD.source}(?:[ \\t]+[A-Z][\\w'-]*){0,2})`),
  ];
  for (let i = 0; i < pats.length; i++) {
    const m = pats[i].exec(text);
    if (m) {
      const v = m[1].trim();
      const s = m.index + m[0].indexOf(v);
      return { value: v, source: [s, s + v.length], sure: i === 0 };
    }
  }
  return null;
}

function parseHotel(text: string, yearHint: YearHint): ParsedHotel | null {
  const ci = /check[\s-]?in\b/i.exec(text), co = /check[\s-]?out\b/i.exec(text);
  if (!ci || !co) return null;
  const dates = findDates(text, yearHint), times = findTimes(text);
  const after = (pos: number) => {
    const [, lineEnd] = lineOf(text, pos);
    const nextEnd = lineOf(text, lineEnd + 1)[1];
    const d = dates.find((x) => x.start > pos && x.start < nextEnd);
    if (!d) return null;
    const [, dEnd] = lineOf(text, d.start);
    const t = times.find((x) => x.start > d.end && x.start < dEnd);
    return { d, t };
  };
  const a = after(ci.index + ci[0].length), b = after(co.index + co[0].length);
  if (!a || !b) return null;
  const name = findHotelName(text) ?? { value: '', sure: false };
  return {
    kind: 'hotel',
    name,
    ref: findRef(text),
    price: findPrice(text),
    checkIn: { value: { date: a.d.value, time: a.t?.value ?? '15:00' }, source: [a.d.start, (a.t ?? a.d).end], sure: a.d.sure && !!a.t },
    checkOut: { value: { date: b.d.value, time: b.t?.value ?? '11:00' }, source: [b.d.start, (b.t ?? b.d).end], sure: b.d.sure && !!b.t },
  };
}

/** Read one email. `today` sets the year for dates written without one. */
export function parseEmail(text: string, today = new Date()): ParseResult {
  const notes: string[] = [];
  const clean = text.replace(/\r\n?/g, '\n');
  if (clean.length > 50_000) return { bookings: [], notes: ['This email is too long to read (over 50,000 characters).'] };
  const year = yearHintOf(clean, today);
  const bookings: Parsed[] = [];
  const legs = [...parseGds(clean, year), ...parseProseFlights(clean, year)];
  if (legs.length) {
    bookings.push({ kind: 'flight', ref: findRef(clean), price: findPrice(clean), legs });
    if (legs.some((l) => !l.depart.sure || !l.arrive.sure)) notes.push('Some dates had no year, so the year was guessed. Check them before adding.');
  }
  const hotel = parseHotel(clean, year);
  if (hotel) {
    bookings.push(hotel);
    if (!hotel.name.value) notes.push('No hotel name found. Type it in before adding.');
  }
  if (!bookings.length) notes.push('No flight or hotel booking found in this email. Nothing was added.');
  return { bookings, notes };
}

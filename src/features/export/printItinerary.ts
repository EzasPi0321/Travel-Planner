import { fmtDay, toHM, toMin } from '../../dates';
import { changeText, tripConnections } from '../../plan/connections';
import { simulateTrip } from '../../plan/trip';
import type { Leg } from '../../plan/geo';
import { LUNCH_MIN, type Row } from '../../plan/schedule';
import type { Booking, BookingEvent, ISODate, Trip } from '../../types';
import { whoOnFlight } from '../../plan/who';
import { bookingTitle } from '../../import/toBookings';
import { cleanName, needsBooking } from '../../plan/reservations';

// A printable itinerary to share: at a glance, what is still to book, then each day's stops with times and how to get
// between them. It is one self-contained HTML page; printItinerary opens the browser's print dialog on it, where
// "Save as PDF" makes the file.

const MEALS = new Set(['breakfast', 'lunch', 'dinner']);
const isMeal = (name: string) => MEALS.has(name.trim().toLowerCase());

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
// Number(): a trip from a file or another phone may hold text where a number belongs, and this page is written as HTML
const yen = (n: number) => `¥${Number(n).toLocaleString('en-AU')}`;
const clock = (m: number) => toHM(((m % 1440) + 1440) % 1440);

function legText(l: Leg): string {
  if (l.none || l.min <= 0) return '';
  if (l.walk) return `${l.min} min walk`;
  if (l.mode === 'road') return `about ${l.min} min by bus, car or ferry`;
  if (l.mode === 'express' || l.mode === 'shinkansen') return `about ${l.min} min travel`;
  return `${l.min} min by train${l.yen ? ` · ${yen(l.yen)}` : ''}`;
}

const eventText = (e: BookingEvent, b: Booking, who: string | null) =>
  e.type === 'depart' || e.type === 'arrive' ? `✈ ${e.type === 'depart' ? 'Fly out' : 'Land'} · ${e.where}${who ? ` · ${who}` : ''}`
    : `${e.type === 'checkin' ? 'Check in' : 'Check out'} · ${b.title}`;

/** The itinerary as a complete HTML document, ready to print. `today` is the export date shown in the header; `names`
 *  (member id to name) in a group trip says who is on each flight. */
export function itineraryHtml(trip: Trip, today: Date = new Date(), names: Record<string, string> = {}): string {
  const who = (b: Booking) => (b.kind === 'flight' ? whoOnFlight(b, names) : null);
  const sims = simulateTrip(trip);
  const events = new Map<ISODate, { e: BookingEvent; b: Booking }[]>();
  // a connection is one "Change planes" line: the landing carries it, the flight out of the same airport is left out
  const { changeAt, skip } = tripConnections(trip.bookings);
  for (const b of trip.bookings) for (const e of b.events) if (!skip.has(e)) events.set(e.date, [...(events.get(e.date) ?? []), { e, b }]);
  const label = (d: ISODate) => trip.dayLabels?.[d]?.trim() || '';

  const glance = sims.map((s, i) => {
    // every flight that day, then the first stops
    const flights = (events.get(s.date) ?? []).filter(({ e }) => e.type === 'arrive' || e.type === 'depart')
      .sort((x, y) => x.e.time.localeCompare(y.e.time))
      .map(({ e }) => (changeAt.has(e) ? `Change planes ${e.time} ${changeText(changeAt.get(e)!)}` : `${e.type === 'depart' ? 'Fly' : 'Land'} ${e.time} · ${e.where}`));
    const stops = s.rows.filter((r) => !needsBooking(r.place) && !isMeal(r.place.name)).map((r) => cleanName(r.place.name));
    const shown = Math.max(0, 3 - flights.length), more = stops.length - shown;
    return `<tr><td class=n>${i + 1}</td><td class=dt>${esc(fmtDay(s.date))}</td><td class=lb>${esc(label(s.date))}</td>`
      + `<td>${esc([...flights, ...stops.slice(0, shown)].join(' · '))}${more > 0 ? ` <span class=muted>+${more} more</span>` : ''}</td></tr>`;
  }).join('');

  const toBook = sims.flatMap((s, i) => s.rows.filter((r) => needsBooking(r.place)).map((r) =>
    `<tr><td class=box></td><td class=n>${i + 1}</td><td class=dt>${esc(fmtDay(s.date))}</td><td>${esc(cleanName(r.place.name))}</td></tr>`)).join('');
  const booked = trip.bookings.map((b) =>
    `<li><b>${esc(bookingTitle(b))}</b>${b.ref ? ` ${esc(b.ref)}` : ''}${b.detail ? ` <span class=muted>${esc(b.detail)}</span>` : ''}${who(b) ? ` · ${esc(who(b)!)}` : ''}</li>`).join('');

  const stopRow = (r: Row) => {
    const name = cleanName(r.place.name);
    const book = needsBooking(r.place), meal = isMeal(name);
    const info: string[] = [];
    if (r.place.area && !meal) info.push(esc(r.place.area));
    if (r.place.fee) info.push(`${yen(r.place.fee)} pp`);
    if (r.place.fixed && !book) info.push(`set time ${esc(r.place.fixed.time)}`);
    const leg = legText(r.leg);
    const lunch = (from: number) => `<tr class=meal><td class=time>${clock(from)}–${clock(from + LUNCH_MIN)}</td><td class=name>Lunch break</td><td class=info></td></tr>`;
    return (leg ? `<tr class=leg><td></td><td colspan=2>↓ ${esc(leg)}</td></tr>` : '')
      + (r.lunch === 'before' ? lunch(r.start - LUNCH_MIN) : '')
      + `<tr class="${book ? 'book' : meal ? 'meal' : ''}"><td class=time>${clock(r.start)}–${clock(r.end)}</td>`
      + `<td class=name>${book ? '<span class=tag>TO BOOK</span> ' : ''}${esc(name)}</td>`
      + `<td class=info>${info.join(' · ')}</td></tr>`
      + (r.lunch === 'after' ? lunch(r.end) : '');
  };

  const days = sims.map((s, i) => {
    // stops keep their planned order; flight and hotel times slot in by the clock
    const evs = [...(events.get(s.date) ?? [])].sort((x, y) => x.e.time.localeCompare(y.e.time));
    const rows: string[] = [];
    let si = 0;
    for (const { e, b } of evs) {
      while (si < s.rows.length && s.rows[si].start <= toMin(e.time)) rows.push(stopRow(s.rows[si++]));
      rows.push(`<tr class=event><td class=time>${esc(e.time)}</td><td colspan=2>${esc(changeAt.has(e) ? `✈ Change planes ${changeText(changeAt.get(e)!)}` : eventText(e, b, who(b)))}</td></tr>`);
    }
    while (si < s.rows.length) rows.push(stopRow(s.rows[si++]));
    if (!rows.length) rows.push('<tr><td class=time></td><td colspan=2 class=muted>Nothing planned</td></tr>');
    const title = `Day ${i + 1}${label(s.date) ? ` · ${esc(label(s.date))}` : ''}`;
    return `<section class=day><h3><span>${title}</span><span class=date>${esc(fmtDay(s.date))}</span></h3>${trip.dayNotes?.[s.date]?.trim() ? `<p class=dnote>${esc(trip.dayNotes[s.date].trim()).replace(/\n/g, '<br>')}</p>` : ''}<table class=stops>${rows.join('')}</table></section>`;
  }).join('');

  const wish = trip.wishlist.map((id) => trip.places.find((p) => p.id === id)?.name).filter(Boolean)
    .map((n) => `<li>${esc(n!)}</li>`).join('');
  const dayCount = sims.length;
  const exported = today.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
  const fmtRange = (iso: ISODate, year: boolean) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(trip.name)} itinerary</title><style>${CSS}</style></head><body>
<h1>${esc(trip.name)}</h1>
<p class=sub>${fmtRange(trip.start, false)} – ${fmtRange(trip.end, true)} · ${Number(trip.travellers)} traveller${Number(trip.travellers) === 1 ? '' : 's'} · ${dayCount} day${dayCount === 1 ? '' : 's'}</p>
<p class=note>Times are planning estimates from our trip planner (exported ${esc(exported)}). Opening hours, fares and travel times are typical values; check them when booking.${sims.some((s) => s.rows.some((r) => isMeal(r.place.name))) ? ' Lunch and Dinner are placeholders for places not picked yet.' : ''}</p>
<h2>At a glance</h2>
<table class=glance>${glance}</table>
${toBook ? `<h2>Still to book</h2><table class=books>${toBook}</table>` : ''}
${booked ? `<p class=note>Already booked:</p><ul>${booked}</ul>` : ''}
${wish ? `<p class=note>Ideas not on a day yet:</p><ul>${wish}</ul>` : ''}
<div class=days><h2>Day by day</h2>${days}</div>
</body></html>`;
}

// Print styles for the exported document only; it is a separate page, not part of the app's themed UI.
const CSS = `
@page { size: A4; margin: 14mm 13mm 16mm; }
* { box-sizing: border-box; }
body { font-family: 'Segoe UI', system-ui, -apple-system, Arial, sans-serif; color: #1f2328; font-size: 9.6pt; line-height: 1.35; margin: 0; }
h1 { font-size: 22pt; margin: 0 0 2pt; letter-spacing: -0.3pt; }
h2 { font-size: 13pt; margin: 16pt 0 6pt; padding-bottom: 3pt; border-bottom: 1.5pt solid #1f2328; }
p { margin: 0 0 4pt; }
.sub { color: #57606a; font-size: 10.5pt; margin-bottom: 8pt; }
.note { color: #57606a; font-size: 8.6pt; }
.dnote { margin: 2pt 0 4pt; padding: 3pt 6pt; border-left: 2pt solid #B45309; font-size: 8.6pt; }
.muted { color: #8b949e; }
table { border-collapse: collapse; width: 100%; }
.glance td, .books td { padding: 3pt 5pt; border-bottom: 0.5pt solid #d0d7de; vertical-align: top; }
.glance td.n, .books td.n { width: 22pt; color: #57606a; text-align: right; }
.glance td.dt, .books td.dt { width: 66pt; white-space: nowrap; }
.glance td.lb { width: 120pt; font-weight: 600; }
.books td.box { width: 14pt; }
.books td.box::before { content: ''; display: inline-block; width: 8pt; height: 8pt; border: 0.8pt solid #57606a; border-radius: 1.5pt; margin-top: 2pt; }
section.day { break-inside: avoid; margin: 0 0 10pt; }
section.day h3 { display: flex; justify-content: space-between; font-size: 11pt; margin: 0 0 3pt; padding: 4pt 6pt; background: #f1f3f5; border-radius: 3pt; }
section.day h3 .date { font-weight: 400; color: #57606a; }
.stops td { padding: 2pt 5pt; vertical-align: top; }
.stops td.time { width: 70pt; white-space: nowrap; font-variant-numeric: tabular-nums; color: #57606a; }
.stops td.name { font-weight: 600; }
.stops td.info { width: 175pt; color: #57606a; text-align: right; }
.stops tr.leg td { color: #8b949e; font-size: 8pt; padding-top: 0; padding-bottom: 0; }
.stops tr.meal td.name { font-weight: 400; color: #57606a; font-style: italic; }
.stops tr.book td.name { color: #9a3412; }
.stops tr.event td { color: #0b5394; }
.tag { font-size: 7pt; font-weight: 700; color: #fff; background: #c2410c; border-radius: 2pt; padding: 0.5pt 3pt; vertical-align: 1pt; }
.days { break-before: page; }
@media screen and (max-width: 640px) {
  body { padding: 12pt; }
  .glance td.lb, .stops td.time, .stops td.info { width: auto; }
  .stops td.info { text-align: left; }
  .stops tr:not(.leg):not(.event) td.info { display: block; padding-top: 0; }
}
ul { margin: 4pt 0; padding-left: 14pt; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
`;

/** Opens the itinerary as its own page and its print dialog there, where "Save as PDF" writes the file. A page of its own
 *  also works on phones, which print the whole tab rather than a frame inside it, and keeps the itinerary open to share
 *  or print again. If the browser blocks the new tab, it prints from a hidden frame instead. */
/** The one script the print tab runs. The trip server's Content-Security-Policy allows exactly this text by its hash,
 *  so change it only here: the server reads it from this constant. */
export const PRINT_SCRIPT = 'window.addEventListener("load",function(){setTimeout(function(){window.print()},300)})';

export function printItinerary(trip: Trip, names: Record<string, string> = {}): void {
  const html = itineraryHtml(trip, new Date(), names);
  const tab = window.open('', '_blank');
  if (tab) {
    // print once the page has laid out; a phone browser that has no print dialog simply keeps the page open
    tab.document.open();
    tab.document.write(html.replace('</body>', `<script>${PRINT_SCRIPT}</script></body>`));
    tab.document.close();
    return;
  }
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);
  const win = frame.contentWindow, doc = frame.contentDocument;
  if (!win || !doc) { frame.remove(); return; }
  doc.open();
  doc.write(html);
  doc.close();
  win.addEventListener('afterprint', () => setTimeout(() => frame.remove(), 1000), { once: true });
  setTimeout(() => { win.focus(); win.print(); }, 50);
  // some browsers never fire afterprint inside a frame; clean up eventually anyway
  setTimeout(() => frame.isConnected && frame.remove(), 120_000);
}

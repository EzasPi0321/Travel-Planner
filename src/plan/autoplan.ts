// Smart Auto-Plan. Hard rules first (closed days, opening hours, ticket times, flights), then fewer minutes moving.
// The plan never drops a place silently: anything it cannot fit is returned with a reason.
import type { ISODate, LatLng, Place, Trip } from '../types';
import { addDays, toMin, tripDays } from '../dates';
import { crowKm, leg } from './geo';
import { broken, dayCost, insertStop, keepDay, repairOrder, worthIt } from './repair';
import { ALERTS, closeMin, closedOn, dayEndpoints, FAR_KM, flightCut, LONG_WAIT, nightPlace, LUNCH_MIN, openMin, outsideStay, placeLunch, simulateDay, tripDayWindow, type BasePoint, type Endpoints, type Window } from './schedule';

export interface Unplaced { id: string; why: string }
export interface PlanResult { days: Record<ISODate, string[]>; unplaced: Unplaced[] }

/** Every place the user has, in the wishlist or on a day, once each. */
export function poolOf(t: Trip): string[] {
  const known = new Set(t.places.map((p) => p.id));
  const seen = new Set<string>(); const out: string[] = [];
  for (const id of [...Object.keys(t.days).sort().flatMap((d) => t.days[d]), ...t.wishlist, ...t.unplaced]) {
    if (known.has(id) && !seen.has(id)) { seen.add(id); out.push(id); }
  }
  return out;
}

function kmeans(pts: Place[], k: number, base?: LatLng): Place[][] {
  if (k <= 1) return [pts];
  const sorted = [...pts].sort((a, b) => a.id.localeCompare(b.id));
  // no start location: seed from the middle of the places instead
  if (!base) base = centroid(sorted);
  const seeds: LatLng[] = [sorted.reduce((f, p) => (crowKm(p, base) > crowKm(f, base) ? p : f), sorted[0])];
  while (seeds.length < k) {
    let best = sorted[0], bd = -1;
    for (const p of sorted) { const d = Math.min(...seeds.map((s) => crowKm(p, s))); if (d > bd) { bd = d; best = p; } }
    seeds.push(best);
  }
  let cs = seeds.map((s) => ({ lat: s.lat, lng: s.lng }));
  let asg: number[] = [];
  for (let it = 0; it < 25; it++) {
    asg = sorted.map((p) => cs.reduce((bi, c, i) => (crowKm(p, c) < crowKm(p, cs[bi]) ? i : bi), 0));
    cs = cs.map((c, i) => {
      const m = sorted.filter((_, j) => asg[j] === i);
      return m.length ? { lat: m.reduce((s, p) => s + p.lat, 0) / m.length, lng: m.reduce((s, p) => s + p.lng, 0) / m.length } : c;
    });
  }
  return cs.map((_, i) => sorted.filter((_, j) => asg[j] === i)).filter((g) => g.length);
}

/** Places in separate areas (more than 100 km from every place of the other area): Tokyo, Kyoto, Sapporo. */
export function areasOf(ps: Place[]): Place[][] {
  const out: Place[][] = [];
  for (const p of ps) {
    const near = out.filter((a) => a.some((x) => crowKm(x, p) <= FAR_KM));
    const merged = [p, ...near.flat()];
    for (const a of near) out.splice(out.indexOf(a), 1);
    out.push(merged);
  }
  return out;
}

/** Split the days between the areas by how many places each has (at least one day each), then cluster each area
 *  into its days. One far-away area no longer takes most of the days just because it is far. */
function areaGroups(ps: Place[], nDays: number, base?: LatLng): Place[][] {
  const areas = areasOf(ps);
  if (areas.length < 2 || nDays < areas.length) return kmeans(ps, Math.min(nDays, ps.length), base);
  const share = areas.map((a) => (a.length / ps.length) * nDays);
  const k = share.map((x, i) => Math.min(areas[i].length, Math.max(1, Math.floor(x))));
  // at least one day each can overshoot: take days back from the biggest areas
  while (k.reduce((x, y) => x + y, 0) > nDays) { const i = k.indexOf(Math.max(...k)); if (k[i] <= 1) break; k[i]--; }
  let left = nDays - k.reduce((x, y) => x + y, 0);
  const order = share.map((_, i) => i).sort((a, b) => (share[b] - Math.floor(share[b])) - (share[a] - Math.floor(share[a])) || areas[b].length - areas[a].length);
  for (let guard = 0; left > 0 && guard < nDays * 2; guard++) {
    const i = order[guard % order.length];
    if (k[i] < areas[i].length) { k[i]++; left--; }
  }
  return areas.flatMap((a, i) => kmeans(a, k[i], centroid(a)));
}

const centroid = (ps: LatLng[]): LatLng => ({ lat: ps.reduce((s, p) => s + p.lat, 0) / ps.length, lng: ps.reduce((s, p) => s + p.lng, 0) / ps.length });

/** Which cluster goes on which day: fewest closed-day clashes, closest to that day's hotel endpoints and tickets, best fit for the time. */
function assign(groups: Place[][], days: ISODate[], windows: Record<ISODate, Window>, fixedOn: Record<ISODate, Place[]>, endpointsOf: (d: ISODate) => Endpoints): ISODate[] {
  const cost = (g: Place[], d: ISODate) => {
    const clash = g.filter((p) => closedOn(p, d)).length * 1000;
    const f = fixedOn[d] ?? [];
    const c = centroid(g);
    const ep = endpointsOf(d);
    const nearTicket = f.length ? crowKm(c, centroid(f)) * 10 : 0;
    const ends = [ep.start, ep.end].filter((x): x is BasePoint => !!x);
    const nearBase = ends.length ? Math.min(...ends.map((x) => crowKm(c, x))) * 4 : 0;
    const need = g.reduce((s, p) => s + p.dur + 25, 0) + f.reduce((s, p) => s + p.dur, 0);
    const room = windows[d].end - windows[d].start;
    return clash + nearTicket + nearBase + Math.max(0, need - room) / 6;
  };
  if (days.length <= 7) {
    let best: ISODate[] = [], bc = Infinity;
    const used = new Set<ISODate>();
    const pick: ISODate[] = [];
    const go = (i: number, c: number) => {
      if (c >= bc) return;
      if (i === groups.length) { bc = c; best = [...pick]; return; }
      for (const d of days) if (!used.has(d)) { used.add(d); pick.push(d); go(i + 1, c + cost(groups[i], d)); pick.pop(); used.delete(d); }
    };
    go(0, 0);
    return best;
  }
  const free = new Set(days);
  return groups.map((g) => { const d = [...free].reduce((b, x) => (cost(g, x) < cost(g, b) ? x : b)); free.delete(d); return d; });
}

/** Fill one day in time order, choosing the next stop that keeps every rule and costs the least time. `held`: stops
 *  placed on the day by hand, which may run past its usual end, as a ticket may. */
export function buildDay(date: ISODate, cands: Place[], base: LatLng | null, w: Window, weight: 0 | 1 | 2, endBase: LatLng | null = base, via: BasePoint | null = null, held?: Set<string>): { order: Place[]; left: Place[] } {
  const rest = [...cands].sort((a, b) => a.id.localeCompare(b.id));
  const order: Place[] = [];
  let t = w.start, at: LatLng | null = base, lunched = false;
  // a move day starts with the ride to the new hotel (bags dropped there), as simulateDay counts it
  if (via) { t += at ? leg(at, via, weight).min : 0; at = via; }
  const fixedTime = (p: Place) => (p.fixed && p.fixed.date === date ? toMin(p.fixed.time) : null);
  for (;;) {
    let best: Place | null = null, bs = Infinity, bEnd = 0, bLunched: boolean = lunched;
    for (const p of rest) {
      if (closedOn(p, date)) continue;
      const ft = fixedTime(p);
      if (p.fixed && ft === null) continue;
      if (ft !== null && ft < openMin(p)) continue;
      const arrive = t + (at ? leg(at, p, weight).min : 0);
      if (ft !== null && arrive > ft) continue;
      // lunch is planned exactly as simulateDay plans it, so the day built here is the day shown
      const meal = placeLunch(arrive, ft !== null ? ft : Math.max(arrive, openMin(p)), p, ft !== null, lunched);
      const start = meal.start, end = meal.end;
      const free = end + (meal.lunch === 'after' ? LUNCH_MIN : 0);
      if (end > closeMin(p)) continue;
      // Auto-Plan fills to about 21:00, but an evening place (a club open 22:00 to 04:30) may run on: only a flight ends a day
      if (free + (endBase ? leg(p, endBase, weight).min : 0) > w.end && (flightCut(w) || !(nightPlace(p) || ft !== null || held?.has(p.id)))) continue;
      // keep every later ticket reachable
      if (rest.some((f) => f !== p && fixedTime(f) !== null && free + leg(p, f, weight).min > fixedTime(f)!)) continue;
      let score = start - t;
      if (p.morning && start < 11 * 60) score -= 45;
      if (p.meal === 'dinner' && start < 17 * 60) score += 240;
      if (p.meal === 'lunch' && start >= 11 * 60 && start <= 13 * 60 + 30) score -= 20;
      if (score < bs || (score === bs && best && p.id < best.id)) { best = p; bs = score; bEnd = free; bLunched = meal.lunched; }
    }
    if (!best) break;
    order.push(best); rest.splice(rest.indexOf(best), 1); t = bEnd; at = best; lunched = bLunched;
  }
  return { order: improve(date, order, base, w, weight, endBase, via), left: rest };
}

/** 2-opt on the free stretches: reverse a run of stops when that moves less and still keeps every rule. */
function improve(date: ISODate, order: Place[], base: LatLng | null, w: Window, weight: 0 | 1 | 2, endBase: LatLng | null = base, via: BasePoint | null = null): Place[] {
  let cur = order, cost = simulateDay(date, cur, base, w, weight, false, endBase, via).moveMin;
  for (let pass = 0; pass < 3; pass++) {
    let better = false;
    for (let i = 0; i < cur.length - 1; i++) for (let j = i + 1; j < cur.length; j++) {
      const next = [...cur.slice(0, i), ...cur.slice(i, j + 1).reverse(), ...cur.slice(j + 1)];
      const s = simulateDay(date, next, base, w, weight, false, endBase, via);
      if (s.ok && s.moveMin < cost) { cur = next; cost = s.moveMin; better = true; }
    }
    if (!better) break;
  }
  return cur;
}

export function autoPlan(t: Trip, weight: 0 | 1 | 2 = t.weight): PlanResult {
  const dates = tripDays(t.start, t.end);
  const places = new Map(t.places.map((p) => [p.id, p]));
  // a locked day stays exactly as it is: its stops are not in the pool, and nothing is added to it
  const locked = new Set(dates.filter((d) => t.lockedDays?.[d]));
  const onLocked = new Set([...locked].flatMap((d) => t.days[d] ?? []));
  const pool = poolOf(t).filter((id) => !onLocked.has(id)).map((id) => places.get(id)!);
  const windows: Record<ISODate, Window> = Object.fromEntries(dates.map((d) => [d, tripDayWindow(t, d)]));
  // before anyone lands or after they fly home, only what someone put there by hand is planned
  const put = new Set(dates.filter((d) => (t.days[d] ?? []).some((id) => t.pinned?.[id] || places.get(id)?.fixed?.date === d)));
  const usable = dates.filter((d) => !locked.has(d) && windows[d].end - windows[d].start >= 60 && (put.has(d) || !outsideStay(t, d)));
  const days: Record<ISODate, string[]> = Object.fromEntries(dates.map((d) => [d, locked.has(d) ? [...(t.days[d] ?? [])].filter((id) => places.has(id)) : []]));
  const unplaced: Unplaced[] = [];
  if (!usable.length) return { days, unplaced: pool.map((p) => ({ id: p.id, why: locked.size ? 'Every day with free time is locked. Unlock a day for Auto-Plan to use it.' : 'No free time in these dates. Add a day.' })) };

  const fixedOn: Record<ISODate, Place[]> = {};
  const free: Place[] = [];
  const dayNow = new Map(dates.flatMap((d) => (t.days[d] ?? []).map((id) => [id, d] as const)));
  // stops someone put on a day by hand stay on the day they are on now (a ticket's own date still wins)
  const pinnedTo = (p: Place) => { const d = t.pinned?.[p.id], now = dayNow.get(p.id); return p.fixed || !d ? null : now && usable.includes(now) ? now : usable.includes(d) ? d : null; };
  const pinned = new Set<string>();
  // a day someone worked on, with most of its stops placed by hand or ticketed, is that person's plan: it keeps all its
  // stops and their order, and new ones go in the gaps
  const byHand: Record<ISODate, Place[]> = {};
  for (const d of usable) {
    const ps = (t.days[d] ?? []).map((id) => places.get(id)).filter((p): p is Place => !!p);
    const isPinned = (p: Place) => !!t.pinned?.[p.id];
    if (ps.some(isPinned) && ps.filter((p) => isPinned(p) || p.fixed?.date === d).length * 2 > ps.length) byHand[d] = ps.filter((p) => !p.fixed || p.fixed.date === d);
  }
  const onHandDay = new Set(Object.values(byHand).flat().map((p) => p.id));
  for (const p of pool) {
    if (onHandDay.has(p.id)) { pinned.add(p.id); continue; }
    const pin = pinnedTo(p);
    if (pin) { (fixedOn[pin] ??= []).push(p); pinned.add(p.id); continue; }
    if (!p.fixed) { free.push(p); continue; }
    if (locked.has(p.fixed.date)) { unplaced.push({ id: p.id, why: 'Its ticket day is locked. Unlock that day, or move it there by hand.' }); continue; }
    if (!usable.includes(p.fixed.date)) unplaced.push({ id: p.id, why: dates.includes(p.fixed.date) ? 'Your ticket day has no free time (flight that day).' : 'Your ticket date is outside the trip dates.' });
    else (fixedOn[p.fixed.date] ??= []).push(p);
  }

  const endpointsOf = (d: ISODate) => dayEndpoints(t, d);
  // a day's start and end depend on its stops: a day of Kyoto stops with no Kyoto hotel is not routed back to Tokyo
  // the day before as Auto-Plan has it so far (days are built in date order), so a travel day is known
  const prevOf = (d: ISODate) => (days[addDays(d, -1)] ?? []).map((id) => places.get(id)!).filter(Boolean);
  const epFor = (d: ISODate, ps: Place[]) => dayEndpoints(t, d, ps, prevOf(d));
  /** Build a day with the start and end its own final stops give it: dropping a stop can make a "far" day a home day
   *  (or back), so build again until the endpoints match the stops that stayed. */
  const simOf = (d: ISODate) => (ps: Place[]) => { const ep = epFor(d, ps); return simulateDay(d, ps, ep.start, windows[d], weight, false, ep.end, ep.via ?? null); };
  const build = (d: ISODate, ps: Place[]): { order: Place[]; left: Place[] } => {
    if (byHand[d]) {
      let order = days[d].map((id) => places.get(id)!); const left: Place[] = [];
      const own = (p: Place) => !!p.fixed || pinned.has(p.id);
      for (const p of ps.filter((x) => !days[d].includes(x.id)).sort((a, b) => +own(b) - +own(a))) {
        const next = own(p) || sameArea(order, p) ? insertStop(order, p, simOf(d), own(p) || nightPlace(p)) : null;
        if (next) order = next; else left.push(p);
      }
      return { order, left };
    }
    const all = rebuild(d, ps);
    if (!all.left.some((p) => pinned.has(p.id) || p.fixed)) return all;
    // a ticket or a stop placed by hand was crowded out: plan those first, then what still fits around them
    const first = rebuild(d, ps.filter((p) => pinned.has(p.id) || p.fixed)), left = [...first.left];
    let order = first.order;
    for (const p of ps.filter((x) => !pinned.has(x.id) && !x.fixed)) {
      const next = sameArea(order, p) ? insertStop(order, p, simOf(d), nightPlace(p)) : null;
      if (next) order = next; else left.push(p);
    }
    return first.left.length < all.left.filter((p) => pinned.has(p.id) || p.fixed).length ? { order, left } : all;
  };
  const rebuild = (d: ISODate, ps: Place[]) => {
    let cur = ps, left: Place[] = [];
    for (let i = 0; i < 4; i++) {
      const ep = epFor(d, cur);
      // a check-out day has no hotel to return to, but it is still no day for a one-way trip to another city
      const home = ep.via ?? ep.start;
      if (ep.via) { const tooFar = cur.filter((p) => crowKm(p, ep.via!) > FAR_KM); left = [...left, ...tooFar]; cur = cur.filter((p) => !tooFar.includes(p)); }
      else if (home && !ep.end && !ep.move) { const tooFar = cur.filter((p) => crowKm(p, ep.start!) > FAR_KM); left = [...left, ...tooFar]; cur = cur.filter((p) => !tooFar.includes(p)); }
      const r = buildDay(d, cur, ep.start, windows[d], weight, ep.end, ep.via ?? null, pinned);
      left = [...left, ...r.left];
      const after = epFor(d, r.order);
      if (!!after.far === !!ep.far || !r.order.length) return { order: r.order, left };
      cur = r.order;
    }
    return { order: [] as Place[], left: [...left, ...cur] };
  };
  const groups = free.length ? areaGroups(free, usable.length, t.base ?? undefined) : [];
  let dayOf = free.length ? assign(groups, usable, windows, fixedOn, endpointsOf) : [];
  // with no hotels booked yet, keep each city's days together: Tokyo days, then Kyoto days, not back and forth
  if (!t.bookings.some((b) => b.kind === 'hotel')) dayOf = cityRuns(groups, dayOf, t.base ?? null);
  const cands: Record<ISODate, Place[]> = Object.fromEntries(usable.map((d) => [d, [...(fixedOn[d] ?? [])]]));
  groups.forEach((g, i) => cands[dayOf[i]].push(...g));

  let left: Place[] = [];
  const dayNo = (d: ISODate) => dates.indexOf(d) + 1;
  for (const d of usable) {
    if (byHand[d]) {
      const own = keepDay(byHand[d], simOf(d));
      days[d] = own.order.map((p) => p.id);
      for (const p of own.left) unplaced.push({ id: p.id, why: p.fixed ? whyNot(p, usable, windows, endpointsOf, weight) : `You put it on Day ${dayNo(d)} by hand, but it no longer fits that day. Move it to another day.` });
    }
    const r = build(d, cands[d]);
    days[d] = r.order.map((p) => p.id);
    for (const p of r.left) {
      // a hand-placed stop is never quietly moved to another day: if it no longer fits its day, say so
      if (pinned.has(p.id)) unplaced.push({ id: p.id, why: `You moved it to Day ${dayNo(d)} by hand, but it no longer fits that day. Move it to another day.` });
      else left.push(p);
    }
  }
  // second chance: try each leftover on the emptiest day where it still fits without pushing anything out
  left = left.sort((a, b) => a.id.localeCompare(b.id));
  for (const p of left) {
    const tryDays = [...usable].sort((a, b) => days[a].length - days[b].length || a.localeCompare(b));
    let placed = false;
    for (const d of tryDays) {
      const now = days[d].map((id) => places.get(id)!);
      if (!sameArea(now, p)) continue;
      const r = build(d, [...now, p]);
      if (r.left.length === 0) { days[d] = r.order.map((x) => x.id); placed = true; break; }
    }
    if (!placed) unplaced.push({ id: p.id, why: whyNot(p, usable, windows, endpointsOf, weight) });
  }
  // days built by hand neither give stops away nor take them to even things out
  const open = usable.filter((d) => !byHand[d]);
  balance(days, open, places, pinned, (d, ps) => build(d, ps), (d, ids) => { const ps = ids.map((id) => places.get(id)!); const ep = epFor(d, ps); return simulateDay(d, ps, ep.start, windows[d], weight, false, ep.end, ep.via ?? null); }, windows, (d) => { const ep = epFor(d, []); return ep.via ?? ep.start; });
  fillGaps(days, open, places, windows, (d, ids) => epFor(d, ids.map((id) => places.get(id)!)), weight, pinned);
  return { days, unplaced };
}

/** A move that evens the days out by less than this many minutes (after the extra travel) is not worth it. */
const WORTH_MIN = 30;

/** Even out the days by time, not by count: move a stop from a long day to a short one (an arrival evening counts)
 *  when that shortens the longer of the two by more than the travel it adds, both days keep every rule, and the stop
 *  stays in its area. Tickets and stops placed by hand never move. */
function balance(days: Record<ISODate, string[]>, usable: ISODate[], places: Map<string, Place>, pinned: Set<string>,
  build: (d: ISODate, ps: Place[]) => { order: Place[]; left: Place[] },
  sim: (d: ISODate, ids: string[]) => ReturnType<typeof simulateDay>, windows: Record<ISODate, Window>,
  startOf: (d: ISODate) => LatLng | null) {
  // the same day with the same stops simulates the same: remember it, the search below asks many times
  const simCache = new Map<string, ReturnType<typeof simulateDay>>();
  const simRaw = sim;
  sim = (d, ids) => { const k = `${d}|${ids.join(',')}`; let x = simCache.get(k); if (!x) { x = simRaw(d, ids); simCache.set(k, x); } return x; };
  // how long a day runs: from the start of its free time to getting back (or its last stop)
  const load = (d: ISODate, ids: string[]) => {
    if (!ids.length) return 0;
    const x = sim(d, ids);
    return (x.back ? x.backAt : x.rows[x.rows.length - 1].end) - windows[d].start;
  };
  const targets = usable.filter((d) => windows[d].end - windows[d].start >= 3 * 60);
  for (let round = 0; round < 30; round++) {
    let best: { from: ISODate; to: ISODate; id: string; order: string[]; gain: number } | null = null;
    // take from the longest day that can give a stop to a shorter day in its own city (a long Kyoto day cannot help a
    // short Tokyo one): try days from the longest down, and stop at the first that has a worthwhile move
    const longest = usable.filter((d) => days[d].length >= 2).sort((a, b) => load(b, days[b]) - load(a, days[a]));
    for (const from of longest) {
      if (best) break;
      const lf = load(from, days[from]);
      const s0from = sim(from, days[from]);
      for (const to of targets) {
        if (to === from) continue;
        const lt = load(to, days[to]);
        if (lt >= lf) continue;
        const here = days[to].map((id) => places.get(id)!);
        const home = here.length ? null : startOf(to);
        for (const id of days[from]) {
          const p = places.get(id)!;
          if (p.fixed || pinned.has(id)) continue;
          if (here.length ? !sameArea(here, p) : !home || crowKm(home, p) > FAR_KM) continue;
          const rest = days[from].filter((x) => x !== id);
          const s1from = sim(from, rest);
          if (!s1from.ok) continue;
          const r = build(to, [...here, p]);
          if (r.left.length) continue;
          const order = r.order.map((x) => x.id);
          const s1to = sim(to, order);
          if (!s1to.ok) continue;
          const extra = s1from.moveMin + s1to.moveMin - s0from.moveMin - (here.length ? sim(to, days[to]).moveMin : 0);
          const gain = lf - Math.max(load(from, rest), load(to, order)) - Math.max(0, extra);
          if (gain >= WORTH_MIN && (!best || gain > best.gain)) best = { from, to, id, order, gain };
        }
      }
    }
    if (!best) return;
    days[best.from] = days[best.from].filter((x) => x !== best!.id);
    days[best.to] = best.order;
  }
}

/** Put the groups of each city on consecutive days, the start city first, keeping the same set of days. */
export function cityRuns(groups: Place[][], dayOf: ISODate[], base: LatLng | null): ISODate[] {
  const cityOf = (g: Place[]) => {
    const n = new Map<string, number>();
    for (const p of g) n.set(p.city ?? 'Tokyo', (n.get(p.city ?? 'Tokyo') ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  };
  const cities = groups.map(cityOf);
  if (new Set(cities).size < 2) return dayOf;
  const order = groups.map((_, i) => i).sort((a, b) => dayOf[a].localeCompare(dayOf[b]));
  const first = new Map<string, number>();
  order.forEach((i, k) => { if (!first.has(cities[i])) first.set(cities[i], k); });
  const away = (i: number) => (base && crowKm(centroid(groups[i]), base) > 100 ? 1 : 0);
  const byCity = [...order].sort((a, b) => away(a) - away(b) || first.get(cities[a])! - first.get(cities[b])! || dayOf[a].localeCompare(dayOf[b]));
  const sortedDays = order.map((i) => dayOf[i]);
  const out = [...dayOf];
  byCity.forEach((gi, k) => { out[gi] = sortedDays[k]; });
  return out;
}

/** A stop joins a day only when it is in the same area as the day's other stops (within 100 km of each), so a Tokyo
 *  day never gets a Kyoto stop as a six-hour Shinkansen round trip. A far place alone on a day is a day trip. */
export const sameArea = (day: LatLng[], p: LatLng) => day.every((x) => crowKm(x, p) <= FAR_KM);

const waitOf = (d: ISODate, ids: string[], places: Map<string, Place>, w: Window, ep: Endpoints, weight: 0 | 1 | 2) =>
  simulateDay(d, ids.map((id) => places.get(id)!), ep.start, w, weight, false, ep.end, ep.via ?? null).rows.reduce((s, r) => s + r.wait, 0);

/** Fill long waits: pull a stop from another day into a day that would otherwise stand around for an hour or more,
 *  when that cuts the waiting by more than it adds in travel, and both days still keep every rule. */
function fillGaps(days: Record<ISODate, string[]>, usable: ISODate[], places: Map<string, Place>, windows: Record<ISODate, Window>, endpointsOf: (d: ISODate, ids: string[]) => Endpoints, weight: 0 | 1 | 2, pinned: Set<string> = new Set()) {
  const sim = (d: ISODate, ids: string[]) => { const ep = endpointsOf(d, ids); return simulateDay(d, ids.map((id) => places.get(id)!), ep.start, windows[d], weight, false, ep.end, ep.via ?? null); };
  for (let round = 0; round < 12; round++) {
    let moved = false;
    for (const gappy of usable.filter((d) => sim(d, days[d]).rows.some((r) => r.wait >= LONG_WAIT && !nightPlace(r.place)))) {
      if (fillOne(gappy)) { moved = true; break; }
    }
    if (!moved) return;
  }
  function fillOne(gappy: ISODate): boolean {
    const ep = endpointsOf(gappy, days[gappy]);
    const before = sim(gappy, days[gappy]);
    const wait0 = waitOf(gappy, days[gappy], places, windows[gappy], ep, weight);
    let best: { from: ISODate; id: string; to: string[]; gain: number } | null = null;
    for (const from of usable) {
      if (from === gappy || days[from].length < 2) continue;
      for (const id of days[from]) {
        const p = places.get(id)!;
        if (p.fixed || pinned.has(id) || !sameArea(days[gappy].map((x) => places.get(x)!), p)) continue;
        const rest = days[from].filter((x) => x !== id);
        const donor0 = sim(from, days[from]), donor1 = sim(from, rest);
        if (!donor1.ok) continue;
        const r = buildDay(gappy, [...days[gappy].map((x) => places.get(x)!), p], ep.start, windows[gappy], weight, ep.end, ep.via ?? null, pinned);
        if (r.left.length) continue;
        const to = r.order.map((x) => x.id);
        const s1 = sim(gappy, to);
        if (!s1.ok) continue;
        const waitCut = wait0 - waitOf(gappy, to, places, windows[gappy], endpointsOf(gappy, to), weight);
        const fromWait = waitOf(from, rest, places, windows[from], endpointsOf(from, rest), weight) - waitOf(from, days[from], places, windows[from], endpointsOf(from, days[from]), weight);
        const moreTravel = (s1.moveMin - before.moveMin) + (donor1.moveMin - donor0.moveMin);
        const gain = waitCut - fromWait - moreTravel;
        if (gain >= 30 && (!best || gain > best.gain)) best = { from, id, to, gain };
      }
    }
    if (!best) return false;
    days[best.from] = days[best.from].filter((x) => x !== best!.id);
    days[gappy] = best.to;
    return true;
  }
}

function whyNot(p: Place, usable: ISODate[], windows: Record<ISODate, Window>, endpointsOf: (d: ISODate) => Endpoints, weight: 0 | 1 | 2): string {
  if (p.fixed) {
    const d = p.fixed.date;
    const ft = toMin(p.fixed.time);
    if (!usable.includes(d)) return 'Your ticket date has no free time.';
    if (closedOn(p, d)) return 'Closed on the day of your ticket.';
    if (ft < openMin(p)) return 'Your ticket time is before it opens.';
    if (ft + p.dur > closeMin(p)) return 'Closes before your ticket visit finishes.';
    const ep = endpointsOf(d);
    if (windows[d].start + (ep.start ? leg(ep.start, p, weight).min : 0) > ft) return 'Too early for that day after your flight.';
    if (flightCut(windows[d]) && ft + p.dur + (ep.end ? leg(p, ep.end, weight).min : 0) > windows[d].end) return 'Your ticket finishes too late for that day.';
    return 'Cannot reach the ticket time from the rest of that day.';
  }
  // too far means out and back: on a check-out day there is no hotel to return to, but you still come back from it
  if (usable.every((d) => { const ep = endpointsOf(d); const home = ep.end ?? ep.start; return (ep.start ? leg(ep.start, p, weight).min : 0) + p.dur + (home ? leg(p, home, weight).min : 0) > windows[d].end - windows[d].start; })) {
    return 'Too far from your hotel for those days.';
  }
  if (usable.every((d) => closedOn(p, d))) return 'Closed on every free day of the trip.';
  if (usable.every((d) => Math.min(closeMin(p), flightCut(windows[d]) || !nightPlace(p) ? windows[d].end : 48 * 60) - Math.max(openMin(p), windows[d].start) < p.dur)) return 'Its opening hours never overlap your free time.';
  return 'No time left on any day. Add a day or remove a stop.';
}

export interface Violation { id?: string; date?: ISODate; rule: string }

/** The checker behind the must-not-break properties: any plan, auto or manual, can be checked against it. */
export function checkPlan(t: Trip, r: PlanResult, weight: 0 | 1 | 2 = t.weight): Violation[] {
  const out: Violation[] = [];
  const dates = new Set(tripDays(t.start, t.end));
  const places = new Map(t.places.map((p) => [p.id, p]));
  const seen = new Map<string, number>();
  for (const [d, ids] of Object.entries(r.days)) {
    if (!dates.has(d) && ids.length) out.push({ date: d, rule: 'day outside the trip' });
    for (const id of ids) seen.set(id, (seen.get(id) ?? 0) + 1);
    const ep = dayEndpoints(t, d, ids.map((id) => places.get(id)!).filter(Boolean), (r.days[addDays(d, -1)] ?? []).map((id) => places.get(id)!).filter(Boolean));
    const sim = simulateDay(d, ids.map((id) => places.get(id)!).filter(Boolean), ep.start, tripDayWindow(t, d), weight, false, ep.end, ep.via ?? null);
    for (const row of sim.rows) for (const pr of row.problems) if (!ALERTS.has(pr)) out.push({ id: row.place.id, date: d, rule: pr });
    let last = -1;
    for (const row of sim.rows) { if (row.start < last) out.push({ id: row.place.id, date: d, rule: 'time went backwards' }); last = row.end; }
    const legs = (sim.pre?.leg.min ?? 0) + sim.rows.reduce((s, x) => s + x.leg.min, 0) + (sim.back?.min ?? 0);
    if (legs !== sim.moveMin) out.push({ date: d, rule: 'moving time is not the sum of legs' });
  }
  for (const u of r.unplaced) seen.set(u.id, (seen.get(u.id) ?? 0) + 1);
  for (const id of poolOf(t)) { const n = seen.get(id) ?? 0; if (n !== 1) out.push({ id, rule: n ? `placed ${n} times` : 'lost' }); }
  for (const id of seen.keys()) if (!places.has(id)) out.push({ id, rule: 'unknown place' });
  return out;
}

/** Apply a plan result to the trip. Bookings are never touched. */
export function applyPlan(t: Trip, r: PlanResult, weight: 0 | 1 | 2): Trip {
  const before = t.planned && t.before ? t.before : { days: t.days, wishlist: t.wishlist, unplaced: t.unplaced };
  return { ...t, days: r.days, wishlist: [], unplaced: r.unplaced.map((u) => u.id), weight, planned: true, before };
}

/** Re-plan one day only, for the "This day no longer works" note: move as few of that day's own stops as it takes, and
 *  drop nothing. A stop that still cannot fit stays on the day and is named so the traveller can move it; other days are
 *  never touched. `from` keeps the stops before it (already done today) where they are. */
export function replanDay(t: Trip, date: ISODate, weight: 0 | 1 | 2 = t.weight, from = 0): { order: string[]; stuck: string[]; changed: boolean } {
  const ids = t.days[date] ?? [];
  const byId = new Map(t.places.map((p) => [p.id, p]));
  const ps = ids.map((id) => byId.get(id)).filter((p): p is Place => !!p);
  const keep = ps.slice(0, from), rest = ps.slice(from);
  const prev = (t.days[addDays(date, -1)] ?? []).map((id) => byId.get(id)!).filter(Boolean);
  const ep = dayEndpoints(t, date, ps, prev);
  const w = tripDayWindow(t, date);
  const sim = (x: Place[]) => simulateDay(date, x, ep.start, w, weight, false, ep.end, ep.via ?? null);
  let best = repairOrder(ps, sim, from);
  const cost = dayCost(sim(best));
  // still in trouble: see whether a day built from nothing does better
  // the stops already done today stay as they were: start the rest from where the last of them ends
  const startSim = keep.length ? simulateDay(date, keep, ep.start, w, weight, false, ep.end, ep.via ?? null) : null;
  const lastKept = startSim?.rows[startSim.rows.length - 1];
  const r = buildDay(date, rest, lastKept ? lastKept.place : ep.start, lastKept ? { ...w, start: lastKept.end } : w, weight, ep.end, keep.length ? null : ep.via ?? null);
  const fresh = [...keep, ...r.order, ...r.left];
  if (worthIt(dayCost(sim(fresh)), cost)) best = fresh;
  const order = best.map((p) => p.id);
  return { order, stuck: sim(best).rows.slice(from).filter(broken).map((x) => x.place.id), changed: order.some((id, i) => id !== ids[i]) };
}

// What the "what's next" card says during the trip, worked out apart from the screen so every line is tested.
// The time always comes first: on a narrow phone it is the end of a line that gets cut.
import { addDays, clockHM as toHM, dur, fmtDay } from '../dates';
import { modeLabel } from '../plan/geo';
import { leaveTime, pastLastTrain, type DaySim, type Row } from '../plan/schedule';
import { airportText, shortName, type FlightOut } from '../plan/onTheDay';
import type { ISODate } from '../types';
import type { Up } from './NextUp';

export interface CardText {
  label: string;
  title: string;
  /** the line that matters most: "Leave 10:25" */
  when?: string;
  detail?: string;
  /** the last train has gone, or will have by the time you leave */
  warn?: string;
  /** one short line for the bar that stays while the list is scrolled */
  bar: string;
}
export interface CardFlight extends FlightOut { at: number; beBy?: number; leaveBy?: number }

const rideText = (r: Row) => (r.leg.none || r.leg.soft || !r.leg.min ? '' : `${modeLabel(r.leg.mode)} ${dur(r.leg.min)}`);
const join = (...xs: (string | false | undefined)[]) => xs.filter(Boolean).join(' · ');

/** The flight is what today is about now: no stop is left before it. */
export function flightNext(up: Up, flight?: CardFlight | null): CardFlight | null {
  if (!flight) return null;
  return up.kind === 'done' || (up.kind === 'next' && up.row.start > flight.at) ? flight : null;
}

export function cardText(up: Up, x: {
  sim?: DaySim; nowMin: number; flight?: CardFlight | null;
  /** the countdown under the card already gives the time to leave for this stop or flight */
  counted?: boolean;
  /** the next flight out of Japan or inside it, when nothing more is planned */
  ahead?: (FlightOut & { date: ISODate }) | null;
  /** tonight's hotel */
  stay?: string;
}): CardText {
  const { sim, nowMin, counted } = x;
  const day = `Day ${up.dayIndex + 1}`;
  const fl = flightNext(up, x.flight);
  if (fl) {
    const title = `${fl.no ?? 'Your flight'}${fl.to ? ` to ${fl.to}` : ''}`;
    const be = fl.beBy !== undefined ? `Be at ${airportText(fl)} by ${toHM(fl.beBy)}` : fl.airport ? `From ${airportText(fl)}` : '';
    return { label: `Your flight · ${day}`, title: `${toHM(fl.at)} · ${title}`, ...(be && !counted ? { when: be } : {}),
      ...(fl.leaveBy !== undefined && !counted && nowMin < fl.leaveBy ? { detail: `Leave by ${toHM(fl.leaveBy)}` } : {}), bar: `${toHM(fl.at)} · ${title}` };
  }
  const leaveFor = (r: Row) => (sim && !r.leg.none && !r.leg.soft ? leaveTime(sim.rows, sim.rows.indexOf(r), sim.date, sim.window.start) : null);
  if (up.kind === 'now') {
    const then = up.next, title = shortName(up.row.place.name);
    if (then) {
      const at = leaveFor(then), name = shortName(then.place.name);
      return { label: `Now · ${day}`, title,
        when: at !== null && !counted ? `Leave ${toHM(at)}` : `Next ${toHM(then.start)} · ${name}`,
        ...(at !== null && !counted ? { detail: join(`for ${name}`, `starts ${toHM(then.start)}`, rideText(then)) } : {}),
        bar: at !== null ? `Leave ${toHM(at)} · ${name}` : `${toHM(then.start)} · ${name}` };
    }
    const back = sim?.back;
    const gone = back && pastLastTrain(back, Math.max(nowMin, up.row.end));
    return { label: `Now · ${day}`, title, when: `Until ${toHM(up.row.end)} · last stop today`,
      ...(back && sim && !gone ? { detail: `then ${modeLabel(back.mode)} ${dur(back.min)}, back about ${toHM(sim.backAt)}` } : {}),
      ...(gone ? { warn: 'This ends after the last train: take a taxi back.' } : {}), bar: `Until ${toHM(up.row.end)} · ${title}` };
  }
  if (up.kind === 'next') {
    const at = leaveFor(up.row), title = shortName(up.row.place.name), before = at !== null && nowMin < at;
    return { label: `Next · ${day}`, title,
      ...(before && !counted ? { when: `Leave ${toHM(at)}` } : counted ? {} : { when: `${up.row.arrive < up.row.start - 1 ? 'Starts' : 'There'} ${toHM(up.row.start)}` }),
      ...(counted ? {} : { detail: join(before && `starts ${toHM(up.row.start)}`, rideText(up.row)) || undefined }),
      bar: `${before ? `Leave ${toHM(at)}` : toHM(up.row.start)} · ${title}` };
  }
  const label = `${sim && !sim.rows.length ? 'Free day' : 'Today is done'} · ${day}`;
  const t = up.tomorrow;
  const lastEnd = sim?.rows.at(-1)?.end;
  // on the way back late at night: the trains stop about midnight
  const warn = sim?.back && lastEnd !== undefined && nowMin < sim.backAt + 60 && pastLastTrain(sim.back, nowMin) ? 'The last train has gone: take a taxi back.' : undefined;
  const w = warn ? { warn } : {};
  if (t && !(x.ahead && x.ahead.date < t.date)) {
    const name = shortName(t.row.place.name), when = t.date === addDays(up.date, 1) ? 'Tomorrow' : fmtDay(t.date);
    return { label, title: `${when} ${toHM(t.row.start)} · ${name}`, ...(t.leave !== undefined ? { when: `Leave at ${toHM(t.leave)}` } : {}), ...w, bar: `${when} ${toHM(t.row.start)} · ${name}` };
  }
  if (x.ahead) {
    const title = `${x.ahead.domestic ? 'Flight' : 'Flight home'} ${fmtDay(x.ahead.date)} ${x.ahead.time}`;
    return { label, title, when: join(x.ahead.no, `from ${airportText(x.ahead)}`), ...(x.stay ? { detail: `Tonight: ${x.stay}` } : {}), ...w, bar: title };
  }
  return { label, title: 'That was the last stop of the trip', ...(x.stay ? { detail: `Tonight: ${x.stay}` } : {}), ...w, bar: 'That was the last stop of the trip' };
}

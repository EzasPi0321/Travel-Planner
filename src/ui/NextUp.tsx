// "What's next" during the trip: one row at the top of the plan, so on a phone in Japan the next stop and the way
// there are one glance and one tap away (ship test round 7: F4).
import { useEffect, useRef, useState } from 'react';
import type { DaySim, Row } from '../plan/schedule';
import type { ISODate, LatLng } from '../types';
import { toHM } from '../dates';
import { modeLabel } from '../plan/geo';
import { INav } from './icons';
import { clock } from './DayBlock';

export type Up =
  | { kind: 'now'; row: Row; dayIndex: number; date: ISODate; next?: Row }
  | { kind: 'next'; row: Row; dayIndex: number; date: ISODate }
  | { kind: 'done'; dayIndex: number; date: ISODate; tomorrow?: { row: Row; date: ISODate } };

/** The stop happening now, else the next one today, else today is done (and what tomorrow starts with). null outside the trip. */
export function nextUp(sims: DaySim[], today: ISODate, nowMin: number): Up | null {
  const i = sims.findIndex((s) => s.date === today);
  // outside the trip, or nothing planned yet: nothing to show
  if (i < 0 || !sims.some((s) => s.rows.length)) return null;
  const rows = sims[i].rows;
  const now = rows.find((r) => r.start <= nowMin && nowMin < r.end);
  if (now) { const after = rows[rows.indexOf(now) + 1]; return { kind: 'now', row: now, dayIndex: i, date: today, ...(after ? { next: after } : {}) }; }
  const next = rows.find((r) => r.start > nowMin);
  if (next) return { kind: 'next', row: next, dayIndex: i, date: today };
  const after = sims.slice(i + 1).find((s) => s.rows.length);
  return { kind: 'done', dayIndex: i, date: today, ...(after ? { tomorrow: { row: after.rows[0], date: after.date } } : {}) };
}

/** Today's date and the minute of the day on this device, updated every minute. */
export function useNow(): { today: ISODate; nowMin: number } {
  const read = () => { const d = new Date(); return { today: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, nowMin: d.getHours() * 60 + d.getMinutes() }; };
  const [now, setNow] = useState(read);
  useEffect(() => { const t = window.setInterval(() => setNow(read()), 60_000); return () => window.clearInterval(t); }, []);
  return now;
}

export function NextUp({ up, onDir, onShowDay }: { up: Up; onDir: (to: LatLng & { name: string }) => void; onShowDay: (d: ISODate) => void }) {
  const label = up.kind === 'now' ? 'Now' : up.kind === 'next' ? 'Next' : 'Today is done';
  const row = up.kind === 'done' ? up.tomorrow?.row : up.row;
  // while you are at a stop, what matters is the next one: when to leave and how to get there
  const then = up.kind === 'now' ? up.next : undefined;
  const go = then ?? row;
  const detail = up.kind === 'now' ? (then ? `until ${clock(up.row.end)} · next ${then.place.name} ${toHM(then.start)}, leave ${toHM(then.arrive - then.leg.min)} · ${modeLabel(then.leg.mode)} ${then.leg.min} min` : `until ${clock(up.row.end)} · last stop today`)
    : up.kind === 'next' ? `${toHM(up.row.start)}${up.row.leg.none ? '' : ` · ${modeLabel(up.row.leg.mode)} ${up.row.leg.min} min`}`
    : up.tomorrow ? `Next day starts with ${up.tomorrow.row.place.name} at ${toHM(up.tomorrow.row.start)}` : 'That was the last stop of the trip';
  // the list's day headers stick just under this row: tell the list how tall it is
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current, pane = el?.parentElement;
    if (!el || !pane || typeof ResizeObserver === 'undefined') return;
    const set = () => pane.style.setProperty('--next-up-h', `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => { ro.disconnect(); pane.style.removeProperty('--next-up-h'); };
  }, []);
  return (
    <section ref={ref} className="next-up" aria-label="What's next">
      <button type="button" className="next-up-main" onClick={() => onShowDay(up.kind === 'done' && up.tomorrow ? up.tomorrow.date : up.date)}>
        <span className="next-up-label">{label} · Day {up.dayIndex + 1}</span>
        <b>{up.kind === 'done' ? detail : row?.place.name}</b>
        {up.kind !== 'done' && <small>{detail}</small>}
      </button>
      {up.kind !== 'done' && go && (
        <button type="button" className="dir" onClick={() => onDir({ ...go.place, name: go.place.name })} aria-label={`Directions to ${go.place.name}`}>
          <INav /><span>Directions</span>
        </button>
      )}
    </section>
  );
}

// "What's next" during the trip: one row at the top of the plan, so on a phone in Japan the next stop and the way
// there are one glance and one tap away (ship test round 7: F4).
import { useEffect, useRef, useState } from 'react';
import type { DaySim, Row } from '../plan/schedule';
import type { ISODate, LatLng } from '../types';
import { addDays, clockHM as toHM, dur } from '../dates';
import { modeLabel } from '../plan/geo';
import { INav, Spinner } from './icons';
import { Expander, useDelayedBusy } from './motion';
import { countdownText, type Deadline, type Tone } from '../plan/onTheDay';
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

/**
 * The day you are living at this moment. After midnight, a night out that is still going (a club until 01:30, the ride
 * home) belongs to the day before, so the clock carries on past 24:00 there: 00:30 is minute 1470 of that day.
 */
export function dayNow(sims: DaySim[], today: ISODate, nowMin: number): { today: ISODate; nowMin: number } {
  const i = sims.findIndex((s) => s.date === today);
  const before = i > 0 ? sims[i - 1] : i < 0 && sims.length && addDays(sims[sims.length - 1].date, 1) === today ? sims[sims.length - 1] : undefined;
  const last = before?.rows[before.rows.length - 1];
  if (!before || !last) return { today, nowMin };
  const over = Math.max(last.end, before.back ? before.backAt : 0);
  const first = i >= 0 ? sims[i].rows[0] : undefined;
  // an early start wins over last night: at 04:30 you need the taxi to the 05:00 stop
  if (nowMin + 1440 >= over || (first && nowMin >= first.arrive - (first.leg.none ? 0 : first.leg.min))) return { today, nowMin };
  return { today: before.date, nowMin: nowMin + 1440 };
}

/** Today on this device (or the `?now=` preview day), as YYYY-MM-DD. */
export function todayISO(): ISODate {
  const fake = typeof location !== 'undefined' ? /^(\d{4}-\d{2}-\d{2})T/.exec(new URLSearchParams(location.search).get('now') ?? '') : null;
  if (fake) return fake[1];
  const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Today's date and the minute of the day on this device, updated every minute. */
export function useNow(): { today: ISODate; nowMin: number } {
  // ?now=2027-03-15T11:40 in the address previews the trip on that day and time (the clock still ticks from there)
  const fake = typeof location !== 'undefined' ? /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(new URLSearchParams(location.search).get('now') ?? '') : null;
  const t0 = useRef(Date.now()).current;
  const read = () => {
    if (fake) { const m = +fake[2] * 60 + +fake[3] + Math.floor((Date.now() - t0) / 60_000); return { today: fake[1], nowMin: m }; }
    return { today: todayISO(), nowMin: new Date().getHours() * 60 + new Date().getMinutes() };
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    // a locked phone pauses the timer: on unlock the countdown and "today" are read again at once, not up to a minute late
    const tick = () => setNow((cur) => { const next = read(); return next.today === cur.today && next.nowMin === cur.nowMin ? cur : next; });
    const t = window.setInterval(tick, 60_000);
    const back = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pageshow', back);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', back); window.removeEventListener('pageshow', back); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- read() only reads the clock
  return now;
}

/** Running late: the stop to push back from, and, when the clock says you should have left it, by how much. */
export interface LateCheck { id: string; name: string; leaveAt?: number; lateBy?: number }

export function NextUp({ up, onDir, onShowDay, deadline, late, onPushBack, onLeft, onHere, hereBusy = false, hereMsg, flightLater }: {
  /** after the last stop, a flight still to come today */
  flightLater?: { name: string; time: string } | null;
  up: Up; onDir: (to: LatLng & { name: string }) => void; onShowDay: (d: ISODate) => void;
  /** the next thing today that will not wait, with its countdown */
  deadline?: (Deadline & { left: number; tone: Tone; now: number }) | null;
  late?: LateCheck | null;
  onPushBack?: (placeId: string, minutes: number) => void;
  /** "I've left": stop asking about this stop */
  onLeft?: (placeId: string) => void;
  /** "I'm here": check the phone's location once against today's stops */
  onHere?: () => void;
  /** geolocation check in flight */
  hereBusy?: boolean;
  /** what the last "I'm here" found */
  hereMsg?: string;
}) {
  const [askLate, setAskLate] = useState(false);
  const asking = !!late && !!onPushBack && (late.lateBy !== undefined || askLate);
  const [shownLate, setShownLate] = useState<LateCheck | null>(late ?? null);
  useEffect(() => {
    if (asking && late) { setShownLate(late); return; }
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const t = window.setTimeout(() => setShownLate(null), reduced ? 0 : 190);
    return () => window.clearTimeout(t);
  }, [asking, late]);
  const showHereSpin = useDelayedBusy(hereBusy);
  const label = up.kind === 'now' ? 'Now' : up.kind === 'next' ? 'Next' : flightLater ? 'Still today' : 'Today is done';
  const row = up.kind === 'done' ? up.tomorrow?.row : up.row;
  // while you are at a stop, what matters is the next one: when to leave and how to get there
  const then = up.kind === 'now' ? up.next : undefined;
  const go = then ?? row;
  // when the countdown below is for the next stop, it gives the time to leave (with time to find the entrance): one leave time, not two
  const counted = !!deadline && !!then && deadline.name === then.place.name;
  const detail = up.kind === 'now' ? (then ? `until ${clock(up.row.end)} · next ${then.place.name} ${toHM(then.start)}${counted ? '' : `, leave ${toHM(then.arrive - then.leg.min)}`} · ${modeLabel(then.leg.mode)} ${dur(then.leg.min)}` : `until ${clock(up.row.end)} · last stop today`)
    : up.kind === 'next' ? `${toHM(up.row.start)}${up.row.leg.none ? '' : ` · ${modeLabel(up.row.leg.mode)} ${dur(up.row.leg.min)}`}`
    : flightLater ? `${flightLater.name[0].toUpperCase()}${flightLater.name.slice(1)} at ${flightLater.time}`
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
      {deadline && (
        <p className={`next-up-due ${deadline.tone}`} role={deadline.tone === 'late' || deadline.tone === 'now' ? 'alert' : undefined}>
          <b>{deadline.kind === 'flight' ? 'Your flight' : deadline.name}</b> · {countdownText(deadline)}
        </p>
      )}
      <Expander open={asking} className="next-up-exp">
        {shownLate && onPushBack && (
          <div className="next-up-late" role="group" aria-label="Running late">
            <span>{shownLate.lateBy !== undefined
              ? <>Still at <b>{shownLate.name}</b>? You were due to leave at {toHM(shownLate.leaveAt!)}.</>
              : <>Running late at <b>{shownLate.name}</b>? Push the rest of today back:</>}</span>
            <span className="next-up-late-acts">
              {[15, 30, 60].map((m) => <button key={m} type="button" className="chip" onClick={() => { onPushBack(shownLate.id, m); setAskLate(false); }}>+{m} min</button>)}
              {shownLate.lateBy !== undefined
                ? <button type="button" className="chip next-up-left" onClick={() => onLeft?.(shownLate.id)}>I've left</button>
                : <button type="button" className="chip next-up-left" onClick={() => setAskLate(false)}>Not late</button>}
            </span>
          </div>
        )}
      </Expander>
      {/* the late question already says where you are and by how much */}
      {hereMsg && !showHereSpin && !(asking && late?.lateBy !== undefined) && <p className="next-up-here" role="status">{hereMsg}</p>}
      {up.kind !== 'done' && !asking && (onHere || (late && onPushBack)) && (
        <span className="next-up-tools">
          {onHere && (
            <button type="button" className="linkbtn" disabled={hereBusy} onClick={onHere} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {showHereSpin && <Spinner />}
              {showHereSpin ? 'Finding you…' : "I'm here"}
            </button>
          )}
          {late && onPushBack && <button type="button" className="linkbtn" onClick={() => setAskLate(true)}>Running late?</button>}
        </span>
      )}
    </section>
  );
}

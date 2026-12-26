// "What's next" during the trip: one row at the top of the plan, so on a phone in Japan the next stop and the way
// there are one glance and one tap away (ship test round 7: F4).
import { useEffect, useRef, useState } from 'react';
import { leaveTime, type DaySim, type Row } from '../plan/schedule';
import type { ISODate, LatLng } from '../types';
import { addDays, clockHM as toHM, dur } from '../dates';
import { INav, Spinner } from './icons';
import { Expander, useDelayedBusy } from './motion';
import { countdownRest, countdownText, shortName, type Deadline, type Tone } from '../plan/onTheDay';
import type { CardText } from './cardText';

export type Up =
  | { kind: 'now'; row: Row; dayIndex: number; date: ISODate; next?: Row }
  | { kind: 'next'; row: Row; dayIndex: number; date: ISODate }
  | { kind: 'done'; dayIndex: number; date: ISODate; tomorrow?: { row: Row; date: ISODate; /** when to set off that morning, when there is a way to go */ leave?: number } };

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
  return { kind: 'done', dayIndex: i, date: today, ...(after ? { tomorrow: { row: after.rows[0], date: after.date, ...(after.rows[0].leg.none ? {} : { leave: after.pre ? after.window.start : leaveTime(after.rows, 0, after.date, after.window.start) }) } } : {}) };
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
/** A push that would miss a set time today: asked before anything changes. */
export interface PushAsk { id: string; minutes: number; missed: string; /** stops that, left out, save it */ skip: { id: string; name: string }[] }

/** The card scrolls away with the list; this one line stays, so the next move is always in view. Tap it to come back. */
export function NextBar({ text, onShow, onDir }: { text: string; onShow: () => void; onDir?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const pane = ref.current?.closest<HTMLElement>('.pane'), card = pane?.querySelector('.next-up');
    if (!pane || !card || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setAway(!e.isIntersecting), { root: pane, rootMargin: '-44px 0px 0px 0px' });
    io.observe(card);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className="next-bar" data-on={away || undefined} inert={!away}>
      <button type="button" className="next-bar-main" onClick={onShow}>{text}</button>
      {onDir && <button type="button" className="dir" onClick={onDir} aria-label="Directions to the next stop"><INav /></button>}
    </div>
  );
}

export function NextUp({ up, text, onDir, to, onShowDay, deadline, counted, late, onPushBack, pushAsk, onPushAnyway, onPushSkip, onPushCancel, onLeft, onHere, hereBusy = false, hereMsg, onHome, onTaxi, onAdd, onTomorrow }: {
  up: Up;
  /** the card's words (cardText) */
  text: CardText;
  onDir: (to: LatLng & { name: string }) => void;
  /** where Directions goes: the next stop, or the airport */
  to?: (LatLng & { name: string }) | null;
  onShowDay: (d: ISODate) => void;
  /** the next thing today that will not wait, with its countdown */
  deadline?: (Deadline & { left: number; tone: Tone; now: number }) | null;
  /** the countdown is for the stop or flight the card names: do not name it twice */
  counted?: boolean;
  late?: LateCheck | null;
  onPushBack?: (placeId: string, minutes: number) => void;
  pushAsk?: PushAsk | null;
  onPushAnyway?: () => void;
  onPushSkip?: (placeId: string) => void;
  onPushCancel?: () => void;
  /** "I've left": stop asking about this stop */
  onLeft?: (placeId: string) => void;
  /** "I'm here": check the phone's location once against today's stops */
  onHere?: () => void;
  /** geolocation check in flight */
  hereBusy?: boolean;
  /** what the last "I'm here" found */
  hereMsg?: string;
  /** directions to tonight's hotel, offered once the day's last stop has started */
  onHome?: () => void;
  /** tonight's address to show a taxi driver */
  onTaxi?: () => void;
  /** add a stop to today */
  onAdd?: () => void;
  onTomorrow?: () => void;
}) {
  const [askLate, setAskLate] = useState(false);
  const asking = !!late && !!onPushBack && !pushAsk && (late.lateBy !== undefined || askLate);
  const [shownLate, setShownLate] = useState<LateCheck | null>(late ?? null);
  useEffect(() => {
    if (asking && late) { setShownLate(late); return; }
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const t = window.setTimeout(() => setShownLate(null), reduced ? 0 : 190);
    return () => window.clearTimeout(t);
  }, [asking, late]);
  const showHereSpin = useDelayedBusy(hereBusy);
  const canPush = !!late && !!onPushBack;
  return (
    <section className="next-up" aria-label="What's next">
      <button type="button" className="next-up-main" onClick={() => onShowDay(up.kind === 'done' && up.tomorrow ? up.tomorrow.date : up.date)}>
        <span className="next-up-label">{text.label}</span>
        <b>{text.title}</b>
        {text.when && <span className="next-up-when num">{text.when}</span>}
        {text.detail && <small className="num">{text.detail}</small>}
      </button>
      {to && (
        <button type="button" className="dir" onClick={() => onDir(to)} aria-label={`Directions to ${to.name}`}>
          <INav /><span>Directions</span>
        </button>
      )}
      {text.warn && <p className="next-up-due soon">{text.warn}</p>}
      {deadline && (
        <p className={`next-up-due ${deadline.tone}`} role={deadline.tone === 'late' || deadline.tone === 'now' ? 'alert' : undefined}>
          {counted ? countdownRest(deadline) : <><b>{deadline.kind === 'flight' ? 'Your flight' : shortName(deadline.name)}</b> · {countdownText(deadline)}</>}
        </p>
      )}
      <Expander open={asking} className="next-up-exp">
        {shownLate && onPushBack && (
          <div className="next-up-late" role="group" aria-label="Running late">
            <span>{shownLate.lateBy !== undefined
              ? <>Still at <b>{shortName(shownLate.name)}</b>? You were due to leave at {toHM(shownLate.leaveAt!)}.</>
              : <>Running late at <b>{shortName(shownLate.name)}</b>? Push the rest of today back:</>}</span>
            <span className="next-up-late-acts">
              {[15, 30, 60].map((m) => <button key={m} type="button" className="chip" onClick={() => { onPushBack(shownLate.id, m); setAskLate(false); }}>+{m} min</button>)}
              {shownLate.lateBy !== undefined
                ? <button type="button" className="chip next-up-left" onClick={() => onLeft?.(shownLate.id)}>I've left</button>
                : <button type="button" className="chip next-up-left" onClick={() => setAskLate(false)}>Not late</button>}
            </span>
          </div>
        )}
      </Expander>
      {pushAsk && (
        <div className="next-up-late" role="alertdialog" aria-label="This would miss a set time">
          <span><b>{dur(pushAsk.minutes)} later misses {pushAsk.missed}.</b> Nothing has changed yet.</span>
          <span className="next-up-ask">
            {pushAsk.skip.map((x) => <button key={x.id} type="button" className="chip next-up-left" onClick={() => onPushSkip?.(x.id)}>Skip {shortName(x.name)} to make it</button>)}
            <button type="button" className="chip" onClick={onPushAnyway}>Push back anyway</button>
            <button type="button" className="chip" onClick={onPushCancel}>Leave the plan as it is</button>
          </span>
        </div>
      )}
      {hereMsg && !showHereSpin && <p className="next-up-here" role="status">{hereMsg}</p>}
      <span className="next-up-tools">
        {onHome && <button type="button" className="chip" onClick={onHome}>Go to the hotel</button>}
        {canPush && !asking && !pushAsk && <button type="button" className="chip" onClick={() => setAskLate(true)}>Running late?</button>}
        {onTaxi && <button type="button" className="chip" onClick={onTaxi}>Taxi address</button>}
        {onHere && (
          <button type="button" className="chip" disabled={hereBusy} onClick={onHere}>
            {showHereSpin && <Spinner />}
            {showHereSpin ? 'Finding you…' : "I'm here"}
          </button>
        )}
        {onAdd && <button type="button" className="chip" onClick={onAdd}>Add a stop</button>}
        {onTomorrow && <button type="button" className="chip" onClick={onTomorrow}>Tomorrow</button>}
      </span>
    </section>
  );
}

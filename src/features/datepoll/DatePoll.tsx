import { useMemo, useState } from 'react';
import { addDays, fmtDay } from '../../dates';
import type { ISODate } from '../../types';
import { bestDateWindow, type Member } from '../../collab/changes';

interface Props {
  start: ISODate;
  end: ISODate;
  meId: string;
  members: Member[];
  poll: Record<string, ISODate[]>;
  onVote: (dates: ISODate[]) => void;
  onApplyDates: (start: ISODate, end: ISODate) => void;
}

export function DatePoll({ start, end, meId, members, poll, onVote, onApplyDates }: Props) {
  const [offsetDays, setOffsetDays] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const mine = useMemo(() => new Set(poll[meId] ?? []), [poll, meId]);
  const tripLen = useMemo(() => {
    const ms = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`);
    return Math.max(1, Math.min(30, Math.round(ms / 86400000) + 1));
  }, [start, end]);

  const windowSize = Math.max(14, tripLen + 6);
  const windowDates = useMemo(() => {
    const base = addDays(start, -3 + offsetDays);
    return Array.from({ length: windowSize }, (_, i) => addDays(base, i));
  }, [start, offsetDays, windowSize]);
  const visibleSet = useMemo(() => new Set(windowDates), [windowDates]);

  const counts = useMemo(() => {
    const map = new Map<ISODate, number>();
    for (const dates of Object.values(poll)) {
      for (const d of new Set(dates)) {
        if (visibleSet.has(d)) map.set(d, (map.get(d) ?? 0) + 1);
      }
    }
    return map;
  }, [poll, visibleSet]);

  const best = useMemo(() => bestDateWindow(poll, tripLen, visibleSet), [poll, tripLen, visibleSet]);
  const voters = Object.keys(poll).filter((id) => (poll[id] ?? []).some((d) => visibleSet.has(d))).length;
  const enoughVoters = members.length <= 1 ? voters >= 1 : voters >= 2;

  const toggle = (d: ISODate) => {
    const next = new Set(mine);
    if (next.has(d)) next.delete(d);
    else next.add(d);
    onVote([...next].filter((x) => x >= addDays(start, -30)).sort());
  };

  return (
    <section aria-label="Date availability poll">
      <div className="title-row">
        <h2>When can everyone go?</h2>
        <div className="acts">
          <button type="button" className="chip" onClick={() => setOffsetDays((n) => n - 14)} aria-label="Earlier dates">← 2 wk</button>
          <button type="button" className="chip" onClick={() => setOffsetDays((n) => n + 14)} aria-label="Later dates">2 wk →</button>
        </div>
      </div>
      <p className="note">Tap dates you are free ({voters}/{members.length} voted · needs {tripLen} day{tripLen === 1 ? '' : 's'}).</p>
      <div className="samples">
        {windowDates.map((d) => {
          const on = mine.has(d);
          const c = counts.get(d) ?? 0;
          return (
            <button
              key={d}
              type="button"
              className={`chip ${on ? 'on' : ''}`}
              aria-pressed={on}
              style={on ? { background: 'var(--accent)', color: 'var(--paper)', borderColor: 'var(--accent)' } : undefined}
              onClick={() => toggle(d)}
            >
              {fmtDay(d)}{c > 0 ? ` (${c})` : ''}
            </button>
          );
        })}
      </div>
      {best && enoughVoters && (
        <div className="banner">
          <span>
            Best {tripLen}-day overlap: <b>{fmtDay(best.start)} – {fmtDay(best.end)}</b> ({best.minCount}/{members.length} free every day)
          </span>
          {confirming ? (
            <>
              <button type="button" className="linkbtn" onClick={() => { onApplyDates(best.start, best.end); setConfirming(false); }}>Confirm</button>
              <button type="button" className="linkbtn" onClick={() => setConfirming(false)}>Cancel</button>
            </>
          ) : (
            <button type="button" className="linkbtn" onClick={() => setConfirming(true)}>Use these dates</button>
          )}
        </div>
      )}
    </section>
  );
}

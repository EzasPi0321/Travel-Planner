import { useMemo } from 'react';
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
  const mine = useMemo(() => new Set(poll[meId] ?? []), [poll, meId]);
  const tripLen = useMemo(() => {
    const ms = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`);
    return Math.max(2, Math.min(14, Math.round(ms / 86400000) + 1));
  }, [start, end]);

  // Offer a 14-day window starting 3 days before the current trip start so friends can shift dates easily.
  const windowDates = useMemo(() => {
    const base = addDays(start, -3);
    return Array.from({ length: 14 }, (_, i) => addDays(base, i));
  }, [start]);

  const counts = useMemo(() => {
    const map = new Map<ISODate, number>();
    for (const dates of Object.values(poll)) {
      for (const d of dates) map.set(d, (map.get(d) ?? 0) + 1);
    }
    return map;
  }, [poll]);

  const best = useMemo(() => bestDateWindow(poll, Math.min(tripLen, 3)), [poll, tripLen]);
  const voters = Object.keys(poll).filter((id) => (poll[id]?.length ?? 0) > 0).length;

  const toggle = (d: ISODate) => {
    const next = new Set(mine);
    if (next.has(d)) next.delete(d);
    else next.add(d);
    onVote([...next].sort());
  };

  return (
    <>
      <h2>When can everyone go?</h2>
      <p className="note" style={{ marginTop: 0 }}>Tap dates you are free ({voters}/{members.length} voted).</p>
      <div className="samples" style={{ marginBottom: 8 }}>
        {windowDates.map((d) => {
          const on = mine.has(d);
          const c = counts.get(d) ?? 0;
          return (
            <button
              key={d}
              type="button"
              className="chip"
              aria-pressed={on}
              style={on ? { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' } : undefined}
              onClick={() => toggle(d)}
            >
              {fmtDay(d)}{c > 0 ? ` (${c})` : ''}
            </button>
          );
        })}
      </div>
      {best && (
        <div className="banner" style={{ marginTop: 4 }}>
          <span>
            Best overlap: <b>{fmtDay(best.start)} – {fmtDay(best.end)}</b> ({best.minCount}/{members.length} free every day)
          </span>
          <button
            type="button"
            className="linkbtn"
            onClick={() => onApplyDates(best.start, best.end)}
          >
            Use these dates
          </button>
        </div>
      )}
    </>
  );
}

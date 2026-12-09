import { memo, useContext, useState } from 'react';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { dur } from '../dates';
import { downloadIcs, downloadItinerary, printItinerary } from '../features';
import { GroupContext } from '../features/talk/PlaceTalk';
import { summarize } from '../plan/trip';
import type { Trip } from '../types';
import { IPlus } from './icons';

interface PlanControlsProps {
  trip: Trip;
  summary: ReturnType<typeof summarize> | null;
  onPlan: () => void;
  onUndo: () => void;
  onWeight: (w: 0 | 1 | 2) => void;
  onAdd: () => void;
  onCopyItinerary?: () => void;
}

export const PlanControls = memo(function PlanControls({
  trip,
  summary,
  onPlan,
  onUndo,
  onWeight,
  onAdd,
  onCopyItinerary,
}: PlanControlsProps) {
  const count = trip.places.length;
  const members = useContext(GroupContext)?.group.state.members;
  const hasStops = Object.values(trip.days).some((d) => d.length > 0);
  // On a small or sideways phone the totals and export links would push every stop off the first screen: fold them
  // into one line there, open on bigger screens.
  const [roomy] = useState(() => typeof window === 'undefined' || (window.innerHeight >= 700 && window.innerWidth >= 700));
  const pace = (
        <SegmentedControl
        label="Fastest, balanced or cheapest"
        className="pace"
        layout="fill"
        value={String(trip.weight)}
        onChange={(v) => onWeight(Number(v) as Trip['weight'])}
      >
        <SegmentedControlItem value="0" label="Fastest" />
        <SegmentedControlItem value="1" label="Balanced" />
        <SegmentedControlItem value="2" label="Cheapest" />
      </SegmentedControl>
  );
  return (
    <div className={`controls ${trip.planned ? 'planned' : ''}`}>
      <div style={{ display: 'flex', gap: 8 }}>
        {/* a trip with stops already has a plan (by hand or not): re-planning is the rare move, so it stops shouting */}
        <button className={trip.planned || hasStops ? 'ghost' : 'btn'} data-wide="true" style={{ flex: 1 }} onClick={onPlan} disabled={!count}>
          {trip.planned ? 'Plan again' : hasStops ? 'Auto-plan' : 'Smart Auto-Plan'}
        </button>
        <button className="ghost" onClick={onAdd} style={{ whiteSpace: 'nowrap' }}>
          <IPlus />Add place
        </button>
      </div>
      {!hasStops && pace}
      {(summary || hasStops) && (
      <details className="totals" open={roomy}>
        <summary>{summary ? <>Travel <b>{dur(summary.moveMin)}</b> · pace, fares and export</> : 'Pace, calendar and itinerary'}</summary>
      {hasStops && <div className="ledger-line">{pace}</div>}
      {summary && (
        <div className="ledger-line">
          {/* no "time and yen saved": it compared against an order nobody would follow (round 9: F11) */}
          {summary.tokyoOnly
            ? (summary.pass.save > 0 ? `${summary.pass.best.label} saves ¥${summary.pass.save.toLocaleString()}` : `IC card ~¥${summary.pass.payg.toLocaleString()}`)
            : `IC card ~¥${summary.pass.payg.toLocaleString()}`}
          {' · '}
          <button className="linkbtn" onClick={onUndo}>Undo Auto-Plan</button>
          <div>Travel <b>{dur(summary.moveMin)}</b> in total{summary.walkMin && summary.transportMin ? `: ${dur(summary.transportMin)} on transport, ${dur(summary.walkMin)} walking` : summary.walkMin ? ', all walking' : ''}</div>
        </div>
      )}
      {hasStops && (downloadIcs || onCopyItinerary || downloadItinerary || printItinerary) && (
        <div className="ledger-line">
          {downloadIcs && <button className="linkbtn" onClick={() => downloadIcs?.(trip)} title="Downloads a calendar file (.ics) your calendar app can open">Add to calendar</button>}
          {onCopyItinerary && <>{downloadIcs ? ' · ' : ''}<button className="linkbtn" onClick={onCopyItinerary}>{canShare() ? 'Share itinerary' : 'Copy itinerary'}</button></>}
          {downloadItinerary && <>{(downloadIcs || onCopyItinerary) ? ' · ' : ''}<button className="linkbtn" onClick={() => downloadItinerary?.(trip)} title="Downloads the itinerary as a text file (.md)">Save as text</button></>}
          {printItinerary && <>{(downloadIcs || onCopyItinerary || downloadItinerary) ? ' · ' : ''}<button className="linkbtn" onClick={() => printItinerary?.(trip, Object.fromEntries((members ?? []).map((m) => [m.id, m.name])))} title="Opens the print dialog: choose Save as PDF">Save as PDF</button></>}
        </div>
      )}
      </details>
      )}
    </div>
  );
});

/** On a phone the itinerary goes to the share sheet (Messages, WhatsApp, Notes); elsewhere it is copied. */
export const canShare = () => typeof navigator !== 'undefined' && !!navigator.share && !!window.matchMedia?.('(pointer: coarse)').matches;

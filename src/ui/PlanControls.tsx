import { memo, useContext, useState } from 'react';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { DropdownMenu, type DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { dur } from '../dates';
import { downloadIcs, downloadItinerary, printItinerary } from '../features';
import { GroupContext } from '../features/talk/PlaceTalk';
import { summarize } from '../plan/trip';
import type { Trip } from '../types';
import { IDownload, IPlus } from './icons';

interface PlanControlsProps {
  trip: Trip;
  summary: ReturnType<typeof summarize> | null;
  onPlan: () => void;
  /** take the last Auto-Plan back; missing when there is none to take back */
  onUndo?: () => void;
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
  const exportItems = useExportItems(trip, onCopyItinerary);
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
      {/* outside the folded line below: on a phone an Undo in there is an Undo nobody finds */}
      {onUndo && <button type="button" className="linkbtn plan-undo" onClick={onUndo}>Undo Auto-plan</button>}
      {!hasStops && pace}
      {(summary || hasStops) && (
      <details className="totals" open={roomy}>
        <summary>{summary ? <>Travel <b className="num">{dur(summary.moveMin)}</b> · pace &amp; export</> : 'Pace & export'}</summary>
      {hasStops && <div className="ledger-line">{pace}</div>}
      {(summary || (hasStops && exportItems.length > 0)) && (
        <div className="ledger-row">
          {summary ? (
            <div className="ledger-stats">
              <span className="num">
                <b>{dur(summary.moveMin)}</b> travel
                {' · '}
                {summary.tokyoOnly && summary.pass.save > 0
                  ? `${summary.pass.best.label} (−¥${summary.pass.save.toLocaleString()})`
                  : `IC ~¥${summary.pass.payg.toLocaleString()}`}
              </span>
            </div>
          ) : <span />}
          {hasStops && exportItems.length > 0 && (
            <span className="export-menu">
              <MoreMenu
                label="Export itinerary"
                icon={<IDownload />}
                size="sm"
                items={exportItems}
                placement="below"
                alignment="end"
                presentation="adaptive"
              />
            </span>
          )}
        </div>
      )}
      </details>
      )}
    </div>
  );
});

/** On a phone the itinerary goes to the share sheet (Messages, WhatsApp, Notes); elsewhere it is copied. */
export const canShare = () => typeof navigator !== 'undefined' && !!navigator.share && !!window.matchMedia?.('(pointer: coarse)').matches;

/** The ways out of the app: PDF first, it is what friends get sent. */
function useExportItems(trip: Trip, onCopyItinerary?: () => void): DropdownMenuOption[] {
  const members = useContext(GroupContext)?.group.state.members;
  return [
    ...(printItinerary ? [{ id: 'pdf', label: 'Print / Save as PDF', onClick: () => printItinerary?.(trip, Object.fromEntries((members ?? []).map((m) => [m.id, m.name]))) }] : []),
    ...(onCopyItinerary ? [{ id: 'copy', label: canShare() ? 'Share itinerary' : 'Copy itinerary', onClick: () => { void onCopyItinerary(); } }] : []),
    ...(downloadIcs ? [{ id: 'ics', label: 'Add to calendar (.ics)', onClick: () => downloadIcs?.(trip) }] : []),
    ...(downloadItinerary ? [{ id: 'txt', label: 'Save as text (.md)', onClick: () => downloadItinerary?.(trip) }] : []),
  ];
}

/** During the trip the planning tools fold away, but sending friends the PDF must stay one tap: a labelled button
 *  next to them. */
export const ShareMenu = memo(function ShareMenu({ trip, onCopyItinerary }: { trip: Trip; onCopyItinerary?: () => void }) {
  const items = useExportItems(trip, onCopyItinerary);
  if (!items.length || !Object.values(trip.days).some((d) => d.length > 0)) return null;
  return <DropdownMenu items={items} button={{ label: 'PDF & share', variant: 'ghost', size: 'sm', icon: <IDownload /> }} placement="below" alignment="end" presentation="adaptive" />;
});

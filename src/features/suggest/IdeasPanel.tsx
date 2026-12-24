import { useContext, useState } from 'react';
import type { Place, Trip } from '../../types';
import { cityName, hoursText } from '../../dates';
import { Spinner } from '../../ui/icons';
import { UndoLine, type Removed } from '../../ui/UndoLine';
import { useDelayedBusy } from '../../ui/motion';
import { aiCityIdeas, avoidedKinds, PASS_REASONS, type Idea } from './cityIdeas';
import { GroupContext } from '../talk/PlaceTalk';
import { adminsOf, type SharedState } from '../../collab/changes';

/** What to do with no Claude key. A friend in a group uses the host's key through the trip server, so they are told
 *  to ask the host, not to buy a key of their own. */
export function noKeyText(group: { state: SharedState; me: { id: string } } | null | undefined): string {
  if (!group) return 'Add a Claude key in Settings → API keys to get ideas for these cities.';
  const host = group.state.members.find((m) => adminsOf(group.state).includes(m.id));
  if (host && host.id === group.me.id) return 'Ideas need a Claude key. Add one in Settings → API keys, or put it on the trip server so everyone in the group gets ideas.';
  return `${host ? `Ask ${host.name}` : 'Ask whoever runs this trip'} to add a Claude key to the trip server, and everyone in the group gets ideas.`;
}

interface Props {
  trip: Trip;
  apiKey?: string;
  /** add one place to the wishlist and keep this panel open */
  onAdd: (p: Place) => void;
  /** change the trip's cities or passed-on ideas (shared with the group in a group trip) */
  onTrip: (f: (t: Trip) => Trip) => void;
}

/** The cities a trip is about before any are listed: those of its places, or Tokyo. */
export function impliedCities(t: Pick<Trip, 'places'>): string[] {
  const fromPlaces = [...new Set(t.places.map((p) => p.city ?? 'Tokyo'))];
  return fromPlaces.length ? fromPlaces : ['Tokyo'];
}

/** Cities the trip has stops in that are not listed yet, the ones with the most stops first. */
export function cityOffers(places: { city?: string }[], listed: string[]): string[] {
  const n = new Map<string, number>();
  for (const p of places) if (p.city && !listed.some((x) => x.toLowerCase() === p.city!.toLowerCase())) n.set(p.city, (n.get(p.city) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

/** "Ideas for your cities": list the cities, ask Claude, add or pass on each idea. */
export function CityIdeas({ trip, apiKey, onAdd, onTrip }: Props) {
  const group = useContext(GroupContext)?.group;
  // with no cities listed yet, the trip is about its places' cities (Tokyo when it has none): show those, so adding
  // Kyoto adds to Tokyo instead of replacing it
  const listed = trip.cities ?? [];
  const implied = listed.length ? [] : impliedCities(trip);
  const cities = listed.length ? listed : implied;
  const passed = trip.notInterested ?? [];
  const [text, setText] = useState('');
  const [addingCity, setAddingCity] = useState(false);
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [passing, setPassing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const showSpin = useDelayedBusy(busy);
  // cities the trip has stops in but not listed yet, the ones with the most stops first (Osaka before a one-stop town)
  const fromPlaces = cityOffers(trip.places, cities);

  const addCity = (raw: string) => {
    const c = cityName(raw.trim().replace(/\s+/g, ' ').slice(0, 60));
    if (!c || cities.some((x) => x.toLowerCase() === c.toLowerCase()) || cities.length >= 20) { setText(''); setAddingCity(false); return; }
    onTrip((t) => ({ ...t, cities: [...(t.cities?.length ? t.cities : impliedCities(t)).filter((x) => x.toLowerCase() !== c.toLowerCase()), c] }));
    setText('');
    setAddingCity(false);
  };
  const [removed, setRemoved] = useState<Removed | null>(null);
  const removeCity = (c: string) => {
    const index = cities.indexOf(c);
    onTrip((t) => {
      const rest = (t.cities?.length ? t.cities : impliedCities(t)).filter((x) => x !== c);
      return { ...t, cities: rest.length ? rest : undefined };
    });
    setRemoved({ id: c, index, text: cityName(c), undo: () => onTrip((t) => {
      const now = t.cities ?? [];
      return now.includes(c) ? t : { ...t, cities: [...now.slice(0, index), c, ...now.slice(index)] };
    }) });
  };
  const ask = async () => {
    if (!apiKey || !cities.length) return;
    setBusy(true); setErr('');
    try {
      const got = await aiCityIdeas(apiKey, { ...trip, cities });
      setIdeas(got); setAdded(new Set());
      if (!got.length) setErr('No new ideas this time. Add another city, or clear what you passed on.');
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const pass = (idea: Idea, reason: string) => {
    onTrip((t) => ({ ...t, notInterested: [...(t.notInterested ?? []), { name: idea.place.name, city: idea.place.city, kind: idea.kind, reason }].slice(-300) }));
    // the app learns at once: drop this idea, and every idea of that kind when it is not their thing
    setIdeas((xs) => (xs ?? []).filter((x) => x.place.id !== idea.place.id && !(reason === PASS_REASONS[0] && x.kind === idea.kind)));
    setPassing(null);
  };
  const avoid = avoidedKinds(passed);

  return (
    <div className="ideas">
      <div className="sh-sub">Ideas for your cities</div>
      <div className="samples" style={{ marginTop: 6 }}>
        {cities.map((c) => (
          <button key={c} type="button" className="chip active-chip" aria-label={`Remove ${c}`} data-removes={c} onClick={() => removeCity(c)}>{cityName(c)} ×</button>
        ))}
        {fromPlaces.slice(0, 4).map((c) => (
          <button key={c} type="button" className="chip" onClick={() => addCity(c)}>+ {c}</button>
        ))}
        {!addingCity && (
          <button type="button" className="chip" onClick={() => setAddingCity(true)}>+ City</button>
        )}
      </div>
      {removed && !cities.includes(removed.id) && <UndoLine removed={removed} onClose={() => setRemoved(null)} />}
      {addingCity && (
        <div className="input-box" style={{ marginTop: 8 }}>
          <input autoFocus
            placeholder="City name, e.g. Kyoto" value={text} maxLength={60}
            aria-label="City to visit" onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') addCity(text); if (e.key === 'Escape') { setText(''); setAddingCity(false); } }} />
          <button type="button" className="in-btn" disabled={!text.trim()} onClick={() => addCity(text)}>Add</button>
        </div>
      )}
      {apiKey ? (
        <button type="button" className="btn" style={{ marginTop: 8, width: '100%' }} disabled={!cities.length || busy} onClick={ask}>
          {showSpin && <Spinner />}
          {busy ? 'Asking Claude…' : ideas ? 'More ideas' : `Ideas for ${trip.start.slice(5) === trip.end.slice(5) ? 'your dates' : 'these dates'}`}
        </button>
      ) : (
        <p className="note">{noKeyText(group)}</p>
      )}
      {err && <p className="note" role="status" style={{ color: 'var(--err)' }}>{err}</p>}

      {ideas?.map((idea) => (
        <div key={idea.place.id} className="stop idea" style={{ gridTemplateColumns: '1fr auto' }}>
          <div className="n">
            {idea.place.name}
            <small>{[idea.place.city, idea.place.area].filter(Boolean).join(', ')} · {idea.kind}{idea.place.open ? ` · ${hoursText(idea.place.open, idea.place.close)}` : ''}</small>
            {idea.why && <small className="idea-why">{idea.why}</small>}
            {idea.dateNote && <small className="idea-date">{idea.dateNote}</small>}
            {passing === idea.place.id && (
              <span className="samples" style={{ marginTop: 6 }} role="group" aria-label={`Why pass on ${idea.place.name}`}>
                {PASS_REASONS.map((r) => <button key={r} type="button" className="chip" onClick={() => pass(idea, r)}>{r === PASS_REASONS[0] ? `No ${idea.kind}` : r}</button>)}
              </span>
            )}
          </div>
          <div className="acts">
            {added.has(idea.place.id) ? <span className="note" style={{ paddingTop: 6 }}>Added</span> : <>
              <button type="button" className="chip" aria-label={`Not interested in ${idea.place.name}`} aria-expanded={passing === idea.place.id} onClick={() => setPassing(passing === idea.place.id ? null : idea.place.id)}>Not interested</button>
              <button type="button" className="chip" style={{ background: 'var(--ink)', color: '#fff', borderColor: 'var(--ink)' }}
                aria-label={`Add ${idea.place.name}`} onClick={() => { onAdd({ ...idea.place }); setAdded((s) => new Set(s).add(idea.place.id)); }}>Add</button>
            </>}
          </div>
        </div>
      ))}

      {passed.length > 0 && (
        <p className="note">
          Passed on {passed.length} idea{passed.length === 1 ? '' : 's'}{avoid.length ? `; no more ${avoid.join(', ')}` : ''}.{' '}
          <button type="button" className="linkbtn" onClick={() => onTrip((t) => ({ ...t, notInterested: undefined }))}>Forget these</button>
        </p>
      )}
    </div>
  );
}

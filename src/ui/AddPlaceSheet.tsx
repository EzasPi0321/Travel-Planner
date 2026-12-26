import { useEffect, useMemo, useRef, useState } from 'react';
import { TimeBox, TimePick } from './TimeField';
import type { ISODate, LatLng, Place, Trip } from '../types';
import { CATALOGUE } from '../data/places';
import { Sheet } from './Sheet';
import { changedFields, keepDraft, KeptNote, readDraft } from './drafts';
import { IPicture, ISearch, Spinner } from './icons';
import { postInHand, usePost } from './usePost';
import { useDelayedBusy } from './motion';
import { DOW, fmtDay, hoursText, isISO, tripDays } from '../dates';
import { newId } from '../import/toBookings';
import { NAME_MAX } from '../collab/schema';
import { netText } from '../netError';
import { searchJapan, type PlaceHit } from '../search/placesSearch';
import { aiPlaceSuggestions, CityIdeas, suggestFromCatalogue } from '../features';

interface Props {
  open?: boolean;
  have: Set<string>;
  editing?: Place;
  draft?: Partial<Place>;
  onAdd: (p: Place, to: ISODate | 'wish') => void;
  /** where new places go: a day or the wishlist */
  to?: ISODate | 'wish';
  onTo?: (to: ISODate | 'wish') => void;
  /** close the sheet and go to where they went */
  onSee?: (to: ISODate | 'wish') => void;
  /** unsaved: a half-filled form was closed; what was typed is kept for next time */
  onClose: (unsaved?: boolean) => void;
  picked: LatLng | null;
  onPickMode: (draft: Partial<Place>) => void;
  googleKey?: string;
  trip?: Trip;
  apiKey?: string;
  /** add a suggested idea and keep the sheet open (adding several ideas in a row) */
  onAddIdea?: (p: Place, to: ISODate | 'wish') => /** false: the day does not work with it as planned */ boolean | void;
  /** add several places at once, from a post, and close the sheet */
  onAddMany?: (places: Place[], to: ISODate | 'wish') => void;
  /** change the trip itself: its cities and the ideas passed on */
  onTrip?: (f: (t: Trip) => Trip) => void;
}

const fieldsOf = (p: Partial<Place> | undefined, saved: boolean) => ({
  name: p?.name ?? '',
  city: p?.city ?? '',
  area: p?.area ?? '',
  dur: String(p?.dur ?? 60),
  open: p?.open ?? (saved ? '' : '09:00'),
  close: p?.close ?? (saved ? '' : '18:00'),
  lat: p?.lat !== undefined ? String(p.lat) : '',
  lng: p?.lng !== undefined ? String(p.lng) : '',
  closed: p?.closedDays ?? ([] as number[]),
  fixedDate: p?.fixed?.date ?? '',
  fixedTime: p?.fixed?.time ?? '',
  booked: p?.booked ?? false,
  carries: p?.carries ?? false,
});
type Fields = ReturnType<typeof fieldsOf>;

export function AddPlaceSheet({ open = true, have, editing, draft, to = 'wish', onTo, onSee, onAdd, onClose, picked, onPickMode, googleKey, trip, apiKey, onAddIdea, onAddMany, onTrip }: Props) {
  const init = editing ?? draft;
  const draftKey = editing ? `edit:${editing.id}` : 'add';
  const [kept] = useState(() => readDraft<{ fields: Partial<Fields>; mode: 'search' | 'own' }>(draftKey));
  const [q, setQ] = useState('');
  const [mode, setMode] = useState<'search' | 'own' | 'post'>(init || picked ? 'own' : kept?.mode ?? (onAddMany && postInHand() ? 'post' : 'search'));
  const [liveHits, setLiveHits] = useState<PlaceHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState('');
  // the last search that found nothing: one message and a way forward, not two messages
  const [noneFor, setNoneFor] = useState('');
  /** why Google was not used for the last search (the key's problem, in words), when it was not */
  const [searchNote, setSearchNote] = useState('');
  const showSearchSpin = useDelayedBusy(searching);
  const [aiSugs, setAiSugs] = useState<Place[] | null>(null);
  const [aiSugBusy, setAiSugBusy] = useState(false);
  const [aiSugErr, setAiSugErr] = useState('');
  const showAiSpin = useDelayedBusy(aiSugBusy);
  const curatedSugs = useMemo(
    () => (trip && suggestFromCatalogue ? suggestFromCatalogue(trip, have, 4) : []),
    [trip, have],
  );
  // adding from a list keeps the sheet open, so a wishlist can be built in one go; Done closes it
  const [added, setAdded] = useState<{ name: string; to: ISODate | 'wish'; tight: boolean }[]>([]);
  const [addedHits, setAddedHits] = useState<Set<string>>(() => new Set());
  const quickAdd = (p: Place, hitId?: string) => {
    const fits = onAddIdea ? onAddIdea(p, to) : onAdd(p, to);
    setAdded((a) => [...a, { name: p.name, to, tight: fits === false }]);
    if (hitId) setAddedHits((x) => new Set(x).add(hitId));
  };
  // the form as it is with nothing typed: the saved place (back from the map, `editing` already holds the changes), or a blank one
  const [saved] = useState(() => fieldsOf(editing && (trip?.places.find((p) => p.id === editing.id) ?? editing), !!editing));
  const [own, setOwn] = useState<Fields>(() => ({
    ...fieldsOf(init, !!editing), ...kept?.fields, ...(picked ? { lat: String(picked.lat), lng: String(picked.lng) } : {}),
  }));
  // a search match alone is not worth keeping; anything typed, ticked or picked on the map is
  const touched = useRef(!!kept || !!picked);
  const typed = (next: Fields) => { touched.current = true; setOwn(next); };
  const changes = touched.current ? changedFields(saved, own) : undefined;
  useEffect(() => {
    if (touched.current) { const fields = changedFields(saved, own); keepDraft(draftKey, fields && { fields, mode: mode === 'own' ? mode : 'search' }); }
  }, [own, mode, saved, draftKey]);
  const forget = () => { touched.current = false; keepDraft(draftKey, undefined); };
  const [showKept, setShowKept] = useState(!!kept && !picked && !draft);
  const nameRef = useRef<HTMLInputElement>(null);
  const startAgain = () => { forget(); setOwn(saved); setShowKept(false); nameRef.current?.focus(); };
  const close = () => onClose((mode === 'own' && !!changes) || (mode === 'post' && !!post?.inHand));

  // With nothing typed, the built-in list shows only the trip's own cities, and never a place already suggested
  // above it; typing searches every city.
  const tripCities = useMemo(() => tripCitiesOf(trip), [trip]);
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    const shown = new Set(curatedSugs.map((p) => p.id));
    return CATALOGUE.filter((p) => {
      const c = p.city ?? 'Tokyo';
      if (!s) return tripCities.has(c) && !shown.has(p.id);
      return p.name.toLowerCase().includes(s) || (p.area ?? '').toLowerCase().includes(s) || c.toLowerCase().includes(s);
    });
  }, [q, tripCities, curatedSugs]);
  const otherCities = useMemo(() => [...new Set(CATALOGUE.map((p) => p.city ?? 'Tokyo'))].filter((c) => !tripCities.has(c)), [tripCities]);

  const lat = parseFloat(own.lat), lng = parseFloat(own.lng);
  const hoursOk = (!own.open && !own.close) || (!!own.open && !!own.close && own.open !== own.close);
  const fixedOk = (!own.fixedDate && !own.fixedTime) || (isISO(own.fixedDate) && /^([01]\d|2[0-3]):[0-5]\d$/.test(own.fixedTime));
  const durOk = +own.dur >= 10 && +own.dur <= 600;
  const posOk = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  // the trip keeps names up to NAME_MAX characters: a longer one (an old or imported name) would not save, so it is refused here
  const nameLen = own.name.trim().length;
  const nameOk = nameLen > 0 && nameLen <= NAME_MAX;
  const ownOk = nameOk && posOk && durOk && hoursOk && fixedOk;
  // only what is wrong, in the order the fields appear
  const ownProblems = [
    !nameLen && 'a name',
    nameLen > NAME_MAX && `a shorter name (${nameLen} characters, the most is ${NAME_MAX})`,
    !posOk && 'a position (choose it on the map)',
    !hoursOk && 'an opening time before the closing time, or both blank for open all day',
    !durOk && 'a time there between 10 minutes and 10 hours',
    !fixedOk && 'both a date and a time, or neither',
  ].filter(Boolean) as string[];

  const runLiveSearch = async (query: string) => {
    if (!query.trim()) return;
    setSearching(true); setSearchErr(''); setNoneFor('');
    try {
      const { hits: res, note } = await searchJapan(query, googleKey);
      setLiveHits(res);
      setSearchNote(note ?? '');
      if (!res.length) setNoneFor(query.trim());
    } catch (e) {
      setSearchErr(netText(e, "the search can't run"));
    } finally {
      setSearching(false);
    }
  };

  const applyHit = (h: PlaceHit) => {
    setOwn({
      ...own,
      name: h.name,
      city: h.city ?? own.city,
      area: h.area ?? (h.subtitle.split(',')[0]?.trim() || own.area),
      lat: String(h.lat),
      lng: String(h.lng),
      open: h.open ?? own.open,
      close: h.close ?? own.close,
    });
    setMode('own');
  };

  // Postel's law: allow pasting "35.6812, 139.7671" into Latitude and normalize both fields cleanly
  const onLatInput = (raw: string) => {
    const pair = raw.trim().match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
    if (pair) typed({ ...own, lat: pair[1], lng: pair[2] });
    else typed({ ...own, lat: raw.trim() });
  };

  const buildDraft = (): Partial<Place> => ({
    ...(editing ?? {}),
    // the same limits as a group trip (collab/schema.ts), so a place never saves alone and fails in a group
    name: own.name.trim().slice(0, NAME_MAX),
    city: own.city.trim().slice(0, 80) || undefined,
    area: own.area.trim().slice(0, 80) || undefined,
    lat: Number.isFinite(lat) ? lat : init?.lat,
    lng: Number.isFinite(lng) ? lng : init?.lng,
    dur: Math.min(600, Math.max(10, Math.round(+own.dur) || 60)),
    open: own.open || undefined,
    close: own.close || undefined,
    closedDays: own.closed.length ? [...own.closed].sort((a, b) => a - b) : undefined,
    closedNote: own.closed.length ? 'Closed ' + [...own.closed].sort((a, b) => a - b).map((d) => DOW[d]).join(', ') : undefined,
    fixed: own.fixedDate && own.fixedTime ? { date: own.fixedDate, time: own.fixedTime } : undefined,
    booked: own.fixedDate && own.fixedTime && own.booked ? true : undefined,
    carries: own.carries ? true : undefined,
  });

  const buildPlace = (): Place => ({
    ...(editing ?? { id: newId('p'), custom: true }),
    ...buildDraft(),
    name: own.name.trim(),
    lat: Number.isFinite(lat) ? lat : init?.lat ?? 35.68,
    lng: Number.isFinite(lng) ? lng : init?.lng ?? 139.76,
    dur: Math.min(600, Math.max(10, Math.round(+own.dur) || 60)),
  });

  const allDays = useMemo(() => (trip ? tripDays(trip.start, trip.end) : []), [trip]);
  const toName = (d: ISODate | 'wish') => (d === 'wish' ? 'the wishlist' : `Day ${allDays.indexOf(d) + 1}`);
  // a place with a set date and time belongs on that day, whatever the list says
  const setDay = mode === 'own' && fixedOk && allDays.includes(own.fixedDate) ? own.fixedDate : null;
  const goesTo = setDay ?? to;
  const lastTo = added.at(-1)?.to;
  const addedText = lastTo && (added.every((a) => a.to === lastTo)
    ? `${added.length} added to ${toName(lastTo)}${added.length <= 2 ? `: ${added.map((a) => a.name).join(', ')}` : ''}`
    : `${added.length} added. Last: ${added.at(-1)!.name}, to ${toName(lastTo)}`);
  const addToRow = !editing && onTo && allDays.length > 0 && (
    <label className="fr add-to"><span>Add to</span>
      <select value={goesTo} disabled={!!setDay} onChange={(e) => onTo(e.target.value)}>
        <option value="wish">Wishlist (no day yet)</option>
        {allDays.map((d, i) => <option key={d} value={d}>Day {i + 1} · {fmtDay(d)}{trip?.dayLabels?.[d] ? ` · ${trip.dayLabels[d]}` : ''}</option>)}
      </select>
    </label>
  );

  const post = usePost({
    trip, apiKey, googleKey, addTo: addToRow,
    onBack: () => setMode('search'),
    onLookUp: (name) => { setQ(name); setMode('search'); void runLiveSearch(name); },
    onAdd: (places) => onAddMany?.(places, to),
  });
  const postOn = !!post && !!onAddMany && !editing;

  return (
    <Sheet open={open} title={editing ? `Edit ${editing.name}` : mode === 'post' && postOn ? post.title : mode === 'search' ? 'Add a place' : 'Custom place'} onClose={close}
      foot={mode === 'post' && postOn ? post.foot : mode === 'own' ? <>
        <button className="btn" disabled={!ownOk} onClick={() => { forget(); onAdd(buildPlace(), goesTo); }}>{editing ? 'Save changes' : `Add to ${goesTo === 'wish' ? 'wishlist' : toName(goesTo)}`}</button>
        {!editing && <button className="ghost" onClick={() => setMode('search')}>Back to search</button>}
      </> : added.length ? <>
        <button className="btn" onClick={close}>Done</button>
        <span className="note" style={{ margin: 0 }}><span role="status">{addedText}{added.at(-1)?.tight ? `. ${added.length === 1 ? 'It' : added.at(-1)!.name} does not fit that day as planned` : ''}</span>{onSee && lastTo && <> · <button type="button" className="linkbtn" onClick={() => onSee(lastTo)}>See {added.length === 1 ? 'it' : `${toName(lastTo)}`}</button></>}</span>
      </> : undefined}>
      {mode === 'post' && postOn ? post.body : mode !== 'own' ? (
        <div className="pad">
          <div className="input-box">
            <ISearch />
            <input autoFocus
              placeholder="Kyoto, ramen, Nara, Shibuya…" value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && runLiveSearch(q)} aria-label="Search places" />
            <button type="button" className="in-btn" disabled={!q.trim() || searching} onClick={() => runLiveSearch(q)}>
              {showSearchSpin && <Spinner />}
              {showSearchSpin ? 'Searching' : 'Search'}
            </button>
          </div>

          {addToRow}

          {postOn && (!q.trim() || post.inHand) && (
            <button type="button" className="post-in" onClick={() => setMode('post')}>
              <IPicture />
              <span><b>{post.inHand ? 'Back to your post' : 'From a post or screenshot'}</b><small>{post.inHand ? 'What you added is still there' : 'Finds the places in it for you'}</small></span>
            </button>
          )}

          {liveHits.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <div className="sh-sub">{googleKey && !searchNote ? 'Google Places' : 'OpenStreetMap Japan'}</div>
              {liveHits.map((h) => (
                <div key={h.id} className="stop" style={{ gridTemplateColumns: '1fr auto' }}>
                  <div className="n">{h.name}<small>{h.subtitle}{h.open ? ` · ${hoursText(h.open, h.close)}` : ''}</small></div>
                  {addedHits.has(h.id) ? <span className="note" style={{ paddingTop: 6 }}>Added</span> : (
                  <div className="acts">
                    <button className="chip" aria-label={`Edit ${h.name} before adding`} onClick={() => applyHit(h)}>Edit</button>
                    <button className="chip" style={{ background: 'var(--ink)', color: '#fff', borderColor: 'var(--ink)' }}
                      aria-label={`Add ${h.name}`} onClick={() => quickAdd({ id: newId('p'), name: h.name, city: h.city, area: h.area ?? h.subtitle.split(',')[0]?.trim(), lat: h.lat, lng: h.lng, dur: 60, open: h.open, close: h.close, custom: true }, h.id)}>Add</button>
                  </div>)}
                </div>
              ))}
            </div>
          )}
          {searchNote && <p className="note" role="status">{searchNote}</p>}
          {searchErr && <p className="note" style={{ color: 'var(--err)' }}>{searchErr}</p>}
          {noneFor && noneFor === q.trim() && !hits.length && (
            <div className="empty" role="status">
              <p style={{ margin: '0 0 8px' }}>No place called “{noneFor}” in Japan. Check the spelling, or add it yourself.</p>
              <button type="button" className="btn" onClick={() => { setOwn({ ...own, name: noneFor }); setMode('own'); }}>Add “{noneFor}” as a custom place</button>
            </div>
          )}

          {!q.trim() && CityIdeas && trip && onTrip && onAddIdea && (
            <div style={{ marginTop: 12 }}><CityIdeas trip={trip} apiKey={apiKey} onAdd={quickAdd} onTrip={onTrip} /></div>
          )}

          {!q.trim() && (curatedSugs.length > 0 || (apiKey && aiPlaceSuggestions && trip)) && (
            <div style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div className="sh-sub">Suggested for this trip</div>
                {apiKey && aiPlaceSuggestions && trip && (
                  <button type="button" className="linkbtn" style={{ fontSize: 'var(--text-2)' }} disabled={aiSugBusy} onClick={async () => {
                    if (!aiPlaceSuggestions) return;
                    setAiSugBusy(true); setAiSugErr('');
                    try {
                      const res = await aiPlaceSuggestions(apiKey, trip);
                      if (!res.length) setAiSugErr('Claude had no new ideas beyond these.');
                      else setAiSugs(res);
                    }
                    catch (e) {
                      const msg = (e as Error).message ?? '';
                      if (msg.includes('401') || msg.includes('authentication_error')) setAiSugErr('Your Claude key was refused. Check it in Settings.');
                      else if (msg === 'BAD_JSON' || e instanceof SyntaxError) setAiSugErr("Claude's answer could not be read — try again.");
                      else setAiSugErr('Could not reach Claude right now — try again.');
                    }
                    finally { setAiSugBusy(false); }
                  }}>
                    {showAiSpin ? 'Asking Claude…' : aiSugs ? 'Refresh AI picks' : 'Ask Claude for ideas'}
                  </button>
                )}
              </div>
              {aiSugErr && <p className="note" style={{ color: 'var(--err)', margin: '4px 0' }}>{aiSugErr}</p>}
              {(aiSugs ?? curatedSugs).map((p) => (
                <div key={p.id} className="stop" style={{ gridTemplateColumns: '1fr auto' }}>
                  <div className="n">{p.name}<small>{aiSugs ? 'Claude pick · check hours · ' : ''}{placeLine(p)}</small></div>
                  {have.has(p.id) ? <span className="note" style={{ paddingTop: 6 }}>In trip</span> : <button className="chip" aria-label={`Add ${p.name}`} onClick={() => quickAdd({ ...p })}>Add</button>}
                </div>
              ))}
            </div>
          )}

          <div style={{ marginTop: 12 }}>
            {hits.map((p) => (
              <div key={p.id} className="stop" style={{ gridTemplateColumns: '1fr auto' }}>
                <div className="n">{p.name}<small>{placeLine(p)}</small></div>
                {have.has(p.id) ? <span className="note" style={{ paddingTop: 6 }}>In trip</span> : <button className="chip" aria-label={`Add ${p.name}`} onClick={() => quickAdd({ ...p })}>Add</button>}
              </div>
            ))}
            {!q.trim() && otherCities.length > 0 && <p className="note">Type a city to see places in {otherCities.slice(0, 2).join(', ')}{otherCities.length > 2 ? ` and ${otherCities.length - 2} more cities` : ''}.</p>}
            {q.trim() && !hits.length && !liveHits.length && noneFor !== q.trim() && !searching && !searchErr && <div className="empty">“{q}” isn't in the built-in list. Press Search to look across Japan.</div>}
          </div>
          <button className="ghost" data-wide="true" style={{ marginTop: 12, width: '100%' }} onClick={() => setMode('own')}>Custom place or map pin</button>
        </div>
      ) : (
        <div className="pad">
          {showKept && <KeptNote text={editing ? 'Your unsaved changes are still here.' : 'What you typed last time is still here.'} clear={editing ? 'Discard them' : 'Start again'} onClear={startAgain} />}
          {!editing && (
            <div className="input-box" style={{ marginBottom: 12 }}>
              <ISearch />
              <input
                placeholder={googleKey ? 'Search Google Places…' : 'Search places in Japan…'}
                value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && runLiveSearch(q)} />
              <button type="button" className="in-btn" disabled={!q.trim() || searching} onClick={() => runLiveSearch(q)}>
                {showSearchSpin && <Spinner />}
                {showSearchSpin ? 'Searching' : 'Search'}
              </button>
            </div>
          )}
          {liveHits.length > 0 && !editing && (
            <div className="card-b" style={{ marginBottom: 10 }}>
              <div className="sh-sub">Pick a match</div>
              {liveHits.slice(0, 5).map((h) => (
                <div key={h.id} className="stop" style={{ gridTemplateColumns: '1fr auto' }}>
                  <div className="n">{h.name}<small>{h.subtitle}</small></div>
                  <button type="button" className="chip" onClick={() => { applyHit(h); setLiveHits([]); }}>Use</button>
                </div>
              ))}
            </div>
          )}
          {searchNote && <p className="note" role="status">{searchNote}</p>}
          {searchErr && <p className="note" style={{ color: 'var(--err)' }}>{searchErr}</p>}
          {noneFor && <p className="note" role="status">No place called “{noneFor}” found in Japan. Choose its position on the map instead.</p>}
          <label className="fr"><span>Name</span><input ref={nameRef} value={own.name} maxLength={NAME_MAX} aria-invalid={nameLen > NAME_MAX || undefined} onChange={(e) => typed({ ...own, name: e.target.value })} placeholder="Ramen shop from a friend" autoFocus /></label>
          {nameLen > NAME_MAX - 20 && <p className="note" role="status" style={{ margin: '-4px 0 4px', textAlign: 'right', color: nameLen > NAME_MAX ? 'var(--err)' : undefined }}>{nameLen} / {NAME_MAX}</p>}
          {addToRow}
          <div className="fr"><span>Position</span>
            <div className="pos-pick">
              <button type="button" className="ghost" onClick={() => onPickMode(buildDraft())}>{posOk ? 'Change on the map' : 'Choose on the map'}</button>
              <span className="note">{posOk ? 'On the map' : 'Not set yet'}</span>
            </div>
          </div>
          <details className="coords">
            <summary>Enter coordinates</summary>
            <div className="two">
              <input aria-label="Latitude" inputMode="decimal" value={own.lat} onChange={(e) => onLatInput(e.target.value)} placeholder="35.68 or 35.68, 139.76" />
              <input aria-label="Longitude" inputMode="decimal" value={own.lng} onChange={(e) => typed({ ...own, lng: e.target.value.trim() })} placeholder="139.76" />
            </div>
          </details>
          <div className="fr"><span>Open</span><div className="two when"><TimePick label="Opens" none="Opens" value={own.open} onChange={(v) => typed({ ...own, open: v })} /><TimePick label="Closes" none="Closes" value={own.close} onChange={(v) => typed({ ...own, close: v })} /></div></div>
          <label className="fr"><span>Minutes there</span><input type="number" min={10} max={600} step={5} value={own.dur} onChange={(e) => typed({ ...own, dur: e.target.value })} /></label>
          <div className="fr"><span>Closed on</span>
            <div className="samples" style={{ margin: 0 }}>{DOW.map((d, i) => (
              <button key={d} type="button" className="chip" aria-pressed={own.closed.includes(i)} style={own.closed.includes(i) ? { background: 'var(--ink)', color: '#fff', borderColor: 'var(--ink)' } : undefined}
                onClick={() => typed({ ...own, closed: own.closed.includes(i) ? own.closed.filter((x) => x !== i) : [...own.closed, i] })}>{d}</button>
            ))}</div>
          </div>
          <div className="fr"><span>Set time</span>
            <div className="two when">
              <input type="date" aria-label="Set date" value={own.fixedDate} onChange={(e) => typed({ ...own, fixedDate: e.target.value })} />
              <TimeBox aria-label="Set time" value={own.fixedTime} onChange={(v) => typed({ ...own, fixedTime: v })} />
            </div>
          </div>
          {(own.fixedDate || own.fixedTime) && <button type="button" className="linkbtn" style={{ margin: '0 0 6px 104px', fontSize: 'var(--text-2)' }} onClick={() => typed({ ...own, fixedDate: '', fixedTime: '', booked: false })}>Clear set time</button>}
          {/* a stop on the Bookings list is booked or not there; asking again here let the two disagree */}
          {own.fixedDate && own.fixedTime && !editing?.reservation && <label className="fr"><span>Booked ahead</span><input type="checkbox" aria-label="Booked ahead (shows as a ticket)" checked={own.booked} onChange={(e) => typed({ ...own, booked: e.target.checked })} /></label>}
          <label className="fr"><span>Lets you off at the next stop</span><input type="checkbox" aria-label="This ride or boat lets you off at the next stop, so no journey is added after it" checked={own.carries} onChange={(e) => typed({ ...own, carries: e.target.checked })} /></label>
          {!ownOk && own.name && <p className="note" role="status" style={{ color: 'var(--warn-ink)' }}>Still needs {ownProblems.join('; ')}.</p>}
        </div>
      )}
    </Sheet>
  );
}


/** One line under a place's name, the same wherever the place is listed: city and area, hours, closed days, price. */
export function placeLine(p: Place): string {
  return `${p.city ? `${p.city}, ` : ''}${p.area ?? ''}${p.open ? ` · ${hoursText(p.open, p.close)}` : ''}${p.closedNote ? ` · ${p.closedNote}` : ''}${p.fee ? ` · ¥${p.fee.toLocaleString()}` : ''}`;
}

/** The cities this trip is about: the ones the user listed, and those of the places already in it. Tokyo when there are none. */
export function tripCitiesOf(trip: Trip | undefined): Set<string> {
  const out = new Set<string>([...(trip?.cities ?? []), ...(trip?.places ?? []).map((p) => p.city ?? 'Tokyo')]);
  return out.size ? out : new Set(['Tokyo']);
}

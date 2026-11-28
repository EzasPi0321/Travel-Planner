import { useState } from 'react';
import type { ISODate, Trip } from '../types';
import { Sheet } from './Sheet';
import { BASES } from '../data/places';
import { AI_MODEL } from '../import/model';
import { fmtDay, tripDays } from '../dates';
import { searchJapanPlaces, type PlaceHit } from '../search/placesSearch';
import { createSyncedTrip, joinSyncedTrip, pullSyncedTrip, saveSync, type SyncConfig } from '../sync';

const KEY = 'travel-planner.anthropic-key';
const GKEY = 'travel-planner.google-key';

export function loadKey(): string { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } }
function saveKey(k: string) { try { if (k) localStorage.setItem(KEY, k); else localStorage.removeItem(KEY); } catch { /* storage blocked */ } }

export function loadGoogleKey(): string { try { return localStorage.getItem(GKEY) ?? ''; } catch { return ''; } }
function saveGoogleKey(k: string) { try { if (k) localStorage.setItem(GKEY, k); else localStorage.removeItem(GKEY); } catch { /* storage blocked */ } }

interface Props {
  trip: Trip;
  onTrip: (f: (t: Trip) => Trip) => void;
  onKey: (k: string) => void;
  onGoogleKey: (k: string) => void;
  sync: SyncConfig | null;
  onSync: (c: SyncConfig | null) => void;
  onReset: () => void;
  onClose: () => void;
}

export function SettingsSheet({ trip, onTrip, onKey, onGoogleKey, sync, onSync, onReset, onClose }: Props) {
  const [key, setKey] = useState(loadKey());
  const [gKey, setGKey] = useState(loadGoogleKey());
  const [confirm, setConfirm] = useState(false);
  const [baseQ, setBaseQ] = useState('');
  const [baseHits, setBaseHits] = useState<PlaceHit[]>([]);
  const [baseBusy, setBaseBusy] = useState(false);
  const [serverUrl, setServerUrl] = useState(sync?.serverUrl ?? 'http://localhost:8787');
  const [joinCode, setJoinCode] = useState('');
  const [syncMsg, setSyncMsg] = useState('');
  const [daySelect, setDaySelect] = useState(false);

  const row = { opacity: 1, animation: 'none' } as const;
  const days = tripDays(trip.start, trip.end);

  const searchBase = async () => {
    if (!baseQ.trim()) return;
    setBaseBusy(true);
    try { setBaseHits(await searchJapanPlaces(baseQ, gKey || undefined)); }
    catch { setBaseHits([]); }
    finally { setBaseBusy(false); }
  };

  const applyBase = (b: { name: string; lat: number; lng: number }) => {
    onTrip((t) => ({ ...t, base: b, planned: false }));
    setBaseHits([]);
    setBaseQ('');
  };

  const setDayBase = (d: ISODate, baseName: string) => {
    if (!baseName) {
      onTrip((t) => {
        const next = { ...(t.dayBases ?? {}) };
        delete next[d];
        return { ...t, dayBases: Object.keys(next).length ? next : undefined, planned: false };
      });
      return;
    }
    const found = BASES.find((x) => x.name === baseName);
    if (found) onTrip((t) => ({ ...t, dayBases: { ...(t.dayBases ?? {}), [d]: { name: found.name, lat: found.lat, lng: found.lng } }, planned: false }));
  };

  const startSync = async () => {
    setSyncMsg('');
    try {
      const r = await createSyncedTrip(serverUrl, trip);
      onSync({ serverUrl: serverUrl.trim().replace(/\/+$/, ''), tripId: r.id, inboundEmail: r.inboundEmail });
      setSyncMsg(`Connected. Share code: ${r.id} · Email: ${r.inboundEmail}`);
    } catch (e) { setSyncMsg((e as Error).message); }
  };

  const joinSync = async () => {
    setSyncMsg('');
    try {
      const r = await joinSyncedTrip(serverUrl, joinCode);
      onSync({ serverUrl: serverUrl.trim().replace(/\/+$/, ''), tripId: r.id, inboundEmail: r.inboundEmail });
      onTrip(() => r.trip);
      setSyncMsg(`Joined trip ${r.id}.`);
    } catch (e) { setSyncMsg((e as Error).message); }
  };

  const pullNow = async () => {
    if (!sync) return;
    setSyncMsg('');
    try {
      const r = await pullSyncedTrip(sync);
      onTrip(() => r.trip);
      setSyncMsg(`Synced (${r.trip.bookings.length} booking${r.trip.bookings.length === 1 ? '' : 's'}).`);
    } catch (e) { setSyncMsg((e as Error).message); }
  };

  return (
    <Sheet eyebrow="Settings" title="Trip, maps and sync" onClose={onClose}>
      <div className="pad">
        <h2>Trip</h2>
        <label className="fr" style={row}><span>Name</span><input value={trip.name} maxLength={40} onChange={(e) => onTrip((t) => ({ ...t, name: e.target.value || 'Trip' }))} /></label>
        <label className="fr" style={row}><span>Travellers</span><input type="number" min={1} max={12} value={trip.travellers} onChange={(e) => onTrip((t) => ({ ...t, travellers: Math.min(12, Math.max(1, Math.round(+e.target.value) || 1)) }))} /></label>
        <label className="fr" style={row}><span>Staying near</span>
          <select value={BASES.some((b) => b.name === trip.base.name) ? trip.base.name : '_custom'}
            onChange={(e) => { const b = BASES.find((x) => x.name === e.target.value); if (b) applyBase({ name: b.name, lat: b.lat, lng: b.lng }); }}>
            {!BASES.some((b) => b.name === trip.base.name) && <option value="_custom">{trip.base.name} (custom)</option>}
            {BASES.map((b) => <option key={b.name} value={b.name}>{b.city} — {b.name}</option>)}
          </select>
        </label>
        <div className="fr" style={row}><span>Find hotel</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <input value={baseQ} placeholder="Search any city or hotel in Japan…" onChange={(e) => setBaseQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && searchBase()} />
            <button type="button" className="ghost" style={{ whiteSpace: 'nowrap' }} disabled={!baseQ.trim() || baseBusy} onClick={searchBase}>{baseBusy ? '…' : 'Set'}</button>
          </div>
        </div>
        {baseHits.length > 0 && (
          <div className="card-b" style={{ marginBottom: 8 }}>
            {baseHits.slice(0, 4).map((h) => (
              <div key={h.id} className="stop" style={{ gridTemplateColumns: '1fr auto' }}>
                <div className="n">{h.name}<small>{h.subtitle}</small></div>
                <button type="button" className="chip" onClick={() => applyBase({ name: h.name, lat: h.lat, lng: h.lng })}>Use</button>
              </div>
            ))}
          </div>
        )}
        <p className="note">Each day's route starts and ends at your staying area. <button type="button" className="linkbtn" onClick={() => setDaySelect(!daySelect)}>{daySelect ? 'Hide per-day bases' : 'Staying in different cities on different days?'}</button></p>

        {daySelect && (
          <div className="card-b" style={{ marginTop: 8 }}>
            <div className="eyebrow">Per-day staying base</div>
            {days.map((d, i) => (
              <label key={d} className="fr" style={row}>
                <span>Day {i + 1} · {fmtDay(d).split(',')[0]}</span>
                <select value={trip.dayBases?.[d]?.name ?? ''} onChange={(e) => setDayBase(d, e.target.value)}>
                  <option value="">Default ({trip.base.name})</option>
                  {BASES.map((b) => <option key={b.name} value={b.name}>{b.city} — {b.name}</option>)}
                </select>
              </label>
            ))}
          </div>
        )}

        <h2>Google Maps & Places</h2>
        <label className="fr" style={row}><span>Google key</span><input type="password" autoComplete="off" spellCheck={false} placeholder="AIza…" value={gKey} onChange={(e) => setGKey(e.target.value.trim())} /></label>
        <div className="samples">
          <button className="btn" style={{ fontSize: 14, padding: '8px 14px' }} disabled={gKey === loadGoogleKey()} onClick={() => { saveGoogleKey(gKey); onGoogleKey(gKey); }}>Save Google key</button>
          {loadGoogleKey() && <button className="ghost" onClick={() => { saveGoogleKey(''); setGKey(''); onGoogleKey(''); }}>Use Leaflet / OSM</button>}
        </div>
        <p className="note">Optional. Enables Google Maps and Google Places search across Japan. Kept only in this browser. Without a key, OpenStreetMap + Leaflet is used free.</p>

        <h2>Sync & email forwarding</h2>
        <label className="fr" style={row}><span>Server URL</span><input value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} placeholder="http://localhost:8787" /></label>
        {sync ? (
          <div className="card-b">
            <div className="note">Trip code: <b>{sync.tripId}</b></div>
            <div className="note">Forward bookings to: <b>{sync.inboundEmail}</b></div>
            <div className="samples">
              <button type="button" className="ghost" onClick={pullNow}>Sync now</button>
              <button type="button" className="ghost" onClick={() => { saveSync(null); onSync(null); setSyncMsg('Disconnected.'); }}>Disconnect</button>
            </div>
          </div>
        ) : (
          <>
            <div className="samples">
              <button type="button" className="btn" style={{ fontSize: 14, padding: '8px 14px' }} onClick={startSync}>Create sync & forwarding address</button>
            </div>
            <div className="fr" style={{ ...row, marginTop: 8 }}><span>Join code</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <input value={joinCode} placeholder="ab12cd34" onChange={(e) => setJoinCode(e.target.value)} />
                <button type="button" className="ghost" disabled={!joinCode.trim()} onClick={joinSync}>Join</button>
              </div>
            </div>
          </>
        )}
        {syncMsg && <p className="note">{syncMsg}</p>}
        <p className="note">Run <code>npm run server</code> locally (or deploy <code>server/</code>) to sync between desktop, iOS and Android and ingest forwarded emails.</p>

        <h2>Read emails with AI</h2>
        <label className="fr" style={row}><span>Claude API key</span><input type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value.trim())} /></label>
        <div className="samples">
          <button className="btn" style={{ fontSize: 14, padding: '8px 14px' }} disabled={key === loadKey()} onClick={() => { saveKey(key); onKey(key); }}>Save key</button>
          {loadKey() && <button className="ghost" onClick={() => { saveKey(''); setKey(''); onKey(''); }}>Remove key</button>}
        </div>
        <p className="note">Optional. With a key, imports are read by {AI_MODEL} and billed to your Anthropic account. The key is kept only in this browser and sent only to Anthropic. Without a key, the built-in reader works on this device and sends nothing.</p>

        <h2>Start over</h2>
        {confirm ? (
          <div className="samples"><span className="note">Delete this trip, its places and bookings from this browser?</span>
            <button className="btn" style={{ fontSize: 14, padding: '8px 14px' }} onClick={() => { onReset(); onClose(); }}>Delete and start over</button>
            <button className="ghost" onClick={() => setConfirm(false)}>Keep it</button></div>
        ) : <button className="ghost" onClick={() => setConfirm(true)}>Start a fresh trip</button>}
        <p className="note">Everything saves in this browser by default, or syncs when connected to a server.</p>
      </div>
    </Sheet>
  );
}

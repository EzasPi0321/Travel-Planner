import { useEffect, useState } from 'react';
import type { Trip } from '../types';
import { Sheet } from './Sheet';
import { onHostedSite } from '../hosted';
import { Spinner } from './icons';
import { useDelayedBusy } from './motion';
import { netText } from '../netError';
import { backupName, backupOf, readBackup } from '../collab/hostTrips';
import { createSyncedTrip, joinSyncedTrip, saveBase, saveSync, type SyncConfig } from '../sync';

const KEY = 'travel-planner.anthropic-key';
const GKEY = 'travel-planner.google-key';

export function loadKey(): string { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } }
function saveKey(k: string) { try { if (k) localStorage.setItem(KEY, k); else localStorage.removeItem(KEY); } catch { /* storage blocked */ } }

export function loadGoogleKey(): string { try { return localStorage.getItem(GKEY) ?? ''; } catch { return ''; } }
function saveGoogleKey(k: string) { try { if (k) localStorage.setItem(GKEY, k); else localStorage.removeItem(GKEY); } catch { /* storage blocked */ } }

interface Props {
  open?: boolean;
  trip: Trip;
  onTrip: (f: (t: Trip) => Trip) => void;
  onKey: (k: string) => void;
  onGoogleKey: (k: string) => void;
  sync: SyncConfig | null;
  onSync: (c: SyncConfig | null) => void;
  /** one round of sync now: sends what changed here and brings in what changed elsewhere */
  onSyncNow: () => Promise<void>;
  /** 'empty' starts a blank trip; 'sample' loads the Tokyo sample */
  onReset: (kind: 'empty' | 'sample') => void;
  onClose: () => void;
  /** in a group trip: the trip server it syncs through. The older single-trip sync is then hidden, so there is one way to share */
  groupServer?: string;
  /** in a group trip: how many people are in it. The trip can have more travellers than that, never fewer */
  people?: number;
}

export function SettingsSheet({ open = true, trip, onTrip, onKey, onGoogleKey, sync, onSync, onSyncNow, onReset, onClose, groupServer, people = 0 }: Props) {
  /** the number as typed, applied when you leave the box: "12" is "1" on the way there */
  const [count, setCount] = useState<string | null>(null);
  const least = Math.max(1, people), travellers = Math.max(least, trip.travellers);
  const saveCount = () => {
    const n = Math.round(Number(count));
    if (count !== null && count.trim() && Number.isFinite(n)) { const v = Math.min(30, Math.max(least, n)); if (v !== trip.travellers) onTrip((t) => ({ ...t, travellers: v })); }
    setCount(null);
  };
  const [key, setKey] = useState(loadKey());
  const [gKey, setGKey] = useState(loadGoogleKey());
  const [gSaved, setGSaved] = useState(false);
  const [kSaved, setKSaved] = useState(false);
  const [confirm, setConfirm] = useState(false);
  /** the name as typed: it may be empty while editing; the trip keeps a name, saved when you leave the field */
  const [name, setName] = useState(trip.name);
  useEffect(() => { setName(trip.name); }, [trip.name]);
  const saveName = () => { const n = name.trim() || 'Trip'; setName(n); if (n !== trip.name) onTrip((t) => ({ ...t, name: n })); };
  const [serverUrl, setServerUrl] = useState(sync?.serverUrl ?? 'http://localhost:8787');
  const [joinCode, setJoinCode] = useState('');
  const [syncMsg, setSyncMsg] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);
  const showSyncSpin = useDelayedBusy(syncBusy);
  const [backupMsg, setBackupMsg] = useState('');
  const saveBackup = () => {
    const blob = new Blob([JSON.stringify(backupOf(trip), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = backupName(trip);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setBackupMsg(`Saved ${a.download}.`);
  };
  const loadBackup = async (f: File) => {
    const r = readBackup(await f.text());
    if ('error' in r) { setBackupMsg(r.error); return; }
    const when = r.savedAt ? ` (saved ${new Date(r.savedAt).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })})` : '';
    if (!window.confirm(`Replace "${trip.name}" with the backup "${r.trip.name}"${when}? ${r.trip.places.length} places, ${r.trip.bookings.length} bookings.${groupServer ? ' This changes the trip for everyone in the group.' : ''}`)) return;
    onTrip(() => r.trip);
    setBackupMsg(`Loaded "${r.trip.name}".`);
  };

  useEffect(() => {
    if (!gSaved) return;
    const t = window.setTimeout(() => setGSaved(false), 2000);
    return () => window.clearTimeout(t);
  }, [gSaved]);

  useEffect(() => {
    if (!kSaved) return;
    const t = window.setTimeout(() => setKSaved(false), 2000);
    return () => window.clearTimeout(t);
  }, [kSaved]);

  const hosted = onHostedSite();
  const startSync = async () => {
    setSyncMsg(''); setSyncBusy(true);
    try {
      const r = await createSyncedTrip(serverUrl, trip);
      onSync({ serverUrl: serverUrl.trim().replace(/\/+$/, ''), tripId: r.id, inboundEmail: r.inboundEmail });
      setSyncMsg(`Saved online. Trip code: ${r.id}${r.inboundEmail ? ` · Email: ${r.inboundEmail}` : ''}`);
    } catch (e) { setSyncMsg(netText(e)); }
    finally { setSyncBusy(false); }
  };

  const joinSync = async () => {
    setSyncMsg(''); setSyncBusy(true);
    try {
      const r = await joinSyncedTrip(serverUrl, joinCode);
      onSync({ serverUrl: serverUrl.trim().replace(/\/+$/, ''), tripId: r.id, inboundEmail: r.inboundEmail });
      onTrip(() => r.trip);
      setSyncMsg(`Joined trip ${r.id}.`);
    } catch (e) { setSyncMsg(netText(e)); }
    finally { setSyncBusy(false); }
  };

  const pullNow = async () => {
    if (!sync) return;
    setSyncMsg(''); setSyncBusy(true);
    try {
      await onSyncNow();
      setSyncMsg('Up to date: this device has the latest trip.');
    } catch (e) { setSyncMsg(netText(e)); }
    finally { setSyncBusy(false); }
  };

  return (
    <Sheet open={open} title="Settings" onClose={onClose}>
      <div className="pad">
        <h2>Trip</h2>
        <label className="fr"><span>Name</span><input value={name} maxLength={40} placeholder="Name your trip" onChange={(e) => setName(e.target.value)} onBlur={saveName} onKeyDown={(e) => { if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur(); }} /></label>
        <label className="fr"><span>Travellers</span><input type="number" inputMode="numeric" min={least} max={30} value={count ?? travellers} aria-describedby={people > 1 ? 'travellers-note' : undefined}
          onChange={(e) => setCount(e.target.value)} onBlur={saveCount} onKeyDown={(e) => { if (e.key === 'Enter') saveCount(); }} /></label>
        {people > 1 && <p className="note" id="travellers-note">{people} people are in this trip, so it can't be fewer. If someone is in it twice or isn't coming, remove them in Plan with friends.</p>}

        {groupServer ? (<>
        <h2>Sync</h2>
        <p className="note">This trip is shared with your group. Every change saves for everyone. Plan with friends has the link and the people.</p>
        </>) : (<>
        <h2>Your other devices</h2>
        <p className="note">{sync ? 'This trip is saved online. To open it on another device, open the app there and enter this trip’s code under Advanced.' : 'This trip is on this device only.'}</p>
        <details className="advanced">
          <summary>Advanced</summary>
        {!hosted && <label className="fr"><span>Server URL</span><input value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} placeholder="http://localhost:8787" /></label>}
        {sync ? (
          <div className="card-b">
            <div className="note">Trip code: <b>{sync.tripId}</b>{sync.inboundEmail && <> · Forwarding: <b>{sync.inboundEmail}</b></>}</div>
            <div className="samples">
              <button type="button" className="ghost" disabled={syncBusy} onClick={pullNow}>{showSyncSpin && <Spinner />}{showSyncSpin ? 'Syncing…' : 'Sync now'}</button>
              <button type="button" className="ghost" disabled={syncBusy} onClick={() => { saveSync(null); saveBase(null); onSync(null); setSyncMsg('Disconnected'); }}>Disconnect</button>
            </div>
          </div>
        ) : (
          <>
            <div className="samples">
              <button type="button" className="ghost" disabled={syncBusy} onClick={startSync}>{showSyncSpin && <Spinner />}{showSyncSpin ? 'Creating…' : 'Get a trip code'}</button>
            </div>
            <div className="fr" style={{ marginTop: 8 }}><span>Trip code</span>
              <div className="input-box">
                <input value={joinCode} placeholder="ab12cd34" onChange={(e) => setJoinCode(e.target.value.trim())} onKeyDown={(e) => { if (e.key === 'Enter' && joinCode.trim() && !syncBusy) void joinSync(); }} />
                <button type="button" className="in-btn" disabled={!joinCode.trim() || syncBusy} onClick={joinSync}>{showSyncSpin ? 'Opening' : 'Open'}</button>
              </div>
            </div>
          </>
        )}
        {syncMsg && <p className="note">{syncMsg}</p>}
        </details>
        </>)}

        {/* keys are setup, not trip planning: folded away so a friend who joined is not asked for one */}
        <details className="settings-keys" open={!!(loadGoogleKey() || loadKey())}>
          <summary><h2 style={{ display: 'inline' }}>API keys</h2> <span className="note">optional</span></summary>
        <h3>Google Maps</h3>
        <label className="fr"><span>Google key</span><input type="password" autoComplete="off" spellCheck={false} placeholder="AIza…" value={gKey} onChange={(e) => setGKey(e.target.value.trim())} /></label>
        {(gKey !== loadGoogleKey() || loadGoogleKey() || gSaved) && (
          <div className="samples">
            {gKey !== loadGoogleKey() && <button className="btn" onClick={() => { saveGoogleKey(gKey); onGoogleKey(gKey); setGSaved(true); }}>Save Google key</button>}
            {loadGoogleKey() && <button className="ghost" onClick={() => { saveGoogleKey(''); setGKey(''); onGoogleKey(''); setGSaved(false); }}>Use OpenStreetMap</button>}
            {gSaved && <span className="note ok-note" role="status">Saved</span>}
          </div>
        )}

        <h3>Claude AI</h3>
        <label className="fr"><span>API key</span><input type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value.trim())} /></label>
        {(key !== loadKey() || loadKey() || kSaved) && (
          <div className="samples">
            {key !== loadKey() && <button className="btn" onClick={() => { saveKey(key); onKey(key); setKSaved(true); }}>Save key</button>}
            {loadKey() && <button className="ghost" onClick={() => { saveKey(''); setKey(''); onKey(''); setKSaved(false); }}>Remove key</button>}
            {kSaved && <span className="note ok-note" role="status">Saved</span>}
          </div>
        )}
        <p className="note">Your key is saved only in this browser. What you ask Claude to do, such as reading an email you import, is sent to Anthropic.</p>

        </details>

        <h2>Backup</h2>
        <div className="samples">
          <button type="button" className="ghost" onClick={saveBackup}>Save a backup</button>
          <label className="ghost file-btn">Load backup<input type="file" accept=".json,application/json" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void loadBackup(f); }} /></label>
        </div>
        {backupMsg && <p className="note" role="status">{backupMsg}</p>}

        <h2>Reset</h2>
        {confirm ? (
          <div className="samples"><span className="note">This deletes the current trip, its places and bookings from this browser.</span>
            <button className="ghost" autoFocus onClick={() => setConfirm(false)}>Cancel</button>
            <button className="btn" style={{ background: 'var(--err)' }} onClick={() => { onReset('empty'); onClose(); }}>Start an empty trip</button>
            <button className="ghost" onClick={() => { onReset('sample'); onClose(); }}>Load the Tokyo sample</button></div>
        ) : <button className="ghost" onClick={() => setConfirm(true)}>Start a fresh trip</button>}
      </div>
    </Sheet>
  );
}

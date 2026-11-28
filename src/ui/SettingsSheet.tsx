import { useState } from 'react';
import type { Trip } from '../types';
import { Sheet } from './Sheet';
import { BASES } from '../data/places';
import { AI_MODEL } from '../import/model';

const KEY = 'travel-planner.anthropic-key';
export function loadKey(): string { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } }
function saveKey(k: string) { try { if (k) localStorage.setItem(KEY, k); else localStorage.removeItem(KEY); } catch { /* storage blocked */ } }

interface Props { trip: Trip; onTrip: (f: (t: Trip) => Trip) => void; onKey: (k: string) => void; onReset: () => void; onClose: () => void }

export function SettingsSheet({ trip, onTrip, onKey, onReset, onClose }: Props) {
  const [key, setKey] = useState(loadKey());
  const [confirm, setConfirm] = useState(false);
  const row = { opacity: 1, animation: 'none' } as const;
  return (
    <Sheet eyebrow="Settings" title="Trip and reading" onClose={onClose}>
      <div className="pad">
        <h2>Trip</h2>
        <label className="fr" style={row}><span>Name</span><input value={trip.name} maxLength={40} onChange={(e) => onTrip((t) => ({ ...t, name: e.target.value || 'Trip' }))} /></label>
        <label className="fr" style={row}><span>Travellers</span><input type="number" min={1} max={12} value={trip.travellers} onChange={(e) => onTrip((t) => ({ ...t, travellers: Math.min(12, Math.max(1, Math.round(+e.target.value) || 1)) }))} /></label>
        <label className="fr" style={row}><span>Staying near</span>
          <select value={trip.base.name} onChange={(e) => { const b = BASES.find((x) => x.name === e.target.value); if (b) onTrip((t) => ({ ...t, base: { ...b }, planned: false })); }}>
            {BASES.map((b) => <option key={b.name}>{b.name}</option>)}
          </select>
        </label>
        <p className="note">Each day's route starts and ends here.</p>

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
        ) : <button className="ghost" onClick={() => setConfirm(true)}>Start a fresh Tokyo trip</button>}
        <p className="note">Everything saves in this browser only. Phase 2 adds accounts and sharing.</p>
      </div>
    </Sheet>
  );
}

// Times are 24-hour everywhere in the app. A phone set to a 12-hour clock turns the browser's own time box into
// "04:30 PM", so forms use these instead.
import type { InputHTMLAttributes } from 'react';

const pad = (n: number) => String(n).padStart(2, '0');
const QUARTERS = Array.from({ length: 96 }, (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`);

/** What someone typed as a time, as "HH:MM", or null: 7:35, 735, 0735, 7.35, 7pm and 7:35 pm all read. */
export function readTime(raw: string): string | null {
  const m = raw.trim().toLowerCase().match(/^(\d{1,2})(?:[:.h ]?(\d{2}))?\s*([ap])?\.?m?\.?$/);
  if (!m || (!m[2] && !m[3])) return null;
  let h = +m[1];
  const min = m[2] ? +m[2] : 0;
  if (m[3]) { if (h < 1 || h > 12) return null; h = (h % 12) + (m[3] === 'p' ? 12 : 0); }
  return h <= 23 && min <= 59 ? `${pad(h)}:${pad(min)}` : null;
}

/** Hours that run on the quarter: a hotel's check-in, a place's opening time. A list, like the day's start time. */
export function TimePick({ value, onChange, label, none }: { value: string; onChange: (v: string) => void; label: string; /** the words for "no time", when it may be empty */ none?: string }) {
  const times = !value || QUARTERS.includes(value) ? QUARTERS : [...QUARTERS, value].sort();
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {(none !== undefined || !value) && <option value="">{none ?? 'Pick a time'}</option>}
      {times.map((t) => <option key={t} value={t}>{t}</option>)}
    </select>
  );
}

/** Times to the minute: flights and tickets. Four digits are enough; it is tidied to "07:35" as you type or leave. */
export function TimeBox({ value, onChange, onBlur, ...rest }: { value: string; onChange: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  return (
    <input {...rest} type="text" inputMode="numeric" autoComplete="off" maxLength={8} placeholder="14:30" value={value}
      onChange={(e) => { const v = e.target.value; onChange(/^\d{4}$/.test(v) ? readTime(v) ?? v : v); }}
      onBlur={(e) => { const t = readTime(value); if (t && t !== value) onChange(t); onBlur?.(e); }} />
  );
}

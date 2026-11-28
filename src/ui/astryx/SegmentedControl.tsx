import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
  disabled?: boolean;
}

interface SegmentedControlProps<T extends string | number> {
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<SegmentedOption<T>>;
  label: string;
  layout?: 'hug' | 'fill';
  className?: string;
  style?: CSSProperties;
}

/**
 * MIT-adapted from @astryxdesign/core SegmentedControl for React 18:
 * role="radiogroup", roving tabindex with Arrow/Home/End keys, and a sliding lens indicator.
 */
export function SegmentedControl<T extends string | number>({
  value,
  onChange,
  options,
  label,
  layout = 'fill',
  className = '',
  style,
}: SegmentedControlProps<T>) {
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [lens, setLens] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const measureLens = useCallback(() => {
    const idx = options.findIndex((o) => o.value === value);
    const btn = idx >= 0 ? btnRefs.current[idx] : null;
    if (!btn) return;
    setLens({ left: btn.offsetLeft, width: btn.offsetWidth, ready: true });
  }, [options, value]);

  useLayoutEffect(() => {
    measureLens();
  }, [measureLens]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measureLens());
    ro.observe(root);
    return () => ro.disconnect();
  }, [measureLens]);

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const enabled = options.map((o, i) => ({ o, i })).filter((x) => !x.o.disabled);
    if (!enabled.length) return;
    const curPos = enabled.findIndex((x) => x.i === idx);
    let nextPos = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextPos = (curPos + 1) % enabled.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextPos = (curPos - 1 + enabled.length) % enabled.length;
    } else if (e.key === 'Home') {
      nextPos = 0;
    } else if (e.key === 'End') {
      nextPos = enabled.length - 1;
    }
    if (nextPos === -1) return;
    e.preventDefault();
    const target = enabled[nextPos];
    btnRefs.current[target.i]?.focus();
    onChange(target.o.value);
  };

  return (
    <div
      ref={rootRef}
      className={`seg ${layout === 'hug' ? 'seg-hug' : ''} ${className}`.trim()}
      style={style}
      role="radiogroup"
      aria-label={label}
    >
      {lens.ready && lens.width > 0 && (
        <span
          className="seg-lens"
          aria-hidden="true"
          style={{ transform: `translateX(${lens.left}px)`, width: `${lens.width}px` }}
        />
      )}
      {options.map((opt, idx) => {
        const selected = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            disabled={opt.disabled}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

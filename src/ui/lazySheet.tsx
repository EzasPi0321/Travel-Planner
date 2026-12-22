import { Component, createElement, lazy, useEffect, useState, type ComponentType, type ReactNode } from 'react';

/** A part of the app loaded only when it is first opened, that can try again after a failed load. React keeps a
 *  failed lazy() load for good, so without this a sheet that failed once (no signal, or a deploy that replaced its
 *  file) could never open again until the app was closed. */
export type Retryable<P> = ComponentType<P> & { retry: () => void };

export function retryableLazy<M, P extends object>(load: () => Promise<M>, pick: (m: M) => (props: P) => ReactNode): Retryable<P> {
  let failed = false;
  const make = () => lazy(() => load().then((m) => ({ default: pick(m) as ComponentType<P> }), (e: unknown) => { failed = true; throw e; }));
  let Inner = make();
  const Loaded = (props: P) => createElement(Inner, props);
  // only a load that failed starts again: one that worked keeps its component, so nothing on screen is redrawn from scratch
  return Object.assign(Loaded, { retry: () => { if (failed) { failed = false; Inner = make(); } } });
}

/** Catches a sheet that failed to load or draw, so the trip stays on screen instead of the whole app going blank. */
export class SheetBoundary extends Component<{ children: ReactNode; onFail: (e: Error) => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: Error) { this.props.onFail(e); }
  /** Called by the owner once it has closed the sheet, so the next one can open. */
  reset() { if (this.state.failed) this.setState({ failed: false }); }
  render() { return this.state.failed ? null : this.props.children; }
}

/** A part of the app that did not download, in each browser's own words (a failed style sheet is Vite's). */
export const isLoadFail = (e: Error) => /dynamically imported module|Importing a module script failed|error loading dynamically|Failed to fetch|Load failed|Unable to preload CSS/i.test(e.message ?? '');

/** What to say when a part of the app failed to load. */
export function loadFailText(e: Error, offline: boolean): string {
  const load = isLoadFail(e);
  if (load && offline) return "No signal, and this screen hasn't been saved for offline use yet. Try again when you're back online.";
  if (load) return "Couldn't open that just now. Check your connection and try again.";
  return 'Something went wrong opening that. Your trip is safe. Try again.';
}

/** Shown only when a sheet takes a moment to load (a slow connection), so a tap is never met with nothing. */
export function SheetLoading() {
  const [show, setShow] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setShow(true), 250); return () => window.clearTimeout(t); }, []);
  return show ? <p className="sheet-loading" role="status">Opening…</p> : null;
}

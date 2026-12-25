import { Component, type ReactNode } from 'react';
import { openFreshPage } from './freshPage';
import { isLoadFail } from './lazySheet';
import { onBack, retrier } from './mapRecovery';

/** Error boundary around the map so a rendering failure never blanks the trip UI. A map whose code did not download
 *  (a phone just opened, with no connection yet) tries again by itself. */
export class MapErrorBoundary extends Component<{ children: ReactNode; /** before trying again, e.g. a fresh download of the map's code */ onRetry?: () => void }, { err: Error | null }> {
  state: { err: Error | null } = { err: null };
  static getDerivedStateFromError(e: Error) { return { err: e }; }
  again = () => { this.props.onRetry?.(); this.setState({ err: null }); };
  /** Once the map is back there is nothing left to try. */
  tryAgain = () => { if (this.state.err) this.again(); else this.auto.arrived(); };
  auto = retrier(this.tryAgain, () => navigator.onLine !== false);
  offBack: (() => void) | null = null;
  componentDidMount() { this.auto = retrier(this.tryAgain, () => navigator.onLine !== false); this.offBack = onBack(() => { if (this.state.err) this.auto.nudge(); }); }
  fails = 0;
  componentDidCatch(e: Error) {
    if (!isLoadFail(e)) return;
    this.auto.failed();
    // Safari never downloads a failed script again inside the same page, so a second failure opens the page again
    if (++this.fails >= 2) void openFreshPage();
  }
  componentWillUnmount() { this.offBack?.(); this.auto.stop(); }
  render() {
    const { err } = this.state;
    if (!err) return this.props.children;
    const load = isLoadFail(err);
    return (
      <div className="pad" role="status">
        <h2>{load ? 'Map still loading' : 'Map paused'}</h2>
        <p className="note">{load ? 'The connection dropped while the map was loading. Trying again…' : err.message || 'Map could not render'}</p>
        <button type="button" className="ghost" onClick={() => { this.again(); if (load) void openFreshPage(); }}>Try map again</button>
      </div>
    );
  }
}

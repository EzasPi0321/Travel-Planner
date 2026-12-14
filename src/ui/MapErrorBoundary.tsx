import { Component, type ReactNode } from 'react';

/** Error boundary around the map so a rendering failure never blanks the trip UI. */
export class MapErrorBoundary extends Component<{ children: ReactNode; /** before trying again, e.g. a fresh download of the map's code */ onRetry?: () => void }, { err: string | null }> {
  state: { err: string | null } = { err: null };
  static getDerivedStateFromError(e: Error) { return { err: e.message || 'Map could not render' }; }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="pad">
        <h2>Map paused</h2>
        <p className="note">{this.state.err}</p>
        <button type="button" className="ghost" onClick={() => { this.props.onRetry?.(); this.setState({ err: null }); }}>Try map again</button>
      </div>
    );
  }
}

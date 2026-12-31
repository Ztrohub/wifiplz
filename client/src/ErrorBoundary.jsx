import { Component } from 'react';
import { Icon } from './icons.jsx';

// Shown instead of a blank screen when a page crashes or its code cannot be downloaded.
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    console.error(error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page">
        <div className="card empty" role="alert">
          <span className="empty-icon"><Icon name="alert" size={30} /></span>
          <h3>This page could not open</h3>
          <p className="muted">Check your connection and reload. Your account and posts are safe.</p>
          <div className="button-row center-row">
            <a className="btn ghost" href="/">Back to home</a>
            <button type="button" className="btn primary" onClick={() => window.location.reload()}><Icon name="refresh" /> Reload</button>
          </div>
        </div>
      </div>
    );
  }
}

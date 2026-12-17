import { Component, type ReactNode } from 'react';

// An optional voice download must never take down the workspace.
export class VoiceBoundary extends Component<{ children: ReactNode; onFailure: () => void }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onFailure();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

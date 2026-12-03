import { Component, type ReactNode } from "react";

/** Keeps a rendering bug in one panel from blanking the whole page. */
export class ErrorBoundary extends Component<{ children: ReactNode; label?: string }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(`[${this.props.label ?? "ui"}]`, error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="notice">
        Something went wrong while drawing {this.props.label ?? "this part of the page"}.{" "}
        <button className="link" onClick={() => this.setState({ error: null })}>
          Try again
        </button>
      </div>
    );
  }
}

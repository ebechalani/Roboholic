'use client';

import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

interface BoundaryProps {
  /** Shown in place of the children after they threw. A function gets a "try again" callback. */
  fallback: ReactNode | ((retry: () => void) => ReactNode);
  /** When this changes, the children are given another chance. */
  resetKey?: unknown;
  /** What the children are, for the browser console. */
  name?: string;
  children: ReactNode;
}

interface BoundaryState {
  failed: boolean;
}

/**
 * Keeps one pane that throws while drawing (a part's picture, the canvas,
 * the editor) from taking the whole lab down with it.
 */
export default class Boundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`arduino lab: ${this.props.name ?? 'a pane'} failed to draw`, error, info.componentStack);
  }

  componentDidUpdate(prev: BoundaryProps): void {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  private retry = (): void => {
    this.setState({ failed: false });
  };

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const { fallback } = this.props;
    return typeof fallback === 'function' ? fallback(this.retry) : fallback;
  }
}

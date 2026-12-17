// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import React from 'react';
import { accSurfaceRenderError } from '../../copy.ts';
import { ErrorState } from '../shared/PageFrame.tsx';

export interface SurfaceErrorBoundaryProps {
  id: string;
  resetKey?: string | number | null;
  onRetry?: () => void;
  nested?: boolean;
  fallback?: (error: Error, retry: () => void) => React.ReactNode;
  children: React.ReactNode;
}

interface SurfaceErrorBoundaryState {
  error: Error | null;
  prevResetKey: string | number | null | undefined;
}

/**
 * Isolates render-time exceptions inside a surface so a broken panel or view
 * renders the `ErrorState` lockup (the error's message under
 * "Something went wrong", then Refresh) instead of crashing the whole shell.
 * Automatically resets when `resetKey` changes.
 */
export class SurfaceErrorBoundary extends React.Component<
  SurfaceErrorBoundaryProps,
  SurfaceErrorBoundaryState
> {
  override state: SurfaceErrorBoundaryState = {
    error: null,
    prevResetKey: this.props.resetKey,
  };

  static getDerivedStateFromError(error: unknown): Partial<SurfaceErrorBoundaryState> {
    return {
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }

  static getDerivedStateFromProps(
    props: SurfaceErrorBoundaryProps,
    state: SurfaceErrorBoundaryState,
  ): Partial<SurfaceErrorBoundaryState> | null {
    if (props.resetKey !== state.prevResetKey) {
      return {
        error: null,
        prevResetKey: props.resetKey,
      };
    }
    return null;
  }

  override componentDidCatch(_error: Error, _info: React.ErrorInfo): void {
    // Error state is captured in getDerivedStateFromError and rendered via ErrorState.
  }

  private readonly handleRetry = (): void => {
    this.setState({ error: null });
    this.props.onRetry?.();
  };

  override render(): React.ReactNode {
    const { error } = this.state;
    if (error) {
      if (this.props.fallback) {
        return this.props.fallback(error, this.handleRetry);
      }
      return (
        <ErrorState
          id={`${this.props.id}-boundary-error`}
          message={accSurfaceRenderError(error.message)}
          onRetry={this.handleRetry}
          nested={this.props.nested}
        />
      );
    }
    return this.props.children;
  }
}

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
import type { HubUnread } from '../../hub/index.ts';
import {
  AsyncSurface,
  SurfaceErrorBoundary,
  type AsyncEmptyReason,
  type AsyncReadyMeta,
  type AsyncSource,
  type AsyncSurfaceEmpty,
  type AsyncSurfaceLoading,
} from '../asyncState/index.ts';

export interface ExtensionSlotAsyncProps<T, E = Error> {
  id: string;
  extension: string;
  resetKey?: string | number | null;
  source: AsyncSource<T, E>;
  isEmpty?: (data: T) => boolean;
  loading: AsyncSurfaceLoading;
  empty: AsyncSurfaceEmpty | ((reason: AsyncEmptyReason) => AsyncSurfaceEmpty);
  error?: (error: E, retry?: () => void) => React.ReactNode;
  unread?: (unread: readonly HubUnread[], retry?: () => void) => React.ReactNode;
  nested?: boolean;
  onRetry?: () => void;
  children: (data: T, meta: AsyncReadyMeta<E>) => React.ReactNode;
}

export interface ExtensionSlotBoundaryProps {
  id: string;
  extension: string;
  resetKey?: string | number | null;
  source?: undefined;
  nested?: boolean;
  onRetry?: () => void;
  children: React.ReactNode;
}

export type ExtensionSlotProps<T = unknown, E = Error> =
  | ExtensionSlotAsyncProps<T, E>
  | ExtensionSlotBoundaryProps;

/**
 * Declarative extension host boundary composing `<AsyncSurface>` and
 * `<SurfaceErrorBoundary>` so extension panels and entry pages isolate
 * runtime errors with Retry and never crash the surrounding shell.
 */
export function ExtensionSlot<T = unknown, E = Error>(
  props: ExtensionSlotProps<T, E>,
): React.ReactElement {
  const { id, extension, resetKey, nested, onRetry } = props;
  const slotResetKey = `${extension}:${resetKey ?? ''}`;

  if (props.source) {
    const sourceWithRetry: AsyncSource<T, E> =
      onRetry && !props.source.retry ? { ...props.source, retry: onRetry } : props.source;
    return (
      <div data-extension-slot={id} data-extension-id={extension}>
        <AsyncSurface
          id={id}
          resetKey={slotResetKey}
          source={sourceWithRetry}
          isEmpty={props.isEmpty}
          loading={props.loading}
          empty={props.empty}
          error={props.error}
          unread={props.unread}
          nested={nested}
        >
          {props.children}
        </AsyncSurface>
      </div>
    );
  }

  return (
    <div data-extension-slot={id} data-extension-id={extension}>
      <SurfaceErrorBoundary
        id={id}
        resetKey={slotResetKey}
        onRetry={onRetry}
        nested={nested}
      >
        {props.children}
      </SurfaceErrorBoundary>
    </div>
  );
}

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
import { ADK_PAGE_LOAD_FAILED } from '../../copy.ts';
import { ExtensionReadError } from '../extensions/ExtensionReadError.tsx';
import { fill } from '../shared/evalFormat.ts';
import {
  EmptyState,
  ErrorState,
  PageLoading,
  type EmptyStateProps,
  type PageLoadingContent,
} from '../shared/PageFrame.tsx';
import {
  type AsyncEmptyReason,
  type AsyncReadyMeta,
  type AsyncSource,
  type AsyncUnreadPolicy,
  type AsyncView,
} from './asyncView.ts';
import { SurfaceErrorBoundary } from './SurfaceErrorBoundary.tsx';
import { useAsyncView } from './useAsyncView.ts';

export type AsyncSurfaceEmpty = Omit<EmptyStateProps, 'id' | 'nested'> & {
  id?: string;
  nested?: boolean;
};

/**
 * The loading state (`PageLoading`): its label (the status's name for a screen reader, never words on screen), and what
 * is coming when its shape is known: a table names its title and columns (`table`), cards bring the
 * view's own skeleton (`skeleton`), so the placeholder is the layout the data fills.
 */
export type AsyncSurfaceLoading = {
  id?: string;
  label: string;
  nested?: boolean;
  /** Visual grace delay in ms before loading fades in (defaults to 150ms, matching `.acc-loading-wait`). */
  graceMs?: number;
  /** Optional wrapper around the rendered `PageLoading` node (for page-specific layout containers). */
  wrap?: (node: React.ReactNode) => React.ReactNode;
} & PageLoadingContent;

interface AsyncSurfaceBaseProps<T, E = Error> {
  id: string;
  resetKey?: string | number | null;
  isEmpty?: (data: T) => boolean;
  unreadPolicy?: AsyncUnreadPolicy;
  loading: AsyncSurfaceLoading;
  empty: AsyncSurfaceEmpty | ((reason: AsyncEmptyReason) => AsyncSurfaceEmpty);
  error?: (error: E, retry?: () => void) => React.ReactNode;
  unread?: (unread: readonly HubUnread[], retry?: () => void) => React.ReactNode;
  emptyWrap?: (node: React.ReactNode) => React.ReactNode;
  nested?: boolean;
  children: (data: T, meta: AsyncReadyMeta<E>) => React.ReactNode;
}

export type AsyncSurfaceProps<T, E = Error> = AsyncSurfaceBaseProps<T, E> &
  (
    | { source: AsyncSource<T, E>; view?: never }
    | { view: AsyncView<T, E>; source?: never }
  );

const NOOP = () => {};

const DUMMY_SOURCE: AsyncSource<never, never> = {
  data: undefined,
  isPending: true,
  error: null,
};

function formatDefaultError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return fill(ADK_PAGE_LOAD_FAILED, { message });
}

/**
 * Declarative async boundary enforcing the 5-way `AsyncView` state machine
 * (`loading | error | unread | empty | ready`) and isolating render throws
 * inside `<SurfaceErrorBoundary>`.
 */
export function AsyncSurface<T, E = Error>(props: AsyncSurfaceProps<T, E>): React.ReactElement {
  const {
    id,
    resetKey,
    isEmpty,
    unreadPolicy,
    loading,
    empty,
    error: renderError,
    unread: renderUnread,
    emptyWrap,
    nested,
    children,
  } = props;

  const effectiveSource: AsyncSource<T, E> = props.source
    ? {
        ...props.source,
        ...(isEmpty ? { isEmpty } : {}),
        ...(unreadPolicy ? { unreadPolicy } : {}),
      }
    : (DUMMY_SOURCE as unknown as AsyncSource<T, E>);

  const resolved = useAsyncView(effectiveSource, resetKey);
  const view: AsyncView<T, E> = props.view ?? resolved;

  if (view.kind === 'loading') {
    const graceMs = loading.graceMs ?? 150;
    const { id: loadingId, label, nested: loadingNested, graceMs: _grace, wrap, ...content } = loading;
    const node = <PageLoading id={loadingId ?? `${id}-loading`} label={label} nested={loadingNested ?? nested} {...content} />;
    const shown = wrap ? wrap(node) : node;
    return (
      <div data-async-surface={id} data-async-state="loading" data-async-grace-ms={graceMs} aria-busy="true">
        {shown}
      </div>
    );
  }

  if (view.kind === 'error') {
    if (renderError) {
      return <>{renderError(view.error, view.retry)}</>;
    }
    return (
      <ErrorState
        id={`${id}-error`}
        message={formatDefaultError(view.error)}
        onRetry={view.retry}
        nested={nested}
      />
    );
  }

  if (view.kind === 'unread') {
    if (renderUnread) {
      return <>{renderUnread(view.unread, view.retry)}</>;
    }
    return (
      <ExtensionReadError
        id={`${id}-unread`}
        unread={view.unread}
        onRetry={view.retry ?? NOOP}
      />
    );
  }

  if (view.kind === 'empty') {
    const spec = typeof empty === 'function' ? empty(view.reason) : empty;
    const { id: emptyId, nested: emptyNested, ...rest } = spec;
    const emptyProps = {
      ...rest,
      id: emptyId ?? `${id}-empty`,
      nested: emptyNested ?? nested,
    } as EmptyStateProps;
    const node = <EmptyState {...emptyProps} />;
    return <>{emptyWrap ? emptyWrap(node) : node}</>;
  }

  const retry = props.source?.retry;
  return (
    <SurfaceErrorBoundary id={id} resetKey={resetKey} onRetry={retry} nested={nested}>
      {children(view.data, {
        refreshing: view.refreshing,
        partial: view.partial,
        partialError: view.partialError,
        unread: view.unread,
      })}
    </SurfaceErrorBoundary>
  );
}

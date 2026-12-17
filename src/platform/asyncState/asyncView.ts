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

import type { HubUnread } from '../../hub/index.ts';

export type AsyncEmptyReason = 'no-data' | 'filtered';
export type AsyncUnreadPolicy = 'block-empty' | 'allow-empty';

export interface AsyncReadyMeta<E = Error> {
  refreshing: boolean;
  partial: boolean;
  partialError: E | null;
  unread: readonly HubUnread[];
}

export type AsyncView<T, E = Error> =
  | { kind: 'loading' }
  | { kind: 'error'; error: E; retry?: () => void }
  | { kind: 'unread'; unread: readonly HubUnread[]; retry?: () => void }
  | { kind: 'empty'; reason: AsyncEmptyReason }
  | ({ kind: 'ready'; data: T } & AsyncReadyMeta<E>);

export interface AsyncSource<T, E = Error> {
  data: T | undefined;
  isPending: boolean;
  isFetching?: boolean;
  streaming?: boolean;
  error: E | null | undefined;
  partialError?: E | null | undefined;
  unread?: readonly HubUnread[];
  retry?: () => void;
  filtered?: boolean;
  isEmpty?: (data: T) => boolean;
  unreadPolicy?: AsyncUnreadPolicy;
}

const EMPTY_UNREAD: readonly HubUnread[] = [];

function defaultIsEmpty<T>(data: T): boolean {
  if (data === null || data === undefined) return true;
  if (Array.isArray(data)) return data.length === 0;
  return false;
}

export function isSourceSettled<T, E = Error>(source: AsyncSource<T, E>): boolean {
  return (
    !source.isPending &&
    !source.streaming &&
    (source.data !== undefined || source.error != null || source.partialError != null)
  );
}

/**
 * Pure state machine mapping a raw async source plus a `settledOnce` latch to a
 * 5-way `AsyncView` discriminated union.
 *
 * Invariants:
 * 1. `empty` is unreachable unless `settledOnce && !isPending && !streaming && !error && !partialError && unread.length === 0 && data !== undefined && isEmpty(data)` (or `unreadPolicy === 'allow-empty'`).
 * 2. Fatal error with no non-empty data resolves to `error`, never `empty`.
 * 3. Empty data with `unread.length > 0` resolves to `unread`, never `empty` (under default `block-empty`).
 * 4. Once `ready`, background refetches stay `ready` (`refreshing: true`) with non-blocking `partialError`/`unread`.
 */
export function resolveAsyncView<T, E = Error>(
  source: AsyncSource<T, E>,
  settledOnce: boolean,
): AsyncView<T, E> {
  const unread = source.unread ?? EMPTY_UNREAD;
  const streaming = Boolean(source.streaming);
  const isFetching = Boolean(source.isFetching);
  const checkEmpty = source.isEmpty ?? defaultIsEmpty;
  const unreadPolicy = source.unreadPolicy ?? 'block-empty';

  const hasData = source.data !== undefined;
  const dataIsEmpty = !hasData || checkEmpty(source.data as T);

  if (hasData && !dataIsEmpty && !(source.isPending && !settledOnce)) {
    return {
      kind: 'ready',
      data: source.data as T,
      refreshing: isFetching || streaming || source.isPending,
      partial: streaming,
      partialError: source.partialError ?? source.error ?? null,
      unread,
    };
  }

  if (source.error != null && !source.isPending) {
    return {
      kind: 'error',
      error: source.error,
      retry: source.retry,
    };
  }

  if (source.isPending || streaming || !settledOnce) {
    return { kind: 'loading' };
  }

  if (unread.length > 0 && unreadPolicy === 'block-empty') {
    return {
      kind: 'unread',
      unread,
      retry: source.retry,
    };
  }

  if (source.partialError != null) {
    return {
      kind: 'error',
      error: source.partialError,
      retry: source.retry,
    };
  }

  if (!hasData) {
    return { kind: 'loading' };
  }

  return {
    kind: 'empty',
    reason: source.filtered ? 'filtered' : 'no-data',
  };
}

function mergeUnread(
  a: readonly HubUnread[] | undefined,
  b: readonly HubUnread[] | undefined,
): readonly HubUnread[] {
  const left = a ?? EMPTY_UNREAD;
  const right = b ?? EMPTY_UNREAD;
  if (left.length === 0) return right;
  if (right.length === 0) return left;
  return [...left, ...right];
}

/**
 * Combines two `AsyncSource`s into a single source for multi-source gates (such as
 * `AgentGate`'s hub list plus fallback registry search).
 */
export function combineSources<A, B, E = Error>(
  a: AsyncSource<A, E>,
  b: AsyncSource<B, E>,
): AsyncSource<readonly [A | undefined, B | undefined], E> {
  const aCheck = a.isEmpty ?? defaultIsEmpty;
  const bCheck = b.isEmpty ?? defaultIsEmpty;
  const retry =
    a.retry || b.retry
      ? () => {
          a.retry?.();
          b.retry?.();
        }
      : undefined;

  return {
    data: a.data === undefined && b.data === undefined ? undefined : ([a.data, b.data] as const),
    isPending: a.isPending || b.isPending,
    isFetching: Boolean(a.isFetching) || Boolean(b.isFetching),
    streaming: Boolean(a.streaming) || Boolean(b.streaming),
    error: a.error ?? b.error ?? null,
    partialError: a.partialError ?? b.partialError ?? null,
    unread: mergeUnread(a.unread, b.unread),
    retry,
    filtered: Boolean(a.filtered) || Boolean(b.filtered),
    unreadPolicy:
      a.unreadPolicy === 'allow-empty' && b.unreadPolicy === 'allow-empty'
        ? 'allow-empty'
        : 'block-empty',
    isEmpty: ([left, right]) =>
      (left === undefined || aCheck(left)) && (right === undefined || bCheck(right)),
  };
}

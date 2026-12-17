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

/**
 * An extension the hub could not read (`unread` in agents-list/v1, agent-panels/v1 and metrics/v1): its hook failed or
 * timed out, so what it would have sent is unknown. Every place that draws an extension's data says so with this one
 * state, the extension's name and Refresh, never an empty state ("nothing here", "nothing needs attention", "–").
 * Nothing here names an extension: the names come from the hub's answer.
 */
import React from 'react';
import type { HubUnread } from '../../hub/index.ts';
import { ErrorState, type ErrorScope } from '../shared/ErrorState.tsx';
import { ExtensionUnreadError, unreadMessage } from './extensionUnread.ts';

/**
 * The one error state for an extension the hub could not read: its name, why, and Refresh. `scope="inline"` where the
 * rest of the page still shows.
 */
export const ExtensionReadError: React.FC<{ id: string; unread: readonly HubUnread[]; onRetry: () => void; scope?: ErrorScope }> = ({ id, unread, onRetry, scope }) => (
  <ErrorState id={id} message={unreadMessage(unread)} onRetry={onRetry} scope={scope} />
);

/** A failed query's error state: the extension's when the hub could not read it, else `fallback(message)`. */
export const QueryReadError: React.FC<{ id: string; error: unknown; fallback: (message: string) => string; onRetry: () => void }> = ({
  id,
  error,
  fallback,
  onRetry,
}) =>
  error instanceof ExtensionUnreadError ? (
    <ExtensionReadError id={id} unread={error.unread} onRetry={onRetry} />
  ) : (
    <ErrorState id={id} message={fallback(error instanceof Error ? error.message : '')} onRetry={onRetry} />
  );

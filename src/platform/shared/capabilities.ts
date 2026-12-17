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
 * Single owner of Mode + Host + `capabilities.cloud_writes` permission derivation.
 *
 * - Fails closed on any host other than `'local'`: writes, cloud writes, local runtime access, and unlisted remote
 *   extension actions are all off unless `host === 'local'`.
 * - `manager` (active or stored) offers zero ACC writes on either host; it runs only extension actions marked
 *   `entry: "manager"`.
 * - `host: remote` forces read-only (`capabilities.cloud_writes: false`) while keeping the UI mode switchable,
 *   and allows extension actions only for extensions named in `capabilities.extension_actions`.
 * - Local `builder` allows local ACC writes (`eval run`, saving experiments, self-serve source setup, opening
 *   extension install) and cloud/workspace writes (`deploy`, extension mutations) when `capabilities.cloud_writes`
 *   is true.
 */
import type { HubHost } from '../../hub/index.ts';

export type Mode = 'builder' | 'manager';

/** A stored or linked mode value: `manager` (or the legacy `admin` alias) and `builder`; anything else is null. */
export const parseAccMode = (raw: string | null | undefined): Mode | null =>
  raw === 'manager' || raw === 'admin' ? 'manager' : raw === 'builder' ? 'builder' : null;

/** A page's `?readonly=1` / `?readonly=true` or `?mode=manager|admin` asks for read-only on that page. */
export const readOnlyParam = (params: URLSearchParams): boolean => {
  const ro = params.get('readonly');
  if (ro === '1' || ro === 'true') return true;
  return parseAccMode(params.get('mode')) === 'manager';
};

export interface CapabilitiesInput {
  /** Where the ACC server runs (`local` or `remote`; any other value fails closed as non-local). */
  readonly host: HubHost;
  /** Hub session `capabilities.cloud_writes` (always false on `remote`). */
  readonly cloudWrites: boolean;
  /** True when session-level Read-only mode (`acc.readOnly`) is enabled. */
  readonly sessionReadOnly?: boolean;
  /** True when the page URL explicitly requests read-only (`?readonly=1` or `?mode=manager|admin`). */
  readonly pageReadOnly?: boolean;
  /** On `remote`: extensions whose actions run on the team hub (`capabilities.extension_actions`). */
  readonly remoteActionExtensions?: readonly string[] | null;
}

export interface CapabilitiesOptions {
  /** Route search params (`?mode=manager|admin` locks the page read-only immediately, before effects run). */
  readonly params?: URLSearchParams | null;
  /** Pre-parsed page read-only flag (merged with `params` when provided). */
  readonly pageReadOnly?: boolean;
  /** Optional host override (for example Diagnostics `ExtensionHostProvider.hostMode === 'remote'`). */
  readonly hostOverride?: HubHost | null;
}

export interface Capabilities {
  /** True when the hub is not `'local'` (remote/team hub, or fail-closed on an unknown host). */
  readonly isRemote: boolean;
  /** True when session-level Read-only mode locks writes, regardless of host. */
  readonly sessionReadOnly: boolean;
  /** True when the page URL asks for read-only (`?readonly=1` or `?mode=manager|admin`). */
  readonly pageReadOnly: boolean;
  /**
   * True when session-level Read-only mode or a read-only URL locks the view (excluding remote-only read-only).
   * Used where remote hubs keep local browser preferences (per-user extension settings) or show
   * terminal instructions rather than the read-only note.
   */
  readonly readOnlyLocked: boolean;
  /** True when the person may perform local ACC writes (eval run, save experiments, source setup, extension install `+`). */
  readonly canWrite: boolean;
  /** True when the person may perform cloud/workspace writes (`deploy`, extension mutations): requires `canWrite` and `cloud_writes`. */
  readonly canWriteCloud: boolean;
  /**
   * Whether an action of `extension` runs here: read-only mode runs `entry: 'manager'` only, normal mode runs any, and a remote
   * hub runs only extensions named in `capabilities.extension_actions` (unknown hosts run none).
   */
  readonly canRunExtensionAction: (extension: string | undefined, entry?: string | { entry?: string }) => boolean;
}

/** Derives all UI write and runtime capabilities from session read-only, Host, and `capabilities.cloud_writes`. */
export function deriveCapabilities(input: CapabilitiesInput): Capabilities {
  // Fail closed: any host value other than `'local'` is treated as non-local and cannot write.
  const isLocal = input.host === 'local';
  const isRemote = !isLocal;
  // Decoupled from View/Mode: local session read-only comes only from the explicit Read-only toggle or URL lock.
  const sessionReadOnly = Boolean(input.sessionReadOnly);
  const pageReadOnly = Boolean(input.pageReadOnly);
  const readOnlyLocked = sessionReadOnly || pageReadOnly;
  const canWrite = isLocal && !readOnlyLocked;
  const canWriteCloud = canWrite && input.cloudWrites;
  const remoteExtensions = input.host === 'remote' ? (input.remoteActionExtensions ?? null) : null;

  const canRunExtensionAction = (
    extension: string | undefined,
    entry?: string | { entry?: string },
  ): boolean => {
    const marked = typeof entry === 'object' ? entry.entry : entry;
    return (
      (!sessionReadOnly || marked === 'manager') &&
      (isLocal || (Boolean(extension) && Boolean(remoteExtensions?.includes(extension!))))
    );
  };

  return {
    isRemote,
    sessionReadOnly,
    pageReadOnly,
    readOnlyLocked,
    canWrite,
    canWriteCloud,
    canRunExtensionAction,
  };
}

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
 * Pure state and validation helpers for shape-aware Applies-to (`extension-bindings/v1`)
 * and typed scoped settings (`extension-settings/v1`) inside the Extensions drawer.
 */
import { useSyncExternalStore } from 'react';
import type { ExtensionBinding, ExtensionBindingsDoc, ExtensionSettingScope, ExtensionSettingSource, ExtensionSettingSpec, ExtensionSettingValue, ExtensionSettingsDoc } from '../../../hub/index.ts';
import {
  ACC_EXT_SETTINGS_NUMBER_INVALID,
  ACC_EXT_SETTINGS_SECRET_REF_INVALID,
} from '../../../copy.ts';
import { readStored, writeStored } from '../../../platform/storage/webStorage.ts';

const SECRET_MANAGER_REF_RE =
  /^projects\/[A-Za-z0-9._-]+\/secrets\/[A-Za-z0-9._-]+(?:\/versions\/[A-Za-z0-9._-]+)?$/;
const ENV_VAR_REF_RE = /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/;

/**
 * Validates that a `secret_ref` value is a Secret Manager resource path or `${VAR}` placeholder,
 * never a literal secret or token. Returns null when valid, else an error message.
 */
export function validateSecretRef(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return ACC_EXT_SETTINGS_SECRET_REF_INVALID;
  if (SECRET_MANAGER_REF_RE.test(trimmed) || ENV_VAR_REF_RE.test(trimmed)) return null;
  return ACC_EXT_SETTINGS_SECRET_REF_INVALID;
}

/** Validates a numeric setting input string and returns the parsed finite number or an error. */
export function parseNumberSetting(raw: string): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: ACC_EXT_SETTINGS_NUMBER_INVALID };
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return { ok: false, error: ACC_EXT_SETTINGS_NUMBER_INVALID };
  return { ok: true, value: parsed };
}

/** Resolves the displayed effective value of a setting, honoring explicit `false` / `0` / overrides. */
export function effectiveSettingValue(spec: ExtensionSettingSpec): ExtensionSettingValue {
  if (spec.value !== undefined && spec.value !== null) return spec.value;
  if (spec.value === null && spec.effective_from && spec.effective_from !== 'default') return null;
  return spec.default ?? null;
}

/** Resolves the precedence layer supplying the effective value (`default` | `user` | `project` | `agent` | `fleet`). */
export function effectiveSourceOf(spec: ExtensionSettingSpec): ExtensionSettingSource {
  if (spec.effective_from) return spec.effective_from;
  if (spec.value !== undefined && spec.value !== null) return spec.scope;
  return 'default';
}

/** Resolves the write scope and optional agent target for `PUT /api/v1/extensions/{extension}/settings`. */
export function writeScopeFor(
  spec: ExtensionSettingSpec,
  scopedAgent?: string,
): { scope: ExtensionSettingScope; agent?: string } {
  if (spec.scope === 'agent') {
    return scopedAgent ? { scope: 'agent', agent: scopedAgent } : { scope: 'project' };
  }
  return { scope: spec.scope };
}

/** Resolves the scope/agent pair used to reset an override back to its fallback. */
export function resetScopeFor(
  spec: ExtensionSettingSpec,
  scopedAgent?: string,
): { scope: ExtensionSettingScope; agent?: string } {
  const source = effectiveSourceOf(spec);
  if (source === 'default') return writeScopeFor(spec, scopedAgent);
  if (source === 'agent') return scopedAgent ? { scope: 'agent', agent: scopedAgent } : { scope: 'project' };
  return { scope: source };
}

type AppliesToMode =
  | {
      kind: 'owns';
      ownedCount: number;
      bindings: readonly ExtensionBinding[];
      ownedAgents: readonly string[];
      notes: readonly string[];
    }
  | { kind: 'binds'; bindings: readonly ExtensionBinding[]; notes: readonly string[] }
  | { kind: 'overlays-picker'; notes: readonly string[] }
  | { kind: 'overlays-readonly'; bindings: readonly ExtensionBinding[]; notes: readonly string[] }
  | { kind: 'all'; bindings: readonly ExtensionBinding[]; notes: readonly string[] };

interface ResolveAppliesToInput {
  bindingsDoc: ExtensionBindingsDoc | undefined;
  bindingsError: boolean;
  hasBindingsHook: boolean;
  canLocalOverlayPicker: boolean;
  canExplicitOverlayPicker: boolean;
  ownedAgentsFromFleet: readonly string[];
}

/**
 * Chooses the Applies-to presentation for an extension from its `extension-bindings/v1` shape,
 * preserving the per-agent `AccMultiSelectField` when `overlays` or when no `bindings` hook says `owns`/`binds`.
 */
export function resolveAppliesToMode({
  bindingsDoc,
  bindingsError,
  hasBindingsHook,
  canLocalOverlayPicker,
  canExplicitOverlayPicker,
  ownedAgentsFromFleet,
}: ResolveAppliesToInput): AppliesToMode | null {
  if (!bindingsError && bindingsDoc) {
    const notes = bindingsDoc.notes ?? [];
    if (bindingsDoc.applies_to === 'owns') {
      const ownedAgents =
        bindingsDoc.bindings.length > 0
          ? [...new Set(bindingsDoc.bindings.map((b) => b.agent))]
          : [...ownedAgentsFromFleet];
      const ownedCount = bindingsDoc.bindings.length > 0 ? bindingsDoc.bindings.length : ownedAgents.length;
      return { kind: 'owns', ownedCount, bindings: bindingsDoc.bindings, ownedAgents, notes };
    }
    if (bindingsDoc.applies_to === 'binds') {
      return { kind: 'binds', bindings: bindingsDoc.bindings, notes };
    }
    if (bindingsDoc.applies_to === 'overlays') {
      return canExplicitOverlayPicker
        ? { kind: 'overlays-picker', notes }
        : { kind: 'overlays-readonly', bindings: bindingsDoc.bindings, notes };
    }
    // `applies_to === 'all'`: explicit global shape when hook is declared, bindings are listed, or not local fallback.
    if (hasBindingsHook || bindingsDoc.bindings.length > 0 || !canLocalOverlayPicker) {
      return { kind: 'all', bindings: bindingsDoc.bindings, notes };
    }
    return { kind: 'overlays-picker', notes };
  }
  if (canLocalOverlayPicker && !hasBindingsHook) {
    return { kind: 'overlays-picker', notes: [] };
  }
  return null;
}

/** `localStorage` prefix for per-person `user`-scoped extension settings on `host === 'remote'`. */
const BROWSER_USER_SETTINGS_PREFIX = 'acc.extensions.userSettings.';

let remoteUserSettingsVersion = 0;
const remoteUserSettingsListeners = new Set<() => void>();

function notifyRemoteUserSettingsChange(): void {
  remoteUserSettingsVersion += 1;
  for (const listener of remoteUserSettingsListeners) listener();
}

function subscribeRemoteUserSettings(listener: () => void): () => void {
  remoteUserSettingsListeners.add(listener);
  return () => remoteUserSettingsListeners.delete(listener);
}

/** Subscribes a component to local remote `user`-setting changes stored in `localStorage`. */
export function useRemoteUserSettingsVersion(): number {
  return useSyncExternalStore(
    subscribeRemoteUserSettings,
    () => remoteUserSettingsVersion,
    () => 0,
  );
}

/** Storage key `acc.extensions.userSettings.<email>.<ext>` for one signed-in user and extension. */
export function userSettingsStorageKey(email: string, extensionName: string): string {
  return `${BROWSER_USER_SETTINGS_PREFIX}${email.trim().toLowerCase()}.${extensionName}`;
}

/** Reads per-person `user`-scoped setting overrides from browser `localStorage`; empty when missing or corrupt. */
export function readRemoteUserSettings(
  email: string | null | undefined,
  extensionName: string,
): Record<string, ExtensionSettingValue> {
  if (!email?.trim() || typeof window === 'undefined') return {};
  try {
    const raw = readStored(userSettingsStorageKey(email, extensionName));
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    return parsed as Record<string, ExtensionSettingValue>;
  } catch {
    return {};
  }
}

/** Returns whether this signed-in user has a browser-local override stored for `key`. */
export function hasRemoteUserOverride(
  email: string | null | undefined,
  extensionName: string,
  key: string,
): boolean {
  const overrides = readRemoteUserSettings(email, extensionName);
  return Object.prototype.hasOwnProperty.call(overrides, key) && overrides[key] !== undefined;
}

/**
 * Persists (or clears when `value` is `null` or `undefined`) one `user`-scoped extension setting override
 * in browser `localStorage` under `acc.extensions.userSettings.<email>.<ext>`.
 */
export function writeRemoteUserSetting(
  email: string,
  extensionName: string,
  key: string,
  value: ExtensionSettingValue,
): void {
  if (!email.trim() || typeof window === 'undefined') return;
  const storageKey = userSettingsStorageKey(email, extensionName);
  const next = { ...readRemoteUserSettings(email, extensionName) };
  if (value === null || value === undefined) {
    delete next[key];
  } else {
    next[key] = value;
  }
  // Blocked or full storage: the override holds for this visit (`webStorage.ts` never throws).
  writeStored(storageKey, Object.keys(next).length === 0 ? null : JSON.stringify(next));
  notifyRemoteUserSettingsChange();
}

/** Overlays a signed-in user's browser-local `user`-scoped overrides onto a fetched `extension-settings/v1` doc. */
export function overlayRemoteUserSettings(
  doc: ExtensionSettingsDoc,
  email: string | null | undefined,
): ExtensionSettingsDoc {
  if (!email?.trim()) return doc;
  const overrides = readRemoteUserSettings(email, doc.extension);
  if (Object.keys(overrides).length === 0) return doc;
  return {
    ...doc,
    settings: doc.settings.map((spec) => {
      if (spec.scope !== 'user') return spec;
      if (!Object.prototype.hasOwnProperty.call(overrides, spec.id)) return spec;
      const stored = overrides[spec.id];
      if (stored === undefined) return spec;
      return {
        ...spec,
        value: stored,
        effective_from: 'user',
      };
    }),
  };
}

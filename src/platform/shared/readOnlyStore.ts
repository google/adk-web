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
 * Session-level Read-only preference (`acc.readOnly`), decoupled from which View/Mode is active.
 * On remote hubs (`host === 'remote'`), writes stay locked regardless of this flag.
 */
import { useSyncExternalStore } from 'react';
import { readPref, writePref } from '../../ui/shared/prefStorage.ts';

const ACC_READ_ONLY_STORAGE_KEY = 'acc.readOnly';

function readInitial(): boolean {
  try {
    return readPref(ACC_READ_ONLY_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

let sessionReadOnly = typeof window === 'undefined' ? false : readInitial();
const listeners = new Set<() => void>();

export function subscribeSessionReadOnly(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function readSessionReadOnly(): boolean {
  return sessionReadOnly;
}

export function setSessionReadOnly(next: boolean): void {
  if (sessionReadOnly === next) return;
  sessionReadOnly = next;
  writePref(ACC_READ_ONLY_STORAGE_KEY, next ? 'true' : null);
  listeners.forEach((l) => l());
}

export function resetSessionReadOnlyForTests(): void {
  sessionReadOnly = false;
  writePref(ACC_READ_ONLY_STORAGE_KEY, null);
  listeners.forEach((l) => l());
}

export function useSessionReadOnly(): boolean {
  return useSyncExternalStore(subscribeSessionReadOnly, readSessionReadOnly, readSessionReadOnly);
}

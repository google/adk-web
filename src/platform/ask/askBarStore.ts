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
 * The command bar's open state (Oct 22, problem 7), outside the components so the host, the left-nav Search row,
 * and the compact search button can open it without importing each other.
 */
import { useSyncExternalStore } from 'react';

let barOpen = false;
/** Optional initial text passed when opening the command bar, read once on open. */
let barText = '';
const listeners = new Set<() => void>();

export const setAccCommandBarOpen = (next: boolean, text = '') => {
  if (barOpen === next) return;
  barOpen = next;
  barText = next ? text : '';
  listeners.forEach((l) => l());
};

export const openAccCommandBar = (text = '') => setAccCommandBarOpen(true, text);
export const closeAccCommandBar = () => setAccCommandBarOpen(false);

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const useCommandBarOpen = () =>
  useSyncExternalStore(
    subscribe,
    () => barOpen,
    () => false,
  );

export const askBarIsOpen = () => barOpen;
export const askBarText = () => barText;

// The Home search's focus hand-off moved to `homeSearchStore.ts` (`focusHomeSearch`): on Home, ⌘K focuses the visible
// Home field and never opens this bar.

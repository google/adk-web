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

import { useSyncExternalStore } from 'react';

export type ProjectPickerMode = 'single' | 'multi';

export interface ProjectPickerState {
  open: boolean;
  mode: ProjectPickerMode;
  openCount: number;
}

const INITIAL: ProjectPickerState = {
  open: false,
  mode: 'single',
  openCount: 0,
};

let state: ProjectPickerState = INITIAL;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((listener) => listener());

export const openProjectPicker = (options?: { mode?: ProjectPickerMode }): void => {
  state = {
    open: true,
    mode: options?.mode ?? 'single',
    openCount: state.open ? state.openCount : state.openCount + 1,
  };
  emit();
};

export const closeProjectPicker = (): void => {
  if (!state.open) return;
  state = { ...state, open: false };
  emit();
};

export const resetProjectPickerStore = (): void => {
  state = INITIAL;
  emit();
};

export const useProjectPickerOpen = (): ProjectPickerState =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => INITIAL,
  );

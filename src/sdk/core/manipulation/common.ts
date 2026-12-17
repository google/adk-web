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

// Small pieces the direct-manipulation and canvas behaviors share. Internal: the family index does not export it.

import { sourceOf, type InputSource } from '../kernel/inputSource.ts';
import type { Store } from '../kernel/store.ts';

/** The slice of a primitive context these behaviors need, so a hook without a primitive can use them too. */
export interface ManipulationContext<S extends object> {
  store: Store<S>;
  onDestroy(cleanup: () => void): void;
}

/** What every `set` option of the family receives besides the value. */
export interface ManipulationDetails<R extends string> {
  reason: R;
  event?: Event;
  source: InputSource;
}

export const detailsOf = <R extends string>(reason: R, event?: Event, source?: InputSource): ManipulationDetails<R> => ({
  reason,
  event,
  source: source ?? (event ? sourceOf(event) : 'programmatic'),
});

export const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), Math.max(min, max));

/** Rounds to a grid (`step`), keeping decimals a binary float would smear (0.1 + 0.2). */
export function onGrid(value: number, step: number, origin = 0): number {
  if (!step || !Number.isFinite(step)) return value;
  const snapped = origin + Math.round((value - origin) / step) * step;
  const decimals = Math.max(0, -Math.floor(Math.log10(step)) + 2);
  return Number(snapped.toFixed(Math.min(decimals, 10)));
}

/** Screen direction of each arrow key, as `[x, y]`. */
export const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

export const hasCommandKey = (event: KeyboardEvent): boolean => event.altKey || event.ctrlKey || event.metaKey;

/** Writes a style property on the document root while a drag runs and gives back the value it had. */
export function holdRootStyle(doc: Document, styles: Record<string, string>): () => void {
  const root = doc.documentElement;
  const before = Object.keys(styles).map((name) => [name, root.style.getPropertyValue(name)] as const);
  for (const [name, value] of Object.entries(styles)) root.style.setProperty(name, value);
  return () => {
    for (const [name, value] of before) {
      if (value) root.style.setProperty(name, value);
      else root.style.removeProperty(name);
    }
  };
}

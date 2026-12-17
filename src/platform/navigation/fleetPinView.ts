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
 * Per-view pin context and 260ms FLIP row-glide animation.
 * Both Hub (`{ agent }`) and Pick/Fleet (`{ id }`) tables share this helper cleanly.
 */
import { createContext, useContext, useLayoutEffect, useRef } from 'react';
import { ACC_EASE_GLIDE } from '../../ui/shared/motion.ts';

export interface FleetPinView {
  view: string;
  beforeChange: () => void;
}

export const FleetPinViewContext = createContext<FleetPinView | null>(null);

export const useFleetPinView = (): FleetPinView | null => useContext(FleetPinViewContext);

/** Duration of the row FLIP glide after a pin toggle. */
export const PIN_GLIDE_MS = 260;

function rowKeyOf(item: unknown): string {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object') {
    const rec = item as { agent?: unknown; id?: unknown };
    if (typeof rec.agent === 'string') return rec.agent;
    if (typeof rec.id === 'string') return rec.id;
  }
  return '';
}

/** Pinned items first in pin order, then unpinned items in their given order. */
export function pinsFirst<T>(items: readonly T[], pinned: readonly string[], keyOf: (item: T) => string = rowKeyOf): T[] {
  if (!pinned.length) return [...items];
  const byKey = new Map<string, T>();
  for (const item of items) byKey.set(keyOf(item), item);
  const lead: T[] = [];
  const leadKeys = new Set<string>();
  for (const id of pinned) {
    const hit = byKey.get(id);
    if (hit !== undefined && !leadKeys.has(id)) {
      lead.push(hit);
      leadKeys.add(id);
    }
  }
  return lead.length ? [...lead, ...items.filter((item) => !leadKeys.has(keyOf(item)))] : [...items];
}

function rowNodes(tbody: HTMLElement | null): HTMLElement[] {
  if (!tbody) return [];
  return Array.from(tbody.querySelectorAll<HTMLElement>('tr[data-agent-row], tr[data-agent]'));
}

function rowNodeKey(row: HTMLElement): string {
  return row.dataset.agentRow ?? row.dataset.agent ?? '';
}

/** Snapshots row vertical positions before a pin toggle and plays a 260ms FLIP glide after DOM reorder. */
export function usePinGlide(
  tbodyRef: React.RefObject<HTMLTableSectionElement | null>,
  pinned: readonly string[],
  disabled: boolean,
): () => void {
  const snapshot = useRef<Map<string, number> | null>(null);
  const sig = pinned.join('\u0000');

  useLayoutEffect(() => {
    const before = snapshot.current;
    snapshot.current = null;
    if (!before || disabled) return;
    const rows = rowNodes(tbodyRef.current);
    for (const row of rows) {
      const key = rowNodeKey(row);
      const prevTop = before.get(key);
      if (prevTop === undefined) continue;
      const dy = prevTop - row.getBoundingClientRect().top;
      if (Math.abs(dy) < 0.5) continue;
      row.animate?.(
        [{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }],
        { duration: PIN_GLIDE_MS, easing: `cubic-bezier(${ACC_EASE_GLIDE.join(',')})` },
      );
    }
  }, [tbodyRef, sig, disabled]);

  return () => {
    if (disabled) return;
    const map = new Map<string, number>();
    for (const row of rowNodes(tbodyRef.current)) {
      const key = rowNodeKey(row);
      if (key) map.set(key, row.getBoundingClientRect().top);
    }
    snapshot.current = map;
  };
}

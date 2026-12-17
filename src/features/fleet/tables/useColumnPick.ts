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
 * Makes an Edit columns pick read in the Agents table behind the dialog, so a
 * change of fields is obvious in the table:
 *
 * - `pick(next)` runs right before the columns change: it notes where each drawn column stands (mid-glide included, so a
 *   quick second pick starts from what shows) and which picked fields are new. `mark: false` glides without the fill
 *   (Cancel putting the saved columns back).
 * - Once the table has measured and refit (`ready`), the columns that stay glide from there to their new place on the pin
 *   glide's clock (`PIN_GLIDE_MS`, `ACC_EASE_GLIDE`): a removed column's gap closes and an added one opens room in view.
 * - A new column's cells carry `data-col-picked` for `ACC_COLUMN_PICKED_MS`: index.css lights them
 *   with the spot fill, header to last row, rising and then fading.
 * - A removed column leaves layout at once; a copy of it fades where it stood (`GHOST_MS`) while its neighbors glide.
 * - When the table still scrolls sideways, it brings the new column into view.
 *
 * Reduced motion keeps the fill and moves the scroll at once; nothing glides.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ACC_EASE_GLIDE } from '../../../ui/shared/motion.ts';
import { PIN_GLIDE_MS } from '../../../platform/navigation/fleetPinView.ts';

/** How long a picked column keeps `data-col-picked`: index.css `@keyframes acc-col-picked` runs this long. */
export const ACC_COLUMN_PICKED_MS = 1600;

const GLIDE_ID = 'acc-col-glide';
/** A removed column's fade: the project's quick exit, gone before its neighbors settle. */
const GHOST_MS = 150;

/** A removed column's cells, copied where they stand (mid-glide included), in its scroller's content coordinates. */
type Ghost = { key: string; cells: HTMLElement[] };

function ghostsOf(table: HTMLTableElement, keys: readonly string[]): Ghost[] {
  const scroller = table.parentElement;
  if (!scroller || !keys.length) return [];
  const box = scroller.getBoundingClientRect();
  return keys.map((key) => ({
    key,
    cells: cellsOf(table, key).map((cell) => {
      const r = cell.getBoundingClientRect();
      const cs = getComputedStyle(cell);
      const copy = document.createElement('div');
      copy.className = cell.className;
      copy.append(...Array.from(cell.cloneNode(true).childNodes));
      copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
      Object.assign(copy.style, {
        position: 'absolute',
        left: `${r.left - box.left + scroller.scrollLeft}px`,
        top: `${r.top - box.top + scroller.scrollTop}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
        margin: '0',
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: cs.verticalAlign === 'top' ? 'flex-start' : 'center',
        justifyContent: /right|end/.test(cs.textAlign) ? 'flex-end' : 'flex-start',
        padding: cs.padding,
        overflow: 'hidden',
        whiteSpace: 'nowrap',
      });
      return copy;
    }),
  }));
}

/** Fades the copies of the removed columns in place, clipped to the table's new width, then drops them. */
function playGhosts(table: HTMLTableElement, ghosts: readonly Ghost[], easing: string): HTMLElement | null {
  const scroller = table.parentElement;
  if (!scroller || !ghosts.length) return null;
  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.setAttribute('data-col-ghost', '');
  Object.assign(layer.style, { position: 'absolute', left: '0', top: '0', width: `${scroller.scrollWidth}px`, height: '100%', overflow: 'hidden', pointerEvents: 'none' });
  for (const g of ghosts) layer.append(...g.cells);
  scroller.append(layer);
  const fade = layer.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: GHOST_MS, easing, fill: 'forwards' });
  if (!fade) {
    layer.remove();
    return null;
  }
  fade.onfinish = () => layer.remove();
  fade.oncancel = () => layer.remove();
  return layer;
}

/** Each drawn column's start, px from the table's start (its header cell's box, any glide in flight included). */
function columnStarts(table: HTMLTableElement): Map<string, number> {
  const origin = table.getBoundingClientRect().left;
  const out = new Map<string, number>();
  table.querySelectorAll<HTMLElement>(':scope > thead > tr > th[data-col]').forEach((th) => {
    out.set(th.dataset.col!, th.getBoundingClientRect().left - origin);
  });
  return out;
}

const cellsOf = (table: HTMLTableElement, key: string) =>
  Array.from(table.querySelectorAll<HTMLElement>(':scope > :is(thead, tbody) > tr > [data-col]')).filter(
    (cell) => cell.dataset.col === key,
  );

/** Scrolls the table's scroller so column `key` shows whole, with the card's edge room after it. */
function bringIntoView(table: HTMLTableElement, key: string, reduce: boolean) {
  const scroller = table.parentElement;
  const th = Array.from(table.querySelectorAll<HTMLElement>(':scope > thead > tr > th[data-col]')).find((c) => c.dataset.col === key);
  if (!scroller || !th || scroller.scrollWidth <= scroller.clientWidth + 1) return;
  const box = scroller.getBoundingClientRect();
  const cell = th.getBoundingClientRect();
  const cs = getComputedStyle(scroller);
  const start = box.left + (parseFloat(cs.paddingLeft) || 0);
  const end = box.right - (parseFloat(cs.paddingRight) || 0);
  const delta = cell.right > end ? cell.right - end : cell.left < start ? cell.left - start : 0;
  if (Math.abs(delta) < 1) return;
  scroller.scrollTo?.({ left: scroller.scrollLeft + delta, behavior: reduce ? 'auto' : 'smooth' });
}

export function useColumnPick(
  table: HTMLTableElement | null,
  shown: readonly string[],
  ready: boolean,
  reduce: boolean,
): { pick: (next: readonly string[], mark?: boolean) => void; picked: ReadonlySet<string> } {
  const before = useRef<{ from: string; starts: Map<string, number>; added: string[]; ghosts: Ghost[] } | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const timers = useRef(new Map<string, number>());
  const ghostLayer = useRef<HTMLElement | null>(null);
  const sig = shown.join(',');

  useEffect(() => {
    const live = timers.current;
    return () => {
      live.forEach((t) => window.clearTimeout(t));
      live.clear();
      ghostLayer.current?.remove();
    };
  }, []);

  const pick = useCallback(
    (next: readonly string[], mark = true) => {
      if (!table) return;
      const starts = columnStarts(table);
      const added = next.filter((k) => !starts.has(k));
      const leaving = reduce ? [] : [...starts.keys()].filter((k, i) => i > 0 && !next.includes(k));
      before.current = { from: [...starts.keys()].join(','), starts, added, ghosts: ghostsOf(table, leaving) };
      if (!mark || !added.length) return;
      setPicked((prev) => new Set([...prev, ...added]));
      for (const key of added) {
        window.clearTimeout(timers.current.get(key));
        timers.current.set(
          key,
          window.setTimeout(() => {
            timers.current.delete(key);
            setPicked((prev) => {
              if (!prev.has(key)) return prev;
              const out = new Set(prev);
              out.delete(key);
              return out;
            });
          }, ACC_COLUMN_PICKED_MS),
        );
      }
    },
    [table, reduce],
  );

  useLayoutEffect(() => {
    const snap = before.current;
    if (!snap || !ready || !table) return;
    before.current = null;
    const drawn = Array.from(table.querySelectorAll<HTMLElement>(':scope > thead > tr > th[data-col]'), (th) => th.dataset.col);
    if (drawn.join(',') === snap.from) return;
    table.getAnimations?.({ subtree: true }).forEach((a) => a.id === GLIDE_ID && a.cancel());
    const starts = columnStarts(table);
    const first = snap.added.find((k) => starts.has(k));
    if (first) bringIntoView(table, first, reduce);
    if (reduce) return;
    const easing = `cubic-bezier(${ACC_EASE_GLIDE.join(',')})`;
    ghostLayer.current?.remove();
    ghostLayer.current = playGhosts(table, snap.ghosts.filter((g) => !starts.has(g.key)), easing);
    for (const [key, x] of starts) {
      const was = snap.starts.get(key);
      if (was === undefined || Math.abs(was - x) < 0.5) continue;
      for (const cell of cellsOf(table, key)) {
        const glide = cell.animate?.([{ transform: `translateX(${was - x}px)` }, { transform: 'none' }], { duration: PIN_GLIDE_MS, easing });
        if (glide) glide.id = GLIDE_ID;
      }
    }
  }, [ready, sig, table, reduce]);

  return { pick, picked };
}

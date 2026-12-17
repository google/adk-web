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
 * React commit bridge for connected card grid reflow choreography (`gridReflow.ts`): uses `getSnapshotBeforeUpdate`
 * (synchronously before React mutates the DOM) to capture every card's live rendered box and receding clone, then
 * plays the synchronized spring reflow in `componentDidUpdate` before the browser paints.
 *
 * Pure card reorders (same item set, order changed only) are skipped so `useReorder` keeps full ownership of drag and
 * keyboard reorder glides.
 */
import React from 'react';
import {
  captureGridReflow,
  disposeGridReflow,
  playGridReflow,
  type GridReflowItem,
  type GridReflowSnapshot,
} from '../core/motion/gridReflow.ts';

export interface GridReflowMotionProps {
  /** Positioned grid/board host (`<ul>` or `[data-acc-columns]`). */
  readonly hostRef: React.RefObject<HTMLElement | null>;
  /** Outer height shell wrapping `hostRef` so row wraps/removals glide vertically without stretching grid rows. */
  readonly shellRef: React.RefObject<HTMLElement | null>;
  /** Ordered item keys currently rendered inside `hostRef`. */
  readonly ids: readonly string[];
  /** Layout signature covering fills, spans, and rowSpans (excluding pure edit-mode ghost toggles). */
  readonly layoutSig: string;
  /** True while pointer drag reorder is active (`useReorder` owns all motion). */
  readonly dragging: boolean;
  /** True while pointer drag resizing a card (`CardResizeHandle`) for snappier spring settling. */
  readonly fast?: boolean;
  /** Honor `prefers-reduced-motion`. */
  readonly reduce: boolean;
  /** Queries the current trackable items inside `hostRef`. */
  readonly queryItems: (host: HTMLElement) => readonly GridReflowItem[];
}

function sameItemSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}

function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export class GridReflowMotion extends React.Component<GridReflowMotionProps> {
  getSnapshotBeforeUpdate(prev: GridReflowMotionProps): GridReflowSnapshot | null {
    if (this.props.dragging || prev.dragging) return null;
    const host = this.props.hostRef.current;
    if (!host || host.hasAttribute('data-acc-held')) return null;

    const idsSetSame = sameItemSet(prev.ids, this.props.ids);
    const orderSame = sameOrder(prev.ids, this.props.ids);
    const layoutChanged = prev.layoutSig !== this.props.layoutSig;

    // Pure reorder (same cards, different order — drag drop or keyboard reorder): leave to `useReorder`.
    if (idsSetSame && !orderSame) return null;
    // Nothing structural changed (e.g. data tick, focus change, hover, edit-mode toggle with preserved layout).
    if (idsSetSame && !layoutChanged) return null;

    return captureGridReflow(host, this.props.shellRef.current, this.props.queryItems);
  }

  componentDidUpdate(_prev: GridReflowMotionProps, _state: unknown, snap: GridReflowSnapshot | null): void {
    const host = this.props.hostRef.current;
    if (this.props.dragging) {
      disposeGridReflow(host, this.props.shellRef.current, this.props.queryItems);
      return;
    }
    if (!snap || !host) return;
    playGridReflow(host, this.props.shellRef.current, snap, this.props.queryItems, {
      reduce: this.props.reduce,
      fast: this.props.fast,
    });
  }

  componentWillUnmount(): void {
    disposeGridReflow(this.props.hostRef.current, this.props.shellRef.current, this.props.queryItems);
  }

  render(): null {
    return null;
  }
}

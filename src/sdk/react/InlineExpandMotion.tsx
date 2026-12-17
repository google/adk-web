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
 * React commit bridge for fluid inline vertical expansion and collapse (`inlineExpand.ts`):
 * captures pre-commit shell height, scroll context, and inert departing clones in `getSnapshotBeforeUpdate` right
 * before React mutates the DOM, then plays the synchronized height glide and opacity cascade in `componentDidUpdate`
 * before the browser paints.
 *
 * Initial mount and `resetKey` changes (filter, search, sort, tab switch) never animate; only genuine inline
 * expansion/collapse transitions animate.
 */
import React from 'react';
import {
  captureInlineExpand,
  disposeInlineExpand,
  playInlineExpand,
  type InlineExpandItem,
  type InlineExpandSnapshot,
} from '../core/motion/inlineExpand.ts';

export interface InlineExpandMotionProps {
  /** Container element whose height smoothly glides on inline expand/collapse (e.g., `CardStack` `<ul>` or `[data-acc-scrollx]`). */
  readonly shellRef: React.RefObject<HTMLElement | null>;
  /** Optional closing element inside `shellRef` pinned to `bottom: 0` during flight (e.g., `CardStackShowMoreCard` slot). */
  readonly tailRef?: React.RefObject<HTMLElement | null>;
  /** Optional container hosting inert departing clones during collapse; defaults to `shellRef` (or `.custom-scrollbar-content` for tables). */
  readonly ghostHostRef?: React.RefObject<HTMLElement | null>;
  /** Ordered item keys currently rendered inside the stack or table. */
  readonly ids: readonly string[];
  /**
   * Optional pagination trigger value (e.g. `extra` or `shown`). When provided, transitions fire strictly when
   * `trigger` changes with the same `resetKey` (preventing unrelated item deletes from playing pagination motion).
   * When omitted, transitions fire whenever `ids.length` changes while preserving the leading prefix.
   */
  readonly trigger?: string | number | boolean;
  /** Optional filter/search/sort key: changes skip inline expand motion so filtered results settle immediately. */
  readonly resetKey?: string;
  /** Explicit reduced-motion override; falls back to live `prefersReducedMotion()`. */
  readonly reduce?: boolean;
  /** Smoothly anchor the enclosing section top into view on collapse when scrolled past it (default true). */
  readonly anchorOnCollapse?: boolean;
  /** Queries the rendered item elements inside `shellRef`. */
  readonly queryItems: (shell: HTMLElement) => readonly InlineExpandItem[];
}

function sharesPrefix(a: readonly string[], b: readonly string[]): boolean {
  const min = Math.min(a.length, b.length);
  if (min === 0) return true;
  for (let i = 0; i < min; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export class InlineExpandMotion extends React.Component<InlineExpandMotionProps> {
  // React detaches earlier sibling refs (`shellRef`) before calling `componentWillUnmount`, so retain the last bound shell.
  private lastShell: HTMLElement | null = null;

  componentDidMount(): void {
    this.lastShell = this.props.shellRef.current;
  }

  getSnapshotBeforeUpdate(prev: InlineExpandMotionProps): InlineExpandSnapshot | null {
    if (prev.resetKey !== this.props.resetKey) return null;
    const shell = this.props.shellRef.current;
    if (!shell) return null;

    if (this.props.trigger !== undefined || prev.trigger !== undefined) {
      if (prev.trigger === this.props.trigger) return null;
    } else {
      if (prev.ids.length === this.props.ids.length) return null;
      if (!sharesPrefix(prev.ids, this.props.ids)) return null;
    }

    const nextKeySet = new Set(this.props.ids);
    const removedKeys = new Set<string>();
    for (const id of prev.ids) {
      if (!nextKeySet.has(id)) removedKeys.add(id);
    }

    return captureInlineExpand(shell, this.props.queryItems(shell), {
      removedKeys,
      tail: this.props.tailRef?.current ?? null,
      ghostHost: this.props.ghostHostRef?.current ?? null,
      anchorOnCollapse: this.props.anchorOnCollapse,
    });
  }

  componentDidUpdate(_prev: InlineExpandMotionProps, _state: unknown, snap: InlineExpandSnapshot | null): void {
    const shell = this.props.shellRef.current;
    if (shell) this.lastShell = shell;
    if (!snap || !shell) return;
    playInlineExpand(shell, snap, this.props.queryItems(shell), {
      tail: this.props.tailRef?.current ?? null,
      reduce: this.props.reduce,
      anchorOnCollapse: this.props.anchorOnCollapse,
    });
  }

  componentWillUnmount(): void {
    const shell = this.props.shellRef.current ?? this.lastShell;
    this.lastShell = null;
    if (!shell) return;
    disposeInlineExpand(shell, this.props.queryItems(shell));
  }

  render(): null {
    return null;
  }
}

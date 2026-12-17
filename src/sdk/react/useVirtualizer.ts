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


import { useLayoutEffect, useState, useSyncExternalStore, type CSSProperties, type RefCallback } from 'react';
import { createVirtualizer, type VirtualAlign, type VirtualItem, type Virtualizer, type VirtualizerOptions } from '../core/lists/virtualizer.ts';
import { styleObject } from './reactProps.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';

/**
 * `createVirtualizer` options as plain values: React re-renders pass the newest. `key` should name the row's data
 * (`(index) => rows[index].id`), so measured sizes follow rows across a sort; `scrollTarget` and `scheduler` are
 * fixed at mount.
 */
export interface UseVirtualizerOptions extends Omit<VirtualizerOptions, 'count' | 'lanes' | 'scrollMargin' | 'keep'> {
  count: number;
  lanes?: number;
  scrollMargin?: number;
  keep?: readonly number[];
}

export interface UseVirtualizerResult {
  items: readonly VirtualItem[];
  /** The scroller's callback ref. Named without `Ref` so the React compiler lint never reads the result as a ref. */
  scroller: RefCallback<HTMLElement>;
  /**
   * A rendered cell's callback ref; pass its index (and spread `rowProps(index)` so `data-index` follows it). On a
   * listbox option, hand it to `optionProps(key, meta, { ref: measure(index) })`, which composes it with its own.
   */
  measure(index: number): RefCallback<HTMLElement>;
  rowProps(index: number): Record<string, string>;
  itemStyle(item: VirtualItem): CSSProperties;
  spacerStyle: CSSProperties;
  scrollToIndex(index: number, init?: { align?: VirtualAlign; behavior?: ScrollBehavior }): void;
  virtualizer: Virtualizer;
}

function createKit(initial: UseVirtualizerOptions) {
  let options = initial;
  // A live view of the props: core reads each option when it needs it, so a changed overscan, gap, maxSize,
  // keepFocused or endThreshold applies on the next update without a remount.
  const live: VirtualizerOptions = {
    count: () => options.count,
    estimate: (index) => options.estimate(index),
    key: (index) => options.key?.(index) ?? String(index),
    lanes: () => options.lanes ?? 1,
    scrollMargin: () => options.scrollMargin ?? 0,
    keep: () => options.keep ?? [],
    onEnd: () => options.onEnd?.(),
    get overscan() {
      return options.overscan;
    },
    get horizontal() {
      return options.horizontal;
    },
    get gap() {
      return options.gap;
    },
    get keepFocused() {
      return options.keepFocused;
    },
    get endThreshold() {
      return options.endThreshold;
    },
    get maxSize() {
      return options.maxSize;
    },
    initialViewport: initial.initialViewport,
    scrollTarget: initial.scrollTarget,
    scheduler: initial.scheduler,
  };
  const virtualizer = createVirtualizer(live);
  // One ref per rendered index, dropped when its element goes, so scrolling a million rows keeps only the rows shown.
  const measures = new Map<number, RefCallback<HTMLElement>>();
  let unbind: (() => void) | null = null;
  const scrollerRef: RefCallback<HTMLElement> = (el) => {
    unbind?.();
    unbind = el ? virtualizer.bind(el) : null;
  };
  return {
    virtualizer,
    scrollerRef,
    setOptions(next: UseVirtualizerOptions) {
      const changed =
        next.count !== options.count ||
        next.lanes !== options.lanes ||
        next.scrollMargin !== options.scrollMargin ||
        next.keep !== options.keep ||
        next.gap !== options.gap ||
        next.horizontal !== options.horizontal ||
        next.maxSize !== options.maxSize ||
        next.overscan !== options.overscan ||
        next.keepFocused !== options.keepFocused ||
        next.endThreshold !== options.endThreshold;
      options = next;
      // A full layout when the shape changed; otherwise only a check of the rendered keys, which notifies only when a
      // sort or filter moved them (cheap, and never loops on a key function that is new every render).
      if (changed) virtualizer.refresh();
      else virtualizer.sync();
    },
    measureRef(index: number) {
      let ref = measures.get(index);
      if (!ref) {
        // A ref forwarder (the kit Tooltip clones its child with its own ref) may call the ref with null, or with a
        // new element, instead of running the cleanup it was given: stop the old watch first either way.
        let teardown: (() => void) | undefined;
        const created: RefCallback<HTMLElement> = (el) => {
          teardown?.();
          if (!el) return undefined;
          const stop = virtualizer.measure(el, index);
          let done = false;
          const own = () => {
            if (done) return;
            done = true;
            if (teardown === own) teardown = undefined;
            stop();
            if (measures.get(index) === created) measures.delete(index);
          };
          teardown = own;
          return own;
        };
        ref = created;
        measures.set(index, ref);
      }
      return ref;
    },
    measureCount: () => measures.size,
    destroy() {
      unbind?.();
      virtualizer.destroy();
    },
  };
}

/** A virtual list or grid in React: render `items` absolutely inside a spacer of `spacerStyle`, in the scroller. */
export function useVirtualizer(options: UseVirtualizerOptions): UseVirtualizerResult {
  const [kit] = useState(() => createKit(options));
  useLayoutEffect(() => {
    kit.setOptions(options);
  });
  const { virtualizer } = kit;
  const items = useSyncExternalStore(virtualizer.subscribe, virtualizer.items, virtualizer.items);
  useDestroyOnUnmount(kit.destroy);
  return {
    items,
    scroller: kit.scrollerRef,
    measure: kit.measureRef,
    rowProps: (index) => virtualizer.rowAttrs(index),
    itemStyle: (item) => styleObject(virtualizer.itemStyle(item)),
    spacerStyle: styleObject(virtualizer.spacerStyle()),
    scrollToIndex: (index, init) => virtualizer.scrollToIndex(index, init),
    virtualizer,
  };
}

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
 * A card lifted whole (the Key metrics' drag, which other cards share rather than collapsing): a copy of the card's DOM as it was at the
 * lift, for the drag's float. Its canvases carry their pixels, it has no ids outside SVG defs (the float is aria-hidden
 * and inert; a gradient a mark points at keeps its id), and every element whose corners come from its place in a
 * connected group (`rounded-ss-small`, `lg:rounded-ee-card` and the like) drops those classes for the card corner all
 * round. `lift` morphs those corners from the slot's to the card corner; `land` morphs them to the source's at rest,
 * its landing slot's, over the float's glide.
 */

const CORNER_PROPS = ['borderStartStartRadius', 'borderStartEndRadius', 'borderEndStartRadius', 'borderEndEndRadius'] as const;

/** An element's four corner radii as the browser resolves them (logical longhands). */
const radiiOf = (el: Element): Keyframe => {
  const cs = getComputedStyle(el);
  return Object.fromEntries(CORNER_PROPS.map((k) => [k, cs[k]]));
};

/** A connected group's corner class at any breakpoint. */
const GROUP_CORNER = /(?:^|:)rounded-(?:ss|se|es|ee)-/;

export interface LiftedCopy {
  /** The copy, for the float. */
  root: HTMLElement;
  /** Once the copy is in the document: its corners go from the slot's to the card corner. */
  lift: (ms: number, easing: string) => void;
  /** On the drop, once the source has its landing slot's classes: the copy's corners go to them. */
  land: (ms: number, easing: string) => void;
}

export function liftedCopyOf(source: HTMLElement): LiftedCopy {
  const root = source.cloneNode(true) as HTMLElement;
  // A copied canvas is blank: draw each one's bitmap into its copy.
  const canvases = source.querySelectorAll('canvas');
  root.querySelectorAll('canvas').forEach((copy, i) => {
    const from = canvases[i];
    if (!from) return;
    copy.width = from.width;
    copy.height = from.height;
    try {
      copy.getContext('2d')?.drawImage(from, 0, 0);
    } catch {
      /* a canvas that can't be read stays blank */
    }
  });
  // Pair each element with its source (the copy keeps the structure), before anything changes in the copy.
  const sources = [source, ...source.querySelectorAll<HTMLElement>('*')];
  const copies = [root, ...root.querySelectorAll<HTMLElement>('*')];
  for (const el of copies) if (el.id && !el.closest('defs')) el.removeAttribute('id');
  const pairs = copies.flatMap((copy, i) => {
    const corners = [...copy.classList].filter((c) => GROUP_CORNER.test(c));
    const from = sources[i];
    if (!corners.length || !from) return [];
    const was = radiiOf(from);
    copy.classList.remove(...corners);
    // The morphs are this module's: no CSS transition doubles them.
    copy.style.transition = 'none';
    return [{ copy, from, was }];
  });
  const animate = (el: HTMLElement, frames: Keyframe[], ms: number, easing: string) => {
    if (typeof el.animate === 'function') el.animate(frames, { duration: ms, easing, fill: 'forwards' });
  };
  return {
    root,
    lift: (ms, easing) => pairs.forEach(({ copy, was }) => animate(copy, [was, radiiOf(copy)], ms, easing)),
    land: (ms, easing) =>
      pairs.forEach(({ copy, from }) => {
        const shown = radiiOf(copy);
        copy.getAnimations?.().forEach((a) => a.cancel());
        // The source's corners at rest, with its own corner transition skipped to its end.
        from.style.transition = 'none';
        const rest = radiiOf(from);
        from.style.removeProperty('transition');
        animate(copy, [shown, rest], ms, easing);
      }),
  };
}

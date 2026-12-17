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
 * Things that change places glide there (e.g. Compare's Swap). A control that reorders by
 * changing the URL gives the page no press to measure from, so the order landed in one frame. The one place React lets a
 * component read the page before a commit moves the DOM is a class's `getSnapshotBeforeUpdate`; both parts here use it.
 *
 * - `AccBeforeCommit`: calls `read` with the old value before React commits a render whose `watch` changed (the connected
 *   columns' owner captures its cards' places there, then glides them itself).
 * - `AccFlipGroup`: glides each child marked `data-acc-flip="<key>"` from where the key was drawn to where it is drawn
 *   now, on the compositor spring (320ms, the Key metrics' glide, `accGridMoveFrames`), when `flipKey` changes. The key
 *   may move to another element (Compare's baseline chip names whichever run is first): the element that holds it now
 *   starts from the place the key had. Earlier places pass over later ones, so the run taking the first place leads. A
 *   child also marked `data-acc-flip-fade` is a tinted pill or a line of text whose words change with the order (a chip
 *   that now names the other run): it fades in where it lands instead of travelling, on the same clock, because two
 *   such pills crossing show one through the other (measured on Compare's chips). A newer move starts again
 *   from where the glide in flight is drawn. Reduced motion: nothing moves or fades.
 */
import React from 'react';
import { ACC_SPRING_MS, ACC_SPRING_STEPS, springPositionAt } from '../../../ui/shared/motion.ts';
import { settle } from './StatusGrid.tsx';

/** The id of a flip's glide, so a newer move can find and replace it. */
const FLIP = 'acc-flip';

/** `accGridMoveFrames` for a glide, or for a fade the same spring as opacity (55% by 75ms, 88% by 150ms), in place. */
const flipFrames = (dx: number, dy: number, fade: boolean): Keyframe[] =>
  Array.from({ length: ACC_SPRING_STEPS + 1 }, (_, i) => {
    const p = i === ACC_SPRING_STEPS ? 1 : springPositionAt((i / ACC_SPRING_STEPS) * ACC_SPRING_MS);
    if (fade) return { offset: i / ACC_SPRING_STEPS, opacity: p };
    const x = dx * (1 - p);
    const y = dy * (1 - p);
    return { offset: i / ACC_SPRING_STEPS, transform: Math.abs(x) < 0.01 && Math.abs(y) < 0.01 ? 'none' : `translate(${x}px, ${y}px)` };
  });

type FlipTag = 'div' | 'ul' | 'span';

export type FlipGroupProps = {
  /** The order the children show (their keys joined): a change glides them. */
  flipKey: string;
  reduce: boolean;
  as?: FlipTag;
  children: React.ReactNode;
} & Omit<React.HTMLAttributes<HTMLElement>, 'children'>;

type Places = Map<string, DOMRect>;

export class FlipGroup extends React.Component<FlipGroupProps, object, Places | null> {
  private root = React.createRef<HTMLElement>();

  private items(): HTMLElement[] {
    return [...(this.root.current?.querySelectorAll<HTMLElement>('[data-acc-flip]') ?? [])];
  }

  getSnapshotBeforeUpdate(prev: Readonly<FlipGroupProps>): Places | null {
    if (prev.flipKey === this.props.flipKey || this.props.reduce) return null;
    return new Map(this.items().map((el) => [el.dataset.accFlip ?? '', el.getBoundingClientRect()]));
  }

  componentDidUpdate(_prev: Readonly<FlipGroupProps>, _state: object, before: Places | null) {
    if (!before) return;
    const items = this.items();
    items.forEach((el, place) => {
      el.getAnimations?.().find((a) => a.id === FLIP)?.cancel();
      const from = before.get(el.dataset.accFlip ?? '');
      if (!from || typeof el.animate !== 'function') return settle(el);
      const to = el.getBoundingClientRect();
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return settle(el);
      el.style.position = 'relative';
      el.style.zIndex = String(items.length - place);
      const glide = el.animate(flipFrames(dx, dy, el.hasAttribute('data-acc-flip-fade')), { duration: ACC_SPRING_MS, easing: 'linear', id: FLIP });
      glide.onfinish = () => settle(el);
    });
  }

  render() {
    const { as: Tag = 'div', flipKey: _flipKey, reduce: _reduce, children, ...rest } = this.props;
    return React.createElement(Tag, { ...rest, ref: this.root }, children);
  }
}

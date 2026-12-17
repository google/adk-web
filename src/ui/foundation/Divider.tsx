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

import React from 'react';

const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

type DividerProps = React.HTMLAttributes<HTMLHRElement>;

/**
 * A divider drawn on a row or block as its `::before` layer, so it takes no room: the hairline on the element's
 * bottom (`DIVIDER_BELOW`) or top (`DIVIDER_ABOVE`) edge, across the element. A divider spans exactly the content,
 * and so do a table row's text and line; its hover or selected fill reaches 8px past them.
 * `acc-line-below` / `acc-line-above` name the edge, so a lit row beside the line hides it (see
 * index.css: a row's highlight covers the hairlines it touches).
 */
const DIVIDER_RULE =
  "relative before:pointer-events-none before:absolute before:inset-x-0 before:h-px before:bg-ui-on-surface-low before:content-['']";
export const DIVIDER_BELOW = `${DIVIDER_RULE} before:bottom-0 acc-line-below`;
export const DIVIDER_ABOVE = `${DIVIDER_RULE} before:top-0 acc-line-above`;
/**
 * The same divider on a table row (`<tr>`), drawn by the row's own background image: a `::before` on a row becomes a
 * phantom first column in a `table-fixed` table (Chrome).
 * A table's lines run only between two body rows: a head row takes
 * none, `TR_DIVIDER_BELOW` draws nothing on the table's last row (the last `<tbody>`'s last row, so a table that gives
 * each row its own `<tbody>` keeps the lines between them), and `TR_DIVIDER_ABOVE` nothing on its first.
 * A lit row (hover, press, keyboard focus, a selected, open, landed or spot fill) hides the line under it and the one
 * over it.
 */
const TR_DIVIDER_RULE =
  '[background-image:linear-gradient(var(--sys-color-on-surface-low),var(--sys-color-on-surface-low))] bg-no-repeat [background-size:100%_1px]';
export const TR_DIVIDER_BELOW = `${TR_DIVIDER_RULE} [background-position:0_100%] [tbody:last-of-type>&:last-child]:[background-image:none] acc-line-below`;
export const TR_DIVIDER_ABOVE = `${TR_DIVIDER_RULE} [background-position:0_0] [tbody:first-of-type>&:first-child]:[background-image:none] acc-line-above`;
/**
 * On a `<table>`: its first cell's left padding and its last cell's right padding are 0, so the cell text starts and
 * ends on the row's edges and the row's line spans exactly the content (its fill reaches 8px past, `.acc-tr`).
 */
export const TABLE_FLUSH_ENDS = '[&>*>tr>*:first-child]:!pl-0 [&>*>tr>*:last-child]:!pr-0';

/**
 * A Material Design Divider. A thin line of separation between content.
 * Always a 1px, full-width "stretch" divider in the On Surface Low color.
 * https://m3.material.io/components/divider/overview
 */
export const Divider = React.forwardRef<HTMLHRElement, DividerProps>(
  ({ className, style: customStyle, ...props }, ref) => {
    const style: React.CSSProperties = {
      height: '1px',
      width: '100%',
      // Color: On Surfaces / On Surface Low (rgba(0,0,0,0.08) light).
      backgroundColor: 'var(--sys-color-on-surface-low)',
    };

    return (
      <hr
        ref={ref}
        className={cn(
          'border-none w-full',
          className
        )}
        style={{ ...style, ...customStyle }}
        {...props}
      />
    );
  }
);

Divider.displayName = 'Divider';

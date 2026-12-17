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
 * Hover cards and hover menus: what stands behind a figure, a name, a cell or a stage. The page's rules for them live in
 * `accHover.ts`: a surface opens at once, in its final state; one
 * shows at a time, and moving to the next hands off in the same frame, gliding from where the last one showed when the
 * two are neighbours; leaving waits 100ms, then fades 100ms; a scroll, a resize, Escape or a press takes it down at once.
 * This file is the React side: `useAccHover` (a host's open state), `AccHoverFloat` (the placed, gliding frame),
 * `AccHoverCard` (a header, then a body of text or bullets), `AccHoverSkeleton` (while a card's data is on its way) and
 * `useAccHoverMenu` (a UI kit menu that opens on a rest).
 *
 * Every hover card's frame is `ACC_HOVER_CARD`: the float surface, 12px corners and 16px on every side, 8px under its
 * anchor (above it when the window has no room under it), 8px from the window's edges.
 */
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { usePresence } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { cancelPendingOpen, isHoverQuiet, openWhenPointerMoves } from '../../tooltip/hoverQuiet.ts';
import { bindLayer } from '../../../sdk/core/popups/bindLayer.ts';
import { hoverCardPreset } from '../../../sdk/core/popups/presets.ts';
import { ACC_PAGE_ABOUT_FACT_JOIN } from '../../../copy.ts';
import { SDK_HOVER_BODY_ICON } from '../../../copy/sdkHover.ts';
import { sdkWarn } from '../../../sdk/core/kernel/dev.ts';
import { isComposing } from '../../../sdk/core/kernel/events.ts';
import { smoothCornersFor } from '../../../styles/cornerSmoothing.ts';
import { ACC_FLOAT_SURFACE } from '../elevation.ts';
import { ACC_TEXT_ACTION_BOX } from '../hoverInk.ts';
import { VIZ_INK } from '../dataviz/viz.ts';
import { SkeletonBone } from '../../feedback/Skeleton.tsx';
import { createKeyCounter } from '../listKey.ts';
import {
  ACC_HOVER_EASE,
  ACC_HOVER_EXIT_MS,
  ACC_HOVER_GRACE_MS,
  ACC_HOVER_HANDOFF_MS,
  hoverExitOf,
  hoverReducedMotion,
  accHoverSurfaceOf,
  claimAccHover,
  dropAccHover,
  forgetAccHover,
  hideAccHover,
  placeAccHover,
  releaseAccHover,
  takeAccHoverTravel,
  travelAccHover,
  unplaceAccHover,
  whenAccHoverGone,
  type HoverEdge,
} from './hover.ts';

/** Time to cross from the anchor onto its hover card, so the hover card can be hovered (WCAG 1.4.13). */
export const ACC_HOVER_CLOSE_MS = ACC_HOVER_GRACE_MS;
/** The hover card hangs 8px under its anchor and keeps 8px from the window's edges. */
const GAP = 8;
/**
 * The element each placed float hangs from. Its Escape layer nests under the anchor's layer, so a dialog or sheet the
 * anchor sits in counts the portaled float as its own: focus, Tab, scroll and inert.
 */
const floatAnchors = new WeakMap<HTMLElement, Element>();

/**
 * Keyboard focus, not a press: only it opens a hover card on focus, as a hover or a rest does (the lifecycle's stages
 * and rows, the demo journey's dots). False where the selector is unknown.
 */
export const focusVisible = (el: Element) => {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false;
  }
};

/**
 * The float layer every hover card portals on: the menus' and the header filter's (40000), over a dialog or sheet (30000)
 * and the navigation rail (20000), under a tooltip (99999). A card opened from inside a dialog shows over it; on the page it stands where it stood.
 */
export const ACC_HOVER_LAYER = 'z-[40000]';

/** A hover card's text: Body S in ink. The frame sets it, so a card's lines take no type class. */
const ACC_HOVER_TEXT = 'body-small text-ui-on-surface';

/**
 * The frame of every hover card, and of the map's agent card: the float surface, UI kit medium corners (12px, the step
 * cards take by default) and 16px on every side, and the card's text, Body S in ink.
 * A host adds its width and the anatomy's parts below, never padding, corners or a type size of its own.
 * Not for a tooltip (the map square's keeps the tooltip's compact frame) or a menu-framed card whose rows carry the
 * highlight.
 */
export const ACC_HOVER_CARD = `${ACC_FLOAT_SURFACE} rounded-medium p-4 ${ACC_HOVER_TEXT}`;

/**
 * A row inside a float (a menu, a hover menu, a hover card): the UI kit menu row's 8px corners (`MenuItem`), so rows in
 * every float match, and an 8px inset keeps them close to concentric in the float's 12px. Rows in a page keep
 * `ACC_ROW_SHAPE` (12px).
 */
export const ACC_FLOAT_ROW_SHAPE = 'rounded-small';

// ── The anatomy: header, body, action ─────────────────────────────────────────────────
// Every hover card has a consistent layout with a header, body, and CTA, with few text styles and a body smaller than the
// header. So every hover card is built from the parts below, in this order, and sets no type size of its own:
//   header  `AccHoverHeader`: the title in Emphasized Body M; an optional subtitle (a meta line) under it and any status
//           at the title line's end in Body S muted
//   body    `AccHoverBody`, 12px under the header: the frame's Body S in ink, secondary words muted (`ACC_HOVER_MUTED`).
//           Plain text only: lines, or `HoverBullets` when it lists facts. Never label | value rows, never icons or
//           glyphs in body text (a global rule for the UI SDK), and no footnote under it: a header, an occasional
//           subtitle, then the body text (`src/sdk/docs/patterns-hover-card.md`). The one table/diagram left is the
//           agents table's Stage card (`LifecycleMini`).
//   action  `AccHoverFoot` holding at most two non-redundant `AccHoverAction`s: the primary first, on the gray pill
//           (`primary`), 16px under the body and on the frame's padding; then at most one quiet text action. Never add a second
//           action that duplicates an action already inside the primary action's modal or destination. A foot of
//           quiet actions only centres their label line 16px under the body and 16px over the card's edge.
// Three text styles in all: the title, the text and the action. Lines of one part sit 4px apart, blocks in a body 8px.
// The gaps are inline styles, not classes: a hover card mounts on a hover, and the runtime Tailwind styles a class it has
// not seen yet a frame late.

/** Secondary words in a hover card (a meta line, a row's label, a supporting line): the same Body S, muted. */
export const ACC_HOVER_MUTED = 'text-ui-on-surface-variant';
/** A hover card's title: Emphasized Body M in ink, one step over its Body S, on every card. */
export const ACC_HOVER_TITLE = 'body-medium-emphasized text-ui-on-surface';

/**
 * The anatomy's gaps, px: `line` between the lines of one part (a title and its meta, a body's lines), `block` between a
 * body's blocks (a figure, a chart, its rows), `body` from the header to the body, `action` from the body to the action's
 * label line and from that line to the card's edge (the frame's padding).
 */
const ACC_HOVER_GAP = { line: 4, block: 8, body: 12, action: 16 } as const;

/** An action's label line or glyph box, px: what the foot centres its controls on. */
const ACTION_LINE = 20;

/**
 * A hover card's header, its first part: the title, alone on its line or with a high-level status at the line's end on
 * its baseline; any meta lines 4px under it (who owns it and where it runs, a team, an address), the
 * first of them the card's subtitle (`data-hover-subtitle`: what the card describes, a window, a run);
 * `lead`, a mark beside the text block, top-aligned (the owner card's avatar). `titleProps` and `metaProps` carry a card's
 * own hooks onto those elements. No control sits in a header.
 */
export const HoverHeader: React.FC<
  {
    title: React.ReactNode;
    meta?: React.ReactNode | readonly React.ReactNode[];
    status?: React.ReactNode;
    lead?: React.ReactNode;
    titleProps?: DataAttributes;
    metaProps?: DataAttributes;
    /** Hooks on the first meta line, the header's subtitle (`data-hover-subtitle`): the SDK pattern names the part. */
    subtitleProps?: DataAttributes;
  } & Omit<React.HTMLAttributes<HTMLDivElement>, 'title' | 'children'> &
    DataAttributes
> = ({ title, meta, status, lead, titleProps, metaProps, subtitleProps, className, ...rest }) => {
  const metas = (Array.isArray(meta) ? meta : [meta]).filter((m) => m !== undefined && m !== null && m !== false && m !== '');
  const titleEl = (
    <span {...titleProps} data-hover-title="" className={cn(ACC_HOVER_TITLE, 'min-w-0 max-w-full break-words')}>
      {title}
    </span>
  );
  const lines = (
    <>
      {status ? (
        <div className="flex w-full min-w-0 items-baseline justify-between gap-4">
          {titleEl}
          <span data-hover-status="" className={cn(ACC_HOVER_MUTED, 'shrink-0 whitespace-nowrap')}>
            {status}
          </span>
        </div>
      ) : (
        titleEl
      )}
      {(() => {
        const keyOf = createKeyCounter();
        return metas.map((m, i) => {
          const base =
            typeof m === 'string' || typeof m === 'number'
              ? String(m)
              : React.isValidElement(m) && m.key != null
                ? String(m.key)
                : 'meta';
          return (
            <span
              key={keyOf(base)}
              {...metaProps}
              {...(i === 0 ? subtitleProps : undefined)}
              data-hover-meta=""
              data-hover-subtitle={i === 0 ? '' : undefined}
              className={cn(ACC_HOVER_MUTED, 'max-w-full break-words')}
            >
              {m}
            </span>
          );
        });
      })()}
    </>
  );
  const column = 'flex min-w-0 flex-col items-start';
  // Without a lead the header is the text column itself: the title is its first child.
  if (!lead)
    return (
      <div {...rest} data-hover-header="" className={cn(column, className)} style={{ gap: ACC_HOVER_GAP.line }}>
        {lines}
      </div>
    );
  return (
    <div {...rest} data-hover-header="" className={cn('flex min-w-0 items-start gap-3', className)}>
      {lead}
      <div className={cn(column, 'grow')} style={{ gap: ACC_HOVER_GAP.line }}>
        {lines}
      </div>
    </div>
  );
};

/** Any icon glyph or inline SVG inside a hover card's body text. */
export const HOVER_BODY_ICON_SELECTOR = '.ui-symbols, .material-symbols-outlined, .material-symbols-rounded, [class*="symbols"], svg';

/**
 * A hover card's body, 12px under its header: lines of the frame's Body S, 4px apart. `blocks` for a body of blocks (a
 * figure, a chart, a list of rows), 8px apart. A line is ink by default and takes `ACC_HOVER_MUTED` when it is secondary.
 * Body text takes no icons, glyphs, or inline SVGs; warns via `sdkWarn` if
 * one mounts outside the Stage card exception (`[data-lifecycle-mini-card]`).
 */
export const HoverBody = React.forwardRef<
  HTMLElement,
  { blocks?: boolean; as?: 'div' | 'ul' } & React.HTMLAttributes<HTMLElement> & DataAttributes
>(({ blocks, as: Tag = 'div', className, style, children, ...rest }, forwarded) => {
  const bodyRef = useRef<HTMLElement | null>(null);
  const setRef = useCallback(
    (el: HTMLElement | null) => {
      bodyRef.current = el;
      if (typeof forwarded === 'function') forwarded(el);
      else if (forwarded) forwarded.current = el;
    },
    [forwarded],
  );
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || el.closest('[data-lifecycle-mini-card]')) return;
    if (el.querySelector(HOVER_BODY_ICON_SELECTOR)) sdkWarn(SDK_HOVER_BODY_ICON);
  });
  return (
    <Tag
      {...rest}
      ref={setRef as never}
      data-hover-body=""
      className={cn('flex min-w-0 flex-col', className)}
      style={{ marginTop: ACC_HOVER_GAP.body, gap: blocks ? ACC_HOVER_GAP.block : ACC_HOVER_GAP.line, ...style }}
    >
      {children}
    </Tag>
  );
});
HoverBody.displayName = 'HoverBody';

/**
 * A hover card's foot, its last part: the action row. Its controls are centred on a 20px line (a text action's label, an
 * icon button's glyph box) that sits 16px under the part above and 16px over the card's edge: a control taller than the
 * line (`control`: the text action's 32px pill by default, an icon button's 36px) overhangs it evenly, into the gap above
 * and into the frame's padding below. The row starts `8 + bearing` px before the content edge: a control's 8px padding
 * plus its first glyph's side bearing on an even step (a cause glyph draws about 2px in,
 * `arrow_forward` 4px, a label none), so the first ink, not its box, sits on the edge the title and the body share;
 * `inset` moves that edge in, to the text column of a header with a lead (the owner card's 32px avatar and its 12px gap).
 * The row ends 8px past the content edge too, so the last control's padding lies in the frame's padding: when an action's
 * label is the card's widest line, it ends on the content edge as the title and the body do.
 * A foot that leads with the primary (`AccHoverAction primary`) draws its pill instead: the gray pill's top sits 16px
 * under the body, its bottom on the frame's padding, its start on the content edge (`bearing` no longer applies), and a
 * lone primary ends on the content edge too, since its fill shows.
 */
export const HoverFoot: React.FC<{ control?: number; bearing?: number; inset?: number } & React.HTMLAttributes<HTMLDivElement> & DataAttributes> = ({
  control = 32,
  bearing = 0,
  inset = 0,
  className,
  style,
  children,
  ...rest
}) => {
  const kids = React.Children.toArray(children).filter(React.isValidElement);
  const isPrimary = (kid: React.ReactElement | undefined) => (kid?.props as { primary?: unknown } | undefined)?.primary === true;
  const filled = isPrimary(kids[0]);
  const overhang = filled ? 0 : (control - ACTION_LINE) / 2;
  return (
    <div
      {...rest}
      data-hover-foot=""
      className={cn('flex items-center', className)}
      style={{
        marginTop: ACC_HOVER_GAP.action - overhang,
        marginBottom: -overhang,
        marginInlineStart: filled ? inset : inset - (8 + bearing),
        marginInlineEnd: isPrimary(kids[kids.length - 1]) ? 0 : -8,
        gap: 8,
        ...style,
      }}
    >
      {children}
    </div>
  );
};

/** The primary's pill: the gray fill and the UI kit small button's sides (icon side 8px, text side 12px). */
const primaryPill = (glyph: boolean): React.CSSProperties => ({
  backgroundColor: 'var(--sys-color-on-surface-low)',
  paddingInlineStart: glyph ? 8 : 12,
  paddingInlineEnd: 12,
});

/**
 * An action in a hover card's foot: the product's quiet text action (`ACC_TEXT_ACTION_BOX`: Body M in ink on a 32px pill,
 * the state layer on hover, the on-surface ring on keyboard focus), an optional 20px glyph, then the label on one line.
 * The same on every card, so a card's action never takes a size of its own.
 *
 * `primary`: the card's main action, first in its foot, on a gray pill, so the primary reads as more pronounced. The same 32px, Body M and
 * glyph; the fill is on-surface-low, translucent ink that reads on the light and the dark float alike (black 8%, white
 * 12%; the empty state's primary fill), with the state layer stacked on it (`ui-state-layer`) and the UI kit small
 * button's sides (8px on the glyph's side, 12px on the label's). Inline, as the parts' gaps are: the card mounts on a
 * hover.
 */
export const HoverAction = React.forwardRef<
  HTMLButtonElement,
  { icon?: string | React.ReactElement<{ size?: number }>; primary?: boolean; children: React.ReactNode } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & DataAttributes
>(({ icon, primary, children, className, style, ...rest }, ref) => (
  <button
    ref={ref}
    type="button"
    {...rest}
    data-hover-action=""
    data-hover-primary={primary ? '' : undefined}
    className={cn(ACC_TEXT_ACTION_BOX, primary && 'ui-state-layer', 'max-w-full whitespace-nowrap', className)}
    style={primary ? { ...primaryPill(!!icon), ...style } : style}
  >
    {icon && (typeof icon === 'string' ? <Icon size={20}>{icon}</Icon> : React.cloneElement(icon, { size: 20 }))}
    <span className="whitespace-nowrap">{children}</span>
  </button>
));
HoverAction.displayName = 'HoverAction';

/**
 * An action in a hover card's foot that goes somewhere: a real link (`<a href>`) with `HoverAction`'s look, the primary
 * on the gray pill or a quiet text action. Use it for a destination (a profile, a page, a mail draft) instead of a
 * button whose press calls `window.open`: the browser then gives the link its own keys, menu and status line.
 */
export const HoverLink = React.forwardRef<
  HTMLAnchorElement,
  { href: string; icon?: string; primary?: boolean; children: React.ReactNode } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'children' | 'href'> &
    DataAttributes
>(({ href, icon, primary, children, className, style, ...rest }, ref) => (
  <a
    ref={ref}
    href={href}
    {...rest}
    data-hover-action=""
    data-hover-primary={primary ? '' : undefined}
    className={cn(ACC_TEXT_ACTION_BOX, primary && 'ui-state-layer', 'max-w-full whitespace-nowrap no-underline', className)}
    style={primary ? { ...primaryPill(!!icon), ...style } : style}
  >
    {icon && <Icon size={20}>{icon}</Icon>}
    <span className="whitespace-nowrap">{children}</span>
  </a>
));
HoverLink.displayName = 'HoverLink';

/** One fact in a body: its words ("343 of 354 agents measured"), and a data attribute that names it for tests and probes. */
export interface HoverBullet {
  text: React.ReactNode;
  /** The list key when `text` is not a string. */
  key?: string;
  attr?: `data-${string}`;
}

/** A bullet's dot, px: 4 across, in muted ink, centred on the first line of its words. */
const BULLET_DOT = 4;
/** From the dot to its words, px: a glyph and its label's 8px. */
const BULLET_GAP = 8;

/**
 * A bullet's dot: 4px in the ink of its parent (muted in a list, the ghost in a skeleton), a capsule drawn round, as
 * Figma draws a radius of half the short side (`cornerSmoothing.ts` `smoothCornersFor`).
 */
const BulletDot: React.FC<{ ink?: string }> = ({ ink = 'currentColor' }) => (
  <span className={ink === 'currentColor' ? undefined : 'shrink-0'} style={{ width: BULLET_DOT, height: BULLET_DOT, ...smoothCornersFor(BULLET_DOT, BULLET_DOT), background: ink }} />
);

const factOf = (item: string | HoverBullet): HoverBullet => (typeof item === 'string' ? { text: item } : item);
const factKey = (b: HoverBullet, i: number) => b.key ?? (typeof b.text === 'string' ? b.text : String(i));

/**
 * A body's facts, as bullet points rather than a table: one bullet per fact, the dot's ink on the content edge the title shares, the words 8px after it in the
 * frame's Body S ink, wrapping under themselves; bullets 4px apart, as a body's lines are. A single fact is a plain line,
 * with no dot. A fact that needs a name says it in its words ("Fleet median: 980 ms"): there is no label column.
 */
export const HoverBullets: React.FC<{ items: readonly (string | HoverBullet)[]; className?: string }> = ({ items, className }) => {
  const facts = items.map(factOf);
  if (facts.length === 0) return null;
  if (facts.length === 1) {
    const [only] = facts;
    return (
      <span {...(only.attr ? { [only.attr]: '' } : {})} data-hover-line="" className={cn('min-w-0 break-words', className)}>
        {only.text}
      </span>
    );
  }
  return (
    <ul data-hover-bullets="" className={cn('flex min-w-0 flex-col', className)} style={{ gap: ACC_HOVER_GAP.line }}>
      {facts.map((b, i) => (
        <li key={factKey(b, i)} {...(b.attr ? { [b.attr]: '' } : {})} data-hover-bullet="" className="flex min-w-0 items-start" style={{ gap: BULLET_GAP }}>
          <span aria-hidden className={cn(ACC_HOVER_MUTED, 'flex shrink-0 items-center')} style={{ height: '1lh' }}>
            <BulletDot />
          </span>
          <span className="min-w-0 break-words">{b.text}</span>
        </li>
      ))}
    </ul>
  );
};

/** A named fact: what it is and its value, stated on one line that names itself ("Dataset: smoke"). */
export interface HoverFact {
  label: string;
  value: React.ReactNode;
}

/**
 * Facts as lines: each named fact becomes one bullet that names
 * itself, its name, the colon (`ACC_PAGE_ABOUT_FACT_JOIN`) and its value in one ink, for `HoverBullets` in a hover card
 * (Body S) or a dialog (Body M). Never a label column. A value drawn as parts (links, labels, a marker) stays one inline
 * unit. `name` names the parts for tests and probes: `data-<name>-fact`, `-label`, `-value`.
 */
export function factLinesOf(facts: readonly HoverFact[], name: string): HoverBullet[] {
  return facts.map(({ label, value }, i) => ({
    key: `${label}-${i}`,
    attr: `data-${name}-fact`,
    text: (
      <>
        <span {...{ [`data-${name}-label`]: '' }}>{label}</span>
        {ACC_PAGE_ABOUT_FACT_JOIN}
        <span {...{ [`data-${name}-value`]: '' }} className={React.isValidElement(value) ? 'inline-flex min-w-0 max-w-full' : undefined}>
          {value}
        </span>
      </>
    ),
  }));
}

/**
 * One host's hover surface: which target it shows (`T`: a cell, a stage, or `true` for a host with one), joined to the
 * page's one slot. `enter` is the pointer's arrival (after a scroll it waits for the pointer to move), `show` keyboard
 * focus or a press, `leave` the pointer's departure (100ms of grace, then the fade), `hold` the pointer reaching the card,
 * `close` an answer (gone at once). Escape closes it where focus is and takes the key; `onEscape` runs first (a card
 * with controls hands focus back to its trigger). Another host taking the slot, a scroll or a resize let it go without
 * asking.
 */
export function useHover<T>(
  options: {
    onEscape?: () => void;
    /**
     * Whether a press outside the surface closes it (a card that holds actions: `HoverDialogFloat`). Presses on what
     * `contains` names count as inside (the trigger). Read on every press. Through the SDK layer stack, never a listener
     * of the host's own.
     */
    closeOnOutsidePress?: () => boolean;
    contains?: (target: Node) => boolean;
  } = {},
) {
  const { onEscape } = options;
  const outsideRef = useRef(options.closeOnOutsidePress);
  const containsRef = useRef(options.contains);
  useLayoutEffect(() => {
    outsideRef.current = options.closeOnOutsidePress;
    containsRef.current = options.contains;
  });
  const [shown, setShownState] = useState<T | null>(null);
  const [token] = useState(() => Symbol('acc-hover'));
  const shownRef = useRef<T | null>(null);
  const grace = useRef<number | undefined>(undefined);
  const waiting = useRef<Element | null>(null);
  // The target whose surface fades now (the pointer left): the pointer reaching the fading surface brings it back.
  const fading = useRef<{ target: T; timer: number } | null>(null);
  const set = useCallback((next: T | null) => {
    shownRef.current = next;
    setShownState(next);
  }, []);
  const stopFade = useCallback(() => {
    if (fading.current) window.clearTimeout(fading.current.timer);
    fading.current = null;
  }, []);
  const dismiss = useCallback(() => {
    window.clearTimeout(grace.current);
    stopFade();
    set(null);
  }, [set, stopFade]);
  // `at`: the element a pointer arrived on. A scroll that takes the surface down keeps that arrival, so the next real
  // move inside the element shows it again.
  const reveal = useCallback(
    function reveal(t: T, at?: Element | null) {
      window.clearTimeout(grace.current);
      stopFade();
      claimAccHover(token, dismiss, at ? { anchor: at, reopen: () => reveal(t, at) } : undefined);
      set(t);
    },
    [token, dismiss, set, stopFade],
  );
  const show = useCallback((t: T) => reveal(t), [reveal]);
  const enter = useCallback(
    (t: T, el?: Element | null) => {
      window.clearTimeout(grace.current);
      if (el && isHoverQuiet()) {
        waiting.current = el;
        openWhenPointerMoves(el, () => reveal(t, el));
        return;
      }
      reveal(t, el);
    },
    [reveal],
  );
  const leave = useCallback(() => {
    window.clearTimeout(grace.current);
    cancelPendingOpen(waiting.current);
    waiting.current = null;
    if (!shownRef.current) return;
    grace.current = window.setTimeout(() => {
      const target = shownRef.current;
      releaseAccHover(token);
      set(null);
      // The fade runs for ACC_HOVER_EXIT_MS (`HoverFloat`); while it does, the surface can still be reached.
      if (target !== null) fading.current = { target, timer: window.setTimeout(() => (fading.current = null), ACC_HOVER_EXIT_MS) };
    }, ACC_HOVER_GRACE_MS);
  }, [token, set]);
  // The pointer reached the surface: it stays. Reached while it fades, it comes back (hover is a state).
  const hold = useCallback(() => {
    window.clearTimeout(grace.current);
    const back = fading.current;
    if (back && shownRef.current === null) reveal(back.target);
  }, [reveal]);
  const close = useCallback(() => {
    window.clearTimeout(grace.current);
    cancelPendingOpen(waiting.current);
    waiting.current = null;
    stopFade();
    if (!shownRef.current) return;
    dropAccHover(token);
    set(null);
  }, [token, set, stopFade]);
  useEffect(
    () => () => {
      window.clearTimeout(grace.current);
      if (fading.current) window.clearTimeout(fading.current.timer);
      forgetAccHover(token);
    },
    [token],
  );
  // Escape closes the card first, and only the card: its float is a non-modal layer on the SDK's one layer stack, on top
  // of a dialog or sheet it opened in, so the next Escape closes that. The layer holds the float alone, never the trigger, so a press on the trigger still reaches the
  // layers beneath; presses are the host's.
  useEffect(() => {
    if (shown === null) return;
    const escape = () => {
      onEscape?.();
      close();
    };
    const surface = accHoverSurfaceOf(token);
    if (surface) {
      return bindLayer(surface, {
        closeOnOutsidePress: () => outsideRef.current?.() ?? false,
        contains: (target) => containsRef.current?.(target) ?? false,
        anchor: () => floatAnchors.get(surface) ?? null,
        onDismiss: (reason) => {
          if (reason === 'escape-key') escape();
          else if (reason === 'outside-press') close();
        },
      });
    }
    // A host with no float on screen yet: Escape on the window, never one an input method composes or a layer took.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isComposing(e)) return;
      e.preventDefault();
      escape();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown, close, onEscape, token]);
  return { shown, enter, show, leave, hold, close };
}

/**
 * A host with one card (a status card's figure, a page title's info icon, a map header): `open`, and the same verbs.
 * `schedule` and `cancel` are the old timer verbs, kept for hosts not yet moved: `schedule(true, …)` shows it,
 * `schedule(false, ms)` leaves it (with the grace when `ms`), `cancel` holds it.
 */
export function useHoverCard() {
  const h = useHover<true>();
  const { enter: enterTarget, show: showTarget, leave, hold, close } = h;
  const enter = useCallback((el?: Element | null) => enterTarget(true, el), [enterTarget]);
  const show = useCallback(() => showTarget(true), [showTarget]);
  const schedule = useCallback((next: boolean, ms: number) => (next ? show() : ms ? leave() : close()), [show, leave, close]);
  return { open: h.shown !== null, enter, show, leave, hold, close, schedule, cancel: hold };
}

/** Where a float goes: its top-left in viewport px, and the edges it keeps on its anchor (what the glide moves). */
export interface HoverPlacement {
  top: number;
  left: number;
  edge: HoverEdge;
}

/**
 * The common placement: 8px under the anchor (above it when the window has no room under it), its left edge `inset` px
 * left of the anchor's (`x: 'start'`) or its right edge `inset` px past the anchor's (`x: 'end'`), 8px from the window's
 * edges.
 */
export function hoverUnder(own: DOMRect, anchor: DOMRect, x: 'start' | 'end' = 'start', inset = 0): HoverPlacement {
  const below = anchor.bottom + GAP;
  const fits = below + own.height <= window.innerHeight - GAP;
  const top = fits ? below : Math.max(GAP, anchor.top - GAP - own.height);
  const want = x === 'start' ? anchor.left - inset : anchor.right + inset - own.width;
  const left = Math.max(GAP, Math.min(want, window.innerWidth - GAP - own.width));
  return { top, left, edge: { x, y: fits ? 'top' : 'bottom' } };
}

type DataAttributes = { [key: `data-${string}`]: string | boolean | undefined };

type AccHoverFloatProps = {
  anchor: HTMLElement;
  /** Where the float goes for its own size and its anchor's rect; asked again when its size changes. */
  place: (own: DOMRect, anchor: DOMRect) => HoverPlacement;
  /** What it shows for: a new key (another cell, another stage) places it again and glides there from where it showed. */
  placeKey?: string;
  /** False for a tooltip that never takes the pointer. */
  interactive?: boolean;
  /**
   * Whether the float describes its anchor (default): while it shows, the anchor's `aria-describedby` names the float,
   * after any description the anchor has of its own, so a screen reader reads the card with the trigger (WCAG 1.3.1,
   * 4.1.2). False for a panel the anchor opens with a press (it has `aria-controls` instead).
   */
  describes?: boolean;
  className?: string;
  children: React.ReactNode;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'className' | 'children' | 'style'> &
  DataAttributes;

/** Adds `id` to `el`'s `aria-describedby` list; returns the undo, which takes only that id out again. */
function describeBy(el: HTMLElement, id: string): () => void {
  const list = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
  if (!list.includes(id)) el.setAttribute('aria-describedby', [...list, id].join(' '));
  return () => {
    const rest = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((t) => t && t !== id);
    if (rest.length) el.setAttribute('aria-describedby', rest.join(' '));
    else el.removeAttribute('aria-describedby');
  };
}

/**
 * The placed frame every hover card shares. It is there in its final state from its first frame (placed before paint,
 * straight onto the element, so nothing paints at a wrong spot) and glides in from the last surface's place when the slot
 * is warm. It holds the position only: the surface is its child, since the float surface sets `position: relative`
 * ("Playground: right panel and canvas" 6). Render it inside `AnimatePresence`: as it leaves it fades when the pointer
 * left, waits for its successor on a hand-off, and is gone at once otherwise; one that comes back before its exit finished
 * takes its place again.
 */
export const HoverFloat = React.forwardRef<HTMLDivElement, AccHoverFloatProps>(
  ({ anchor, place, placeKey, interactive = true, describes = true, className, children, ...rest }, forwarded) => {
    const ref = useRef<HTMLDivElement | null>(null);
    const autoId = useId();
    const id = rest.id ?? `acc-hover-${autoId.replace(/:/g, '')}`;
    const setRef = useCallback(
      (el: HTMLDivElement | null) => {
        ref.current = el;
        if (typeof forwarded === 'function') forwarded(el);
        else if (forwarded) forwarded.current = el;
      },
      [forwarded],
    );
    const [isPresent, safeToRemove] = usePresence();
    const removeRef = useRef(safeToRemove);
    const placeRef = useRef(place);
    useLayoutEffect(() => {
      removeRef.current = safeToRemove;
      placeRef.current = place;
    });

    useLayoutEffect(() => {
      const el = ref.current;
      if (!el || !isPresent) return;
      // Back before its exit finished (the host opened again): out of the exit.
      el.style.transition = '';
      el.style.opacity = '';
      el.style.removeProperty('scale');
      const put = (glide: boolean) => {
        if (el.dataset.accHoverGone !== undefined) return;
        const p = placeRef.current(el.getBoundingClientRect(), anchor.getBoundingClientRect());
        el.style.top = `${Math.round(p.top)}px`;
        el.style.left = `${Math.round(p.left)}px`;
        el.style.transformOrigin = p.edge.y === 'bottom' ? 'bottom' : p.edge.y === 'top' ? 'top' : 'center';
        if (glide) travelAccHover(el, takeAccHoverTravel(), p.edge);
      };
      placeAccHover(el, anchor);
      floatAnchors.set(el, anchor);
      put(true);
      // Placed again when its size changes: the runtime Tailwind styles a class the first time it appears, a frame later.
      const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => put(false)) : null;
      ro?.observe(el);
      return () => ro?.disconnect();
    }, [anchor, placeKey, isPresent]);

    useEffect(() => {
      const el = ref.current;
      return () => {
        if (el) unplaceAccHover(el);
      };
    }, []);

    // The anchor names the float while it shows (a screen reader reads the card with its trigger); never while it leaves.
    useLayoutEffect(() => {
      if (!describes || !isPresent) return;
      return describeBy(anchor, id);
    }, [anchor, id, describes, isPresent]);

    useEffect(() => {
      if (isPresent) return;
      const el = ref.current;
      const remove = () => removeRef.current?.();
      if (!el) {
        remove();
        return;
      }
      const exit = hoverExitOf(el);
      if (exit === 'gone') {
        remove();
        return;
      }
      if (exit === 'fade' && !hoverReducedMotion()) {
        // It still takes the pointer while it fades: a pointer that reaches it brings it back (the host's `hold`, m-04).
        el.style.transition = `opacity ${ACC_HOVER_EXIT_MS}ms ${ACC_HOVER_EASE}, scale ${ACC_HOVER_EXIT_MS}ms ${ACC_HOVER_EASE}`;
        el.style.opacity = '0';
        el.style.setProperty('scale', '0.99');
        const t = window.setTimeout(remove, ACC_HOVER_EXIT_MS);
        whenAccHoverGone(el, () => {
          window.clearTimeout(t);
          remove();
        });
        return () => window.clearTimeout(t);
      }
      if (exit === 'handoff') {
        // Stays until its successor is placed (a hover menu places a frame later), so the hand-off never blinks.
        el.style.pointerEvents = 'none';
        const t = window.setTimeout(() => {
          hideAccHover(el);
          remove();
        }, ACC_HOVER_HANDOFF_MS);
        whenAccHoverGone(el, () => {
          window.clearTimeout(t);
          remove();
        });
        return () => window.clearTimeout(t);
      }
      hideAccHover(el);
      remove();
    }, [isPresent]);

    return ReactDOM.createPortal(
      <div
        ref={setRef}
        {...rest}
        id={id}
        className={cn('fixed left-0 top-0', ACC_HOVER_LAYER, !interactive && 'pointer-events-none', className)}
        // Hidden until placed; the placement writes the real position before the first paint.
        style={{ visibility: 'hidden' }}
      >
        {children}
      </div>,
      document.body,
    );
  },
);
HoverFloat.displayName = 'HoverFloat';

/** A control a hover card holds, for the keyboard's way in and out. */
const HOVER_FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

type HoverDialogFloatProps = AccHoverFloatProps & {
  /**
   * The card holds actions (default): a non-modal dialog, its role from the SDK hover card preset (`hoverCardPreset`),
   * named by `label`. False for a card of words in the same float (a host whose cards differ), which only describes.
   */
  dialog?: boolean;
  /** The dialog's name: the trigger's words (an item's name, a cell's label). */
  label?: string;
  /**
   * Truthy: focus moves to the card's first control once the card shows (a key pressed on its trigger). A new truthy
   * value moves it again. `onFocused` runs once focus is in, or when the card shows no control.
   */
  focusInto?: unknown;
  onFocused?: () => void;
  /** Tab past the card's last control, or Shift+Tab before its first: the host closes it and hands focus back. */
  onTabOut?: () => void;
};

/**
 * The hover card that holds per-item actions (an object card's items, the fleet tables' owner
 * card): `HoverFloat` as a non-modal dialog, so no host writes the role, the focus moves or the press outside itself.
 * The pointer bridge, the grace, Escape (with the host's `onEscape` handing focus back) and the hand-off are the
 * host's `useHover`; a press outside is `useHover`'s `closeOnOutsidePress` on the SDK layer stack. This form adds the
 * keyboard: focus into the first control on `focusInto`, and out through `onTabOut`. Its frame and parts are the
 * anatomy's, inside it, as in any hover card. The SDK pattern exports it (`src/sdk/patterns/hover-card/`).
 */
export const HoverDialogFloat = React.forwardRef<HTMLDivElement, HoverDialogFloatProps>(
  ({ dialog = true, label, focusInto, onFocused, onTabOut, onKeyDown, ...rest }, forwarded) => {
    const ref = useRef<HTMLDivElement | null>(null);
    const setRef = useCallback(
      (el: HTMLDivElement | null) => {
        ref.current = el;
        if (typeof forwarded === 'function') forwarded(el);
        else if (forwarded) forwarded.current = el;
      },
      [forwarded],
    );
    const focusedRef = useRef(onFocused);
    useLayoutEffect(() => {
      focusedRef.current = onFocused;
    });
    // Once placed (the float is hidden until then), the first control takes focus; tried each frame for a short while.
    useLayoutEffect(() => {
      if (!focusInto) return undefined;
      let frame = 0;
      let tries = 0;
      const focusFirst = () => {
        const el = ref.current;
        const first = el?.querySelector<HTMLElement>(HOVER_FOCUSABLE);
        if (el && first && getComputedStyle(el).visibility !== 'hidden') {
          first.focus({ preventScroll: true });
          focusedRef.current?.();
        } else if (++tries < 30) frame = requestAnimationFrame(focusFirst);
        else focusedRef.current?.();
      };
      focusFirst();
      return () => cancelAnimationFrame(frame);
    }, [focusInto]);
    return (
      <HoverFloat
        ref={setRef}
        {...rest}
        {...(dialog ? { role: hoverCardPreset.role, 'aria-label': label } : {})}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          if (e.defaultPrevented || e.key !== 'Tab' || !onTabOut || !ref.current) return;
          const focusables = [...ref.current.querySelectorAll<HTMLElement>(HOVER_FOCUSABLE)];
          if (!focusables.length) return;
          const edge = e.shiftKey ? focusables[0] : focusables[focusables.length - 1];
          if (document.activeElement !== edge) return;
          e.preventDefault();
          onTabOut();
        }}
      />
    );
  },
);
HoverDialogFloat.displayName = 'HoverDialogFloat';

/** A skeleton line: a bone (`SkeletonBone`, its own glint), its width in px, in one Body S line (the bar itself 10px). */
const Bone: React.FC<{ width: number; delay?: number }> = ({ width, delay }) => (
  <span className="flex h-[17px] items-center">
    <SkeletonBone width={width} height={10} delay={delay} />
  </span>
);

/** Label and value widths for skeleton rows, varied so it reads as rows of words, not a striped block. */
const BONES: readonly [number, number][] = [
  [72, 36],
  [96, 48],
  [64, 40],
  [88, 32],
  [80, 44],
];

/**
 * While a hover card's data is on its way: its lines in the card's own line height, each word a bone that glints on its
 * own (still under reduced motion), never a glint across the card's body, so the card opens at once
 * at about its final size and the words take the bones' places. Decorative, as the card is. `bullets`: a body of facts
 * (`HoverBullets`), each a ghost dot and one bone; otherwise a panel's setting rows (the harness permissions), a name and
 * a control wide.
 */
export const HoverSkeleton: React.FC<{ rows?: number; bullets?: boolean; className?: string }> = ({ rows = 3, bullets, className }) =>
  bullets ? (
    <span aria-hidden data-acc-hover-skeleton="" className={cn('flex flex-col', className)} style={{ gap: ACC_HOVER_GAP.line }}>
      {Array.from({ length: rows }, (_, i) => {
        const [label, value] = BONES[i % BONES.length];
        return (
          <span key={i} className="flex items-center" style={{ gap: BULLET_GAP }}>
            <BulletDot ink={VIZ_INK.ghost} />
            <Bone width={label + value} delay={i * 60} />
          </span>
        );
      })}
    </span>
  ) : (
    <span aria-hidden data-acc-hover-skeleton="" className={cn('grid grid-cols-[auto_auto] gap-x-6 gap-y-1', className)}>
      {Array.from({ length: rows }, (_, i) => {
        const [label, value] = BONES[i % BONES.length];
        return (
          <React.Fragment key={i}>
            <Bone width={label} delay={i * 60} />
            <span className="flex justify-end">
              <Bone width={value} delay={i * 60 + 120} />
            </span>
          </React.Fragment>
        );
      })}
    </span>
  );

/** `AccHoverCard`'s width: as wide as its words, up to 293px (the UI kit rich tooltip's measure). */
const CARD_WIDTH: React.CSSProperties = { width: 'max-content', maxWidth: 293 };

/**
 * The hover card in its simplest form: the header (the title, an optional subtitle), then a body of facts
 * (`HoverBullets`), in `AccHoverFloat` under its anchor. Its left edge sits `inset` px left of the anchor's, so its text
 * starts on the anchor's text edge: 0 under a card with the same 16px padding, 16px under bare text. With no facts yet
 * and `loading` set, it opens on that many skeleton bullets. `children` take the bullets' place in the same frame
 * (sentences), as wide as their words up to 293px.
 */
export const HoverCard: React.FC<{
  /** The header's title: what the card is about (`AccHoverHeader`). Every hover card has one. */
  title: React.ReactNode;
  /** The header's meta lines, under the title: its subtitle. */
  meta?: React.ReactNode | readonly React.ReactNode[];
  /** The body's facts, as bullets (`HoverBullets`). */
  bullets?: readonly (string | HoverBullet)[];
  children?: React.ReactNode;
  anchor: HTMLElement;
  inset?: number;
  /**
   * Which anchor edge the card lines up with: its start (default), its end (a mark at a row's end), or `fit`: its start,
   * and its end when the start-aligned card would pass the window's edge (a Key metrics cell near the right edge, the
   * fleet tables' rule), so the card never slides off the content it belongs to.
   */
  align?: 'start' | 'end' | 'fit';
  /** Facts on their way: the skeleton holds this many bullets until they arrive. */
  loading?: number;
  /** A data attribute that names the card for tests and probes (`data-acc-status-hovercard`). */
  marker?: `data-${string}`;
  /**
   * False for a card that takes no pointer: it holds no control and lies over other hover targets, so the pointer reaches
   * what is under it (a Key metrics card's footer).
   */
  interactive?: boolean;
  /** Whether the card describes its anchor while it shows (default; `HoverFloat` `describes`). */
  describes?: boolean;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}> = ({ title, meta, bullets = [], children, anchor, inset = 0, align = 'start', loading, marker, interactive = true, describes = true, onPointerEnter, onPointerLeave }) => (
  <HoverFloat
    {...(marker ? { [marker]: '' } : {})}
    anchor={anchor}
    describes={describes}
    place={(own, a) => hoverUnder(own, a, align === 'fit' ? (a.left - inset + own.width <= window.innerWidth - GAP ? 'start' : 'end') : align, inset)}
    interactive={interactive}
    onPointerEnter={onPointerEnter}
    onPointerLeave={onPointerLeave}
  >
    {/* Its width inline, as the parts' gaps are: a class the runtime Tailwind has not seen yet would leave the first
        frame as wide as its words and wrap them a frame late. */}
    <div className={ACC_HOVER_CARD} style={CARD_WIDTH}>
      <HoverHeader title={title} meta={meta} />
      {(children !== undefined || bullets.length > 0 || !!loading) && (
        <HoverBody>
          {children !== undefined ? children : bullets.length === 0 && loading ? <HoverSkeleton rows={loading} bullets /> : <HoverBullets items={bullets} />}
        </HoverBody>
      )}
    </div>
  </HoverFloat>
);

/** How a hover menu is open: by a rest (it closes once the pointer leaves the trigger and the menu), or held. */
type AccHoverMenuState = false | 'hover' | 'held';

/**
 * A UI kit menu that opens on a rest (the Agent Overview face's next best actions, a status card's incidents), joined
 * to the page's one hover slot. The pointer's arrival on the trigger opens it at once; leaving the trigger and the menu
 * closes it after the grace, with the menu's own fade; a press holds it (touch reaches it this way) until a press outside
 * `region` and the menu, a pick, Escape or Tab; a key opens it with focus on the first row (`byKey`). A scroll, a resize
 * or another hover surface take it down at once. Pass `instant` and `onPlaced` to the `Menu`, so it opens in its final
 * state and glides in from a card that showed just before.
 */
export function useHoverMenu(region: HTMLElement | null) {
  const [open, setOpenState] = useState<AccHoverMenuState>(false);
  const [byKey, setByKey] = useState(false);
  const [token] = useState(() => Symbol('acc-hover-menu'));
  const openRef = useRef<AccHoverMenuState>(false);
  const grace = useRef<number | undefined>(undefined);
  const waiting = useRef<Element | null>(null);
  const menuRef = useRef<HTMLElement | null>(null);
  const set = useCallback((next: AccHoverMenuState) => {
    openRef.current = next;
    setOpenState(next);
    if (!next) setByKey(false);
  }, []);
  const dismiss = useCallback(() => {
    window.clearTimeout(grace.current);
    set(false);
  }, [set]);
  // `at` and `again`: a pointer's arrival, kept by a scroll that takes the menu down (S3-04).
  const openBy = useCallback(
    (how: Exclude<AccHoverMenuState, false>, at?: Element, again?: (el: Element) => void) => {
      window.clearTimeout(grace.current);
      if (!openRef.current) claimAccHover(token, dismiss, at && again ? { anchor: at, reopen: () => again(at) } : undefined);
      set(how);
    },
    [token, dismiss, set],
  );
  /** The pointer reached the trigger: open now (after a scroll, on the first real move); an open menu stays. */
  const enter = useCallback(
    function enter(el: Element) {
      window.clearTimeout(grace.current);
      if (openRef.current) return;
      if (isHoverQuiet()) {
        waiting.current = el;
        openWhenPointerMoves(el, () => {
          if (!openRef.current) openBy('hover', el, enter);
        });
        return;
      }
      openBy('hover', el, enter);
    },
    [openBy],
  );
  /** The pointer left the trigger or the menu for somewhere else: a menu a rest opened closes after the grace. */
  const leave = useCallback(() => {
    window.clearTimeout(grace.current);
    cancelPendingOpen(waiting.current);
    waiting.current = null;
    if (openRef.current !== 'hover') return;
    grace.current = window.setTimeout(() => {
      releaseAccHover(token);
      set(false);
    }, ACC_HOVER_GRACE_MS);
  }, [token, set]);
  const hold = useCallback(() => window.clearTimeout(grace.current), []);
  /** Close now (a pick, Escape, Tab, a press outside); `refocus` gets focus back, as from a menu button's menu. */
  const close = useCallback(
    (refocus?: HTMLElement | null) => {
      window.clearTimeout(grace.current);
      if (!openRef.current) return;
      dropAccHover(token);
      set(false);
      refocus?.focus();
    },
    [token, set],
  );
  /** A press on the trigger: a pointer's press closes a held menu and holds one a rest opened; a key's opens it inside. */
  const press = useCallback(
    (key: boolean) => {
      if (!key && openRef.current === 'held') return close();
      setByKey(key);
      openBy('held');
    },
    [close, openBy],
  );
  /**
   * The menu got its place: it is the hover surface on screen now, gliding in from the one before when they're near, by
   * the edge it keeps on `region` (its top under it, its bottom when the window flipped it above).
   */
  const onPlaced = useCallback(
    (el: HTMLElement) => {
      menuRef.current = el;
      placeAccHover(el, region);
      const above = !!region && el.getBoundingClientRect().bottom <= region.getBoundingClientRect().top + 1;
      travelAccHover(el, takeAccHoverTravel(), { x: 'start', y: above ? 'bottom' : 'top' });
    },
    [region],
  );
  useEffect(() => {
    if (!open) return;
    const onPress = (e: PointerEvent) => {
      const t = e.target;
      if (t instanceof Node && (region?.contains(t) || menuRef.current?.contains(t))) return;
      close();
    };
    document.addEventListener('pointerdown', onPress, true);
    return () => document.removeEventListener('pointerdown', onPress, true);
  }, [open, region, close]);
  useEffect(
    () => () => {
      window.clearTimeout(grace.current);
      forgetAccHover(token);
      if (menuRef.current) unplaceAccHover(menuRef.current);
    },
    [token],
  );
  return { open, byKey, enter, leave, hold, close, press, onPlaced };
}

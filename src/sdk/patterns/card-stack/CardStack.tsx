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
 * `card-stack`: a vertical stack of row cards of one subject, such as Needs attention's to-do stack.
 *
 * - One connected stack: the cards sit 4px apart (`ACC_GROUP_GAP`), the card corner on the stack's top and bottom
 *   corners and UI kit small (8px) where two cards meet (`groupCornerClass` on one column). A lone card is the card
 *   corner all round. No wrapper card around the stack and no column headers.
 * - Each card leads with one line: an optional status mark, then the headline, end-truncated. Detail lines, when a
 *   record has them, sit under it.
 * - Every card ends in the same run, vertically centered, in every state: the primary action as the card button
 *   (`ACC_CARD_BUTTON`, the secondary treatment, never the accent), one icon-only action with a tooltip, then More
 *   (`more_vert`). Any other action goes in More. An action the person can't take stays in its slot, disabled, and with
 *   a `reason` it keeps focus and says why in its tooltip.
 * - A card that opens something (`onOpen`) makes its headline the link, stretched over the card under the run: the
 *   card is never a link around buttons (WCAG 4.1.2, nested interactive content).
 *
 * - Incremental pagination: when `initialCount` is set (Needs attention
 *   passes `CARD_STACK_AT_REST` = 3), the stack renders that many items at rest and `Show more` loads
 *   `CARD_STACK_PAGE_SIZE` (5) more items per press, never the whole queue at once. Once expanded beyond `initialCount`,
 *   a quiet `Show less` button lets the person collapse back to `initialCount` (anchoring the section top into view and
 *   restoring focus to `Show more`).
 * - That pagination control is the stack's closing connected card (`CardStackShowMoreCard`): it sits
 *   inside the list as its last card, inheriting the 4px seam and the bottom outer corners (`iioo`), with compact
 *   content-driven height (`py-3` single button, `py-1.5` paired buttons) so it sits shorter than the item cards. Only
 *   `footerEnd` (Needs attention's Undo row) renders in `#<id>-foot` under the stack. `ProgressiveShowMoreControls`
 *   provides the shared `Show more` / quiet `Show less` footer controls for table feet (Home's Agents table `TableFoot`).
 *
 * The root is `data-sdk-pattern="card-stack"`; the parts are `card-stack-item` (with `data-sdk-corners`, as the
 * tile group's), `card-stack-title`, `card-stack-open` (the headline link, with `onOpen`), `card-stack-run`,
 * `card-stack-primary`, `card-stack-secondary`, `card-stack-more`, `card-stack-show-more-card`,
 * `card-stack-show-more`, `card-stack-show-less`, and (with `footerEnd`) `card-stack-foot`, the list's next sibling.
 * The contract is `treatment.ts`.
 */
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils.ts';
import { Icon } from '../../../styles/Icons.tsx';
import { Button } from '../../../ui/foundation/Button.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { MoreMenu, type MoreMenuItem } from '../../../ui/shared/MoreMenu.tsx';
import { ACC_CARD_BUTTON, ACC_CARD_LEAD, ACC_CARD_STATE_LAYER, ACC_CARD_SURFACE, ACC_CARD_TITLE } from '../../../ui/shared/card.ts';
import { ACC_FOCUS_RING, ACC_HOVER_LAYER } from '../../../ui/shared/hoverInk.ts';
import { Tooltip } from '../../../ui/tooltip/Tooltip.tsx';
import { ACC_GROUP_GAP, groupCornerClass } from '../../../ui/shared/calm/statusGroup.ts';
import { groupOuterCorners } from '../../core/groups/groupCorners.ts';
import { prefersReducedMotion } from '../../core/kernel/env.ts';
import { isSdkDev, sdkWarn } from '../../core/kernel/dev.ts';
import { anchorCollapseScroll, type InlineExpandItem } from '../../core/motion/inlineExpand.ts';
import { InlineExpandMotion } from '../../react/InlineExpandMotion.tsx';
import { tileCornersWord } from '../tile-group/TileGroup.tsx';
import { ACC_CARD_STACK_SHOW_LESS, ACC_CARD_STACK_SHOW_MORE, ACC_TILES_MORE_NONE } from '../../../copy/sdkTiles.ts';
import { SkeletonCardButton, SkeletonLine } from '../../../ui/feedback/Skeleton.tsx';

export const CARD_STACK_PATTERN = 'card-stack';
/** Default items shown at rest in a paginated `CardStack` (Needs attention, signal stacks). */
export const CARD_STACK_AT_REST = 3;
/** Canonical items loaded per `Show more` press in a `CardStack`. */
export const CARD_STACK_PAGE_SIZE = 5;

/**
 * Computes the next visible item count after pressing `Show more` on a `CardStack`:
 * increments by `CARD_STACK_PAGE_SIZE` (5) at a time, clamped to `total`. Warns in dev (throws under `setSdkStrict`)
 * when given any batch size other than `CARD_STACK_PAGE_SIZE`.
 */
export function nextCardStackShown(current: number, total: number, pageSize: number = CARD_STACK_PAGE_SIZE): number {
  if (pageSize !== CARD_STACK_PAGE_SIZE) {
    sdkWarn(
      `[card stack show more] CardStack Show more must load ${CARD_STACK_PAGE_SIZE} items at a time (got pageSize=${String(pageSize)}).`,
    );
  }
  const step = Number.isFinite(pageSize) && pageSize >= 1 ? Math.floor(pageSize) : CARD_STACK_PAGE_SIZE;
  return Math.min(Math.max(0, Math.floor(total)), Math.max(0, Math.floor(current)) + step);
}

/** `data-*` attributes a host keeps on a part for its own tests and census (`data-acc-signal-row`). */
export type CardStackData = Readonly<Record<`data-${string}`, string | undefined>>;

interface StackSlot {
  index: number;
  count: number;
}
const LONE: StackSlot = { index: 0, count: 1 };
const StackSlotContext = createContext<StackSlot>(LONE);

/** One column: no phone variant, since a stack is one column at every width. */
const ONE_COLUMN = { columns: 1, phone: false } as const;

/**
 * Scrolls the enclosing `<section>` (or `el`) back into view when collapsing an expanded list whose top scrolled
 * above the viewport, respecting `prefers-reduced-motion`. Delegates to the SDK `inlineExpand` motion owner.
 */
export function scrollAnchorOnCollapse(el: HTMLElement | null): void {
  anchorCollapseScroll(el, prefersReducedMotion());
}

const CARD_STACK_SLOT_KEY_ATTR = 'data-card-stack-slot-key';

function queryCardStackItems(shell: HTMLElement): readonly InlineExpandItem[] {
  const result: InlineExpandItem[] = [];
  for (const child of shell.children) {
    if (!(child instanceof HTMLElement)) continue;
    const key = child.getAttribute(CARD_STACK_SLOT_KEY_ATTR);
    if (key !== null) result.push({ key, el: child });
  }
  return result;
}

export interface CardStackProps {
  id?: string;
  /** The stack's accessible name: its subject ("Needs attention", "Security signals"). */
  label: string;
  /** `CardStackItem` elements, in reading order. Anything else is left out. */
  children: React.ReactNode;
  /**
   * Items shown at rest before the closing `Show more` card. Omit to render every item
   * without pagination (default). Pass `CARD_STACK_AT_REST` (3) to paginate incrementally by `CARD_STACK_PAGE_SIZE`
   * (5) items per `Show more` press, with a quiet `Show less` collapse action once expanded beyond `initialCount`.
   */
  initialCount?: number;
  /**
   * Items revealed per `Show more` press. Defaults to `CARD_STACK_PAGE_SIZE` (5); passing
   * any other value warns via `sdkWarn` (throws under `setSdkStrict`) and fails `cardStackTreatment`.
   */
  pageSize?: number;
  /**
   * Optional trailing content in `#<id>-foot` under the stack, end-aligned (Needs attention's `N done` + `Undo`).
   * Rendered even when the stack has zero remaining items, so Undo stays reachable after completing the last item.
   * `Show more` / `Show less` never sits here: it is the stack's closing card.
   */
  footerEnd?: React.ReactNode;
}

/**
 * The connected stack: a list whose items take their corners from their place in it.
 * An empty stack with no `footerEnd` draws nothing (`null`), never an
 * empty list shell.
 * When `initialCount` is set, the closing
 * `CardStackShowMoreCard` loads `CARD_STACK_PAGE_SIZE` (5) items at a time and offers a quiet `Show less` collapse
 * control once expanded beyond `initialCount`.
 */
export const CardStack: React.FC<CardStackProps> = ({ id, label, children, initialCount, pageSize, footerEnd }) => {
  const items = React.Children.toArray(children).filter(React.isValidElement);
  const paged = initialCount !== undefined;
  const rawStep = pageSize ?? CARD_STACK_PAGE_SIZE;

  if (isSdkDev()) {
    if (paged && (!Number.isFinite(initialCount) || initialCount < 1)) {
      sdkWarn(`[card stack show more] CardStack initialCount must be a positive integer (got ${String(initialCount)}).`);
    }
    if ((paged || pageSize !== undefined) && rawStep !== CARD_STACK_PAGE_SIZE) {
      sdkWarn(
        `[card stack show more] CardStack Show more must load ${CARD_STACK_PAGE_SIZE} items at a time (got pageSize=${String(rawStep)}).`,
      );
    }
  }

  const atRest = paged ? (Number.isFinite(initialCount) && initialCount >= 1 ? Math.floor(initialCount) : CARD_STACK_AT_REST) : items.length;
  const step = Number.isFinite(rawStep) && rawStep >= 1 ? Math.floor(rawStep) : CARD_STACK_PAGE_SIZE;

  const [extra, setExtra] = useState(0);
  const listRef = useRef<HTMLUListElement | null>(null);
  const moreSlotRef = useRef<HTMLLIElement | null>(null);
  const pendingFocusIndex = useRef<number | null>(null);
  const pendingCollapseFocus = useRef(false);

  const visibleCount = paged ? Math.min(items.length, atRest + extra) : items.length;
  const visibleItems = paged ? items.slice(0, visibleCount) : items;
  const visibleKeys = visibleItems.map((item, index) => (item.key !== null ? String(item.key) : `idx:${index}`));
  const hasMore = paged && visibleCount < items.length;
  const canCollapse = paged && visibleCount > atRest;
  const hasClosingCard = hasMore || canCollapse;
  // The closing card takes the last place, so the item cards above it keep inner bottom corners.
  const slotCount = visibleItems.length + (hasClosingCard ? 1 : 0);

  useEffect(() => {
    if (pendingCollapseFocus.current) {
      pendingCollapseFocus.current = false;
      if (
        document.activeElement === document.body ||
        document.activeElement === null ||
        moreSlotRef.current?.contains(document.activeElement)
      ) {
        const moreButton = id
          ? document.getElementById(`${id}-more`)
          : moreSlotRef.current?.querySelector<HTMLElement>('button');
        moreButton?.focus({ preventScroll: true });
      }
      return;
    }
    const focusAt = pendingFocusIndex.current;
    if (focusAt === null) return;
    pendingFocusIndex.current = null;
    if (
      document.activeElement !== document.body &&
      document.activeElement !== null &&
      !moreSlotRef.current?.contains(document.activeElement)
    ) {
      return;
    }
    const cards = listRef.current?.querySelectorAll<HTMLElement>(`[data-sdk-part="${CARD_STACK_PATTERN}-item"]`);
    const card = cards?.[focusAt];
    const target =
      card?.querySelector<HTMLElement>(`[data-card-stack-open], [data-sdk-part="${CARD_STACK_PATTERN}-primary"]`) ?? null;
    target?.focus({ preventScroll: true });
  }, [hasMore, canCollapse, visibleCount, id]);

  if (items.length === 0 && !footerEnd) return null;

  const handleShowMore = () => {
    const next = nextCardStackShown(visibleCount, items.length, step);
    // When every item shows, focus moves to the first newly revealed card rather than staying on the shrinking control.
    if (next >= items.length && moreSlotRef.current?.contains(document.activeElement)) {
      pendingFocusIndex.current = visibleCount;
    }
    setExtra(Math.max(0, next - atRest));
  };

  const handleShowLess = () => {
    if (moreSlotRef.current?.contains(document.activeElement)) {
      pendingCollapseFocus.current = true;
    }
    setExtra(0);
  };

  const list =
    visibleItems.length > 0 ? (
      <ul
        ref={listRef}
        id={id}
        aria-label={label}
        className={cn('relative m-0 flex min-w-0 list-none flex-col p-0', ACC_GROUP_GAP)}
        data-sdk-pattern={CARD_STACK_PATTERN}
        data-sdk-page-size={paged ? String(rawStep) : undefined}
        data-sdk-initial-count={paged ? String(atRest) : undefined}
        data-sdk-total-items={paged ? String(items.length) : undefined}
      >
        {visibleItems.map((item, index) => (
          <li
            key={item.key ?? index}
            className="flex min-w-0 shrink-0"
            data-sdk-part={`${CARD_STACK_PATTERN}-slot`}
            data-card-stack-slot-key={visibleKeys[index]}
          >
            <StackSlotContext.Provider value={{ index, count: slotCount }}>{item}</StackSlotContext.Provider>
          </li>
        ))}
        {hasClosingCard && (
          <li ref={moreSlotRef} className="flex min-w-0 shrink-0" data-sdk-part={`${CARD_STACK_PATTERN}-slot`}>
            <StackSlotContext.Provider value={{ index: visibleItems.length, count: slotCount }}>
              <CardStackShowMoreCard
                id={id ? `${id}-more` : undefined}
                lessId={id ? `${id}-less` : undefined}
                label={ACC_CARD_STACK_SHOW_MORE}
                lessLabel={ACC_CARD_STACK_SHOW_LESS}
                hasMore={hasMore}
                canCollapse={canCollapse}
                controls={id}
                onClick={handleShowMore}
                onCollapse={handleShowLess}
                data={{ 'data-sdk-page-size': String(rawStep) }}
              />
            </StackSlotContext.Provider>
          </li>
        )}
      </ul>
    ) : null;

  // The list keeps its place as the first child whether or not the foot shows, so marking an item done (which brings
  // the Undo foot) never remounts the list or drops focus inside it.
  return (
    <>
      {list}
      {paged && (
        <InlineExpandMotion
          shellRef={listRef}
          tailRef={moreSlotRef}
          ids={visibleKeys}
          trigger={extra}
          anchorOnCollapse
          queryItems={queryCardStackItems}
        />
      )}
      {footerEnd ? (
        <div
          id={id ? `${id}-foot` : undefined}
          className="mt-2 flex min-h-9 min-w-0 items-center justify-end gap-3"
          data-sdk-part={`${CARD_STACK_PATTERN}-foot`}
        >
          {footerEnd}
        </div>
      ) : null}
    </>
  );
};

/** The primary action: a labeled card button, its words naming where it lands or what it does. */
export interface CardStackPrimary {
  id: string;
  label: string;
  /** The page's or the action's glyph, before the label. */
  icon?: string;
  /** A fuller name when the label alone is ambiguous in a long list ("Open Deployments for gift_card_agent"). */
  ariaLabel?: string;
  onClick?: () => void;
  disabled?: boolean;
  /**
   * Why the action is off. With `disabled`, the slot keeps focus (`aria-disabled`) and says it in its tooltip, so a
   * person learns why (an action the person can't take stays in its slot, disabled with the reason).
   */
  reason?: string;
  data?: CardStackData;
}

/** The one icon-only action: a glyph that names the act, with a tooltip. */
export interface CardStackSecondary {
  id: string;
  icon: string | React.ReactElement<{ size?: number }>;
  /** Its accessible name. */
  label: string;
  /** Its tooltip; unset, the label. */
  tooltip?: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  /** Why the action is off: with `disabled`, the slot keeps focus (`aria-disabled`) and its tooltip says it. */
  reason?: string;
  data?: CardStackData;
}

/** More: every other action. With no items it keeps its slot, disabled. */
export interface CardStackMore {
  /** Its accessible name in a list of many ("More for gift_card_agent’s deployment failed"); its tooltip stays "More". */
  label?: string;
  items: readonly MoreMenuItem[];
}

export interface CardStackItemProps {
  /** The item's DOM id; its run's ids derive from the actions' own. */
  id: string;
  /** The one-line headline (Emphasized Body M), end-truncated. */
  title: React.ReactNode;
  /** A status mark before the headline, on its line (`StatusShape`). */
  lead?: React.ReactNode;
  /** Detail lines under the headline, for a record that has them. Leave them out for a to-do. */
  children?: React.ReactNode;
  primary: CardStackPrimary;
  secondary: CardStackSecondary;
  more: CardStackMore;
  /**
   * The card opens its target (the primary's): the headline becomes the card's link, and its hit area stretches over the
   * card under the run, so a press anywhere on the card opens it. Plain Enter on the headline opens it (a link takes no
   * Space); the arrows move between the stack's headlines. The card itself stays a plain article, so its buttons are
   * never inside a link (review wave2-xfamily XG-06, wave2-cards C-09).
   */
  onOpen?: () => void;
  /** The headline link's accessible name when it opens something (the headline and where it lands). */
  openLabel?: string;
  data?: CardStackData;
  /** `data-*` attributes for the run (a host's own census, `data-attention-actions`). */
  runData?: CardStackData;
}

/**
 * An action the person can't take here keeps its slot: `aria-disabled`, not `disabled`, so it keeps
 * focus and its tooltip says why. The kit's disabled look keys off `:disabled`, so it is restated: the 38% label, the
 * pill's disabled fill, and no state layer on hover or focus.
 */
const LOCKED_ICON = 'no-state-layer cursor-default !text-ui-state-disabled-label [&::after]:!opacity-0';
/** The card button (`ACC_CARD_BUTTON`) locked: its edge, with the disabled fill a `:disabled` card button takes. */
const LOCKED_PILL = `${LOCKED_ICON} border border-ui-on-surface-low !bg-ui-state-disabled`;
/** The headline link: its hit area stretches over the card, under the run (which sits a layer above it). */
const OPEN_LINK = "cursor-pointer outline-none after:absolute after:inset-0 after:rounded-[inherit] after:content-['']";
/** Keyboard focus on the headline link rings the whole card, as a focused row does (`ACC_ROW_FOCUS`). */
const OPEN_FOCUS =
  'has-[[data-card-stack-open]:focus-visible]:outline has-[[data-card-stack-open]:focus-visible]:outline-2 has-[[data-card-stack-open]:focus-visible]:-outline-offset-2 has-[[data-card-stack-open]:focus-visible]:outline-ui-on-surface';

/** Plain Enter, not a chord, not an input method's candidate pick. */
const plainEnter = (event: React.KeyboardEvent) =>
  event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !event.nativeEvent.isComposing;

/** The headline link of the card with DOM id `id`, the card's keyboard target when it opens something. */
export const cardStackOpenOf = (id: string): HTMLElement | null =>
  document.getElementById(id)?.querySelector<HTMLElement>('[data-card-stack-open]') ?? null;

/** Moves focus to the headline link `by` cards away in the same stack. */
const moveOpen = (from: HTMLElement, by: number): boolean => {
  const stack = from.closest(`[data-sdk-pattern="${CARD_STACK_PATTERN}"]`);
  if (!stack) return false;
  const links = [...stack.querySelectorAll<HTMLElement>('[data-card-stack-open]')];
  const next = links[links.indexOf(from) + by];
  if (!next) return false;
  next.focus();
  return true;
};

/** A card of the stack: its frame and corners by position, the headline line, the details, then the three-slot run. */
export const CardStackItem: React.FC<CardStackItemProps> = ({ id, title, lead, children, primary, secondary, more, onOpen, openLabel, data, runData }) => {
  const { index, count } = useContext(StackSlotContext);
  const corners = groupOuterCorners(index, count, 1);
  const primaryLocked = Boolean(primary.disabled && primary.reason);
  const secondaryLocked = Boolean(secondary.disabled && secondary.reason);
  const primaryButton = (
    <Button
      {...primary.data}
      id={primary.id}
      type="button"
      {...ACC_CARD_BUTTON}
      icon={primary.icon ? <Icon>{primary.icon}</Icon> : undefined}
      aria-label={primary.ariaLabel}
      disabled={primaryLocked ? undefined : primary.disabled}
      aria-disabled={primaryLocked || undefined}
      className={cn(primaryLocked ? LOCKED_PILL : ACC_CARD_BUTTON.className, 'shrink-0')}
      onClick={primaryLocked ? undefined : primary.onClick}
      data-sdk-part={`${CARD_STACK_PATTERN}-primary`}
    >
      {primary.label}
    </Button>
  );
  return (
    <article
      {...data}
      id={id}
      className={cn(
        ACC_CARD_SURFACE,
        'relative flex w-full min-w-0 rounded-card p-4',
        groupCornerClass(index, count, ONE_COLUMN),
        onOpen && cn(ACC_CARD_STATE_LAYER, OPEN_FOCUS),
      )}
      data-sdk-part={`${CARD_STACK_PATTERN}-item`}
      data-sdk-corners={tileCornersWord(corners)}
      // A press on the card opens it (the pointer lands on the headline link's stretched hit area); a press in the run,
      // or in a menu the run opened (a portal, outside the card), is that control's own.
      onClick={
        onOpen
          ? (event) => {
              const target = event.target as Node;
              if (!event.currentTarget.contains(target)) return;
              if (target instanceof Element && target.closest(`[data-sdk-part="${CARD_STACK_PATTERN}-run"]`)) return;
              onOpen();
            }
          : undefined
      }
    >
      <div className="flex min-w-0 flex-1 items-center justify-between gap-6 px-2 py-0.5 max-sm:flex-col max-sm:items-stretch max-sm:gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          {lead && <span className={ACC_CARD_LEAD}>{lead}</span>}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h3 className={cn(ACC_CARD_TITLE, 'truncate')} data-sdk-part={`${CARD_STACK_PATTERN}-title`}>
              {onOpen ? (
                <span
                  role="link"
                  tabIndex={0}
                  aria-label={openLabel}
                  className={OPEN_LINK}
                  data-card-stack-open=""
                  data-sdk-part={`${CARD_STACK_PATTERN}-open`}
                  onKeyDown={(event) => {
                    if (plainEnter(event)) {
                      event.preventDefault();
                      onOpen();
                    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !event.altKey && !event.ctrlKey && !event.metaKey) {
                      if (moveOpen(event.currentTarget, event.key === 'ArrowDown' ? 1 : -1)) event.preventDefault();
                    }
                  }}
                >
                  {title}
                </span>
              ) : (
                title
              )}
            </h3>
            {children}
          </div>
        </div>
        {/* The run sits a layer above the headline link's stretched hit area, so its buttons take their own presses. */}
        <div {...runData} className="relative z-[1] flex shrink-0 items-center gap-1 max-sm:flex-wrap max-sm:justify-end" data-sdk-part={`${CARD_STACK_PATTERN}-run`}>
          {primaryLocked ? <Tooltip content={primary.reason}>{primaryButton}</Tooltip> : primaryButton}
          <HeaderIconButton
            {...secondary.data}
            id={secondary.id}
            icon={secondary.icon}
            label={secondary.label}
            tooltip={secondaryLocked ? secondary.reason : secondary.tooltip}
            disabled={secondaryLocked ? undefined : secondary.disabled}
            aria-disabled={secondaryLocked || undefined}
            className={secondaryLocked ? LOCKED_ICON : undefined}
            onClick={secondaryLocked ? undefined : secondary.onClick}
            data-sdk-part={`${CARD_STACK_PATTERN}-secondary`}
          />
          <span className="inline-flex" data-sdk-part={`${CARD_STACK_PATTERN}-more`}>
            {more.items.length > 0 ? (
              <MoreMenu idPrefix={id} items={more.items} label={more.label} />
            ) : (
              <HeaderIconButton id={`${id}-more`} icon="more_vert" label={more.label ?? ACC_TILES_MORE_NONE} tooltip={ACC_TILES_MORE_NONE} disabled />
            )}
          </span>
        </div>
      </div>
    </article>
  );
};

// ── Show more ─────────────────────────────────────────────────────────────────────────────────────────────

export interface CardStackShowMoreProps {
  id?: string;
  /** The words: "Show more", or "Show fewer" while `expanded`. The host's copy file holds them. */
  label: string;
  /** Set for a control that folds back: the glyph turns to `expand_less` and the button reports its state. */
  expanded?: boolean;
  /** The id of the list or table it grows. */
  controls?: string;
  onClick: () => void;
  className?: string;
}

/**
 * The stack's Show more: a 36px pill (`rounded-full`, 12px then 8px in), Body M on-surface words, then the 20px
 * `expand_more` glyph, with the neutral hover layer and the 2px focus ring outside. Used inside a table's `TableFoot`
 * (Home's Agents table). Inside a connected `CardStack`, prefer `CardStackShowMoreCard` so Show more joins the stack as
 * its compact closing card.
 */
export const CardStackShowMore: React.FC<CardStackShowMoreProps> = ({ id, label, expanded, controls, onClick, className }) => (
  <button
    id={id}
    type="button"
    aria-expanded={expanded}
    aria-controls={controls}
    data-sdk-part={`${CARD_STACK_PATTERN}-show-more`}
    className={cn(
      'inline-flex h-9 shrink-0 items-center gap-1 justify-self-center rounded-full ps-3 pe-2 body-medium text-ui-on-surface',
      ACC_HOVER_LAYER,
      ACC_FOCUS_RING,
      className,
    )}
    onClick={onClick}
  >
    <span>{label}</span>
    <Icon size={20}>{expanded ? 'expand_less' : 'expand_more'}</Icon>
  </button>
);

export interface ProgressiveShowMoreControlsProps {
  idPrefix?: string;
  controls?: string;
  hasMore: boolean;
  canCollapse: boolean;
  onShowMore: () => void;
  onShowLess: () => void;
  moreLabel?: string;
  lessLabel?: string;
  className?: string;
}

const PROGRESSIVE_PILL_BASE = cn(
  'inline-flex h-9 shrink-0 items-center gap-1 justify-self-center rounded-full ps-3 pe-2 body-medium',
  ACC_HOVER_LAYER,
  ACC_FOCUS_RING,
);

/**
 * Shared progressive pagination footer controls (`Show more` + quiet `Show less`), used inside `TableFoot`
 * (Home's Agents table). Renders `Show more` when more items remain, quiet `Show less` when expanded beyond the
 * initial count, and both side by side while partially expanded.
 */
export const ProgressiveShowMoreControls: React.FC<ProgressiveShowMoreControlsProps> = ({
  idPrefix,
  controls,
  hasMore,
  canCollapse,
  onShowMore,
  onShowLess,
  moreLabel = ACC_CARD_STACK_SHOW_MORE,
  lessLabel = ACC_CARD_STACK_SHOW_LESS,
  className,
}) => {
  if (!hasMore && !canCollapse) return null;
  const moreBtn = hasMore ? (
    <button
      key="more"
      id={idPrefix ? `${idPrefix}-more` : undefined}
      type="button"
      aria-expanded={false}
      aria-controls={controls}
      data-sdk-part="progressive-show-more"
      className={cn(PROGRESSIVE_PILL_BASE, 'text-ui-on-surface')}
      onClick={onShowMore}
    >
      <span>{moreLabel}</span>
      <Icon size={20}>expand_more</Icon>
    </button>
  ) : null;
  const lessBtn = canCollapse ? (
    <button
      key="less"
      id={idPrefix ? `${idPrefix}-less` : undefined}
      type="button"
      aria-expanded
      aria-controls={controls}
      data-sdk-part="progressive-show-less"
      className={cn(PROGRESSIVE_PILL_BASE, 'text-ui-on-surface-variant hover:text-ui-on-surface')}
      onClick={onShowLess}
    >
      <span>{lessLabel}</span>
      <Icon size={20}>expand_less</Icon>
    </button>
  ) : null;
  return (
    <div data-sdk-part="progressive-show-more-controls" className={cn('flex items-center justify-center gap-2', className)}>
      {moreBtn}
      {lessBtn}
    </div>
  );
};

export interface CardStackShowMoreCardProps extends CardStackShowMoreProps {
  data?: CardStackData;
  hasMore?: boolean;
  canCollapse?: boolean;
  lessId?: string;
  lessLabel?: string;
  onCollapse?: () => void;
}

/**
 * Progressive `Show more` / quiet `Show less` as the closing connected card inside `CardStack`: shares
 * `ACC_CARD_SURFACE`, the 4px stack seam and corner tokens by position (`iioo` as the closing card), with compact
 * content-driven padding (`py-3` when a single button, `py-1.5` around two sibling pill buttons when partially
 * expanded so buttons are never nested).
 */
export const CardStackShowMoreCard: React.FC<CardStackShowMoreCardProps> = ({
  id,
  lessId,
  label,
  lessLabel = ACC_CARD_STACK_SHOW_LESS,
  expanded,
  hasMore = !expanded,
  canCollapse = Boolean(expanded),
  controls,
  onClick,
  onCollapse,
  className,
  data,
}) => {
  const { index, count } = useContext(StackSlotContext);
  const corners = groupOuterCorners(index, count, 1);
  const cornerWord = tileCornersWord(corners);
  const cornersClass = groupCornerClass(index, count, ONE_COLUMN);

  if (hasMore && canCollapse && onCollapse) {
    return (
      <div
        {...data}
        data-sdk-part={`${CARD_STACK_PATTERN}-show-more-card`}
        data-sdk-corners={cornerWord}
        className={cn(
          ACC_CARD_SURFACE,
          'flex w-full min-w-0 items-center justify-center gap-2 rounded-card px-4 py-1.5',
          cornersClass,
          className,
        )}
      >
        <button
          {...data}
          id={id}
          type="button"
          aria-expanded={false}
          aria-controls={controls}
          data-sdk-part={`${CARD_STACK_PATTERN}-show-more`}
          className={cn(PROGRESSIVE_PILL_BASE, 'text-ui-on-surface')}
          onClick={onClick}
        >
          <span>{label}</span>
          <Icon size={20}>expand_more</Icon>
        </button>
        <button
          id={lessId}
          type="button"
          aria-expanded
          aria-controls={controls}
          data-sdk-part={`${CARD_STACK_PATTERN}-show-less`}
          className={cn(PROGRESSIVE_PILL_BASE, 'text-ui-on-surface-variant hover:text-ui-on-surface')}
          onClick={onCollapse}
        >
          <span>{lessLabel}</span>
          <Icon size={20}>expand_less</Icon>
        </button>
      </div>
    );
  }

  const collapseOnly = !hasMore && canCollapse && onCollapse;
  return (
    <button
      {...data}
      id={collapseOnly ? lessId : id}
      type="button"
      aria-expanded={collapseOnly ? true : (expanded ?? false)}
      aria-controls={controls}
      data-sdk-part={`${CARD_STACK_PATTERN}-show-more-card`}
      data-sdk-action={collapseOnly ? 'show-less' : undefined}
      data-sdk-corners={cornerWord}
      className={cn(
        ACC_CARD_SURFACE,
        ACC_CARD_STATE_LAYER,
        'flex w-full min-w-0 cursor-pointer items-center justify-center gap-1 rounded-card px-6 py-3 body-medium focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ui-on-surface',
        collapseOnly ? 'text-ui-on-surface-variant hover:text-ui-on-surface' : 'text-ui-on-surface',
        cornersClass,
        className,
      )}
      onClick={collapseOnly ? onCollapse : onClick}
    >
      <span>{collapseOnly ? lessLabel : label}</span>
      <Icon size={20}>{collapseOnly || expanded ? 'expand_less' : 'expand_more'}</Icon>
    </button>
  );
};

// ── While it loads ──────────────────────────────────────────────────────────────────────────────────

/** Headline lengths, px, one per card, so the stack reads as records of different lengths. */
const SKELETON_TITLES = [320, 232, 284] as const;
/** The primary button's label lengths, px. */
const SKELETON_PRIMARY = [88, 72, 80] as const;

export interface CardStackSkeletonProps {
  id?: string;
  /** Cards of bones. Default 3. */
  count?: number;
}

/**
 * The stack while its records load: the cards it will be, connected and cornered by their place, each with a bone for
 * its headline and its primary card button's frame with a bone for its label (`SkeletonCardButton`), its icon action and
 * More slots held empty so the run keeps its place. No words. Decorative (`aria-hidden`): the host's status names what
 * loads.
 */
export const CardStackSkeleton: React.FC<CardStackSkeletonProps> = ({ id, count = 3 }) => (
  <ul id={id} aria-hidden className={cn('m-0 flex min-w-0 list-none flex-col p-0', ACC_GROUP_GAP)} data-card-stack-skeleton="">
    {Array.from({ length: count }, (_, index) => (
      <li key={index} className="flex min-w-0">
        <div className={cn(ACC_CARD_SURFACE, 'relative flex w-full min-w-0 rounded-card p-4', groupCornerClass(index, count, ONE_COLUMN))}>
          <div className="flex min-w-0 flex-1 items-center justify-between gap-6 px-2 py-0.5 max-sm:flex-col max-sm:items-stretch max-sm:gap-3">
            <SkeletonLine className={cn(ACC_CARD_TITLE, 'flex-1')} width={SKELETON_TITLES[index % SKELETON_TITLES.length]} delay={index * 80} />
            <div className="flex shrink-0 items-center gap-1 max-sm:justify-end">
              <SkeletonCardButton width={SKELETON_PRIMARY[index % SKELETON_PRIMARY.length]} delay={index * 80 + 60} />
              <span className="size-9" />
              <span className="size-9" />
            </div>
          </div>
        </div>
      </li>
    ))}
  </ul>
);

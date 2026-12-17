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
 * The object card, one treatment kept consistent across pages:
 * one card for one object that
 * has a state, on every page that shows such objects.
 *
 * - The title at the top start (`ACC_CARD_TITLE`), alone on its line. What the object is (its kind, what it feeds, its
 *   owner, a note) opens from the title on hover and keyboard focus (`summary`), never as a subtitle, a tag or a caption.
 * - The status as one dot in the top end corner, centered on the title's line, its ink on the content edge. The dot's
 *   tooltip and accessible name say the state in words; no word sits beside it.
 * - The body: a list, one line per item (`items`), never a table or label | value rows. An item leads with its mark (done
 *   or open in the status tone, or a bullet when it has no state) and keeps its details and its own actions in its hover
 *   card (header, body lines, at most two actions with the primary first), so the card shows
 *   names at rest.
 * - The footer: the card's one CTA, the card button (`ACC_CARD_BUTTON`) on the start edge, at the card's foot. Every
 *   card of a page keeps the slot; only its label or state follows the object's state.
 *
 * A gallery of object cards is one connected group: the host passes each
 * card the group's corners and its span (`useTileGroup` with `fill`); `ObjectCardGallery` in the SDK pattern does it.
 *
 * The SDK pattern `object-card` (`src/sdk/patterns/object-card/`) is the entry a screen imports: it exports this card,
 * its gallery and its contract (`treatment.ts`). The drawing stays here, in the kit, because the kit may not import a
 * pattern (`acc/layer-boundaries`) and kit hosts and rules name this file. The root carries
 * `data-sdk-pattern="object-card"`; its parts `data-sdk-part="object-card-<part>"` (`header`, `title`, `status`, `list`,
 * `item`, `footer`).
 */
import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { Button } from '../foundation/Button.tsx';
import { Tooltip } from '../tooltip/Tooltip.tsx';
import { ACC_CARD, ACC_CARD_BUTTON, ACC_CARD_LIST, ACC_CARD_TEXT, ACC_CARD_TITLE } from './card.ts';
import { ACC_FOCUS_RING } from './hoverInk.ts';
import {
  ACC_HOVER_CARD,
  HoverAction,
  HoverBody,
  HoverCard,
  HoverDialogFloat,
  HoverFoot,
  HoverHeader,
  HoverLink,
  focusVisible,
  hoverUnder,
  useHover,
  useHoverCard,
} from './calm/hoverCard.tsx';

export type ObjectStatusTone = 'positive' | 'warning' | 'error' | 'neutral' | 'busy';

const DOT_TONE: Record<ObjectStatusTone, string> = {
  positive: 'bg-ui-positive',
  warning: 'bg-ui-warning',
  error: 'bg-ui-error',
  neutral: 'bg-ui-on-surface-variant',
  busy: 'bg-ui-on-surface-variant animate-pulse motion-reduce:animate-none',
};

/** An open item's mark takes its status tone; a done item's mark is muted ink, so what waits on someone stands out. */
const OPEN_INK: Record<ObjectStatusTone, string> = {
  positive: 'text-ui-positive',
  warning: 'text-ui-warning',
  error: 'text-ui-error',
  neutral: 'text-ui-on-surface-variant',
  busy: 'text-ui-on-surface-variant',
};

export interface ObjectCardStatus {
  tone: ObjectStatusTone;
  /** The state in words: the dot's tooltip and accessible name ("Needs setup"). */
  label: string;
}

/** An action in an item's hover card: a link (`href`, a new tab) or a button (`onClick`). */
export interface ObjectCardAction {
  id?: string;
  label: string;
  icon?: string;
  href?: string;
  onClick?: () => void;
}

export interface ObjectCardItem {
  id: string;
  label: string;
  /**
   * The item's state, when it has one: done (a muted check) or open (a ring in `tone`, the card's status tone by
   * default), named in words ("Satisfied", "Missing"), which the screen reader hears and the hover card's body opens with.
   * An item with no state leads with a bullet.
   */
  state?: { done: boolean; label: string; tone?: ObjectStatusTone };
  /** The item's hover card: a meta line under its title, body lines, and at most two actions, the first the primary. */
  hover?: {
    meta?: React.ReactNode;
    lines?: readonly React.ReactNode[];
    actions?: readonly ObjectCardAction[];
  };
}

export interface ObjectCardProps {
  id: string;
  title: string;
  titleAs?: 'h2' | 'h3';
  /** What opens from the title on hover and focus: a meta line (the object's kind) and body lines. */
  summary?: { meta?: React.ReactNode; lines: readonly React.ReactNode[] };
  status?: ObjectCardStatus;
  items?: readonly ObjectCardItem[];
  /** A body that is not a list of items (kept to one list or one line). */
  children?: React.ReactNode;
  /**
   * The footer's one CTA. `ariaLabel` names it with its object when the label alone is ambiguous across a gallery
   * ("Disable Memory on agent"); `pressed` marks a toggle (Stage / Unstage).
   */
  cta?: { id?: string; label: string; onClick: () => void; disabled?: boolean; ariaLabel?: string; pressed?: boolean };
  /** The group's corners (they override the card corner) and any frame attributes the host keys on. */
  className?: string;
  style?: React.CSSProperties;
  dataAttributes?: Record<`data-${string}`, string>;
}

/** The item hover card's width: as wide as its words, from 240px up to 320px. */
const ITEM_CARD_WIDTH: React.CSSProperties = { width: 'max-content', minWidth: 240, maxWidth: 320 };

/**
 * One item: a 32px line (6px over and under the label's 20px line), its 20px mark 8px before the label (the glyph's ink
 * about 10px from the text), the label in the card's Body M. A label that wraps keeps its mark on its first line, as a
 * bullet does. The line's hover is its hover card, which opens at once: no fill, and its ink holds (the text
 * inside an interactive container keeps its ink).
 */
const ITEM_ROW = 'flex min-h-8 w-full min-w-0 items-start gap-2 rounded-small py-1.5 text-left';

/** An item key as an id part: a requirement's `iam_role:roles/monitoring.viewer` becomes `iam_role-roles-monitoring-viewer`. */
const idPart = (key: string) => key.replace(/[^A-Za-z0-9_-]+/g, '-');

const StatusDot: React.FC<{ id: string; status: ObjectCardStatus }> = ({ id, status }) => (
  <Tooltip content={status.label} placement="top">
    {/* The dot's own box is 8px; its target reaches 8px past it so a pointer finds it. Its ink ends on the content edge. */}
    <span
      id={`${id}-status`}
      data-sdk-part="object-card-status"
      role="img"
      aria-label={status.label}
      data-object-card-status={status.tone}
      className="relative flex h-5 shrink-0 items-center before:absolute before:-inset-x-2 before:inset-y-0 before:content-['']"
    >
      <span aria-hidden className={cn('size-2 rounded-full', DOT_TONE[status.tone])} />
    </span>
  </Tooltip>
);

/** The title, which opens the object's summary on hover and keyboard focus. */
const CardTitle: React.FC<{ id: string; title: string; as: 'h2' | 'h3'; summary?: ObjectCardProps['summary']; status?: ObjectCardStatus }> = ({
  id,
  title,
  as: Tag,
  summary,
  status,
}) => {
  const hover = useHoverCard();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  if (!summary)
    return (
      <Tag id={`${id}-title`} data-sdk-part="object-card-title" className={cn(ACC_CARD_TITLE, 'min-w-0 break-words')}>
        {title}
      </Tag>
    );
  return (
    <Tag id={`${id}-title`} data-sdk-part="object-card-title" className={cn(ACC_CARD_TITLE, 'min-w-0 break-words')}>
      <span
        ref={setAnchor}
        tabIndex={0}
        data-object-card-summary-trigger=""
        className={cn('rounded-small', ACC_FOCUS_RING)}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'touch') hover.enter(e.currentTarget);
        }}
        onPointerLeave={hover.leave}
        onFocus={(e) => {
          if (focusVisible(e.currentTarget)) hover.show();
        }}
        onBlur={hover.close}
      >
        {title}
      </span>
      <AnimatePresence>
        {hover.open && anchor && (
          // Its text starts on the title's: the title is bare text in the card, so the float sits 16px left of it.
          <HoverCard
            title={title}
            meta={summary.meta}
            anchor={anchor}
            inset={16}
            align="fit"
            interactive={false}
            marker="data-object-card-summary"
            onPointerEnter={hover.hold}
            onPointerLeave={hover.leave}
          >
            <span className="flex flex-col gap-1">
              {status && <span data-object-card-summary-state="">{status.label}</span>}
              {summary.lines.map((line, k) => (
                <span key={k}>{line}</span>
              ))}
            </span>
          </HoverCard>
        )}
      </AnimatePresence>
    </Tag>
  );
};

/**
 * The hover card of one item: its name and its meta line (the header), its state in words and its lines (the body),
 * then at most two actions, the first the primary. A link opens its page in a new tab and
 * leaves the card up; a button acts and closes it (`onDone`).
 */
const ItemCard: React.FC<{ item: ObjectCardItem; onDone: () => void }> = ({ item, onDone }) => {
  const actions = (item.hover?.actions ?? []).slice(0, 2);
  const lines = item.hover?.lines ?? [];
  return (
    <div data-hovercard="object-item" className={ACC_HOVER_CARD} style={ITEM_CARD_WIDTH}>
      <HoverHeader title={item.label} meta={item.hover?.meta} />
      {(item.state || lines.length > 0) && (
        <HoverBody>
          {item.state && <span data-object-card-item-state="">{item.state.label}</span>}
          {lines.map((line, k) => (
            <span key={k}>{line}</span>
          ))}
        </HoverBody>
      )}
      {actions.length > 0 && (
        <HoverFoot className="flex-wrap">
          {actions.map((a, k) =>
            a.href ? (
              // A new tab named here, not left to the link owner's default (the UI SDK's `HoverLink` sets none).
              <HoverLink key={a.label} id={a.id} href={a.href} icon={a.icon} primary={k === 0} target="_blank" rel="noopener noreferrer">
                {a.label}
              </HoverLink>
            ) : (
              <HoverAction
                key={a.label}
                id={a.id}
                icon={a.icon}
                primary={k === 0}
                onClick={() => {
                  onDone();
                  a.onClick?.();
                }}
              >
                {a.label}
              </HoverAction>
            ),
          )}
        </HoverFoot>
      )}
    </div>
  );
};

/** An item's mark: a muted check when done, a ring in its tone when open, a bullet when it has no state. */
const ItemMark: React.FC<{ item: ObjectCardItem; tone: ObjectStatusTone }> = ({ item, tone }) =>
  item.state ? (
    <Icon
      size={20}
      aria-hidden
      data-object-card-mark={item.state.done ? 'done' : 'open'}
      className={cn('shrink-0', item.state.done ? 'text-ui-on-surface-variant' : OPEN_INK[item.state.tone ?? tone])}
    >
      {item.state.done ? 'check_circle' : 'radio_button_unchecked'}
    </Icon>
  ) : (
    <span aria-hidden data-object-card-mark="bullet" className="flex size-5 shrink-0 items-center justify-center">
      <span className="size-1 rounded-full bg-ui-on-surface-variant" />
    </span>
  );

/** The body list: one line per item; an item with a hover card is its trigger. One card shows at a time. */
const ItemList: React.FC<{ id: string; items: readonly ObjectCardItem[]; tone: ObjectStatusTone }> = ({ id, items, tone }) => {
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const floatRef = useRef<HTMLDivElement | null>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const shownRef = useRef<string | null>(null);
  const refocus = useCallback(() => {
    const key = shownRef.current;
    if (key) rowRefs.current.get(key)?.focus({ preventScroll: true });
  }, []);
  const hover = useHover<string>({ onEscape: refocus });
  // The item whose card shows, for Escape and an action to hand focus back to (read after render, in handlers).
  useLayoutEffect(() => {
    shownRef.current = hover.shown;
  }, [hover.shown]);
  const shown = items.find((i) => i.id === hover.shown && i.hover);
  // A press from the keyboard moves focus into the card (a portal: Tab from the row would never reach it), once placed:
  // the hover card form's `focusInto`.
  const [focusInto, setFocusInto] = useState(false);

  // The card hangs from the item's label, so its text starts on the label's (`hoverUnder`'s 16px inset).
  const labelOf = (row: HTMLElement) => row.querySelector<HTMLElement>('[data-object-card-label]') ?? row;
  const leaveUnlessInside = (next: EventTarget | null) => {
    if (next instanceof Node && (floatRef.current?.contains(next) || [...rowRefs.current.values()].some((r) => r.contains(next)))) return;
    hover.leave();
  };

  return (
    <>
      <ul id={`${id}-items`} data-sdk-part="object-card-list" className={ACC_CARD_LIST}>
        {items.map((item) => {
          const label = (
            <span data-object-card-label="" className={cn(ACC_CARD_TEXT, 'min-w-0 flex-1 break-words')}>
              {item.label}
            </span>
          );
          const stateWords = item.state && <span className="sr-only">{item.state.label}</span>;
          if (!item.hover) {
            return (
              <li
                key={item.id}
                data-object-card-item={item.id}
                data-sdk-part="object-card-item"
                data-done={item.state ? String(item.state.done) : undefined}
                className={ITEM_ROW}
              >
                <ItemMark item={item} tone={tone} />
                {label}
                {stateWords}
              </li>
            );
          }
          const open = hover.shown === item.id;
          return (
            <li key={item.id} data-object-card-item={item.id} data-sdk-part="object-card-item" data-done={item.state ? String(item.state.done) : undefined}>
              <button
                ref={(el) => {
                  if (el) rowRefs.current.set(item.id, el);
                  else rowRefs.current.delete(item.id);
                }}
                type="button"
                id={`${id}-item-${idPart(item.id)}`}
                aria-haspopup="dialog"
                aria-expanded={open}
                className={cn(ITEM_ROW, ACC_FOCUS_RING)}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'touch') return;
                  setAnchor(labelOf(e.currentTarget));
                  hover.enter(item.id, e.currentTarget);
                }}
                onPointerLeave={hover.leave}
                onFocus={(e) => {
                  if (!focusVisible(e.currentTarget)) return;
                  setAnchor(labelOf(e.currentTarget));
                  hover.show(item.id);
                }}
                onBlur={(e) => leaveUnlessInside(e.relatedTarget)}
                onClick={(e) => {
                  setAnchor(labelOf(e.currentTarget));
                  // A key press opens the card and moves focus to its first action; a tap toggles it.
                  if (e.detail === 0) {
                    hover.show(item.id);
                    setFocusInto(true);
                  } else if (open && (e.nativeEvent as PointerEvent).pointerType === 'touch') hover.close();
                  else hover.show(item.id);
                }}
              >
                <ItemMark item={item} tone={tone} />
                {label}
                {stateWords}
              </button>
            </li>
          );
        })}
      </ul>
      <AnimatePresence>
        {shown && anchor && (
          <HoverDialogFloat
            ref={floatRef}
            label={shown.label}
            focusInto={focusInto}
            onFocused={() => setFocusInto(false)}
            anchor={anchor}
            placeKey={shown.id}
            place={(own, a) => hoverUnder(own, a, a.left - 16 + own.width <= window.innerWidth - 8 ? 'start' : 'end', 16)}
            onPointerEnter={hover.hold}
            onPointerLeave={hover.leave}
            onBlur={(e) => leaveUnlessInside(e.relatedTarget)}
          >
            <ItemCard
              item={shown}
              onDone={() => {
                refocus();
                hover.close();
              }}
            />
          </HoverDialogFloat>
        )}
      </AnimatePresence>
    </>
  );
};

export const ObjectCard: React.FC<ObjectCardProps> = ({
  id,
  title,
  titleAs = 'h2',
  summary,
  status,
  items,
  children,
  cta,
  className,
  style,
  dataAttributes,
}) => (
  <article id={id} data-object-card="" data-sdk-pattern="object-card" {...dataAttributes} className={cn(ACC_CARD, className)} style={style}>
    <div data-object-card-header="" data-sdk-part="object-card-header" className="flex min-h-5 min-w-0 items-start justify-between gap-3">
      <CardTitle id={id} title={title} as={titleAs} summary={summary} status={status} />
      {status && <StatusDot id={id} status={status} />}
    </div>
    {items && items.length > 0 && <ItemList id={id} items={items} tone={status?.tone ?? 'warning'} />}
    {children}
    {cta && (
      <div data-object-card-footer="" data-sdk-part="object-card-footer" className="mt-auto flex items-center pt-1">
        <Button
          id={cta.id ?? `${id}-cta`}
          type="button"
          {...ACC_CARD_BUTTON}
          aria-label={cta.ariaLabel}
          aria-pressed={cta.pressed}
          disabled={cta.disabled}
          onClick={cta.onClick}
        >
          {cta.label}
        </Button>
      </div>
    )}
  </article>
);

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
 * `hover-card`: what stands behind a name, a figure or a cell, on a resting pointer or keyboard focus. One owner for its
 * behavior and its anatomy.
 *
 * Behavior, from the SDK hover card preset (`hoverCardPreset`, `usePopup`):
 * - It opens at once when the pointer arrives on the trigger, in its final state; no rest, no fade in.
 * - The pointer can travel into it: the gap is a bridge and leaving waits 100ms, so the card stays while the pointer
 *   stays (hover is a state). Leaving fades it over 100ms; Escape, a press outside or a hand-off take it at once.
 * - One hover surface shows on the page: it takes the page's one hover slot, so a kit hover card, a kit tooltip or
 *   another of these goes as it opens, and it glides from the last one when the two are neighbours.
 * - Keyboard focus on the trigger opens it without moving focus; Tab goes into its actions, Shift+Tab comes back, Tab
 *   past the last action closes it and moves on; Escape closes it with focus on the trigger.
 * - Assistive technology reaches it: a non-modal dialog named by its title, the trigger pointing at it with
 *   `aria-details` and described by its body (WAI-ARIA, WCAG 1.3.1, 1.4.13, 2.1.1).
 *
 * Anatomy, from the kit's parts in one type set: the header (`HoverHeader`, the title in Emphasized Body M, one step
 * over the body; an optional subtitle under it), the body (`HoverBody`, Body S: plain text lines or bullets for facts;
 * no label and value rows; no icons or glyphs in body text),
 * the foot (`HoverFoot`) with at most two non-redundant actions, the first the primary on the gray pill (`HoverAction
 * primary`), the second a quiet text action only when distinct from what the primary action's modal or destination
 * already holds. The frame is `ACC_HOVER_CARD` (the float surface,
 * 12px corners, 16px padding), as wide as its words up to 293px. A call site sets none of these.
 *
 * One anatomy for every hover card (Design spec: "I only want to have a header, occasionally
 * you can have a subtitle, but then there's the body text"): the header, an optional subtitle (`subtitle`: what the card
 * describes, a window or a run), then body text, facts as bullets (`bullets`; named facts through
 * `factLinesOf`). No table, no line of text in the foot. The one table kept is the agents table's
 * Stage card (`LifecycleMini`).
 *
 * Forms, all on the kit's parts (`src/ui/shared/calm/hoverCard.tsx`), re-exported here so a screen imports one place:
 * - `HoverCard` (this component): one trigger, one card.
 * - `HoverBullets` and `factLinesOf`: facts as lines, in a hover card (Body S) or a dialog (Body M; the About dialog).
 * - `HoverDialogFloat` with `useHover`: one card shared by many triggers whose cards hold per-item actions (an object
 *   card's items, a table's cells). The form is the non-modal dialog (role from `hoverCardPreset`), moves focus in on a
 *   key, out on Tab, and closes on Escape or a press outside through the SDK layer stack, so no host writes
 *   `role="dialog"`, a focus move or a document listener.
 * - A status card's provenance (basis, coverage, window, counts) is built by one builder in the platform layer,
 *   `provenanceHoverOf` (`src/platform/metrics/readout/provenanceHover.ts`), never by hand. A card of facts with no
 *   action that lies over other hover targets (a Monitoring summary tile's, over its trend) sets `interactive={false}`:
 *   it takes no pointer, so the skim under it still answers.
 *
 * The content root carries `data-sdk-pattern="hover-card"`; its parts carry `data-sdk-part="hover-card-<part>"`
 * (`title`, `subtitle`, `body`, `foot`). The contract is `treatment.ts`.
 */
import React from 'react';
import { createPortal } from 'react-dom';
import { ACC_FOCUS_RING } from '../../../ui/shared/hoverInk.ts';
import { cn } from '../../../lib/utils.ts';
import { SDK_HOVER_TOO_MANY_ACTIONS, sdkHoverTriggerKept } from '../../../copy/sdkHover.ts';
import { ACC_HOVER_CARD, ACC_HOVER_LAYER, HoverAction, HoverBody, HoverBullets, HoverFoot, HoverHeader, HoverLink, type HoverBullet } from '../../../ui/shared/calm/hoverCard.tsx';

// The forms on the kit's parts (see the file comment): facts as lines, and the shared card that holds per-item actions.
export { HoverBullets, HoverDialogFloat, factLinesOf, useHover, type HoverBullet, type HoverFact } from '../../../ui/shared/calm/hoverCard.tsx';
import { sdkWarn } from '../../core/kernel/dev.ts';
import type { ChangeDetails } from '../../core/kernel/change.ts';
import type { PopupReason } from '../../core/popups/createPopup.ts';
import { hoverCardPreset } from '../../core/popups/presets.ts';
import { mergeProps } from '../../react/mergeProps.ts';
import { usePopup } from '../../react/usePopup.ts';

export const HOVER_CARD_PATTERN = 'hover-card';

type Props = Record<string, unknown>;
const cardOwned = (name: string, value: unknown) => typeof value === 'function' && (name === 'ref' || /^on[A-Z]/.test(name));

/**
 * The trigger element as the consumer built it, with the card's ref and handlers kept: a prop of the consumer's that
 * replaced one of the card's (spread after `props` or after `merge`) runs first, then the card's, as `merge` does; the
 * card's plain props spread after `merge` give the merged handler back. An element the card's props never reached (the
 * trigger nested deeper) is left as it is. `register` hands a replacing ref to the card's own, so the element binds.
 */
function keepCardProps(el: React.ReactElement, card: Props | null, merged: { user: Props; out: Props } | null, register: (user: Props) => void) {
  const base = merged?.out ?? card;
  if (!React.isValidElement(el) || !base) return el;
  const props = el.props as Props;
  const names = Object.keys(base).filter((name) => cardOwned(name, base[name]));
  const want = (name: string) => merged?.out[name] ?? card?.[name];
  if (!names.some((name) => props[name] === card?.[name] || props[name] === merged?.out[name])) return el;
  const fix: Props = {};
  for (const name of names) {
    const value = props[name];
    if (value === want(name)) continue;
    if (value === card?.[name] || value === undefined || value === null || value === merged?.user[name]) fix[name] = want(name);
    else if (name === 'ref') {
      register({ ...(merged?.user ?? {}), ref: value });
      fix.ref = base.ref;
    } else fix[name] = mergeProps({ [name]: want(name) }, { [name]: value })[name];
  }
  const kept = Object.keys(fix);
  if (!kept.length) return el;
  sdkWarn(sdkHoverTriggerKept(kept.join(', ')));
  return React.cloneElement(el, fix);
}

/**
 * Calls the consumer's `trigger` with the card's props and `merge`, and keeps the card's ref and handlers on what it
 * built. The plain props are made on first read: a trigger that only calls `merge` never makes them, so an `id` of its
 * own through `merge` is set once per render, not cleared and set again in a loop (review wave4-xfamily XJ-01).
 */
function renderTrigger(trigger: HoverCardProps['trigger'], props: (user?: Props) => Props, last: { id?: unknown }): React.ReactElement {
  const seen: { card: Props | null; merged: { user: Props; out: Props } | null } = { card: null, merged: null };
  // The id the consumer gave `merge` (this render, else the last one), so reading the plain props first
  // (`{...props} {...merge({ id })}`) keeps it too.
  const cardOf = (): Props => {
    if (!seen.card) {
      const id = seen.merged ? seen.merged.user.id : last.id;
      seen.card = props(id === undefined ? undefined : { id });
    }
    return seen.card;
  };
  const card = new Proxy({} as Props, {
    get: (_target, key) => (typeof key === 'string' ? cardOf()[key] : undefined),
    has: (_target, key) => typeof key === 'string' && key in cardOf(),
    ownKeys: () => Object.keys(cardOf()),
    getOwnPropertyDescriptor: (_target, key) =>
      typeof key === 'string' && key in cardOf() ? { value: cardOf()[key], enumerable: true, configurable: true, writable: true } : undefined,
  });
  const merge: HoverCardTriggerMerge = (user) => {
    const out = props(user);
    seen.merged = { user, out };
    last.id = user.id;
    return out;
  };
  const el = trigger(card, merge);
  if (!seen.merged) last.id = undefined;
  return keepCardProps(el, seen.card, seen.merged, props);
}

/**
 * The frame: the kit's hover card frame, on the float layer (`ACC_HOVER_LAYER`: over a dialog, a sheet and the
 * navigation rail, as menus are; review wave3-xfamily XH-06), as wide as its words up to 293px (the UI kit rich
 * tooltip's measure); a 100ms fade only when the pointer left (`data-exit="instant"` otherwise), none under reduced
 * motion.
 */
export const HOVER_CARD_FRAME = `${ACC_HOVER_CARD} ${ACC_HOVER_LAYER} flex w-max max-w-[293px] flex-col transition-opacity duration-100 ease-[cubic-bezier(0.22,1,0.36,1)] data-[state=closing]:opacity-0 data-[exit=instant]:transition-none motion-reduce:transition-none`;

/**
 * A figure as a card's trigger (a summary tile's total, a spend figure): a real button for the keyboard, drawn as the
 * plain figure in the host's type, with no fill and no move (`-mx-1 px-1` keeps its ink where it was); keyboard focus
 * draws the ink ring.
 */
export const HOVER_CARD_FIGURE_TRIGGER = `-mx-1 flex cursor-default items-baseline gap-1 rounded-extra-small px-1 text-left ${ACC_FOCUS_RING}`;

/** A card that takes no pointer (`interactive={false}`, no action): the pointer reaches what lies under it. */
export const HOVER_CARD_PASSIVE = 'pointer-events-none';

/**
 * An action in the card's foot. The first is the primary (gray pill); a second is a quiet text action. An action with
 * `href` is a link (`<a href>`, same look): use it for a destination, and never call `window.open` from `onPress`.
 */
export type HoverCardAction = {
  label: string;
  /** A 20px glyph before the label (`arrow_forward`, `chat`). */
  icon?: string;
  /** Keeps the card open after the press (default: the press closes it, as an answer). */
  keepOpen?: boolean;
} & (
  | {
      /** Where the link goes: the action renders as a link. */
      href: string;
      /** Opens it in a new tab (`target="_blank"`, `rel="noopener noreferrer"`). */
      newTab?: boolean;
      /** Runs on the press too, before the link goes (a log, a copy). Optional for a link. */
      onPress?: () => void;
      disabled?: never;
    }
  | {
      href?: undefined;
      newTab?: never;
      onPress: () => void;
      disabled?: boolean;
    }
);

/**
 * Props for the trigger. Spread `props` on a focusable element. To add a ref, handlers or a description of your own,
 * spread `merge(yours)` instead: it composes your ref and handlers with the card's and joins `aria-describedby`. A
 * plain `{...props} onFocus={…}`, or your props spread after `merge`, would replace the card's: the owner puts the
 * card's back beside yours and warns in development.
 */
export type HoverCardTriggerMerge = (user: Record<string, unknown> & { ref?: React.Ref<HTMLElement> }) => Record<string, unknown>;

export interface HoverCardProps {
  /**
   * The trigger: a focusable element (a button or a link) that takes `props`. Spread them on it; they carry its ref,
   * its pointer and focus handlers and its references to the card.
   */
  trigger: (props: Record<string, unknown>, merge: HoverCardTriggerMerge) => React.ReactElement;
  /** What the card is about. Every hover card has one; it names the card. */
  title: React.ReactNode;
  /**
   * The subtitle: one line under the title that says what the card describes (a window, a run: "Latest run: …"), Body S
   * muted. The title line keeps the title alone.
   */
  subtitle?: React.ReactNode;
  /** Lines under the title (who owns it, where it runs), Body S muted; after the subtitle when both are set. */
  meta?: React.ReactNode | readonly React.ReactNode[];
  /** A high-level status at the end of the title line, Body S muted. */
  status?: React.ReactNode;
  /** A mark beside the header's text (an avatar). */
  lead?: React.ReactNode;
  /** The body's facts, as bullets (`HoverBullets`; never label and value rows). */
  bullets?: readonly (string | HoverBullet)[];
  /** The body's lines: Body S in ink, secondary words in `ACC_HOVER_MUTED`. Describes the trigger while open. */
  children?: React.ReactNode;
  /** At most two: the first is the primary. */
  actions?: readonly HoverCardAction[];
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: ChangeDetails<PopupReason>) => void;
  /** Which edge of the trigger the card lines up with. Default `start`. */
  align?: 'start' | 'end';
  /** A data attribute that names the card for tests and probes (`data-owner-card`). */
  marker?: `data-${string}`;
  /**
   * False for a card that takes no pointer: it holds no action and lies over other hover targets (a summary tile's card
   * over its trend), so the pointer passes through to them and the card closes once the pointer leaves the trigger. The
   * keyboard path is the same. Default true. A card with actions keeps the pointer whatever this says.
   */
  interactive?: boolean;
}

/**
 * A hover card on its trigger.
 *
 * ```tsx
 * <HoverCard
 *   title={owner.name}
 *   meta={[owner.team, owner.email]}
 *   actions={[{ label: 'Chat', icon: 'chat', onPress: openChat }]}
 *   trigger={(props) => <button type="button" {...props}>{owner.name}</button>}
 * >
 * // A ref or a handler of your own: `trigger={(props, merge) => <button type="button" {...merge({ ref, onFocus })}>…`
 *   Owns 4 agents.
 * </HoverCard>
 * ```
 */
export const HoverCard: React.FC<HoverCardProps> = ({
  trigger,
  title,
  subtitle,
  meta,
  status,
  lead,
  bullets,
  children,
  actions = [],
  open,
  defaultOpen,
  onOpenChange,
  align = 'start',
  marker,
  interactive = true,
}) => {
  const popup = usePopup(hoverCardPreset, { open, defaultOpen, onOpenChange, placement: { align } });
  const [lastMerge] = React.useState<{ id?: unknown }>(() => ({}));
  if (actions.length > 2) sdkWarn(SDK_HOVER_TOO_MANY_ACTIONS);
  const shown = actions.slice(0, 2);
  // A card with no action may let the pointer through (`interactive={false}`); one with an action always takes it.
  const passive = !interactive && shown.length === 0;
  const hasBody = children !== undefined || (bullets?.length ?? 0) > 0;
  const metas = Array.isArray(meta) ? (meta as readonly React.ReactNode[]) : meta === undefined ? [] : [meta];
  const lines = subtitle === undefined || subtitle === null || subtitle === '' ? meta : [subtitle, ...metas];
  // The fade after the pointer left keeps the card live, so a pointer that reaches it brings it back (hover is a state,
  // as the kit `HoverFloat`). The SDK presence marks every exit `inert`; this exit is not an
  // answer, so the card lifts it. `aria-hidden` stays: assistive technology skips a leaving card.
  const live = popup.phase === 'closing' && popup.state.exit === 'fade' ? { inert: false } : null;
  return (
    <>
      {renderTrigger(trigger, (user) => popup.props('trigger', undefined, user as never), lastMerge)}
      {popup.mounted &&
        createPortal(
          <div
            {...popup.props('content')}
            {...live}
            {...(marker ? { [marker]: '' } : {})}
            data-sdk-pattern={HOVER_CARD_PATTERN}
            className={cn(HOVER_CARD_FRAME, passive && HOVER_CARD_PASSIVE)}
          >
            <HoverHeader
              {...popup.props('title')}
              data-sdk-part="hover-card-title"
              title={title}
              meta={lines}
              subtitleProps={{ 'data-sdk-part': 'hover-card-subtitle' }}
              status={status}
              lead={lead}
            />
            {hasBody && (
              <HoverBody {...popup.props('description')} data-sdk-part="hover-card-body">
                {children}
                {bullets && bullets.length > 0 && <HoverBullets items={bullets} />}
              </HoverBody>
            )}
            {shown.length > 0 && (
              <HoverFoot data-sdk-part="hover-card-foot">
                {shown.map((action, i) => {
                  const press = () => {
                    action.onPress?.();
                    if (!action.keepOpen) popup.api.close('close-press');
                  };
                  return action.href !== undefined ? (
                    <HoverLink
                      key={action.label}
                      href={action.href}
                      primary={i === 0}
                      icon={action.icon}
                      {...(action.newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                      onClick={press}
                    >
                      {action.label}
                    </HoverLink>
                  ) : (
                    <HoverAction key={action.label} primary={i === 0} icon={action.icon} disabled={action.disabled} onClick={press}>
                      {action.label}
                    </HoverAction>
                  );
                })}
              </HoverFoot>
            )}
          </div>,
          document.body,
        )}
    </>
  );
};

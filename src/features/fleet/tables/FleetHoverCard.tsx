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
 * Shared hover card host for Fleet and Home tables, on the kit owner: the
 * provider holds one `useHover` (the page's one hover slot, the 100ms grace and the 100ms fade, the hand-off and the
 * glide, quiet after a scroll) and places its card in one `HoverFloat`, framed once in `ACC_HOVER_CARD`, so no card can
 * ship without the frame and every card leaves on the same timing. On top: a press pins an interactive card, keyboard
 * focus on a trigger opens its card, Tab from a pinned card's last control closes it with focus back on the trigger.
 * Cards: `MetricCard` (facts as bullets) and `OwnerCard` (32px `Avatar`, team, email, Chat + Gmail); each draws only
 * the anatomy's parts, never the frame.
 */
import React, { createContext, useCallback, useContext, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { cn } from '../../../lib/utils.ts';
import { Avatar } from '../../../ui/foundation/Avatar.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { isFocusFromKeyboard, isFocusRestoring } from '../../../sdk/core/kernel/inputSource.ts';
import { ACC_FOCUS_RING } from '../../../ui/shared/hoverInk.ts';
import { ACC_HOVER_CARD, HoverBody, HoverBullets, HoverDialogFloat, HoverFoot, HoverHeader, focusVisible, useHover, type HoverBullet } from '../../../ui/shared/calm/hoverCard.tsx';
import { hoverUnder, type HoverPlacement } from '../../../ui/shared/calm/hoverCard.tsx';
import { VIZ_INK, type VizDirection, type VizTone } from '../../../ui/shared/dataviz/viz.ts';
import { ACC_O28P_CHAT, ACC_O28P_CHAT_COPIED, ACC_O28P_EMAIL, accO28xTrendLine } from '../../../copy.ts';

const EDGE_MARGIN = 12;

/** Aligns the card's 16px-padded content edge with the cell anchor's left edge, flipping right when clipped. */
export function placeHoverCard(own: DOMRect, anchor: DOMRect): HoverPlacement {
  const viewportWidth = typeof window === 'undefined' ? 1280 : window.innerWidth;
  const x = anchor.left - 16 + own.width <= viewportWidth - EDGE_MARGIN ? 'start' : 'end';
  return hoverUnder(own, anchor, x, 16);
}

interface ActiveHover {
  key: string;
  anchor: HTMLElement;
  pinned: boolean;
  viaKeyboard: boolean;
  interactive: boolean;
  ariaLabel?: string;
  card: () => React.ReactNode;
}

interface FleetHoverApi {
  activeKey: string | null;
  activePinned: boolean;
  cardId: string;
  /** `fromPointer`: a pointer's arrival (after a scroll it waits for a real move); otherwise a press or focus shows it now. */
  open: (next: Omit<ActiveHover, 'pinned' | 'viaKeyboard'> & { pinned?: boolean; viaKeyboard?: boolean; fromPointer?: boolean }) => void;
  scheduleClose: (key: string) => void;
  cancelClose: () => void;
  close: (returnFocus?: boolean) => void;
}

const FleetHoverContext = createContext<FleetHoverApi | null>(null);

export const useFleetHover = (): FleetHoverApi | null => useContext(FleetHoverContext);

/** The frame: as wide as its card's words. Each card sets its own measure inside the frame's 16px padding. */
const FLEET_CARD_FRAME: React.CSSProperties = { width: 'max-content' };
/** A metric or owner card's measure: 232px to 293px with the frame (the UI kit rich tooltip's measure). */
const CARD_MEASURE: React.CSSProperties = { minWidth: 200, maxWidth: 261 };

export const FleetHoverProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const cardId = useId();
  const cardEl = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<ActiveHover | null>(null);
  // Escape: focus that was in the card goes back to its trigger; focus elsewhere stays where it is (WCAG 1.4.13).
  const onEscape = useCallback(() => {
    const prev = activeRef.current;
    if (prev?.anchor.isConnected && cardEl.current?.contains(document.activeElement)) queueMicrotask(() => prev.anchor.focus());
  }, []);
  // A press outside the card and its trigger closes it (the SDK layer stack, through `useHover`).
  const hover = useHover<ActiveHover>({
    onEscape,
    closeOnOutsidePress: () => true,
    contains: (target) => !!activeRef.current?.anchor.contains(target),
  });
  const { shown: active, enter, show, leave, hold, close: closeNow } = hover;
  useLayoutEffect(() => {
    activeRef.current = active;
  }, [active]);

  const close = useCallback(
    (returnFocus = false) => {
      const prev = activeRef.current;
      closeNow();
      if (returnFocus && prev?.anchor.isConnected) {
        queueMicrotask(() => prev.anchor.focus());
      }
    },
    [closeNow],
  );

  const open = useCallback<FleetHoverApi['open']>(
    (next) => {
      const entry: ActiveHover = {
        key: next.key,
        anchor: next.anchor,
        pinned: next.pinned ?? false,
        viaKeyboard: next.viaKeyboard ?? false,
        interactive: next.interactive,
        ariaLabel: next.ariaLabel,
        card: next.card,
      };
      activeRef.current = entry;
      // A pointer's arrival waits for a real move after a scroll; a press or keyboard focus shows it now.
      if (next.fromPointer && !entry.pinned) enter(entry, next.anchor);
      else show(entry);
    },
    [show, enter],
  );

  const scheduleClose = useCallback(
    (key: string) => {
      const cur = activeRef.current;
      if (cur && cur.key === key && !cur.pinned) leave();
    },
    [leave],
  );

  const api = useMemo<FleetHoverApi>(
    () => ({
      activeKey: active?.key ?? null,
      activePinned: active?.pinned ?? false,
      cardId,
      open,
      scheduleClose,
      cancelClose: hold,
      close,
    }),
    [active?.key, active?.pinned, cardId, open, scheduleClose, hold, close],
  );

  return (
    <FleetHoverContext.Provider value={api}>
      {children}
      <AnimatePresence>
        {active && (
          <HoverDialogFloat
            key="fleet-card"
            ref={cardEl}
            id={cardId}
            anchor={active.anchor}
            placeKey={active.key}
            place={placeHoverCard}
            // An interactive card is named by its trigger's label and controlled by it; a card of words describes its cell.
            describes={!active.interactive}
            data-fleet-hovercard={active.key}
            // A card with controls is the hover card form's dialog: named by its trigger, focus in when a key pinned it,
            // and Tab past either end closes it with focus back on the trigger.
            dialog={active.interactive}
            label={active.ariaLabel}
            focusInto={active.viaKeyboard && active.interactive ? active : false}
            onTabOut={() => close(true)}
            className="outline-none"
            onPointerEnter={hold}
            onPointerLeave={() => {
              if (!activeRef.current?.pinned) leave();
            }}
          >
            <div className={ACC_HOVER_CARD} style={FLEET_CARD_FRAME}>
              {active.card()}
            </div>
          </HoverDialogFloat>
        )}
      </AnimatePresence>
    </FleetHoverContext.Provider>
  );
};

export interface HoverableProps {
  hoverKey: string;
  card?: () => React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/**
 * Immediate hover card trigger without button semantics (a metric cell, a self-owned row): a Tab stop whose keyboard
 * focus opens its card as a rest does, and which the card describes while it shows.
 */
export const Hoverable: React.FC<HoverableProps> = ({ hoverKey, card, children, className }) => {
  const api = useFleetHover();
  if (!card || !api) return <span className={className}>{children}</span>;
  const openHere = (anchor: HTMLElement, fromPointer = false) => {
    if (!api.activePinned || api.activeKey === hoverKey) api.open({ key: hoverKey, anchor, interactive: false, card, fromPointer });
  };
  return (
    <span
      tabIndex={0}
      data-fleet-hover={hoverKey}
      className={cn('inline-flex min-w-0 items-center rounded-extra-small', ACC_FOCUS_RING, className)}
      onPointerEnter={(e) => {
        if (e.pointerType !== 'touch') openHere(e.currentTarget, true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'touch') api.scheduleClose(hoverKey);
      }}
      onFocus={(e) => {
        // Keyboard focus, as the SDK's hover popups read it (`:focus-visible`, or a key in the last second).
        if (e.target === e.currentTarget && !isFocusRestoring() && (focusVisible(e.currentTarget) || isFocusFromKeyboard())) openHere(e.currentTarget);
      }}
      onBlur={(e) => {
        if (e.target === e.currentTarget) api.scheduleClose(hoverKey);
      }}
    >
      {children}
    </span>
  );
};

export interface HoverTriggerProps {
  hoverKey: string;
  label: string;
  card: () => React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

/** Interactive button trigger opening/pinning a hover dialog without triggering its parent row's click handler. */
export const HoverTrigger: React.FC<HoverTriggerProps> = ({ hoverKey, label, card, children, className }) => {
  const api = useFleetHover();
  const isOpen = api?.activeKey === hoverKey;
  if (!api) return <span className={className}>{children}</span>;
  return (
    <button
      type="button"
      data-fleet-hover={hoverKey}
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      aria-controls={isOpen ? api.cardId : undefined}
      className={cn('relative inline-flex min-w-0 max-w-full items-center text-left before:absolute before:inset-x-0 before:-inset-y-0.5 before:content-[\'\'] focus-visible:outline-none', className)}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerEnter={(e) => {
        if (e.pointerType === 'touch') return;
        if (!api.activePinned || api.activeKey === hoverKey) {
          api.open({ key: hoverKey, anchor: e.currentTarget, interactive: true, ariaLabel: label, card, fromPointer: true });
        }
      }}
      onPointerLeave={() => api.scheduleClose(hoverKey)}
      onClick={(e) => {
        e.stopPropagation();
        if (api.activeKey === hoverKey && api.activePinned) {
          api.close(false);
          return;
        }
        api.open({
          key: hoverKey,
          anchor: e.currentTarget,
          pinned: true,
          viaKeyboard: e.detail === 0,
          interactive: true,
          ariaLabel: label,
          card,
        });
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.stopPropagation();
        }
      }}
    >
      {children}
    </button>
  );
};

export interface MetricCardChange {
  direction: VizDirection;
  tone?: VizTone;
  amount: string;
  basis?: string;
}

export interface MetricCardProps {
  metric: string;
  /** The metric ("Spend", "p95 latency"): the card's title. */
  title: string;
  /** The window the cell's figure covers ("This month", "Last 7 days"): the card's subtitle. */
  period?: string;
  /** The change against the prior window: the first fact, stated in plain text. */
  change?: MetricCardChange;
  /** More facts, each naming itself in its words ("Fleet median: 980 ms", "Model: gemini-2.5-flash"). */
  facts?: readonly string[];
}

/** The change as a plain-text fact: direction in words, amount, and basis, in body ink. */
const ChangeFact: React.FC<{ change: MetricCardChange }> = ({ change: { direction, amount, basis } }) => (
  <span data-hovercard-change={direction} className="tabular-nums">
    {accO28xTrendLine(direction, amount, basis)}
  </span>
);

/**
 * A table figure's hover card: the metric as the title, its window as the subtitle, then its facts as bullets (the
 * change, the fleet median, the model). It repeats neither the figure the pointer rests on nor its series: a header,
 * occasionally a subtitle, then the body text. The provider frames it.
 */
export const MetricCard: React.FC<MetricCardProps> = ({ metric, title, period, change, facts = [] }) => {
  const items: HoverBullet[] = [...(change ? [{ key: 'change', text: <ChangeFact change={change} /> }] : []), ...facts.map((text) => ({ text }))];
  return (
    <div data-hovercard={`metric-${metric}`} className="flex min-w-0 flex-col" style={CARD_MEASURE}>
      <HoverHeader title={title} meta={period} titleProps={{ 'data-hovercard-title': '' }} />
      {items.length > 0 && (
        <HoverBody>
          <HoverBullets items={items} />
        </HoverBody>
      )}
    </div>
  );
};

export interface OwnerCardProps {
  name: string;
  team?: string;
  email?: string | null;
  subject?: string;
  showActions?: boolean;
}

/** Owner profile card with top-aligned 32px UI kit Monogram `Avatar`, team/email metadata, and optional Chat + Email icon buttons. */
export const OwnerCard: React.FC<OwnerCardProps> = ({ name, team, email, subject, showActions = true }) => {
  const [copied, setCopied] = useState(false);

  const onChatClick = () => {
    if (email && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(email).catch(() => {});
    }
    setCopied(true);
  };

  const emailUrl = (() => {
    if (!email) return undefined;
    const url = new URL('https://mail.google.com/mail/');
    url.searchParams.set('view', 'cm');
    url.searchParams.set('fs', '1');
    url.searchParams.set('to', email);
    if (subject) url.searchParams.set('su', subject);
    url.searchParams.set('tf', 'cm');
    return url.toString();
  })();

  return (
    <div data-hovercard="owner" className="flex min-w-0 flex-col" style={CARD_MEASURE}>
      <HoverHeader
        data-owner-profile=""
        lead={<Avatar alt={name} size={32} decorative className="mt-1 self-start" />}
        title={name}
        titleProps={{ 'data-hovercard-title': '' }}
        meta={
          <>
            {team && <div>{team}</div>}
            {email && <div>{email}</div>}
          </>
        }
      />
      {showActions && email && (
        <HoverFoot inset={35}>
          <div data-owner-contact="" className="flex flex-col gap-1">
            <div className="flex items-center gap-1">
              <HeaderIconButton
                id={`owner-chat-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                icon="chat"
                label={ACC_O28P_CHAT}
                href="https://chat.google.com/"
                target="_blank"
                rel="noopener noreferrer"
                onClick={onChatClick}
              />
              <HeaderIconButton
                id={`owner-email-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                icon="mail"
                label={ACC_O28P_EMAIL}
                href={emailUrl}
                target="_blank"
                rel="noopener noreferrer"
              />
            </div>
            {copied && (
              <div role="status" className="body-small text-ui-on-surface-variant">
                {ACC_O28P_CHAT_COPIED}
              </div>
            )}
          </div>
        </HoverFoot>
      )}
    </div>
  );
};

export { VIZ_INK };

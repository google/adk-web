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

import React, { useEffect, useRef, useState } from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { Menu } from '../../ui/menu/Menu.tsx';
import { MenuItem } from '../../ui/menu/MenuItem.tsx';
import { MenuDivider } from '../../ui/menu/MenuDivider.tsx';
import { SkeletonBone, boneWidth } from '../../ui/feedback/Skeleton.tsx';
import { cn } from '../../lib/utils.ts';
import { ACC_CARD_STATE_LAYER } from '../../ui/shared/card.ts';
import { ACC_FOCUS_RING } from '../../ui/shared/hoverInk.ts';
import { useOverflow } from '../../ui/shared/useOverflow.ts';
import type { SessionItem } from '../traces/useSessionLists.ts';
import {
  ADK_HEADER_NO_SESSIONS,
  ADK_HEADER_SESSIONS_LOADING,
  ADK_HEADER_SESSIONS_MENU,
  ADK_PLAYGROUND_NEW_SESSION,
  adkHeaderSessionAria,
} from '../../copy.ts';
import { ADK_SESSION_GLYPH } from '../../platform/core/glyphs.ts';

/**
 * The horizontal tab pills' scale (the current session stays a pill): 32px tall, full corners, borderless tonal
 * `surface-dim` fill at rest, 12px leading inset, primary ink (the icon and text use primary colors).
 * Shared by both interactive `PickerButton` and static `HeaderLabel`.
 */
const PILL = 'relative flex h-8 min-w-0 max-w-[260px] items-center gap-2 rounded-full bg-ui-surface-dim pl-3 text-ui-on-surface';
/**
 * The interactive session picker pill: adds the 8px trailing inset for the drop caret, the neutral
 * state layer painted over the tonal fill on hover, press and open, and the pill focus ring.
 */
const PICKER_PILL = cn(PILL, 'pr-2', ACC_CARD_STATE_LAYER, ACC_FOCUS_RING);
/**
 * The value in Body S, in the pill's ink, with no semi-bold.
 */
const LABEL = 'min-w-0 truncate body-small [color:inherit]';
/** A picker's drop caret, its one muted part (trailing dropdown carets on labeled pickers). */
const CARET = '-ml-1 text-ui-on-surface-variant';
/**
 * Both glyphs at the UI kit s step, at the weight `<Icon>`'s ramp gives that size
 * (Icons rule 2a). The label is not emphasized, so rule 2a's 540 exception does not apply.
 */
const GLYPH_SIZE = 16;

/** A pill glyph, 16px. */
const PillGlyph: React.FC<{ name: string; className?: string }> = ({ name, className }) => (
  <Icon size={GLYPH_SIZE} aria-hidden className={cn('shrink-0', className)}>
    {name}
  </Icon>
);

/**
 * A header picker: the 32px tonal pill, its 16px glyph 12px in, the value in Body S,
 * then the drop caret 8px from the end. Hover paints the state layer over the tonal fill
 * and an open menu holds it; the glyph and value keep their primary ink and the caret its
 * muted ink in every state (AGENTS.md "Hover: highlight the container, never underline").
 * The focus ring keeps the pill's shape.
 */
const PickerButton = React.forwardRef<
  HTMLButtonElement,
  { id: string; icon: string; label: string; ariaLabel: string; open: boolean; onClick: () => void; className?: string }
>(({ id, icon, label, ariaLabel, open, onClick, className }, ref) => {
  const { ref: overflowRef, truncated } = useOverflow<HTMLSpanElement>([label], false);
  return (
    <Tooltip content={label} placement="bottom" align="start" disabled={!truncated || open}>
      <button
        ref={ref}
        id={id}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        data-truncated={truncated ? '' : undefined}
        onClick={onClick}
        className={cn(PICKER_PILL, open && 'after:bg-ui-state-hover', className)}
      >
        <PillGlyph name={icon} />
        <span ref={overflowRef} className={LABEL}>
          {label}
        </span>
        <PillGlyph name="arrow_drop_down" className={CARET} />
      </button>
    </Tooltip>
  );
});
PickerButton.displayName = 'PickerButton';

/** The same tonal pill with nothing to pick: a deployed, cloud-only, remote or subagent session's title. */
export const HeaderLabel: React.FC<{ icon: string; label: string; id?: string }> = ({ icon, label, id }) => {
  const { ref: overflowRef, truncated } = useOverflow<HTMLSpanElement>([label], false);
  return (
    <Tooltip content={label} placement="bottom" align="start" disabled={!truncated}>
      <span
        id={id}
        tabIndex={truncated ? 0 : undefined}
        data-truncated={truncated ? '' : undefined}
        className={cn(PILL, 'pr-3', truncated && ACC_FOCUS_RING)}
      >
        <PillGlyph name={icon} />
        <span ref={overflowRef} className={LABEL}>
          {label}
        </span>
      </span>
    </Tooltip>
  );
};

/**
 * A 32px tonal icon pill paired beside the session picker, its icon optically the same size as
 * the chat session icon: shares `PickerButton`'s 32px height, surface-dim fill, state layer,
 * focus ring and 16px glyph ramp (`GLYPH_SIZE`).
 */
export const HeaderPillIconButton: React.FC<{
  id: string;
  icon: string;
  label: string;
  onClick: () => void;
  className?: string;
}> = ({ id, icon, label, onClick, className }) => (
  <Tooltip content={label}>
    <button
      id={id}
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        'relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ui-surface-dim text-ui-on-surface acc-touch-coarse',
        ACC_CARD_STATE_LAYER,
        ACC_FOCUS_RING,
        className,
      )}
    >
      <PillGlyph name={icon} />
    </button>
  </Tooltip>
);

export interface SessionPickerProps {
  /** The current session's title, or "Current session". */
  label: string;
  /** The agent's past sessions, newest first; undefined while they load. */
  sessions: SessionItem[] | undefined;
  currentId: string;
  /** A session id, or null for a new session. */
  onPick: (id: string | null) => void;
  /** Notifies the host when the picker menu opens or closes. */
  onOpenChange?: (open: boolean) => void;
}

/**
 * New session's plus moves 2px toward the start: `add_2` paints 3px inside its
 * 20px box and a title's first letter about 1px inside its line, so the plus's
 * ink lands where the session titles' ink starts (measured at 1512×910).
 */
const NEW_SESSION_GLYPH_INK = '-ml-0.5';

/**
 * The session picker (the dev UI's "Current session ▾" pill): New session, then the
 * agent's past sessions named by their first message, each with its compact
 * time and a check on the current one. Scrolls past eight and a half rows.
 * Every row starts on the menu's text edge (all the content is left aligned): the session titles take no glyph slot, so they
 * start under the plus, not under New session's label.
 */
export const SessionPicker: React.FC<SessionPickerProps> = ({ label, sessions, currentId, onPick, onOpenChange }) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const open = anchor !== null;
  const onOpenChangeRef = useRef(onOpenChange);
  useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  }, [onOpenChange]);
  useEffect(() => () => onOpenChangeRef.current?.(false), []);
  const setOpen = (next: HTMLElement | null) => {
    setAnchor(next);
    onOpenChange?.(next !== null);
  };
  const pick = (id: string | null) => {
    setOpen(null);
    if (id !== (currentId || null)) onPick(id);
  };

  return (
    <>
      <PickerButton
        ref={triggerRef}
        id="adk-header-session"
        icon={ADK_SESSION_GLYPH}
        label={label}
        ariaLabel={adkHeaderSessionAria(label)}
        open={open}
        onClick={() => setOpen(open ? null : triggerRef.current)}
      />
      <Menu
        anchorEl={anchor}
        open={open}
        onClose={() => setOpen(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        className="w-[360px]"
        aria-label={ADK_HEADER_SESSIONS_MENU}
        scrollAffordance
        maxVisibleItems={9.5}
      >
        <MenuItem
          id="adk-header-session-new"
          role="menuitem"
          headline={ADK_PLAYGROUND_NEW_SESSION}
          leadingSymbol="add_2"
          leadingIconContainerClassName={NEW_SESSION_GLYPH_INK}
          onClick={() => pick(null)}
        />
        <MenuDivider />
        {sessions === undefined ? (
          <div id="adk-header-session-loading" role="status" aria-label={ADK_HEADER_SESSIONS_LOADING}>
            <span className="sr-only">{ADK_HEADER_SESSIONS_LOADING}</span>
            {[0, 1, 2].map((i) => (
              <MenuItem
                key={i}
                aria-hidden
                disabled
                headline={<SkeletonBone width={boneWidth(180, i)} delay={i * 80} />}
                trailingContent={<SkeletonBone width={28} delay={i * 80 + 40} />}
              />
            ))}
          </div>
        ) : sessions.length === 0 ? (
          <MenuItem id="adk-header-session-none" role="menuitem" headline={ADK_HEADER_NO_SESSIONS} disabled />
        ) : (
          sessions.map((s) => (
            <MenuItem
              key={s.id}
              id={`adk-header-session-${s.id}`}
              role="menuitemradio"
              aria-checked={s.id === currentId}
              headline={s.title}
              trailingText={s.updated}
              selected={s.id === currentId}
              selectionType="single"
              onClick={() => pick(s.id)}
            />
          ))
        )}
      </Menu>
    </>
  );
};

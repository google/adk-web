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
 * The agent pages' header slots and search.
 *
 * `AdkPage` draws one header order: search, the page's icons, its view controls (a time range), the environment, the
 * labeled actions, then More (⋮). A page whose state lives in its body (Traces' list, a dataset's cases tab) renders
 * `<AdkHeaderPortal slot="controls">` or `<AdkHeaderSearch>` beside the filters it works with, and the node portals into
 * that spot in the header, so it shows only while the body renders it. Outside an `AdkPage` it renders in place.
 *
 * - **Alone in the header**: the field, open at rest. It is the UI kit inline search
 *   (`AdkInlineSearch`: 280x36, giving way down to 160px when the row narrows). Esc clears the words and keeps the field.
 * - **Paired with other controls**, or short of room even for 160px: the header's search icon (`[header search
 *   icon]`), and a press grows it into that same field in the row's flow (`HeaderSearchToggle`), to `openWidth`.
 */
import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { Icon } from '../../styles/Icons.tsx';
import { LiveIcon } from '../../styles/iconEffects/LiveIcon.tsx';
import { iconFxHostProps } from '../../styles/iconEffects/iconEffectPlayer.ts';
import { IconButton } from '../../ui/actions/IconButton.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { ACC_ACTION_BUTTON_SIZE, ACC_ACTION_GLYPH, ACC_ACTION_INK } from '../../ui/shared/HeaderIconButton.tsx';
import { ACC_EASE_GLIDE } from '../../ui/shared/motion.ts';
import { cn } from '../../lib/utils.ts';
import { isComposing } from '../../sdk/core/kernel/events.ts';
import { isSubmitKey } from '../../sdk/core/text/enterKey.ts';
import { ADK_PAGE_SEARCH_CLEAR } from '../../copy.ts';
import { InlineSearch } from './InlineSearch.tsx';

/** The field at rest, and the least it gives way to before the header falls back to the icon. */
export const ADK_HEADER_SEARCH_WIDTH = 280;
export const ADK_HEADER_SEARCH_MIN = 160;

/** The icon's box, and the field's when closed. */
const CLOSED_W = 36;
/**
 * Timings (seconds): width grows in 200ms and shrinks in 150ms; frame fades in 120ms; words fade in after 60ms and out
 * in 100ms, all on the strong ease-out (`ACC_EASE_GLIDE`).
 */
const OPEN_S = 0.2;
const CLOSE_S = 0.15;
const FRAME_S = 0.12;
const LABEL_DELAY_S = 0.06;
const LABEL_OUT_S = 0.1;

/** The inline search's frame on its own layer, so it can fade while the field grows; the host carries `group/hs`. */
const FRAME =
  'pointer-events-none absolute inset-0 rounded-full border border-ui-on-surface-low bg-ui-surface-bright transition-colors duration-short3 ease-standard group-hover/hs:border-ui-on-surface-variant group-focus-within/hs:!border-ui-on-surface';

/**
 * The opened field matches `AdkInlineSearch`: 1px hairline, 12px to the 16px glyph (centred 21px in). The icon button
 * centres its 20px glyph 18px in, so the glyph glides 3px right and scales 20px to 16px, and back as it closes.
 */
const GLYPH_ICON = { x: 0, scale: 1 };
const GLYPH_FIELD = { x: 1 + 12 + 16 / 2 - CLOSED_W / 2, scale: 16 / ACC_ACTION_GLYPH };

/** The header spots a page's body can portal into, in the header's order. */
export type HeaderSlotName = 'search' | 'icons' | 'controls' | 'environment';

export type HeaderHosts = Partial<Record<HeaderSlotName, HTMLElement | null>>;

const SlotContext = createContext<HeaderHosts | null>(null);

/** The page's search mode: `register` counts the mounted searches; `compact` draws the icon that opens the field. */
export interface HeaderSearchMode {
  register: () => () => void;
  compact: boolean;
  openWidth: number;
}

const SearchModeContext = createContext<HeaderSearchMode | null>(null);

/**
 * `AdkPage`'s side: one host element per slot (each `empty:hidden`), the value its children read, and the search's
 * mode: `searchShown` while a page's search is mounted, `compact` when paired or short of room.
 */
export function useHeaderHosts(compact = false, openWidth = ADK_HEADER_SEARCH_WIDTH) {
  const [search, setSearch] = useState<HTMLElement | null>(null);
  const [icons, setIcons] = useState<HTMLElement | null>(null);
  const [controls, setControls] = useState<HTMLElement | null>(null);
  const [environment, setEnvironment] = useState<HTMLElement | null>(null);
  const [searches, setSearches] = useState(0);
  const register = useCallback(() => {
    setSearches((n) => n + 1);
    return () => setSearches((n) => n - 1);
  }, []);
  const hosts = useMemo<HeaderHosts>(() => ({ search, icons, controls, environment }), [search, icons, controls, environment]);
  const searchMode = useMemo<HeaderSearchMode>(() => ({ register, compact, openWidth }), [register, compact, openWidth]);
  return {
    hosts,
    searchMode,
    searchShown: searches > 0,
    setSearchHost: setSearch,
    setIconsHost: setIcons,
    setControlsHost: setControls,
    setEnvironmentHost: setEnvironment,
  };
}

export const HeaderSlots: React.FC<{ hosts: HeaderHosts; searchMode?: HeaderSearchMode; children: React.ReactNode }> = ({ hosts, searchMode, children }) => (
  <SlotContext.Provider value={hosts}>
    <SearchModeContext.Provider value={searchMode ?? null}>{children}</SearchModeContext.Provider>
  </SlotContext.Provider>
);

/** Renders its children in the page header's `slot`; in place outside an `AdkPage`, nothing until the host mounts. */
export const HeaderPortal: React.FC<{ slot: HeaderSlotName; children: React.ReactNode }> = ({ slot, children }) => {
  const hosts = useContext(SlotContext);
  if (!hosts) return <>{children}</>;
  const host = hosts[slot];
  return host ? createPortal(children, host) : null;
};

export interface HeaderSearchProps {
  /** The input's id; the ✕ is `${id}-clear`, the compact fallback's icon `${id}-toggle`. */
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** The field's placeholder; also names the field, landmark, and fallback icon unless `ariaLabel` is given. */
  placeholder: string;
  /** Optional accessible name / icon tooltip when more specific than the ghost text (`placeholder`). */
  ariaLabel?: string;
  /** Enter applies the words (Logs asks the server only then). */
  onSubmit?: () => void;
}

/** The field, open at rest. `fluid`: in the header's slot it takes the slot's width (280px, down to 160px). */
const HeaderSearchField: React.FC<HeaderSearchProps & { fluid?: boolean }> = ({ id, value, onChange, placeholder, ariaLabel, onSubmit, fluid }) => (
  <div role="search" aria-label={ariaLabel ?? placeholder} data-adk-header-search-field="open" className={fluid ? 'w-full' : undefined}>
    <InlineSearch
      id={id}
      value={value}
      onChange={onChange}
      onSubmit={onSubmit}
      placeholder={placeholder}
      ariaLabel={ariaLabel}
      fluid={fluid}
      // With words, Esc clears them here and the page's own Escape waits (the field clears in `AdkInlineSearch`).
      onKeyDown={(e) => {
        if (e.key === 'Escape' && value) e.stopPropagation();
      }}
    />
  </div>
);

type SearchPhase = 'closed' | 'open' | 'closing';

function useSearchPhase({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  const reduce = !!useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<SearchPhase>(() => (value.trim() ? 'open' : 'closed'));
  // The words fade in only when the person opens the field; words that came with the page show at rest.
  const [fadeIn, setFadeIn] = useState(false);
  const [focusedWithin, setFocusedWithin] = useState(false);
  // Where focus goes after this change: the input once a press opens it, the icon once Esc or ✕ closes it.
  const focusNext = useRef<'input' | 'toggle' | null>(null);
  const expanded = phase === 'open';

  // Words from elsewhere (a link, a quick filter) open it, or, while the person isn't in it, close it.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value.trim() && phase !== 'open') setPhase('open');
    else if (!value.trim() && expanded && !focusedWithin) setPhase('closing');
  }

  const open = useCallback(() => {
    focusNext.current = 'input';
    setFadeIn(true);
    setPhase('open');
  }, []);
  const close = useCallback((refocus: boolean) => {
    focusNext.current = refocus ? 'toggle' : null;
    setPhase((p) => (p === 'closed' ? p : 'closing'));
  }, []);
  const clear = () => {
    onChange('');
    close(true);
  };

  useLayoutEffect(() => {
    const next = focusNext.current;
    if (!next) return;
    focusNext.current = null;
    if (next === 'input') input.current?.focus({ preventScroll: true });
    else document.getElementById(`${id}-toggle`)?.focus({ preventScroll: true });
  }, [phase, id]);

  // The field leaves once it has shrunk back into the icon; a press mid-way reopens it from where it shows.
  useEffect(() => {
    if (phase !== 'closing') return;
    const timer = window.setTimeout(() => setPhase('closed'), reduce ? 0 : CLOSE_S * 1000);
    return () => window.clearTimeout(timer);
  }, [phase, reduce]);

  const rootProps = {
    ref: root,
    onFocus: () => setFocusedWithin(true),
    onBlur: (e: React.FocusEvent) => {
      if (root.current?.contains(e.relatedTarget as Node | null)) return;
      setFocusedWithin(false);
      if (expanded && !value.trim()) close(false);
    },
  };
  return { phase, expanded, fadeIn, reduce, input, rootProps, open, clear };
}

/** The compact fallback, paired header icon, or section header search: grows smoothly inline into the search field. */
export const ExpandableSearch: React.FC<HeaderSearchProps & { openWidth?: number }> = ({
  id,
  value,
  onChange,
  placeholder,
  ariaLabel,
  onSubmit,
  openWidth = ADK_HEADER_SEARCH_WIDTH,
}) => {
  const { phase, expanded, fadeIn, reduce, input, rootProps, open, clear } = useSearchPhase({ id, value, onChange });
  const label = ariaLabel ?? placeholder;
  const ease = ACC_EASE_GLIDE;
  const travel = reduce ? { duration: 0 } : { duration: expanded ? OPEN_S : CLOSE_S, ease };
  return (
    <motion.div
      {...rootProps}
      data-adk-header-search-field={phase === 'open' ? 'open' : 'icon'}
      role={phase === 'closed' ? undefined : 'search'}
      aria-label={phase === 'closed' ? undefined : label}
      initial={false}
      animate={{ width: expanded ? openWidth : CLOSED_W }}
      transition={travel}
      onPointerDown={(e) => {
        if (!expanded || e.target !== e.currentTarget) return;
        e.preventDefault();
        input.current?.focus({ preventScroll: true });
      }}
      className="group/hs relative flex h-9 max-w-[calc(100vw-8.5rem)] shrink-0 items-center rounded-full [&_input]:placeholder:text-ui-on-surface-variant"
    >
      <motion.span aria-hidden className={FRAME} initial={false} animate={{ opacity: expanded ? 1 : 0 }} transition={reduce ? { duration: 0 } : { duration: FRAME_S, ease }} />
      <Tooltip content={label} disabled={phase !== 'closed'}>
        <IconButton
          {...iconFxHostProps}
          id={`${id}-toggle`}
          type="button"
          variant="on-surface"
          size={ACC_ACTION_BUTTON_SIZE}
          aria-label={label}
          aria-hidden={expanded || undefined}
          tabIndex={expanded ? -1 : undefined}
          onClick={open}
          className={cn('shrink-0', ACC_ACTION_INK, expanded && 'pointer-events-none')}
        >
          <motion.span aria-hidden className="flex" initial={false} animate={expanded ? GLYPH_FIELD : GLYPH_ICON} transition={travel}>
            <LiveIcon size={ACC_ACTION_GLYPH}>search</LiveIcon>
          </motion.span>
        </IconButton>
      </Tooltip>
      {phase !== 'closed' && (
        <motion.label
          inert={!expanded}
          initial={fadeIn ? { opacity: 0 } : false}
          animate={{ opacity: expanded ? 1 : 0 }}
          transition={reduce ? { duration: 0 } : expanded ? { duration: FRAME_S, delay: LABEL_DELAY_S, ease } : { duration: LABEL_OUT_S, ease }}
          className="relative flex h-full min-w-0 flex-1 items-center gap-2 overflow-hidden"
          style={{ cursor: 'text', paddingInlineStart: 1, paddingInlineEnd: 1 + (value ? 4 : 12) }}
        >
          <input
            ref={input}
            id={id}
            type="text"
            role="searchbox"
            data-sdk-own-escape={value ? '' : undefined}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              // Escape and Enter belong to an input method while it composes (cancel, confirm a candidate).
              if (isComposing(e)) return;
              if (e.key === 'Escape') {
                // The page's own Escape (a case panel, a view) waits: the field takes this one.
                e.preventDefault();
                e.stopPropagation();
                clear();
              } else if (isSubmitKey(e)) onSubmit?.();
            }}
            placeholder={placeholder}
            aria-label={label}
            className="h-full min-w-0 flex-1 bg-transparent body-medium text-ui-on-surface outline-none"
          />
          {value && (
            // Icon-only, so it names itself in the kit tooltip.
            <Tooltip content={ADK_PAGE_SEARCH_CLEAR}>
              <button
                id={`${id}-clear`}
                type="button"
                aria-label={ADK_PAGE_SEARCH_CLEAR}
                onClick={clear}
                className="relative ui-state-layer flex size-6 shrink-0 items-center justify-center rounded-full text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface"
              >
                <Icon size={16} aria-hidden>
                  close
                </Icon>
              </button>
            </Tooltip>
          )}
        </motion.label>
      )}
    </motion.div>
  );
};

/**
 * The page's search, in the header's first spot: the field open at rest, or the icon that opens it when paired or
 * short of room (`compact`). Outside an `AdkPage` it renders the field in place.
 */
export const HeaderSearch: React.FC<HeaderSearchProps> = (props) => {
  const hosts = useContext(SlotContext);
  const mode = useContext(SearchModeContext);
  const register = mode?.register;
  useLayoutEffect(() => register?.(), [register]);
  if (!hosts) return <HeaderSearchField {...props} />;
  const host = hosts.search;
  if (!host) return null;
  return createPortal(mode?.compact ? <ExpandableSearch {...props} openWidth={mode.openWidth} /> : <HeaderSearchField {...props} fluid />, host);
};

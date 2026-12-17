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
 * Top-bar Search for non-Home / leaf pages (`#acc-nav-search`).
 *
 * On desktop (`>= 640px`), rests as the compact 32px docked search box matching Home's header search (`HomeBarSearch`)
 * right after the breadcrumb divider, lifting into one connected elevated dropdown (`HomeSearchDropdownPanel`) on
 * focus, click, or `⌘K`, with no current-agent scope pill.
 *
 * On `<640px` phones (`useCompact`), stays a compact 36x36 Search icon button in the single-row top bar and opens the
 * same connected dropdown across `inset-x-2 top-[10px]` when tapped.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useLocation } from 'react-router-dom';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { LiveIcon } from '../../styles/iconEffects/LiveIcon.tsx';
import { iconFxHostProps } from '../../styles/iconEffects/iconEffectPlayer.ts';
import { IconButton } from '../../ui/actions/IconButton.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { ACC_ACTION_BUTTON_SIZE, ACC_ACTION_GLYPH, ACC_ACTION_INK } from '../../ui/shared/HeaderIconButton.tsx';
import { ACC_FLOAT_SURFACE, ACC_LEVEL } from '../../ui/shared/elevation.ts';
import { ACC_EASE_GLIDE } from '../../ui/shared/motion.ts';
import { useCompact } from '../../ui/shared/viewport.ts';
import { isInertOrUnrendered } from '../../sdk/core/kernel/dom.ts';
import { registerTopBarSearchToggle } from '../../platform/ask/homeSearchStore.ts';
import {
  ACC_HOME_SEARCH_CLEAR,
  ACC_HOME_SEARCH_LABEL,
  ACC_HOME_SEARCH_PLACEHOLDER_BUILDER,
  ACC_NAV_SEARCH,
  ACC_NAV_SEARCH_TOOLTIP,
} from '../../copy.ts';
import {
  HOME_SEARCH_BAR_SCALE,
  HOME_SEARCH_SHORTCUT_KEYS,
  HomeSearchDropdownPanel,
  useHomeSearchController,
} from './HomeAgentSearch.tsx';

type CompactPhase = 'closed' | 'open' | 'closing';

const CLOSE_S = 0.15;
const FRAME_S = 0.12;
const PANEL_DELAY_S = 0.04;

const BAR_ICON = { 'data-acc-bar-icon': '', ...iconFxHostProps } as const;

export interface TopBarInlineSearchProps {
  readonly id: string;
}

export const TopBarInlineSearch: React.FC<TopBarInlineSearchProps> = ({ id }) => {
  const location = useLocation();
  const routeKey = `${location.pathname}${location.search}`;
  const compact = useCompact();
  const reduceMotion = !!useReducedMotion();
  const [phase, setPhase] = useState<CompactPhase>('closed');
  const [query, setQuery] = useState('');
  const [seenRoute, setSeenRoute] = useState(routeKey);

  // Close cleanly if the route changes while open (e.g. Back button, agent switch, or left-rail click).
  if (routeKey !== seenRoute) {
    setSeenRoute(routeKey);
    if (phase !== 'closed') setPhase('closed');
    if (query !== '') setQuery('');
  }
  if (!compact && phase === 'closing') setPhase('closed');

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const focusNext = useRef<'input' | 'toggle' | 'blur' | null>(null);

  const expanded = phase === 'open';

  const openSearch = useCallback(() => {
    focusNext.current = 'input';
    setPhase('open');
  }, []);

  const closeSearch = useCallback(
    (refocus: boolean) => {
      if (compact) {
        focusNext.current = refocus ? 'toggle' : null;
        setPhase((prev) => (prev === 'closed' ? prev : 'closing'));
      } else {
        focusNext.current = refocus ? 'blur' : null;
        setPhase('closed');
      }
    },
    [compact],
  );

  const finishPick = useCallback(() => {
    focusNext.current = compact ? null : 'blur';
    setQuery('');
    setPhase('closed');
  }, [compact]);

  const dismissOutside = useCallback(() => {
    setQuery('');
    closeSearch(false);
  }, [closeSearch]);

  const dismissEscapeEmpty = useCallback(() => {
    closeSearch(true);
  }, [closeSearch]);

  const setOpen = useCallback(
    (next: boolean) => {
      if (next) openSearch();
      else closeSearch(false);
    },
    [openSearch, closeSearch],
  );

  // Register ⌘K toggle while mounted on non-Home pages.
  const toggleRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    toggleRef.current = () => {
      if (rootRef.current && isInertOrUnrendered(rootRef.current)) return;
      if (phase === 'open') {
        setQuery('');
        closeSearch(true);
      } else {
        openSearch();
      }
    };
  });
  useEffect(() => registerTopBarSearchToggle(() => toggleRef.current()), []);

  useLayoutEffect(() => {
    const next = focusNext.current;
    if (!next) return;
    focusNext.current = null;
    if (next === 'input') inputRef.current?.focus({ preventScroll: true });
    else if (next === 'blur') inputRef.current?.blur();
    else document.getElementById(id)?.focus({ preventScroll: true });
  }, [phase, id]);

  useEffect(() => {
    if (!compact || phase !== 'closing') return undefined;
    const timer = window.setTimeout(() => setPhase('closed'), reduceMotion ? 0 : CLOSE_S * 1000);
    return () => window.clearTimeout(timer);
  }, [compact, phase, reduceMotion]);

  const controller = useHomeSearchController({
    id,
    active: expanded,
    expanded,
    open: expanded,
    query,
    setQuery,
    setOpen,
    onFinish: finishPick,
    onDismissOutside: dismissOutside,
    onDismissEscapeEmpty: dismissEscapeEmpty,
    syncAskParam: false,
    inputRef,
    containerRef: rootRef,
    triggerRef,
    panelRef,
  });
  const { lb, clearQuery } = controller;

  const onTriggerMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as Node;
    if (target !== inputRef.current && !(target instanceof Element && target.closest('button'))) {
      event.preventDefault();
      inputRef.current?.focus({ preventScroll: true });
    }
    if (!expanded) openSearch();
  };

  if (compact) {
    return (
      <div
        ref={rootRef}
        data-acc-top-bar-search=""
        data-adk-header-search-field={expanded ? 'open' : 'icon'}
        role={expanded ? 'search' : undefined}
        aria-label={expanded ? ACC_HOME_SEARCH_LABEL : undefined}
        className="relative flex h-9 w-9 shrink-0 items-center"
      >
        <Tooltip content={ACC_NAV_SEARCH_TOOLTIP} disabled={phase !== 'closed'}>
          <IconButton
            {...BAR_ICON}
            id={id}
            type="button"
            variant="on-surface"
            size={ACC_ACTION_BUTTON_SIZE}
            aria-label={ACC_NAV_SEARCH}
            aria-haspopup="listbox"
            aria-expanded={expanded}
            aria-controls={expanded ? `${id}-list-listbox` : undefined}
            aria-hidden={expanded || undefined}
            tabIndex={expanded ? -1 : undefined}
            onClick={openSearch}
            className={cn('shrink-0', ACC_ACTION_INK, expanded && 'pointer-events-none opacity-0')}
          >
            <LiveIcon size={ACC_ACTION_GLYPH}>search</LiveIcon>
          </IconButton>
        </Tooltip>

        {phase !== 'closed' && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: expanded ? 1 : 0 }}
            transition={reduceMotion ? { duration: 0 } : { duration: FRAME_S, ease: ACC_EASE_GLIDE }}
            className={cn('fixed inset-x-2 top-[10px] z-[1000]', !expanded && 'pointer-events-none')}
          >
            <div
              data-home-search-shell="bar"
              data-home-search-expanded={expanded ? 'true' : 'false'}
              style={HOME_SEARCH_BAR_SCALE.corners}
              className={cn('flex w-full flex-col overflow-hidden', ACC_FLOAT_SURFACE)}
            >
              <div
                ref={triggerRef}
                onMouseDown={onTriggerMouseDown}
                className={cn('relative flex w-full shrink-0 cursor-text items-center', HOME_SEARCH_BAR_SCALE.trigger)}
              >
                <Icon size={HOME_SEARCH_BAR_SCALE.glyph} className="shrink-0 text-ui-on-surface-variant" aria-hidden>
                  search
                </Icon>
                {expanded && (
                  <>
                    <input
                      ref={inputRef}
                      {...lb.inputProps(
                        { expanded },
                        {
                          id: `${id}-input`,
                          type: 'search',
                          value: query,
                          placeholder: ACC_HOME_SEARCH_PLACEHOLDER_BUILDER,
                          'aria-label': ACC_HOME_SEARCH_LABEL,
                          'aria-keyshortcuts': HOME_SEARCH_SHORTCUT_KEYS,
                          autoComplete: 'off',
                          spellCheck: false,
                          enterKeyHint: 'go',
                          onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                            setQuery(event.target.value);
                          },
                        },
                      )}
                      className={cn(
                        'h-full min-w-0 flex-1 bg-transparent text-ui-on-surface outline-none placeholder:text-ui-on-surface-variant [&::-webkit-search-cancel-button]:appearance-none',
                        HOME_SEARCH_BAR_SCALE.input,
                      )}
                    />
                    {query && (
                      <Tooltip content={ACC_HOME_SEARCH_CLEAR} placement="bottom">
                        <button
                          id={`${id}-clear`}
                          type="button"
                          aria-label={ACC_HOME_SEARCH_CLEAR}
                          onClick={() => {
                            clearQuery();
                            inputRef.current?.focus({ preventScroll: true });
                          }}
                          className="ui-state-layer acc-touch-coarse relative flex size-6 shrink-0 items-center justify-center rounded-full text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface"
                        >
                          <Icon size={16} aria-hidden>
                            close
                          </Icon>
                        </button>
                      </Tooltip>
                    )}
                  </>
                )}
              </div>

              {expanded && (
                <HomeSearchDropdownPanel
                  id={id}
                  placement="bar"
                  controller={controller}
                  panelRef={panelRef}
                  enterDelay={PANEL_DELAY_S}
                />
              )}
            </div>
          </motion.div>
        )}
      </div>
    );
  }

  // Desktop (>= 640px): compact 32px pill search box matching HomeBarSearch, expanding downward into one connected box.
  return (
    <div
      ref={rootRef}
      data-acc-top-bar-search=""
      data-adk-header-search-field="open"
      role="search"
      aria-label={ACC_HOME_SEARCH_LABEL}
      className={cn('relative ms-1 min-w-0 flex-1 basis-0 max-w-[360px]', HOME_SEARCH_BAR_SCALE.slot)}
    >
      <div className={cn('absolute inset-x-0 top-0', expanded && 'z-[1000]')}>
        <div
          data-home-search-shell="bar"
          data-home-search-expanded={expanded ? 'true' : 'false'}
          style={HOME_SEARCH_BAR_SCALE.corners}
          className={cn(
            'flex w-full flex-col overflow-hidden transition-shadow duration-short3 ease-standard after:transition-colors after:duration-short3 after:ease-standard motion-reduce:transition-none motion-reduce:after:transition-none',
            expanded
              ? ACC_FLOAT_SURFACE
              : cn(
                  ACC_LEVEL.docked,
                  '[&:hover:not(:focus-within)]:after:border-ui-on-surface-variant focus-within:after:border-ui-on-surface',
                ),
          )}
        >
          <div
            {...BAR_ICON}
            id={id}
            ref={triggerRef}
            onMouseDown={onTriggerMouseDown}
            onClick={() => {
              if (!expanded) openSearch();
              inputRef.current?.focus({ preventScroll: true });
            }}
            className={cn('relative flex w-full shrink-0 cursor-text items-center', HOME_SEARCH_BAR_SCALE.trigger)}
          >
            <LiveIcon size={HOME_SEARCH_BAR_SCALE.glyph} className="shrink-0 text-ui-on-surface-variant">
              search
            </LiveIcon>
            <input
              ref={inputRef}
              {...lb.inputProps(
                { expanded },
                {
                  id: `${id}-input`,
                  type: 'search',
                  value: query,
                  placeholder: ACC_HOME_SEARCH_PLACEHOLDER_BUILDER,
                  'aria-label': ACC_HOME_SEARCH_LABEL,
                  'aria-keyshortcuts': HOME_SEARCH_SHORTCUT_KEYS,
                  autoComplete: 'off',
                  spellCheck: false,
                  enterKeyHint: 'go',
                  onFocus: () => {
                    if (!expanded) setPhase('open');
                  },
                  onClick: () => {
                    if (!expanded) setPhase('open');
                  },
                  onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                    setQuery(event.target.value);
                    if (!expanded) setPhase('open');
                  },
                },
              )}
              className={cn(
                'peer h-full min-w-0 flex-1 bg-transparent text-ui-on-surface outline-none placeholder:text-ui-on-surface-variant [&::-webkit-search-cancel-button]:appearance-none',
                HOME_SEARCH_BAR_SCALE.input,
              )}
            />
            {query && (
              <Tooltip content={ACC_HOME_SEARCH_CLEAR} placement="bottom">
                <button
                  id={`${id}-clear`}
                  type="button"
                  aria-label={ACC_HOME_SEARCH_CLEAR}
                  onClick={(event) => {
                    event.stopPropagation();
                    clearQuery();
                    setPhase('open');
                    inputRef.current?.focus({ preventScroll: true });
                  }}
                  className="ui-state-layer acc-touch-coarse relative flex size-6 shrink-0 items-center justify-center rounded-full text-ui-on-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface"
                >
                  <Icon size={16} aria-hidden>
                    close
                  </Icon>
                </button>
              </Tooltip>
            )}
          </div>

          {expanded && (
            <HomeSearchDropdownPanel
              id={id}
              placement="bar"
              controller={controller}
              panelRef={panelRef}
            />
          )}
        </div>
      </div>
    </div>
  );
};

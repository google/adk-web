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
 * AccModeNav: the agent-level left panel. Renders only when at level `'agent'` (`AdkRoutes` /
 * `AccShell` hide the panel on top-level pages). Draws Overview + lifecycle groups; in Builder, every stage is listed and
 * the ones the agent in scope cannot use draw off with their reason following the pointer, and zero product lockup, header row,
 * search row, footer settings/cloud rows, or status dots/puzzle badges render.
 */
import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Icon } from '../styles/Icons.tsx';
import { NavRailContext } from '../ui/navigation-rail/navRailContext.ts';
import { NavRailListItem } from '../ui/navigation-rail/NavRailListItem.tsx';
import { Tooltip } from '../ui/tooltip/Tooltip.tsx';
import { useModeNav } from '../features/navigation/useNav.ts';
import { useExtensionCatalog } from '../features/extensions/catalog/useExtensionCatalog.ts';
import { ACC_MODE_NAV_ARIA, accModeNavCollapsedTooltip } from '../copy.ts';

const cn = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(' ');

/** The space above a group: 8px open / 10px collapsed for the first group, 14px for later groups. */
export const modeNavGap = (first: boolean, expanded: boolean): string =>
  first ? (expanded ? 'pt-2' : 'pt-2.5') : 'pt-3.5';

/** The tree's fade on a mode switch: out in 150ms where it stands, then in. */
const FADE = { duration: 0.15, ease: [0.4, 0, 0.2, 1] as const };

export const ModeNav: React.FC<{ isNavExpanded: boolean }> = ({ isNavExpanded }) => {
  const reduceMotion = !!useReducedMotion();
  // The Extensions group follows the drawer's order (decision 8): the catalog's installed ids, in the person's order.
  const { installedIds } = useExtensionCatalog();
  const { nav, open, intent } = useModeNav({ extensionOrder: installedIds });
  const railCtx = React.useContext(NavRailContext);
  const effectiveExpanded = railCtx.isExpanded ?? isNavExpanded;
  const collapsed = !effectiveExpanded;
  return (
    <div className="flex w-full flex-col overflow-x-clip" data-acc-mode-nav={nav.mode} data-nav-level={nav.level}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.nav
          key={nav.mode}
          aria-label={ACC_MODE_NAV_ARIA}
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1, transition: reduceMotion ? { duration: 0 } : FADE }}
          exit={reduceMotion ? undefined : { opacity: 0, transition: FADE }}
          className="flex min-w-0 flex-col"
        >
          {nav.groups.map((group, index) => {
            const gap = modeNavGap(index === 0, effectiveExpanded);
            return (
              <div key={group.id} role="group" aria-label={group.label ?? undefined} data-acc-mode-group={group.id} className="flex flex-col">
                {group.label ? (
                  <div className={gap}>
                    <div className="relative flex h-[32px] items-center">
                      <div className="w-full min-w-0" aria-hidden={collapsed || undefined}>
                        <NavRailListItem variant="header" headline={group.label} navCollapsed={collapsed} />
                      </div>
                      <span
                        aria-hidden
                        data-nav-group-divider=""
                        className={cn(
                          'pointer-events-none absolute left-2 top-1/2 h-px w-5 -translate-y-1/2 bg-ui-on-surface-low transition-opacity motion-reduce:transition-none motion-reduce:delay-0',
                          collapsed ? 'opacity-100 duration-150 delay-[60ms]' : 'opacity-0 duration-100 delay-0',
                        )}
                      />
                    </div>
                  </div>
                ) : (
                  <div className={gap} aria-hidden />
                )}
                {group.items.map((row) => {
                  const item = (
                  <NavRailListItem
                    key={row.id}
                    {...intent(row)}
                    data-nav-row={row.id}
                    data-nav-expands={row.action ? '' : undefined}
                    navCollapsed={collapsed}
                    headline={row.label}
                    leadingContent={<Icon className="text-[20px]">{row.icon}</Icon>}
                    selectedStyle="workspace"
                    selected={row.selected}
                    disabled={!row.route && !row.action}
                    aria-current={row.selected ? 'page' : undefined}
                    tooltip={collapsed ? accModeNavCollapsedTooltip(row.label, row.description) : undefined}
                    trailingContent={
                      !effectiveExpanded || row.action || !row.externalLink ? undefined : (
                        <Icon size={16} aria-hidden className="text-ui-on-surface-variant">
                          open_in_new
                        </Icon>
                      )
                    }
                    onClick={() => open(row)}
                  />
                  );
                  // A row that's off can't take the pointer itself, so its wrapper names why, under the pointer.
                  return row.disabledReason ? (
                    <Tooltip key={row.id} content={row.disabledReason} followCursor>
                      <div data-nav-row-off={row.id}>{item}</div>
                    </Tooltip>
                  ) : (
                    <React.Fragment key={row.id}>{item}</React.Fragment>
                  );
                })}
              </div>
            );
          })}
        </motion.nav>
      </AnimatePresence>
    </div>
  );
};

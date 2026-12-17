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
 * The right-hand Extensions drawer, built on the UI kit `Sheet` (`side="right"`): full viewport
 * height over the Dialog scrim, resizable in width. One level:
 *
 * - Fluid inline search over two sections: Installed, in the person's order
 *   (`useExtensionCatalog().installed`), then Others, A to Z. Every extension is one `ExtensionCard`, Substrate
 *   included.
 * - An installed card pins the extension as its own Home tab, with no limit, and reorders by its grip: a pointer drag in the one or two column grid with a lifted card, or the arrow keys,
 *   Home and End on the focused grip, announced in a polite live region. Off while the search has text. A
 *   drop saves `setExtensionOrder`, which also orders the pinned tabs and the agent panel's extension rows.
 * - A card or its `+` opens the extension's details page (`/extensions/<id>`), landing on its Agents tab
 *   when it needs attention; the drawer closes.
 * - A card's tile carries the one `AlertBadge` when its extension needs the person; nothing more here.
 */
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Sheet } from '../../ui/overlays/Sheet.tsx';
import { ACC_CARD, ACC_CARD_MUTED } from '../../ui/shared/card.ts';
import { AsyncSurface, type AsyncSource } from '../../platform/asyncState/index.ts';
import { scrollEdgeMask } from '../../platform/shared/fields.tsx';
import { InlineSearch } from '../../platform/shared/PageFrame.tsx';
import { useAppNavigate } from '../../platform/core/state.ts';
import { ROUTES } from '../../routes.ts';
import { useHubExtensionRows } from '../../platform/extensions/commandRuns.ts';
import { ACC_EXTENSIONS_DRAWER_ID, useExtensionsDrawerWidth } from '../../platform/extensions/drawerStore.ts';
import { setExtensionOrder } from '../../platform/extensions/extensionLayout.ts';
import { marketMatches, type MarketEntry } from '../../platform/extensions/marketplace.ts';
import { useReorder } from '../../sdk/react/useReorder.ts';
import { REORDER_GHOST, REORDER_GRABBING, useCardFeedback } from '../../sdk/patterns/connected-cards/reorderParts.tsx';
import { SectionHeader } from '../../sdk/patterns/section-header/SectionHeader.tsx';
import { EXT_CARD_GRID, ExtensionCard, ExtensionCardLifted } from './ExtensionCards.tsx';
import { ExtensionCommandDialog, type ExtensionCommand } from './details/ExtensionCommandDialog.tsx';
import { useExtensionCatalog } from './catalog/useExtensionCatalog.ts';
import { noticeFor } from './catalog/extensionNotices.ts';
import { usePinAsTab } from './home/pinnedViews.ts';
import {
  ACC_EMPTY_REFRESH,
  ACC_EXT_ADD,
  ACC_EXT_ARIA_RESIZE,
  ACC_EXT_DRAWER_ADD_COMMAND,
  ACC_EXT_DRAWER_ADD_LEAD,
  ACC_EXT_DRAWER_CATALOG,
  ACC_EXT_DRAWER_EMPTY_BODY_LOCAL,
  ACC_EXT_DRAWER_EMPTY_BODY_REMOTE,
  ACC_EXT_DRAWER_EMPTY_TITLE,
  ACC_EXT_DRAWER_INSTALLED,
  ACC_NAV_EXTENSIONS_FOOT,
  ACC_STATUS_MOVE_HINT,
  ADK_EXT_HUB_CONFLICTS_LABEL,
  ADK_EXT_HUB_INCOMPATIBLE_ANY,
  ADK_EXT_HUB_INCOMPATIBLE_LINE,
  ADK_EXT_HUB_SEARCH_PLACEHOLDER,
  ADK_EXT_MARKET_NO_MATCH,
  ADK_EXT_SAMPLE_AGENT_NOTE,
  LUM_DIALOG_CLOSE,
  accStatusMoved,
} from '../../copy.ts';

const CATALOG_ID = 'adk-extensions-hub';
/** The details page's landing for an extension that needs attention (its Agents tab, the item highlighted). */
const ATTENTION_LANDING = { tab: 'agents', spot: 'extension:attention' } as const;

/** The catalog under Installed: a narrow-level section titled "Others"; alone, the cards need no title. */
const DrawerCatalogSection: React.FC<{ titled: boolean; children: React.ReactNode }> = ({ titled, children }) =>
  titled ? (
    <SectionHeader id={`${CATALOG_ID}-others`} title={ACC_EXT_DRAWER_CATALOG} level="narrow">
      {children}
    </SectionHeader>
  ) : (
    <>{children}</>
  );

function useScrollFade() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState({ top: false, bottom: false });
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const top = el.scrollTop > 1;
    const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    setEdges((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
  }, []);
  const setNode = useCallback(
    (el: HTMLDivElement | null) => {
      ref.current = el;
      measure();
    },
    [measure],
  );
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    Array.from(el.children).forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  });
  return { setNode, onScroll: measure, style: scrollEdgeMask(edges) };
}

const DrawerScrollBox: React.FC<{ className: string; children: React.ReactNode }> = ({ className, children }) => {
  const { setNode, onScroll, style } = useScrollFade();
  return (
    <div ref={setNode} onScroll={onScroll} style={style} className={className}>
      {children}
    </div>
  );
};

export interface ExtensionsDrawerProps {
  open: boolean;
  /** Agent in context when opened from an agent page, Learnings, or an agent's extension tab. */
  agent?: string;
  onClose: () => void;
  /** Increments on each fresh open so the search resets cleanly. */
  openCount?: number;
}

export const ExtensionsDrawer: React.FC<ExtensionsDrawerProps> = ({ open, agent, onClose, openCount = 0 }) => {
  const navigate = useAppNavigate();
  const resize = useExtensionsDrawerWidth();
  const catalog = useExtensionCatalog(agent || undefined);
  const { entries, installed, others, pinned: pinnedEntries, notices, access, installedIds, defaultPinnedIds } = catalog;
  const pinnedIds = new Set(pinnedEntries.map((e) => e.id));
  const { hubDoc, sampleAgentError, loading, error, refetch } = useHubExtensionRows();
  const pinAsTab = usePinAsTab();

  const [search, setSearch] = useState('');
  const [addCommand, setAddCommand] = useState<ExtensionCommand | null>(null);
  // Reset search on each fresh open of the drawer.
  const [lastOpenCount, setLastOpenCount] = useState(openCount);
  const [wasOpen, setWasOpen] = useState(open);
  if (openCount !== lastOpenCount || (open && !wasOpen)) {
    setLastOpenCount(openCount);
    setWasOpen(open);
    setSearch('');
    setAddCommand(null);
  } else if (!open && wasOpen) {
    setWasOpen(false);
    setAddCommand(null);
  }
  const hasEntries = installed.length > 0 || others.length > 0;
  const searching = hasEntries && search.trim().length > 0;

  // ── Reorder: the SDK's grid drag and keys, Key metrics' numbers, scrolling the drawer near its edges ──
  const hintId = useId();
  const feedback = useCardFeedback();
  const gridEl = useRef<HTMLUListElement | null>(null);
  const liftedEl = useRef<HTMLDivElement | null>(null);
  const liveEl = useRef<HTMLParagraphElement | null>(null);
  const [lifted, setLifted] = useState<{ id: string; width: number; height: number } | null>(null);
  const byId = new Map(installed.map((e) => [e.id, e] as const));
  const names = useRef(byId);
  useLayoutEffect(() => {
    names.current = byId;
  });
  const nameOf = (id: string) => names.current.get(id)?.name ?? id;
  const moved = (say: { key: string; position: number; total: number }) => accStatusMoved(nameOf(say.key), say.position, say.total);
  const { order, draft, itemProps, handleProps } = useReorder({
    preset: 'keyMetrics',
    value: installedIds,
    onValueChange: (ids) => setExtensionOrder(ids),
    disabled: () => searching,
    feedback,
    label: nameOf,
    announce: (text) => {
      if (liveEl.current && text) liveEl.current.textContent = text;
    },
    announceDelay: 0,
    messages: { drop: moved, moved },
    grabbingCursor: REORDER_GRABBING,
    // The drawer scrolls; Key metrics' page grid does not.
    autoScroll: {},
    preview: { adopt: true, of: () => liftedEl.current, onRemove: () => setLifted(null) },
    onDrag: (event) => {
      if (event.phase !== 'lift') return;
      const li = gridEl.current?.querySelector(`[data-ext-card="${CSS.escape(event.key)}"]`);
      const box = li?.getBoundingClientRect();
      // The lifted card renders now, so the drag adopts it in the same move (`preview.of`).
      if (box) flushSync(() => setLifted({ id: event.key, width: box.width, height: box.height }));
    },
  });
  const dragId = draft?.pointer ? draft.key : null;

  const installedShown: readonly MarketEntry[] = searching
    ? installed.filter((e) => marketMatches(e, search, 'all'))
    : order.map((id) => byId.get(id)).filter((e): e is MarketEntry => Boolean(e));
  const othersShown = others.filter((e) => marketMatches(e, search, 'all'));

  const hubRepoErrors = (hubDoc?.repos ?? []).filter(
    (entry): entry is { agent: string; repo: string; error: string } => typeof entry.error === 'string' && entry.error.length > 0,
  );
  const hubDiagnostics: string[] = [];
  if (sampleAgentError) hubDiagnostics.push(ADK_EXT_SAMPLE_AGENT_NOTE);
  if (hubDoc) {
    hubDiagnostics.push(...(hubDoc.notes ?? []));
    if (hubDoc.conflicts.length > 0) {
      hubDiagnostics.push(ADK_EXT_HUB_CONFLICTS_LABEL.replace('{conflicts}', hubDoc.conflicts.join(', ')));
    }
    for (const inc of hubDoc.incompatible) {
      hubDiagnostics.push(
        ADK_EXT_HUB_INCOMPATIBLE_LINE.replace('{extension}', inc.extension)
          .replace('{scope}', inc.scope)
          .replace('{requires}', inc.requires ?? ADK_EXT_HUB_INCOMPATIBLE_ANY)
          .replace('{running}', inc.running),
      );
    }
  }

  /** A card or its `+` opens the extension's details page; the drawer gives way. */
  const openDetails = (entry: MarketEntry) => {
    const landing = notices.has(entry.id) ? ATTENTION_LANDING : {};
    // `app: ''`: the details page belongs to no agent, wherever the drawer opened.
    navigate(`${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/${encodeURIComponent(entry.id)}`, { app: '', ...landing });
    onClose();
  };

  const liftedEntry = lifted ? byId.get(lifted.id) : undefined;
  const drawerSource: AsyncSource<readonly MarketEntry[], unknown> = {
    data: hasEntries ? entries : [],
    isPending: !hasEntries && loading,
    error: !hasEntries && !sampleAgentError ? error : null,
    retry: () => void refetch(),
  };

  return (
    <>
      <Sheet
        id={ACC_EXTENSIONS_DRAWER_ID}
        open={open}
        onClose={onClose}
        side="right"
        closeLabel={LUM_DIALOG_CLOSE}
        title={ACC_NAV_EXTENSIONS_FOOT}
        resize={{
          width: resize.width,
          min: resize.min,
          max: resize.max,
          defaultWidth: resize.defaultWidth,
          label: ACC_EXT_ARIA_RESIZE,
          onChange: resize.onChange,
          onDragChange: resize.onDragChange,
          onReset: resize.onReset,
        }}
      >
        <div id={CATALOG_ID} className="flex min-h-0 flex-1 flex-col">
          {hasEntries && (
            <div className="shrink-0 px-6 pb-4" data-adk-header-search-field="open">
              <InlineSearch
                id={`${CATALOG_ID}-search`}
                value={search}
                onChange={setSearch}
                placeholder={ADK_EXT_HUB_SEARCH_PLACEHOLDER}
                fluid
              />
            </div>
          )}
          {/* Sections 32px apart in the drawer. */}
          <DrawerScrollBox className="scroll-thin flex min-h-0 flex-1 flex-col gap-8 overflow-y-auto px-6 pb-6">
            {(hubDiagnostics.length > 0 || hubRepoErrors.length > 0) && (
              <div id={`${CATALOG_ID}-hub-notes`} className={ACC_CARD}>
                {hubDiagnostics.map((line) => (
                  <p key={line} className={ACC_CARD_MUTED}>
                    {line}
                  </p>
                ))}
                {hubRepoErrors.map((entry) => (
                  <p key={`${entry.agent}:${entry.repo}`} id={`${CATALOG_ID}-repo-error-${entry.agent}`} className={ACC_CARD_MUTED}>
                    {`${entry.agent} (${entry.repo}): ${entry.error}`}
                  </p>
                ))}
              </div>
            )}

            <AsyncSurface
              id={`${CATALOG_ID}-surface`}
              source={drawerSource}
              isEmpty={(list) => list.length === 0}
              loading={{ id: `${CATALOG_ID}-loading`, label: ACC_NAV_EXTENSIONS_FOOT }}
              empty={{
                id: `${CATALOG_ID}-empty`,
                scene: 'extensions',
                scope: 'section',
                title: ACC_EXT_DRAWER_EMPTY_TITLE,
                body: access.remote ? ACC_EXT_DRAWER_EMPTY_BODY_REMOTE : ACC_EXT_DRAWER_EMPTY_BODY_LOCAL,
                action: access.remote
                  ? { label: ACC_EMPTY_REFRESH, onClick: () => void refetch() }
                  : {
                      label: ACC_EXT_ADD,
                      onClick: () =>
                        setAddCommand({
                          title: ACC_EXT_ADD,
                          lead: ACC_EXT_DRAWER_ADD_LEAD,
                          command: ACC_EXT_DRAWER_ADD_COMMAND,
                        }),
                    },
              }}
            >
              {() => (
                <div className="flex flex-col gap-8">
                  {installedShown.length > 0 && (
                    // The drawer's section titles step down one role: Emphasized Body L h3s.
                    <SectionHeader id={`${CATALOG_ID}-installed`} title={ACC_EXT_DRAWER_INSTALLED} level="narrow">
                      <ul ref={gridEl} id={`${CATALOG_ID}-installed-board`} className={EXT_CARD_GRID}>
                        {installedShown.map((e) => {
                          const pinned = pinnedIds.has(e.id);
                          return (
                            <ExtensionCard
                              key={e.id}
                              idPrefix={CATALOG_ID}
                              entry={e}
                              canMutate={access.canMutate}
                              canOpenInstall={access.canOpenInstall}
                              onOpen={openDetails}
                              notice={noticeFor(notices, e.id)}
                              reorderItem={searching ? undefined : itemProps(e.id, { className: dragId === e.id ? 'opacity-0' : undefined })}
                              layout={{
                                pinned,
                                // A pin names its tab, with the way there (the drawer gives way on that press).
                                onTogglePin: () => pinAsTab(e, installedIds, onClose, defaultPinnedIds),
                                grip: searching || installedShown.length < 2 ? undefined : handleProps(e.id),
                                gripHintId: hintId,
                              }}
                            />
                          );
                        })}
                      </ul>
                    </SectionHeader>
                  )}

                  {installedShown.length === 0 && othersShown.length === 0 ? (
                    <p id={`${CATALOG_ID}-no-match`} className="body-medium text-ui-on-surface-variant">
                      {ADK_EXT_MARKET_NO_MATCH}
                    </p>
                  ) : othersShown.length > 0 ? (
                    // Under Installed the rest is its own section, titled one role down.
                    <DrawerCatalogSection titled={installedShown.length > 0}>
                      <ul id={`${CATALOG_ID}-board`} className={EXT_CARD_GRID}>
                        {othersShown.map((e) => (
                          <ExtensionCard
                            key={e.id}
                            idPrefix={CATALOG_ID}
                            entry={e}
                            canMutate={access.canMutate}
                            canOpenInstall={access.canOpenInstall}
                            onOpen={openDetails}
                            notice={noticeFor(notices, e.id)}
                          />
                        ))}
                      </ul>
                    </DrawerCatalogSection>
                  ) : null}
                </div>
              )}
            </AsyncSurface>
          </DrawerScrollBox>
          <span id={hintId} className="sr-only">
            {ACC_STATUS_MOVE_HINT}
          </span>
          <p ref={liveEl} role="status" className="sr-only" data-ext-order-live="" />
        </div>
        {lifted &&
          liftedEntry &&
          createPortal(
            <div ref={liftedEl} aria-hidden data-ext-lifted="" className={REORDER_GHOST} style={{ width: lifted.width, height: lifted.height }}>
              <ExtensionCardLifted entry={liftedEntry} notice={noticeFor(notices, liftedEntry.id)} />
            </div>,
            document.body,
          )}
      </Sheet>
      <ExtensionCommandDialog
        id={`${CATALOG_ID}-add-cli`}
        open={open && addCommand !== null}
        command={addCommand}
        onClose={() => {
          setAddCommand(null);
          void refetch();
        }}
      />
    </>
  );
};

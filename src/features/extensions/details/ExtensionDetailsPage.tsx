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
 * An extension's details page, `/extensions/<id>`. It replaces the drawer's second level: a card or link opens it, and the
 * trail `Home / Extensions / <extension>` leads back (Extensions opens the drawer). One header in both states, the
 * card's lockup one size up, with no extension tag:
 *
 * - Not installed: Add extension, the one accent. The body is the developer's listing: hero, overview, Permissions and
 *   Information. Nothing about agents yet (and no tabs).
 * - Installed: the pin, which makes this extension's details view its own Home tab (no limit;
 *   the pinned view renders this details content directly, no homepage module), and any fleet entry's refresh on its management tabs in the header; the More menu holds Settings (when
 *   the extension has settings), entry actions, and Remove extension last after a divider.
 *   The management body renders through the shared `ExtensionDetailsContent` owner with the `About` tab included
 *   (`?tab=about`; legacy `?view=about` redirects to `?tab=about`), while pinned Home tabs omit `About`.
 *
 * Add, Remove and Enable act in the UI when this hub can make the change, else they open the CLI modal with the
 * command. A link that carries `spot=extension:attention` opens the Agents tab and lands on it:
 * the badges' landing.
 */
import React, { useCallback, useState } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '../../../ui/foundation/Button.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import type { MoreMenuItem } from '../../../ui/shared/MoreMenu.tsx';
import { ACC_SPOT_PARAM } from '../../../ui/shared/spot.ts';
import { PinGlyph } from '../../../platform/navigation/RowPin.tsx';
import { ROUTES } from '../../../routes.ts';
import { ADK_TONAL_ON_DIALOG, FormDialog } from '../../../platform/shared/fields.tsx';
import { PageFrame } from '../../../platform/shared/PageFrame.tsx';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { useExtensionActions } from '../../../platform/extensions/index.ts';
import { useHubExtensionRows } from '../../../platform/extensions/commandRuns.ts';
import { openAccExtensions } from '../../../platform/extensions/drawerStore.ts';
import { installScopeOfEntry, installWhereOfScope, type MarketEntry } from '../../../platform/extensions/marketplace.ts';
import { useNameExtensionPage } from '../../../platform/extensions/extensionPageName.ts';
import { toast } from '../../../sdk/patterns/toast/toastStore.ts';
import { ExtensionTile } from '../ExtensionCards.tsx';
import { showExtensionRemovedToast } from '../extRemovedToast.tsx';
import { ExtensionSettingsSection } from '../settings/ExtensionSettingsSection.tsx';
import type { EntryFrameParts } from '../entries/ExtensionEntryPage.tsx';
import { isActiveEntry, useExtensionCatalog } from '../catalog/useExtensionCatalog.ts';
import { noticeFor } from '../catalog/extensionNotices.ts';
import { usePinAsTab } from '../home/pinnedViews.ts';
import { ExtensionCommandDialog, type ExtensionCommand } from './ExtensionCommandDialog.tsx';
import { ExtensionOverview } from './ExtensionOverview.tsx';
import { ExtensionEnablePicker, type AgentsTable } from './ExtensionAgentsTab.tsx';
import {
  EXT_DETAILS_ABOUT_TAB,
  EXT_DETAILS_AGENTS_TAB,
  EXT_DETAILS_DEFAULT_ID,
  ExtensionDetailsContent,
  useExtensionDetailsRuntime,
} from './ExtensionDetailsContent.tsx';
import {
  ACC_BROWSE_EXTENSIONS_CTA,
  ACC_NAV_EXTENSIONS_FOOT,
  ACC_EXT_ADD,
  ACC_EXT_CLI_LEAD,
  ACC_EXT_ENABLE_CRUMB,
  ACC_EXT_NOT_FOUND_BODY,
  ACC_EXT_PIN_TAB_TIP,
  ACC_EXT_REMOVE,
  ACC_EXT_SETTINGS,
  ACC_EXT_UNPIN_TAB_TIP,
  ACC_PAGE_ABOUT_DONE,
  accExtAddCliTitle,
  accExtAddedStatus,
  accExtAttentionStrip,
  accExtByPublisher,
  accExtCliLeadInProject,
  accExtEnableCliTitle,
  accExtEnableTitle,
  accExtEnabledToast,
  accExtNotFoundTitle,
  accExtPinTabLabel,
  accExtRemoveCliCommand,
  accExtRemoveCliTitle,
  accExtRemovedFromToast,
  accExtSettingsTitle,
  accExtUnpinTabLabel,
} from '../../../copy.ts';

const ID = EXT_DETAILS_DEFAULT_ID;
const AGENTS_TAB = EXT_DETAILS_AGENTS_TAB;
const SPOT_LANDING = 'extension:attention';

/** The name agents-cli knows the extension by, for the commands. */
const cliNameOf = (entry: MarketEntry): string => entry.spec?.name ?? entry.hub?.name ?? entry.id;

/** The command that adds it for every agent: the catalog's, else `agents-cli extension add <name> --global`. */
const addCommandOf = (entry: MarketEntry): string => entry.command ?? `agents-cli extension add ${cliNameOf(entry)} --global`;

/** The command that adds it for one agent: the same reference at project scope, run in the agent's folder. */
const projectAddCommandOf = (entry: MarketEntry): string => addCommandOf(entry).replace(/\s--global\b/, '');

export const ExtensionDetailsPage: React.FC<{ agentsTable: AgentsTable }> = ({ agentsTable }) => {
  const { extension = '' } = useParams();
  const [search] = useSearchParams();
  const catalog = useExtensionCatalog();
  const { pending } = useHubExtensionRows();
  const entry = catalog.find(extension);
  // A name the catalog lacks may still come with the hub's list: wait for it, then say there is no such extension.
  const source: AsyncSource<MarketEntry | null, unknown> = {
    data: entry ?? (pending ? undefined : null),
    isPending: !entry && pending,
    error: null,
    isEmpty: (d) => d === null,
  };
  const wrap = (node: React.ReactNode) => (
    <PageFrame id={ID} title={accExtNotFoundTitle(extension)} titleHidden>
      {node}
    </PageFrame>
  );

  return (
    <AsyncSurface
      id={ID}
      source={source}
      resetKey={extension}
      loading={{ id: `${ID}-loading`, label: ACC_NAV_EXTENSIONS_FOOT, wrap }}
      empty={{
        id: `${ID}-missing`,
        scene: 'extensions',
        scope: 'page',
        title: accExtNotFoundTitle(extension),
        body: ACC_EXT_NOT_FOUND_BODY,
        action: { label: ACC_BROWSE_EXTENSIONS_CTA, onClick: () => openAccExtensions() },
      }}
      emptyWrap={wrap}
    >
      {(found) =>
        !found ? null : found.id !== extension ? (
          // One address per extension: any name it goes by lands on the catalog's (`/extensions/substrate` -> `ax-substrate`).
          <Navigate
            replace
            to={{ pathname: `${ROUTES.DEV_TOOLS_ADK_EXTENSIONS}/${encodeURIComponent(found.id)}`, search: search.toString() ? `?${search.toString()}` : '' }}
          />
        ) : (
          <ExtensionDetails key={found.id} entry={found} table={agentsTable} />
        )
      }
    </AsyncSurface>
  );
};

const ExtensionDetails: React.FC<{ entry: MarketEntry; table: AgentsTable }> = ({ entry, table }) => {
  const [search, setSearch] = useSearchParams();
  const location = useLocation();
  const catalog = useExtensionCatalog();
  const { access, pinned: pinnedEntries, installedIds, defaultPinnedIds, notices } = catalog;
  const { installExtension, removeExtension } = useExtensionActions();
  const { refetch: refetchHub } = useHubExtensionRows();
  const [command, setCommand] = useState<ExtensionCommand | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [status, setStatus] = useState('');

  // The trail's leaf is this page's title (`Home / Extensions / <name>`).
  useNameExtensionPage(entry.id, entry.name);
  const installed = isActiveEntry(entry);
  const { hub, rows, toolbarItem, model } = useExtensionDetailsRuntime(entry, installed);
  const notice = noticeFor(notices, entry.id);
  const pinned = pinnedEntries.some((p) => p.id === entry.id);
  const pinAsTab = usePinAsTab();
  const hasSettings = Boolean(toolbarItem?.hasSettingsHook);
  const tab = search.get('tab');
  const enabling = installed && access.canOpenInstall && search.get('view') === 'enable';
  const legacyAbout = installed && search.get('view') === 'about';
  const landing = search.get(ACC_SPOT_PARAM) === SPOT_LANDING;

  const setQuery = useCallback(
    (next: Record<string, string | null>) => {
      const q = new URLSearchParams(search);
      for (const [k, v] of Object.entries(next)) {
        if (v === null) q.delete(k);
        else q.set(k, v);
      }
      setSearch(q);
    },
    [search, setSearch],
  );

  const media = <ExtensionTile entry={entry} size="page" />;
  const publisherLabel = accExtByPublisher(entry.publisher);
  const byline = entry.tagline ? (
    <span className="inline-flex min-w-0 max-w-full items-center gap-2">
      <span className="inline-flex h-5 shrink-0 items-center rounded-medium bg-ui-on-surface-low px-2 label-medium font-normal text-ui-on-surface">
        {publisherLabel}
      </span>
      <span className="min-w-0 truncate">{entry.tagline}</span>
    </span>
  ) : (
    publisherLabel
  );

  // ── Actions ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const add = () => {
    if (access.inUi(entry) && entry.spec) {
      installExtension(entry.spec.id);
      setStatus(accExtAddedStatus(entry.name));
      return;
    }
    setCommand({ title: accExtAddCliTitle(entry.name), lead: ACC_EXT_CLI_LEAD, command: addCommandOf(entry) });
  };
  const remove = () => {
    if (access.inUi(entry) && entry.spec) {
      const scope = installScopeOfEntry(entry);
      const snap = removeExtension(entry.spec.id);
      if (snap) {
        if (search.has('tab') || search.has('view')) setQuery({ tab: null, view: null });
        showExtensionRemovedToast(accExtRemovedFromToast(entry.name, scope ? installWhereOfScope(scope) : ''), snap);
      }
      return;
    }
    setCommand({ title: accExtRemoveCliTitle(entry.name), lead: ACC_EXT_CLI_LEAD, command: accExtRemoveCliCommand(cliNameOf(entry)) });
  };
  const enableOn = (agent: string) => {
    if (access.inUi(entry) && entry.spec) {
      installExtension(entry.spec.id, agent);
      toast.show(accExtEnabledToast(entry.name, agent), { variant: 'surface' });
      setQuery({ view: null, tab: AGENTS_TAB });
      return;
    }
    setCommand({ title: accExtEnableCliTitle(entry.name, agent), lead: accExtCliLeadInProject(agent), command: projectAddCommandOf(entry) });
  };
  const closeCommand = () => {
    setCommand(null);
    // The person may have run it: read the hub's list again, so the page shows the change.
    void refetchHub();
  };

  const pin = installed ? (
    <HeaderIconButton
      id={`${ID}-pin`}
      icon={<PinGlyph pinned={pinned} />}
      label={pinned ? accExtUnpinTabLabel(entry.name) : accExtPinTabLabel(entry.name)}
      tooltip={pinned ? ACC_EXT_UNPIN_TAB_TIP : ACC_EXT_PIN_TAB_TIP}
      aria-pressed={pinned}
      onClick={() => pinAsTab(entry, installedIds, undefined, defaultPinnedIds)}
    />
  ) : null;
  // Installed, the header keeps the pin and More holds the rest, every row with its glyph: Settings when the
  // extension has settings, the entry's own actions (a divider before their group label), then Remove extension last.
  const manageItems = (entryMore: readonly MoreMenuItem[] = []): MoreMenuItem[] => {
    const head: MoreMenuItem[] = [
      ...(hasSettings ? [{ id: `${ID}-settings`, label: ACC_EXT_SETTINGS, icon: 'settings', onSelect: () => setSettingsOpen(true) }] : []),
    ];
    return [
      ...head,
      ...(entryMore[0]?.type === 'header' && head.length > 0 ? [{ type: 'divider' as const, id: `${ID}-entry-divider` }] : []),
      ...entryMore,
      ...(access.canOpenInstall
        ? [
            ...(head.length > 0 || entryMore.length > 0 ? [{ type: 'divider' as const, id: `${ID}-remove-divider` }] : []),
            { id: `${ID}-remove`, label: ACC_EXT_REMOVE, icon: 'delete', onSelect: remove },
          ]
        : []),
    ];
  };
  const primary = installed || !access.canOpenInstall ? undefined : (
    <Button id={`${ID}-add`} type="button" variant="accent" size="ui-small" onClick={add}>
      {ACC_EXT_ADD}
    </Button>
  );

  // ── Body ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const strip = landing && notice ? { title: accExtAttentionStrip(notice.reason, notice.count) } : undefined;
  const openTab = landing ? AGENTS_TAB : tab;

  const frame = (head: { more?: EntryFrameParts['more']; actions?: React.ReactNode; primary?: React.ReactNode }, body: React.ReactNode) => (
    <PageFrame
      id={ID}
      title={entry.name}
      lockup={{ media, byline }}
      actions={
        installed ? (
          <>
            {head.actions}
            {pin}
          </>
        ) : undefined
      }
      primary={head.primary ?? primary}
      more={installed ? manageItems(head.more) : head.more}
    >
      {body}
      <p role="status" className="sr-only">
        {status}
      </p>
    </PageFrame>
  );

  if (legacyAbout) {
    const next = new URLSearchParams(search);
    next.delete('view');
    next.set('tab', EXT_DETAILS_ABOUT_TAB);
    next.delete(ACC_SPOT_PARAM);
    const qs = next.toString();
    return <Navigate replace to={{ pathname: location.pathname, search: qs ? `?${qs}` : '' }} />;
  }

  let page: React.ReactNode;
  if (enabling) {
    page = (
      <PageFrame id={`${ID}-enable`} title={accExtEnableTitle(entry.name)} back={{ onClick: () => setQuery({ view: null }) }} subviewLabel={ACC_EXT_ENABLE_CRUMB}>
        <ExtensionEnablePicker id={`${ID}-enable-table`} table={table} title={accExtEnableTitle(entry.name)} rows={rows} pending={!hub.data} model={model} onPick={enableOn} />
      </PageFrame>
    );
  } else if (!installed) {
    page = (
      <PageFrame id={ID} title={entry.name} lockup={{ media, byline }} primary={primary}>
        <ExtensionOverview id={`${ID}-overview`} entry={entry} />
        <p role="status" className="sr-only">
          {status}
        </p>
      </PageFrame>
    );
  } else {
    page = (
      <ExtensionDetailsContent
        id={ID}
        entry={entry}
        table={table}
        strip={strip}
        tabOverride={openTab}
        includeAbout
        onEnableMore={() => setQuery({ view: 'enable', tab: AGENTS_TAB, [ACC_SPOT_PARAM]: null })}
        renderFrame={frame}
      />
    );
  }

  return (
    <>
      {page}
      <ExtensionCommandDialog id={`${ID}-cli`} open={command !== null} command={command} media={<ExtensionTile entry={entry} />} onClose={closeCommand} />
      {installed && hasSettings && (
        <FormDialog
          id={`${ID}-settings-dialog`}
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          width={560}
          title={accExtSettingsTitle(entry.name)}
          media={<ExtensionTile entry={entry} />}
          actions={
            <Button id={`${ID}-settings-done`} type="button" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG} onClick={() => setSettingsOpen(false)}>
              {ACC_PAGE_ABOUT_DONE}
            </Button>
          }
        >
          <ExtensionSettingsSection
            idPrefix={`${ID}-settings`}
            extensionName={toolbarItem?.id ?? entry.hub?.name ?? entry.id}
            open={settingsOpen}
            candidateAgents={model.enabled}
            readOnly={access.readOnly}
            remote={access.remote}
          />
        </FormDialog>
      )}
    </>
  );
};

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

import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { cn } from '../../../lib/utils.ts';
import {
  ACC_EXT_BINDINGS_NO_SUMMARY,
  ACC_EXT_BINDINGS_OWNER_ATTENTION,
  ACC_EXT_BINDINGS_OWNER_HEALTHY,
  ACC_EXT_BINDINGS_PANELS_ERROR,
  ACC_EXT_BINDINGS_RETRY,
  ACC_EXT_BINDINGS_SECTION_TITLE,
  ACC_EXT_BINDINGS_UNREAD_TITLE,
  accExtBindingMeta,
  accExtBindingsOpenPanel,
  accExtOwnerSummary,
} from '../../../copy/extBindings.ts';
import type { AgentPanelEntry, AgentRow, ExtensionBinding } from '../../../hub/index.ts';
import { deployTargetOf, useRowScope } from '../../../platform/core/state.ts';
import { ACC_CARD, ACC_CARD_MUTED } from '../../../ui/shared/card.ts';
import { ACC_TEXT_ACTION } from '../../../ui/shared/hoverInk.ts';
import { ACC_CARD_STAGGER_S, cardClass } from '../../../ui/shared/motion.ts';
import { ObjectCard, ObjectCardGallery, type ObjectCardItem, type ObjectCardStatus } from '../../../sdk/patterns/object-card/ObjectCard.tsx';
import { Section, type PageStatusTone } from '../../../platform/shared/PageFrame.tsx';
import {
  extensionLabelOf,
  fleetNameOf,
  isFleetlessAgentRow,
  rowAttention,
} from '../../../platform/core/extensionRowsModel.ts';
import {
  agentPanelPageRoute,
  coreAgentRow,
  extensionLabelFor,
} from '../../../platform/extensions/extensionEntries.ts';
import {
  useAgentExtensionBindings,
  useDecoratedAgentPanels,
  useExtensionEntries,
  useExtensionHooks,
} from '../../../platform/extensions/useExtensionEntries.ts';
import { useExtensions } from '../../../platform/extensions/index.ts';
import { agentPanelRoute } from '../../../platform/extensions/agentPanelsSource.ts';

interface Props {
  readonly agent: string;
  readonly rows: readonly AgentRow[];
  readonly ownerRow?: AgentRow | null;
  readonly delay: number;
}

interface ExtensionGroup {
  readonly extension: string;
  readonly label: string;
  readonly ownerSummary?: string;
  readonly ownerLocation?: string;
  readonly ownerTone?: PageStatusTone;
  /** The owner row's attention reason, when it names one: the status dot's words. */
  readonly ownerAttention?: string;
  readonly bindings: ExtensionBinding[];
  readonly panels: AgentPanelEntry[];
}

function bindingStatusTone(status: string): PageStatusTone {
  switch (status.trim().toLowerCase()) {
    case 'ok':
    case 'healthy':
    case 'ready':
    case 'active':
    case 'bound':
    case 'online':
    case 'connected':
    case 'pass':
    case 'passing':
      return 'positive';
    case 'warn':
    case 'warning':
    case 'degraded':
    case 'stale':
    case 'pending':
      return 'warning';
    case 'error':
    case 'failed':
    case 'fail':
    case 'broken':
    case 'unhealthy':
    case 'offline':
      return 'error';
    case 'busy':
    case 'running':
    case 'syncing':
    case 'loading':
      return 'busy';
    default:
      return 'neutral';
  }
}

/**
 * The narrowest a binding card gets before the group drops a column: two across the page's 1152px column, one in a
 * narrow canvas (the Data sources gallery's floor).
 */
const BINDING_CARD_MIN = 440;

/** The status dot: the first binding's status in its words, else the owner row's health. */
function groupStatus(group: ExtensionGroup): ObjectCardStatus | undefined {
  const first = group.bindings.find((b) => Boolean(b.status?.trim()))?.status?.trim();
  if (first) return { tone: bindingStatusTone(first), label: first };
  if (!group.ownerTone) return undefined;
  return {
    tone: group.ownerTone,
    label: group.ownerTone === 'positive' ? ACC_EXT_BINDINGS_OWNER_HEALTHY : group.ownerAttention ?? ACC_EXT_BINDINGS_OWNER_ATTENTION,
  };
}

/** One binding as a card item: its summary at rest, its status as the mark; its status and where it binds on hover. */
function bindingItem(binding: ExtensionBinding, index: number): ObjectCardItem {
  const status = binding.status?.trim();
  const meta = accExtBindingMeta(binding.target, binding.fleet);
  const tone = status ? bindingStatusTone(status) : null;
  return {
    id: `binding:${index}`,
    label: binding.summary || ACC_EXT_BINDINGS_NO_SUMMARY,
    ...(status && tone ? { state: { done: tone === 'positive', label: status, tone } } : {}),
    ...(status || meta ? { hover: meta ? { meta } : {} } : {}),
  };
}

/**
 * The extensions as object cards in one connected group: each card's title is the extension (its owner state and location open from it), its dot the first status,
 * its items the bindings, its CTA the first panel; any further panel is an item whose hover card opens it.
 */
const BindingGallery: React.FC<{
  agent: string;
  groups: readonly ExtensionGroup[];
  ownerRow: AgentRow | null;
  delay: number;
}> = ({ agent, groups, ownerRow, delay }) => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const ownerExt = ownerRow ? ownerRow.extension ?? ownerRow.target : null;
  return (
    <ObjectCardGallery id="agent-bindings-cards" count={groups.length} minWidth={BINDING_CARD_MIN}>
      {({ index: idx, className, style }) => {
        const group = groups[idx];
        const cardId = `agent-extension-card-${group.extension}`;
        const open = (panel: AgentPanelEntry) => {
          const target =
            ownerRow && group.extension === ownerExt
              ? agentPanelRoute(ownerRow, panel.id)
              : agentPanelPageRoute(agent, group.extension, panel.id);
          navigate(deployTargetOf(target.route, params, target.extra, agent));
        };
        const [primary, ...more] = group.panels;
        const items: ObjectCardItem[] = [
          ...group.bindings.map(bindingItem),
          ...more.map((panel) => ({
            id: `panel:${panel.id}`,
            label: panel.title,
            hover: {
              actions: [{ id: `${cardId}-open-${panel.id}`, label: accExtBindingsOpenPanel(panel.title), onClick: () => open(panel) }],
            },
          })),
        ];
        const lines = [group.ownerSummary, group.ownerLocation].filter((line): line is string => Boolean(line));
        const status = groupStatus(group);
        return (
          // The motion wrapper holds the card's place in the gallery (its span); the card takes the group's corners.
          <motion.div key={group.extension} variants={cardClass} custom={delay + idx * ACC_CARD_STAGGER_S} className="flex min-w-0" style={style}>
            <ObjectCard
              id={cardId}
              title={group.label}
              titleAs="h3"
              {...(lines.length > 0 ? { summary: { lines } } : {})}
              {...(status ? { status } : {})}
              items={items}
              {...(primary
                ? { cta: { id: `${cardId}-open-${primary.id}`, label: accExtBindingsOpenPanel(primary.title), onClick: () => open(primary) } }
                : {})}
              className={cn('flex-1', className)}
            />
          </motion.div>
        );
      }}
    </ObjectCardGallery>
  );
};

/** Per-agent summary of extensions serving, binding, or overlaying this agent, with links to their panels. */
export const AgentBindingsOverview: React.FC<Props> = ({ agent, rows, ownerRow = null, delay }) => {
  const scope = useRowScope();
  const entries = useExtensionEntries();
  const extensions = useExtensions();
  const agentRows = useMemo(() => rows.filter((r) => r.agent === agent), [rows, agent]);
  const coreRow = useMemo(() => (ownerRow ? null : coreAgentRow(agentRows, scope)), [ownerRow, agentRows, scope]);
  const panelsRow = ownerRow ?? coreRow;

  const sessionHooks = useExtensionHooks(Boolean(panelsRow));
  const ownerExt = ownerRow?.extension ?? ownerRow?.target ?? '';
  const ownerDeclaredHooks = ownerExt && sessionHooks ? sessionHooks[ownerExt] : undefined;
  const ownerSupportsPanels = Boolean(ownerRow) && (!ownerDeclaredHooks || ownerDeclaredHooks.includes('panels'));

  const bindingsState = useAgentExtensionBindings(agent, agentRows, Boolean(panelsRow));
  const panelsState = useDecoratedAgentPanels(
    panelsRow,
    Boolean(panelsRow) && (ownerSupportsPanels || bindingsState.bindings.length > 0),
  );

  const groups = useMemo<ExtensionGroup[]>(() => {
    const byExt = new Map<
      string,
      {
        bindings: ExtensionBinding[];
        panels: AgentPanelEntry[];
        ownerSummary?: string;
        ownerLocation?: string;
        ownerTone?: PageStatusTone;
        ownerAttention?: string;
        ownerLabel?: string;
      }
    >();
    const ensure = (ext: string) => {
      let bucket = byExt.get(ext);
      if (!bucket) {
        bucket = { bindings: [], panels: [] };
        byExt.set(ext, bucket);
      }
      return bucket;
    };
    if (ownerRow) {
      const extId = ownerRow.extension ?? ownerRow.target;
      const bucket = ensure(extId);
      bucket.ownerSummary = accExtOwnerSummary(ownerRow.state, ownerRow.harness);
      bucket.ownerLocation = isFleetlessAgentRow(ownerRow) ? ownerRow.where : fleetNameOf(ownerRow.where);
      const attention = rowAttention(ownerRow);
      bucket.ownerTone = attention !== null ? 'warning' : 'positive';
      if (typeof attention === 'string') bucket.ownerAttention = attention;
      bucket.ownerLabel = extensionLabelOf(ownerRow);
    }
    for (const item of bindingsState.bindings) {
      ensure(item.extension).bindings.push(item.binding);
    }
    for (const panel of panelsState.panels) {
      const ext = panel.extension || (ownerRow ? ownerRow.extension ?? ownerRow.target : '') || bindingsState.bindingExts[0] || '';
      if (!ext) continue;
      ensure(ext).panels.push(panel);
    }
    return [...byExt.entries()].map(([extension, bucket]) => ({
      extension,
      label: bucket.ownerLabel || extensionLabelFor(extension, { entries, specs: extensions }),
      ...(bucket.ownerSummary ? { ownerSummary: bucket.ownerSummary } : {}),
      ...(bucket.ownerLocation ? { ownerLocation: bucket.ownerLocation } : {}),
      ...(bucket.ownerTone ? { ownerTone: bucket.ownerTone } : {}),
      ...(bucket.ownerAttention ? { ownerAttention: bucket.ownerAttention } : {}),
      bindings: bucket.bindings,
      panels: bucket.panels,
    }));
  }, [ownerRow, bindingsState.bindings, bindingsState.bindingExts, panelsState.panels, entries, extensions]);

  const showPanelsError = !ownerRow && panelsState.isError;
  if (!panelsRow) return null;
  if (groups.length === 0 && bindingsState.unread.length === 0 && !bindingsState.isError && !showPanelsError) {
    return null;
  }

  return (
    <Section id="agent-bindings" title={ACC_EXT_BINDINGS_SECTION_TITLE} delay={delay}>
      <div className="flex flex-col gap-3">
        {groups.length > 0 && <BindingGallery agent={agent} groups={groups} ownerRow={ownerRow} delay={delay} />}
        {(bindingsState.unread.length > 0 || bindingsState.isError || showPanelsError) && (
          <div id="agent-bindings-error" className={cn(ACC_CARD, 'flex-row flex-wrap items-center justify-between gap-2')}>
            <span className={ACC_CARD_MUTED}>
              {bindingsState.unread.length > 0 || bindingsState.isError
                ? ACC_EXT_BINDINGS_UNREAD_TITLE
                : ACC_EXT_BINDINGS_PANELS_ERROR}
            </span>
            <button
              type="button"
              onClick={() => {
                bindingsState.refetch();
                if (!ownerRow) void panelsState.refetch();
              }}
              className={ACC_TEXT_ACTION}
            >
              {ACC_EXT_BINDINGS_RETRY}
            </button>
          </div>
        )}
      </div>
    </Section>
  );
};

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
 * An installed extension's Agents tab: the agents it is on, in
 * the Home tab's agents table (a list of agents reuses that table; only the row action differs). A row opens the
 * agent. When the extension can go on more agents, "Enable on more agents" is the icon-only add at the end of the
 * table's header run, in its top-end corner, and opens the pick view: the same table over the agents it is not on yet,
 * titled with what a row press does, so a press turns the extension on for that agent (or opens the CLI modal when only
 * the terminal can). On no agent yet, the tab is one empty state and its action is that one way in. An extension that makes its own agents
 * puts its own way in there instead: Substrate's New agent, which its entry hands over, in the header of the agents table.
 * The table is titled "Agents with this extension".
 *
 * Who it is on comes from one place (`agentsModelOf`): an extension that owns its agents (Substrate's actors) lists
 * them and adds none here; one installed for every agent lists every agent; one installed per agent lists those and
 * offers the rest.
 *
 * An extension that binds agents (`extension-bindings/v1` `applies_to: binds`, such as Agent Channels' gateways) renders
 * one unified table titled "Agents with this extension" (`BoundExtensionAgentsTable`): configured agents
 * first with channel details and key metrics from Overview (`metric_columns` / `metrics`), followed by deployed
 * unconfigured agents showing an empty state with a hover card and CTA to enable that agent. Generic fleet columns
 * (Stage, Status, Runtime, p95 latency, Spend) are omitted. With no agents available at all, an empty state with the
 * extension's bind action leads the tab.
 */
import React, { useMemo } from 'react';
import type { AgentRow, ExtensionBinding, ExtensionBindingsDoc } from '../../../hub/index.ts';
import type { ExtensionColumn } from '../../../platform/extensions/extensionColumns.ts';
import { Spot, type SpotStrip } from '../../../ui/shared/Spot.tsx';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { groupRowsByAgent } from '../../../platform/fleet/allAgentsModel.ts';
import { isDeployedRow } from '../../../platform/fleet/fleetFacts.ts';
import { isExtensionAgentRow, isExtensionRow, isListedAgentRow } from '../../../platform/core/extensionRowsModel.ts';
import { canonicalExtensionId, installScopeOfEntry, type MarketEntry } from '../../../platform/extensions/marketplace.ts';
import { BoundExtensionAgentsTable } from './BoundExtensionAgentsTable.tsx';
import {
  ACC_EXT_AGENTS_EMPTY_TITLE,
  ACC_EXT_AGENTS_NEW_EMPTY_TITLE,
  ACC_EXT_AGENTS_TITLE,
  ACC_EXT_ENABLE_FIRST,
  ACC_EXT_ENABLE_MORE,
  ADK_HOME_LOADING,
  accExtAgentsEmptyBody,
  accExtAgentsNewEmptyBody,
  accExtBoundEmptyBody,
  accExtBoundEmptyTitle,
} from '../../../copy.ts';

/**
 * The Home tab's agents table, handed in by the route (`app/Routes.tsx`): the fleet feature already reaches this one
 * through the agent pages, so importing it here would close a loop between features (`layerBoundaries.test.ts`).
 */
export type AgentsTable = React.ComponentType<{
  id: string;
  title: string;
  titleHidden?: boolean;
  byAgent: ReadonlyMap<string, readonly AgentRow[]>;
  isPending?: boolean;
  allowRegister?: boolean;
  addAction?: { id: string; label: string; onClick: () => void; labeled?: boolean; disabled?: boolean };
  extensionColumns?: readonly ExtensionColumn[];
  onOpen: (agent: string) => void;
}>;

export interface ExtensionAgentsModel {
  /**
   * `owned`: the extension's own agents. `all`: on every agent. `some`: on the agents in `enabled`. `bound`: a binding
   * extension's bound agents in `enabled`, the agents it is installed for but binds nothing yet in `candidates`.
   */
  kind: 'owned' | 'all' | 'some' | 'bound';
  enabled: readonly string[];
  /** The agents it could go on next (`some`), or bind next (`bound`). */
  candidates: readonly string[];
  /** With `bound`: each bound agent's binding. */
  bindings?: ReadonlyMap<string, ExtensionBinding>;
  /** With `bound`: how the extension names binding an agent, its bound table, its ready section and its CLI fallback. */
  bind?: { title: string; ready: string; bound?: string; command?: string; targets?: readonly string[]; pick_label?: string };
}

/** The person's own agents (listed, not an extension's): what an extension can go on, and Home's "of N agents". */
export const coreAgentsOf = (rows: readonly AgentRow[]): string[] => [
  ...new Set(rows.filter((r) => isListedAgentRow(r) && !isExtensionRow(r)).map((r) => r.agent)),
];

/** Who the extension is on, and who it could go on: the tab's one model. */
export function agentsModelOf(entry: MarketEntry, rows: readonly AgentRow[]): ExtensionAgentsModel {
  const entryId = canonicalExtensionId(entry.id);
  const own = [
    ...new Set(rows.filter((r) => isExtensionAgentRow(r) && r.extension && canonicalExtensionId(r.extension) === entryId).map((r) => r.agent)),
  ];
  if (entry.fleet || own.length > 0) return { kind: 'owned', enabled: own, candidates: [] };
  const scope = installScopeOfEntry(entry);
  const core = coreAgentsOf(rows);
  if (scope === 'all' || scope === null) return { kind: 'all', enabled: core, candidates: [] };
  const on = new Set(scope);
  const local = new Set(rows.filter((r) => r.target === 'local').map((r) => r.agent));
  const fits = (a: string) => entry.fits !== 'none' && (entry.fits !== 'local' || local.has(a));
  return { kind: 'some', enabled: [...on], candidates: core.filter((a) => !on.has(a) && fits(a)) };
}

/**
 * A binding extension's model (`applies_to: binds`): on the agents its bindings name that the hub lists, ready on the
 * rest of the agents it is installed for. Any other extension, or one whose bindings have not come back, keeps `base`.
 */
export function boundModelOf(base: ExtensionAgentsModel, doc: ExtensionBindingsDoc | undefined, rows: readonly AgentRow[]): ExtensionAgentsModel {
  if (base.kind === 'owned' || doc?.applies_to !== 'binds' || !doc.bind) return base;
  const listed = new Set(coreAgentsOf(rows));
  const bindings = new Map(doc.bindings.filter((b) => listed.has(b.agent)).map((b) => [b.agent, b] as const));
  const installed = base.kind === 'some' ? base.enabled : coreAgentsOf(rows);
  // Only deployed agents (matching `bind.targets` when specified) can be bound.
  const targetFilter = doc.bind.targets?.length ? new Set(doc.bind.targets) : null;
  const deployed = new Set(
    rows.filter((r) => isDeployedRow(r) && (!targetFilter || targetFilter.has(r.target))).map((r) => r.agent),
  );
  return {
    kind: 'bound',
    enabled: [...bindings.keys()],
    candidates: installed.filter((a) => !bindings.has(a) && deployed.has(a)),
    bindings,
    bind: doc.bind,
  };
}

const rowsOf = (rows: readonly AgentRow[], agents: readonly string[]): ReadonlyMap<string, readonly AgentRow[]> => {
  const want = new Set(agents);
  return groupRowsByAgent(rows.filter((r) => want.has(r.agent) && (isListedAgentRow(r) || isExtensionAgentRow(r))));
};

/** The agents the tab lists, by agent: the ones it is on that the hub lists (Home's Agents cell counts the same). */
export const agentsTabRowsOf = (rows: readonly AgentRow[], model: ExtensionAgentsModel): ReadonlyMap<string, readonly AgentRow[]> =>
  rowsOf(rows, model.enabled);

/** The tab's empty read: the extension is on no agent the hub lists. */
const NO_AGENTS: AsyncSource<readonly string[], Error> = { data: [], isPending: false, error: null, isEmpty: () => true };

export const ExtensionAgentsList: React.FC<{
  id: string;
  /** The extension's name, for the empty state's line. */
  name: string;
  table: AgentsTable;
  rows: readonly AgentRow[];
  pending: boolean;
  model: ExtensionAgentsModel;
  /** The landing's words when the page opened on what needs attention (`spot=extension:attention`). */
  strip?: SpotStrip;
  /**
   * The extension's own way to add an agent (Substrate's New agent, which its entry hands over): the table's add action
   * (`labeled: true` renders a labeled primary button), in place of Enable on more agents.
   */
  add?: { id: string; label: string; onClick: () => void; labeled?: boolean; disabled?: boolean };
  onOpenAgent: (agent: string) => void;
  onEnableMore?: () => void;
  /** With a `bound` model: open the extension's way to bind an agent (the hovered/selected agent, or none). */
  onBind?: (agent?: string) => void;
  /** With a `bound` model: the extension's bindings, for its channel and metric columns. */
  bindingsDoc?: ExtensionBindingsDoc;
}> = ({ id, name, table: Table, rows, pending, model, strip, add, onOpenAgent, onEnableMore, onBind, bindingsDoc }) => {
  const byAgent = useMemo(() => agentsTabRowsOf(rows, model), [rows, model]);
  if (model.kind === 'bound' && model.bind) {
    // Read-only (no `onBind`): the bound agents only, no Enable CTA and no candidate rows.
    const candidates = onBind ? model.candidates : [];
    const total = model.enabled.length + candidates.length;
    return (
      <Spot id="extension:attention" strip={strip} data-ext-agents="" data-ext-bound="">
        {!pending && total === 0 ? (
          <AsyncSurface
            id={`${id}-none`}
            source={NO_AGENTS}
            loading={{ id: `${id}-loading`, label: ADK_HOME_LOADING, nested: true }}
            empty={{
              id: `${id}-empty`,
              scene: 'agents',
              scope: 'page',
              title: accExtBoundEmptyTitle(name),
              body: accExtBoundEmptyBody(0),
              ...(onBind ? { action: { label: model.bind.title, onClick: () => onBind() } } : {}),
            }}
          >
            {() => null}
          </AsyncSurface>
        ) : (
          <BoundExtensionAgentsTable
            id={id}
            name={name}
            enabled={model.enabled}
            candidates={candidates}
            bindings={model.bindings}
            bindTitle={model.bind.title}
            bindingsDoc={bindingsDoc}
            pending={pending}
            onOpenAgent={onOpenAgent}
            onBind={onBind}
          />
        )}
      </Spot>
    );
  }
  const enableMore = onEnableMore && model.candidates.length > 0 ? onEnableMore : null;
  // The tab's one way in: the table header's add action (icon-only or labeled), or, on no agent yet, the empty state's one action.
  const way = add
    ? { action: add, emptyTitle: ACC_EXT_AGENTS_NEW_EMPTY_TITLE, emptyBody: accExtAgentsNewEmptyBody(name), emptyLabel: add.label }
    : enableMore
      ? {
          action: { id: `${id}-enable-more`, label: ACC_EXT_ENABLE_MORE, onClick: enableMore },
          emptyTitle: ACC_EXT_AGENTS_EMPTY_TITLE,
          emptyBody: accExtAgentsEmptyBody(name),
          emptyLabel: ACC_EXT_ENABLE_FIRST,
        }
      : null;
  return (
    <Spot id="extension:attention" strip={strip} data-ext-agents="">
      {way && !pending && byAgent.size === 0 ? (
        <AsyncSurface
          id={`${id}-none`}
          source={NO_AGENTS}
          loading={{ id: `${id}-loading`, label: ADK_HOME_LOADING, nested: true }}
          empty={{
            id: `${id}-empty`,
            scene: 'agents',
            scope: 'page',
            title: way.emptyTitle,
            body: way.emptyBody,
            action: { label: way.emptyLabel, onClick: way.action.onClick },
          }}
        >
          {() => null}
        </AsyncSurface>
      ) : (
        <Table
          id={id}
          title={ACC_EXT_AGENTS_TITLE}
          byAgent={byAgent}
          isPending={pending}
          allowRegister={false}
          onOpen={onOpenAgent}
          addAction={way?.action}
        />
      )}
    </Spot>
  );
};

/** The pick view: the agents it is not on yet; a row press enables it there. */
export const ExtensionEnablePicker: React.FC<{
  id: string;
  table: AgentsTable;
  title: string;
  rows: readonly AgentRow[];
  pending: boolean;
  model: ExtensionAgentsModel;
  onPick: (agent: string) => void;
}> = ({ id, table: Table, title, rows, pending, model, onPick }) => {
  const byAgent = useMemo(() => rowsOf(rows, model.candidates), [rows, model.candidates]);
  return <Table id={id} title={title} titleHidden byAgent={byAgent} isPending={pending} allowRegister={false} onOpen={onPick} />;
};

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
 * Extension rows on the fleet overview: each extension fleet as its fleet row followed by the actor rows the
 * agents table above doesn't list (`listed`), then the live unlisted rows. Every value is a wire value from agents-list/v1 (`state`, `stage`,
 * `attention`, `where`, `details`), shown as it is; attention is only what the extension reported. An agent's
 * first details are a secondary line under its name, all of them its tooltip, and a `team` row says it is shared. Each agent opens its
 * Overview, where every agent opens; the fleet row opens the Fleet page filtered to its fleet, with the fleet's
 * pages as tabs (`fleet/group/`).
 */
import React, { useMemo } from 'react';
import { DataTableCell, DataTableRow } from '../../../ui/data-display/DataTable.tsx';
import { StatusBadge } from '../../../ui/foundation/StatusBadge.tsx';
import { Icon } from '../../../styles/Icons.tsx';
import { cn } from '../../../lib/utils.ts';
import { ROUTES } from '../../../routes.ts';
import { ACC_ROW_FOCUS } from '../../../ui/shared/hoverInk.ts';
import { createKeyCounter } from '../../../ui/shared/listKey.ts';
import { useAppNavigate } from '../../../platform/core/state.ts';
import { fill } from '../../../platform/shared/evalFormat.ts';
import { ScrollX, PageStatusMark } from '../../../platform/shared/PageFrame.tsx';
import { TableSection } from '../../../platform/shared/TableSection.tsx';
import { SectionCard } from '../../../ui/shared/calm/SectionCard.tsx';
import { ColGroup, TableHead, tableLayout, useTable, type TableColumn } from '../../../ui/shared/table/Table.tsx';
import type { AgentRow } from '../../../hub/index.ts';
import { fleetGroupKeyOf, fleetGroupPath } from '../../../platform/fleet/fleetGroupModel.ts';
import { AgentActions } from '../../../platform/fleet/AgentActions.tsx';
import { hasActions } from '../../../platform/fleet/agentActionsModel.ts';
import { hubAddPreviewCommandOrNull } from '../../../platform/fleet/hubAddModel.ts';
import {
  fleetNeedsAttention,
  groupExtensionFleets,
  isTeamRow,
  needsAttention,
  rowAttention,
  rowDetailsLine,
  rowDetailsTitle,
  rowMatchesTier,
  unlistedRows,
  type ExtensionFleet,
} from '../../../platform/core/extensionRowsModel.ts';
import {
  ACC_AGENT_STAT_NONE,
  ADK_FLEET_ACTIONS_COL,
  adkFleetAgentsWithIssues,
  ADK_FLEET_EXT_ATTENTION_FLAG,
  ADK_FLEET_EXT_COL_AGENT,
  ADK_FLEET_EXT_COL_ATTENTION,
  ADK_FLEET_EXT_COL_STAGE,
  ADK_FLEET_EXT_COL_STATE,
  ADK_FLEET_EXT_COL_WHERE,
  ADK_FLEET_EXT_COL_YOU_CAN,
  ADK_FLEET_EXT_EMPTY_FILTER,
  ADK_FLEET_EXT_FLEET_LABEL,
  ADK_FLEET_EXT_NO_ACTIONS,
  ADK_FLEET_EXT_OPEN_ACTOR,
  ADK_FLEET_EXT_OPEN_FLEET,
  ADK_FLEET_EXT_ROLE_HINT,
  ADK_FLEET_EXT_SECTION,
  ADK_FLEET_EXT_TEAM_TAG,
  ADK_FLEET_HUB_NOTES,
  ADK_FLEET_UNLISTED_COL_HINT,
  ADK_FLEET_UNLISTED_SECTION,
} from '../../../copy.ts';
import { accFleetExtCount, accFleetUnlistedCount } from '../../../copy/sdkTable.ts';

export type FleetTierFilter = 'all' | 'dev' | 'staging' | 'prod';
export type FleetHealthFilter = 'all' | 'attention' | 'healthy';

const ID = 'adk-fleet-ext';

/** A row of the Extension rows table: a fleet's own row, or one of its actors under it. */
type ExtRow = { kind: 'fleet'; fleet: ExtensionFleet } | { kind: 'actor'; fleet: ExtensionFleet; row: AgentRow };

const extRowKey = (r: ExtRow) => (r.kind === 'fleet' ? `f\u0000${r.fleet.key}` : `a\u0000${r.fleet.key}\u0000${r.row.agent}\u0000${r.row.env ?? ''}`);

// No sort and no resize edge: the table had none, and a move onto the kit adds no control.
const EXT_COLUMNS: TableColumn<ExtRow>[] = [
  { key: 'agent', label: ADK_FLEET_EXT_COL_AGENT },
  { key: 'where', label: ADK_FLEET_EXT_COL_WHERE },
  { key: 'state', label: ADK_FLEET_EXT_COL_STATE },
  { key: 'youCan', label: ADK_FLEET_EXT_COL_YOU_CAN },
  { key: 'stage', label: ADK_FLEET_EXT_COL_STAGE },
  { key: 'attention', label: ADK_FLEET_EXT_COL_ATTENTION },
  { key: 'actions', label: ADK_FLEET_ACTIONS_COL, fixed: true },
  { key: 'open', label: '', fixed: true },
];

const UNLISTED_COLUMNS: TableColumn<AgentRow>[] = [
  { key: 'agent', label: ADK_FLEET_EXT_COL_AGENT },
  { key: 'where', label: ADK_FLEET_EXT_COL_WHERE },
  { key: 'state', label: ADK_FLEET_EXT_COL_STATE },
  { key: 'hint', label: ADK_FLEET_UNLISTED_COL_HINT },
];

const unlistedKey = (r: AgentRow) => `${r.agent}\u0000${r.where}`;

const NONE_LISTED: ReadonlySet<string> = new Set();

const domId = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, '-');

const attentionWords = (a: string | true) => (a === true ? ADK_FLEET_EXT_ATTENTION_FLAG : a);

/**
 * The Attention cell. An actor's own reason, as its extension words it, beside a warning mark. A fleet's row counts its
 * agents with a warning or an error ("1 agent with issues"; no status says "Needs
 * attention"), never the hub's own fleet phrase; a fleet flagged with no agent behind it reads Warning.
 */
const AttentionCell: React.FC<{ id: string; row: AgentRow | null; rollup?: number; fleet?: boolean }> = ({ id, row, rollup = 0, fleet = false }) => {
  const own = row ? rowAttention(row) : null;
  if (fleet && rollup > 0)
    return (
      <span id={id} className="body-medium text-ui-on-surface">
        {adkFleetAgentsWithIssues(rollup)}
      </span>
    );
  if (own !== null) return <PageStatusMark id={id} tone="warning" label={fleet ? ADK_FLEET_EXT_ATTENTION_FLAG : attentionWords(own)} />;
  return null;
};

const YouCanCell: React.FC<{ row: AgentRow }> = ({ row }) => (
  <span className="flex flex-col">
    <span className="text-ui-on-surface">
      {row.you_can.length ? row.you_can.join(', ') : ADK_FLEET_EXT_NO_ACTIONS}
    </span>
    {row.missing_role_hint && <span className="body-medium text-ui-on-surface">{fill(ADK_FLEET_EXT_ROLE_HINT, { role: row.missing_role_hint })}</span>}
  </span>
);

const activate = (fn: () => void) => (e: React.KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fn();
  }
};

/**
 * The fleet as the filters leave it: the actors that pass and the table above doesn't list already, and whether the
 * fleet row itself still shows.
 */
function filterFleet(f: ExtensionFleet, tier: FleetTierFilter, health: FleetHealthFilter, listed: ReadonlySet<string>): { actors: AgentRow[]; show: boolean } {
  const passes = (r: AgentRow) =>
    rowMatchesTier(r, tier) && (health === 'all' || (health === 'attention' ? needsAttention(r) : !needsAttention(r)));
  const actors = f.actors.filter((r) => passes(r) && !listed.has(r.agent));
  const ownPasses = f.fleetRow ? passes(f.fleetRow) : false;
  const healthOk = health !== 'attention' || fleetNeedsAttention(f);
  return { actors, show: actors.length > 0 || (ownPasses && healthOk) };
}

export const FleetExtensionRows: React.FC<{
  rows: readonly AgentRow[];
  notes?: readonly string[];
  tier: FleetTierFilter;
  health: FleetHealthFilter;
  /** The agents the agents table lists already: their rows don't show again here. */
  listed?: ReadonlySet<string>;
}> = ({ rows, notes = [], tier, health, listed = NONE_LISTED }) => {
  const navigate = useAppNavigate();
  const fleets = useMemo(() => groupExtensionFleets(rows), [rows]);
  const unlisted = useMemo(() => unlistedRows(rows).filter((r) => rowMatchesTier(r, tier)), [rows, tier]);

  const visible = fleets.map((f) => ({ fleet: f, ...filterFleet(f, tier, health, listed) })).filter((v) => v.show);
  // Unlisted rows are neither healthy nor unhealthy: they are outside the fleet, so only the unfiltered view lists them.
  const showUnlisted = health === 'all' && unlisted.length > 0;

  const flatten = (list: { fleet: ExtensionFleet; actors: AgentRow[] }[]): ExtRow[] =>
    list.flatMap(({ fleet, actors }) => [{ kind: 'fleet' as const, fleet }, ...actors.map((row) => ({ kind: 'actor' as const, fleet, row }))]);
  const shownRows = flatten(visible);
  // Every row the filters can show, so a filter never moves a column; their count is the table's total.
  const allRows = flatten(fleets.map((f) => ({ fleet: f, actors: f.actors.filter((r) => !listed.has(r.agent)) })));
  const ext = useTable<ExtRow>({ id: `${ID}-table`, columns: EXT_COLUMNS, rows: shownRows, measureRows: allRows, rowKey: extRowKey, initialSort: null, resize: false });
  const { tableRef: extRef } = ext;
  const unlistedTable = useTable<AgentRow>({ id: `${ID}-unlisted-table`, columns: UNLISTED_COLUMNS, rows: unlisted, rowKey: unlistedKey, initialSort: null, resize: false });
  const { tableRef: unlistedRef } = unlistedTable;

  if (fleets.length === 0 && unlistedRows(rows).length === 0 && notes.length === 0) return null;

  const openActor = (row: AgentRow) => navigate(ROUTES.DEV_TOOLS_ADK_AGENT_OVERVIEW, { app: row.agent });

  const fleetCells = (fleet: ExtensionFleet, fid: string): Record<string, React.ReactNode> => {
    const fleetRow = fleet.fleetRow;
    return {
      agent: (
        <>
          <span className="text-ui-on-surface">{fill(ADK_FLEET_EXT_FLEET_LABEL, { target: fleet.label })}</span>
          <span className="pl-2 text-ui-on-surface">{fleet.name}</span>
        </>
      ),
      // The fleet's path is long: it truncates (the full path is the tooltip) so the Actions column stays in view.
      where: (
        <span title={fleet.where} className="block max-w-[200px] truncate text-ui-on-surface">
          {fleet.where}
        </span>
      ),
      state: fleetRow?.state,
      youCan: fleetRow && <YouCanCell row={fleetRow} />,
      stage: fleetRow?.stage,
      attention: <AttentionCell id={`${fid}-attention`} row={fleetRow} rollup={fleet.actorsNeedingAttention} fleet />,
      // The fleet's own actions, as its hook lists them; a button does not open the fleet.
      actions: fleetRow && hasActions(fleetRow) && <AgentActions id={`${fid}-actions`} row={fleetRow} />,
      open: fleetRow && (
        <Icon size={20} className="text-ui-on-surface">
          chevron_right
        </Icon>
      ),
    };
  };
  const actorCells = (row: AgentRow, aid: string): Record<string, React.ReactNode> => ({
    agent: (
      <>
        <span className="text-ui-on-surface">{row.agent}</span>
        {row.harness && <span className="pl-2 text-ui-on-surface">{row.harness}</span>}
        {isTeamRow(row) && <StatusBadge variant="label" label={ADK_FLEET_EXT_TEAM_TAG} className="ml-2" />}
        {rowDetailsLine(row) && (
          <span id={`${aid}-details`} title={rowDetailsTitle(row)} className="block max-w-[320px] truncate body-medium text-ui-on-surface">
            {rowDetailsLine(row)}
          </span>
        )}
      </>
    ),
    where: null,
    state: row.state,
    youCan: <YouCanCell row={row} />,
    stage: row.stage,
    attention: <AttentionCell id={`${aid}-attention`} row={row} />,
    actions: hasActions(row) && <AgentActions id={`${aid}-actions`} row={row} />,
    open: (
      <Icon size={20} className="text-ui-on-surface">
        chevron_right
      </Icon>
    ),
  });

  return (
    <div id={ID} className="flex flex-col gap-6">
      {fleets.length > 0 && (
        <TableSection id={`${ID}-section`} title={ADK_FLEET_EXT_SECTION} count={shownRows.length} countLabel={accFleetExtCount}>
          <SectionCard id={`${ID}-card`} innerClassName="flex flex-col">
            <ScrollX>
              <table ref={extRef} id={`${ID}-table`} aria-labelledby={`${ID}-section-title`} {...tableLayout(ext.widths)}>
                <ColGroup columns={ext.widths} />
                <TableHead id={`${ID}-table`} table={ext} />
                <tbody>
                  {ext.rows.map((r, i) => {
                    const divider = i < ext.rows.length - 1;
                    const fid = `${ID}-fleet-${domId(r.fleet.name)}`;
                    if (r.kind === 'fleet') {
                      const fleetRow = r.fleet.fleetRow;
                      // Two fleets can share a name, so the fleet row's own fleet and target go along.
                      const openFleet = () => fleetRow && navigate(fleetGroupPath(fleetGroupKeyOf(fleetRow)));
                      const cells = fleetCells(r.fleet, fid);
                      return (
                        <DataTableRow
                          key={extRowKey(r)}
                          id={fid}
                          className={cn(fleetRow && 'cursor-pointer', ACC_ROW_FOCUS)}
                          hoverLayer={!!fleetRow}
                          divider={divider}
                          onClick={openFleet}
                          onKeyDown={activate(openFleet)}
                          tabIndex={fleetRow ? 0 : undefined}
                          role={fleetRow ? 'link' : undefined}
                          aria-label={fleetRow ? fill(ADK_FLEET_EXT_OPEN_FLEET, { fleet: r.fleet.name }) : undefined}
                        >
                          {ext.columns.map((c) => (
                            <DataTableCell key={c.key} data-col={c.key} className={c.key === 'youCan' || c.key === 'attention' || c.key === 'actions' ? undefined : 'whitespace-nowrap'}>
                              {cells[c.key]}
                            </DataTableCell>
                          ))}
                        </DataTableRow>
                      );
                    }
                    const row = r.row;
                    const aid = `${fid}-actor-${domId(row.agent)}`;
                    const cells = actorCells(row, aid);
                    return (
                      <DataTableRow
                        key={extRowKey(r)}
                        id={aid}
                        className={cn('cursor-pointer', ACC_ROW_FOCUS)}
                        divider={divider}
                        onClick={() => openActor(row)}
                        onKeyDown={activate(() => openActor(row))}
                        tabIndex={0}
                        role="link"
                        aria-label={fill(ADK_FLEET_EXT_OPEN_ACTOR, { agent: row.agent })}
                      >
                        {ext.columns.map((c) => (
                          <DataTableCell
                            key={c.key}
                            data-col={c.key}
                            className={cn(c.key !== 'youCan' && c.key !== 'attention' && c.key !== 'actions' && 'whitespace-nowrap', c.key === 'agent' && '!pl-8')}
                          >
                            {cells[c.key]}
                          </DataTableCell>
                        ))}
                      </DataTableRow>
                    );
                  })}
                </tbody>
              </table>
            </ScrollX>
            {/* A filter that matches nothing keeps the head; its line sits under the table, inside the card (rule 4). */}
            {visible.length === 0 && (
              <p id={`${ID}-no-match`} className="py-3 body-medium text-ui-on-surface-variant">
                {ADK_FLEET_EXT_EMPTY_FILTER}
              </p>
            )}
          </SectionCard>
        </TableSection>
      )}

      {showUnlisted && (
        <TableSection id={`${ID}-unlisted`} title={ADK_FLEET_UNLISTED_SECTION} count={unlisted.length} countLabel={accFleetUnlistedCount}>
          <SectionCard id={`${ID}-unlisted-card`} innerClassName="flex flex-col">
            <ScrollX>
              <table ref={unlistedRef} id={`${ID}-unlisted-table`} aria-labelledby={`${ID}-unlisted-title`} {...tableLayout(unlistedTable.widths)}>
                <ColGroup columns={unlistedTable.widths} />
                <TableHead id={`${ID}-unlisted-table`} table={unlistedTable} />
                <tbody>
                  {unlistedTable.rows.map((row, i) => {
                    const command = hubAddPreviewCommandOrNull(row);
                    const cells: Record<string, React.ReactNode> = {
                      agent: (
                        <>
                          <span className="text-ui-on-surface">{row.agent}</span>
                          <span className="pl-2 text-ui-on-surface">{row.target}</span>
                        </>
                      ),
                      where: <span className="text-ui-on-surface">{row.where}</span>,
                      state: row.state,
                      hint: command ? (
                        <span className="select-all text-ui-on-surface">{command}</span>
                      ) : (
                        <span className="text-ui-on-surface-variant">{ACC_AGENT_STAT_NONE}</span>
                      ),
                    };
                    return (
                      <DataTableRow key={unlistedKey(row)} id={`${ID}-unlisted-${domId(row.agent)}`} hoverLayer={false} divider={i < unlistedTable.rows.length - 1}>
                        {unlistedTable.columns.map((c) => (
                          <DataTableCell key={c.key} data-col={c.key} className={c.key === 'hint' ? undefined : 'whitespace-nowrap'}>
                            {cells[c.key]}
                          </DataTableCell>
                        ))}
                      </DataTableRow>
                    );
                  })}
                </tbody>
              </table>
            </ScrollX>
          </SectionCard>
        </TableSection>
      )}

      {notes.length > 0 && (
        <section id={`${ID}-notes`} aria-label={ADK_FLEET_HUB_NOTES} className="flex flex-col gap-1">
          {(() => {
            const keyOf = createKeyCounter();
            return notes.map((note) => (
              <p key={keyOf(note)} className="body-small text-ui-on-surface-variant">
                {note}
              </p>
            ));
          })()}
        </section>
      )}
    </div>
  );
};

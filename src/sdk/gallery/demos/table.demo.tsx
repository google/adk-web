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

import React, { useMemo, useState } from 'react';
import {
  SDK_DEMO_TABLE_CHAT,
  SDK_DEMO_TABLE_COL_AGENT,
  SDK_DEMO_TABLE_COL_MODEL,
  SDK_DEMO_TABLE_COL_RUNS,
  SDK_DEMO_TABLE_COL_STATUS,
  SDK_DEMO_TABLE_COPY,
  SDK_DEMO_TABLE_FILTER_STATUS,
  SDK_DEMO_TABLE_KEYS,
  SDK_DEMO_TABLE_PAUSE,
  SDK_DEMO_TABLE_SECTION,
  SDK_DEMO_TABLE_SELECTION_SECTION,
  SDK_DEMO_TABLE_STATUS_FAILED,
  SDK_DEMO_TABLE_STATUS_HEALTHY,
  SDK_DEMO_TABLE_STATUS_LATENCY,
  SDK_DEMO_TABLE_TITLE,
  sdkDemoTableCopied,
  sdkDemoTableCount,
  sdkDemoTableMore,
  sdkDemoTableOpened,
  sdkDemoTablePaused,
  sdkDemoTablePausedMany,
  sdkDemoTableRow,
} from '../../../copy/sdkTable.ts';
import { SDK_DEMO_SELECTION_CLEAR, sdkDemoSelectRow, sdkSelectionCount } from '../../../copy/sdkSelection.ts';
import { Button } from '../../../ui/foundation/Button.tsx';
import { ACC_TABLE_SELECTION } from '../../core/selection/selection.ts';
import { useSelection } from '../../react/useSelection.ts';
import { Table, actionsColumn, statusColumn, type TablePatternColumn, type TableStatusTone } from '../../patterns/table/Table.tsx';
import type { SdkDemo } from '../registry.ts';

/** Invented agents: a name, a state, a model and a week of runs. */
interface DemoAgent {
  name: string;
  status: 'healthy' | 'latency' | 'failed';
  model: string;
  runs: number;
}

export const TABLE_DEMO_AGENTS: readonly DemoAgent[] = [
  { name: 'invoice_matcher', status: 'healthy', model: 'model-fast', runs: 12840 },
  { name: 'refund_triage', status: 'latency', model: 'model-pro', runs: 4310 },
  { name: 'contract_reader', status: 'failed', model: 'model-pro', runs: 0 },
  { name: 'shipping_eta', status: 'healthy', model: 'model-fast', runs: 980 },
  { name: 'vendor_onboarding', status: 'healthy', model: 'model-lite', runs: 215 },
];

const WORD: Record<DemoAgent['status'], { word: string; tone: TableStatusTone }> = {
  healthy: { word: SDK_DEMO_TABLE_STATUS_HEALTHY, tone: 'neutral' },
  latency: { word: SDK_DEMO_TABLE_STATUS_LATENCY, tone: 'warning' },
  failed: { word: SDK_DEMO_TABLE_STATUS_FAILED, tone: 'error' },
};

const ID = 'sdk-demo-table';
const rowKey = (a: DemoAgent) => a.name;

export const TableDemo: React.FC = () => {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [note, setNote] = useState('');
  const rows = useMemo(() => TABLE_DEMO_AGENTS.filter((a) => picked.size === 0 || picked.has(a.status)), [picked]);
  const columns = useMemo<TablePatternColumn<DemoAgent>[]>(
    () => [
      { key: 'agent', label: SDK_DEMO_TABLE_COL_AGENT, value: (a) => a.name, cell: (a) => a.name },
      statusColumn<DemoAgent>({
        label: SDK_DEMO_TABLE_COL_STATUS,
        status: (a) => WORD[a.status],
        filter: {
          id: `${ID}-status-filter`,
          label: SDK_DEMO_TABLE_FILTER_STATUS,
          options: (Object.keys(WORD) as DemoAgent['status'][]).map((s) => ({
            id: s,
            label: WORD[s].word,
            count: TABLE_DEMO_AGENTS.filter((a) => a.status === s).length,
          })),
          picked,
          onChange: setPicked,
        },
      }),
      { key: 'model', label: SDK_DEMO_TABLE_COL_MODEL, cell: (a) => a.model },
      { key: 'runs', label: SDK_DEMO_TABLE_COL_RUNS, numeric: true, value: (a) => a.runs, cell: (a) => a.runs.toLocaleString('en-US') },
      // One glyph button that names the row's action, then the row's More with the rest (`more_vert`).
      actionsColumn<DemoAgent>({
        id: ID,
        rowKey,
        actions: (a) => [{ icon: 'chat_bubble', label: SDK_DEMO_TABLE_CHAT, onClick: () => setNote(sdkDemoTableOpened(a.name)) }],
        more: (a) => [
          { id: 'copy', label: SDK_DEMO_TABLE_COPY, onSelect: () => setNote(sdkDemoTableCopied(a.name)) },
          { id: 'pause', label: SDK_DEMO_TABLE_PAUSE, onSelect: () => setNote(sdkDemoTablePaused(a.name)) },
        ],
        moreLabel: (a) => sdkDemoTableMore(a.name),
      }),
    ],
    [picked],
  );
  return (
    <div className="flex flex-col gap-3">
      <p className="body-medium text-ui-on-surface-variant">{SDK_DEMO_TABLE_KEYS}</p>
      <Table
        id={ID}
        title={SDK_DEMO_TABLE_SECTION}
        countLabel={sdkDemoTableCount}
        columns={columns}
        rows={rows}
        measureRows={TABLE_DEMO_AGENTS}
        rowKey={rowKey}
        onOpen={(a) => setNote(sdkDemoTableOpened(a.name))}
        rowLabel={(a) => sdkDemoTableRow(a.name, WORD[a.status].word)}
        empty={{ onClear: () => setPicked(new Set()) }}
        resize={false}
      />
      <p id={`${ID}-note`} role="status" className="min-h-5 body-medium text-ui-on-surface">
        {note}
      </p>
    </div>
  );
};

const SELECT_ID = 'sdk-demo-table-pick';

/** Row selection: a box per row (no select-all box), the selection row with its count, one action and ✕. */
export const TableSelectionDemo: React.FC = () => {
  const [note, setNote] = useState('');
  const rows = useSelection({ ...ACC_TABLE_SELECTION, order: TABLE_DEMO_AGENTS.map(rowKey) });
  const columns = useMemo<TablePatternColumn<DemoAgent>[]>(
    () => [
      { key: 'agent', label: SDK_DEMO_TABLE_COL_AGENT, cell: (a) => a.name },
      statusColumn<DemoAgent>({ label: SDK_DEMO_TABLE_COL_STATUS, status: (a) => WORD[a.status] }),
      { key: 'model', label: SDK_DEMO_TABLE_COL_MODEL, cell: (a) => a.model },
    ],
    [],
  );
  return (
    <div className="flex flex-col gap-3">
      <Table
        id={SELECT_ID}
        title={SDK_DEMO_TABLE_SELECTION_SECTION}
        countLabel={sdkDemoTableCount}
        columns={columns}
        rows={TABLE_DEMO_AGENTS}
        rowKey={rowKey}
        resize={false}
        selection={{
          rows,
          label: (a) => sdkDemoSelectRow(a.name),
          countLabel: sdkSelectionCount,
          clearLabel: SDK_DEMO_SELECTION_CLEAR,
          actions: (
            <Button
              id={`${SELECT_ID}-pause`}
              type="button"
              variant="on-surface"
              size="ui-small"
              onClick={() => {
                setNote(sdkDemoTablePausedMany(rows.count));
                rows.clear();
              }}
            >
              {SDK_DEMO_TABLE_PAUSE}
            </Button>
          ),
        }}
      />
      <p id={`${SELECT_ID}-note`} role="status" className="min-h-5 body-medium text-ui-on-surface">
        {note}
      </p>
    </div>
  );
};

const TableDemos: React.FC = () => (
  <div className="flex flex-col gap-10">
    <TableDemo />
    <TableSelectionDemo />
  </div>
);

export const demo: SdkDemo = {
  id: 'table',
  kind: 'pattern',
  family: 'table',
  title: SDK_DEMO_TABLE_TITLE,
  helpers: ['Table', 'statusColumn', 'actionsColumn', 'TableSelection', 'TableSectionFrame', 'tableTreatment', 'createTableGrid'],
  Component: TableDemos,
};

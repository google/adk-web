# Pattern: table

One owner for every ACC table. It draws the Home agents table's treatment by default, so a new table looks and moves
like every other table without any styling work.

## When to use it

- Any list of records with columns: agents, runs, datasets, deployments, an extension's rows.
- Not for a chart, a map, a grid of cards or a key-value list (use the tile-group or card patterns).
- Not for a chat markdown table (open design question).

## The one import

```ts
import { Table, statusColumn, actionsColumn, type TableSelection } from '../../sdk/patterns/table/Table.tsx';
```

Also exported from `src/sdk/index.ts` (adjust the `../` to your file).

## Example

The examples are files in `src/features/<feature>/` and compile as written
(`src/sdk/docs/__tests__/docsExamples.test.ts`). Their words come from the gallery's demo copy so that they compile:
take yours from your own `src/copy/` file.

```tsx
import React from 'react';
import { Table, actionsColumn, statusColumn, type TableStatusTone } from '../../sdk/patterns/table/Table.tsx';
import {
  SDK_DEMO_TABLE_CHAT,
  SDK_DEMO_TABLE_COL_AGENT,
  SDK_DEMO_TABLE_COL_RUNS,
  SDK_DEMO_TABLE_COL_STATUS,
  SDK_DEMO_TABLE_PAUSE,
  SDK_DEMO_TABLE_SECTION,
  sdkDemoTableCount,
  sdkDemoTableMore,
} from '../../copy/sdkTable.ts';

export interface Agent {
  name: string;
  word: string; // the status in words, from your copy file
  tone: TableStatusTone; // 'error' | 'warning' | 'neutral' (a healthy or done status is 'neutral', in primary ink)
  runs: number;
}

export const AgentsTable: React.FC<{
  agents: readonly Agent[];
  onOpen: (agent: Agent) => void;
  onChat: (agent: Agent) => void;
  onPause: (agent: Agent) => void;
}> = ({ agents, onOpen, onChat, onPause }) => (
  <Table
    id="acc-my-agents"
    title={SDK_DEMO_TABLE_SECTION} // omit when the table is the page's only block, pass `label` instead
    countLabel={sdkDemoTableCount} // count defaults to `rows.length` and follows active column filters
    columns={[
      { key: 'agent', label: SDK_DEMO_TABLE_COL_AGENT, value: (a) => a.name, cell: (a) => a.name },
      statusColumn<Agent>({ label: SDK_DEMO_TABLE_COL_STATUS, status: (a) => ({ word: a.word, tone: a.tone }) }),
      { key: 'runs', label: SDK_DEMO_TABLE_COL_RUNS, numeric: true, value: (a) => a.runs, cell: (a) => a.runs.toLocaleString('en-US') },
      actionsColumn<Agent>({
        id: 'acc-my-agents',
        rowKey: (a) => a.name,
        actions: (a) => [{ icon: 'chat_bubble', label: SDK_DEMO_TABLE_CHAT, onClick: () => onChat(a) }],
        more: (a) => [{ id: 'pause', label: SDK_DEMO_TABLE_PAUSE, onSelect: () => onPause(a) }], // the row's More menu, last
        moreLabel: (a) => sdkDemoTableMore(a.name),
      }),
    ]}
    rows={agents}
    rowKey={(a) => a.name}
    onOpen={onOpen}
  />
);
```

Row selection: pass `selection`, and the pattern draws a box per row, marks picked rows and shows the kit's
selection row (count, your actions, ✕) as the table's last row while rows are picked. There is no select-all box in
the header. When the screen needs a visible way to pick every row, put a labeled "Select all" button
first in `selection.actions`; Control or Command+A is its shortcut, through `rows.onKeyDown` on the table's wrapper.
A Shift range, Control+A and Select all follow the rows as shown, sorted and filtered: the table hands the selection
the order it draws, so give each column its `value` (the sort) and pass `order` as your list's keys.

```tsx
import React from 'react';
import { Table } from '../../sdk/patterns/table/Table.tsx';
import { useSelection } from '../../sdk/react/useSelection.ts';
import { ACC_TABLE_SELECTION } from '../../sdk/core/selection/selection.ts';
import { Button } from '../../ui/foundation/Button.tsx';
import { SDK_DEMO_TABLE_COL_AGENT, SDK_DEMO_TABLE_PAUSE, SDK_DEMO_TABLE_SELECTION_SECTION } from '../../copy/sdkTable.ts';
import {
  SDK_DEMO_SELECTION_CLEAR,
  SDK_DEMO_SELECTION_SELECT_ALL,
  sdkDemoSelectRow,
  sdkSelectionCount,
} from '../../copy/sdkSelection.ts';

export const AgentsToPause: React.FC<{ agents: readonly { name: string }[]; onPause: (names: readonly string[]) => void }> = ({
  agents,
  onPause,
}) => {
  const rows = useSelection({ ...ACC_TABLE_SELECTION, order: agents.map((a) => a.name) });
  return (
    <div onKeyDown={rows.onKeyDown /* Escape clears, Control or Command+A selects every shown row */}>
      <Table
        id="acc-agents-pick"
        title={SDK_DEMO_TABLE_SELECTION_SECTION}
        columns={[{ key: 'agent', label: SDK_DEMO_TABLE_COL_AGENT, value: (a) => a.name, cell: (a) => a.name }]}
        rows={agents}
        rowKey={(a) => a.name}
        selection={{
          rows,
          label: (a) => sdkDemoSelectRow(a.name),
          countLabel: sdkSelectionCount,
          clearLabel: SDK_DEMO_SELECTION_CLEAR,
          actions: (
            <>
              <Button
                id="acc-agents-pick-all"
                variant="on-surface"
                size="ui-small"
                onClick={(e) => rows.selection.selectAll({ reason: 'select-all', event: e.nativeEvent })}
              >
                {SDK_DEMO_SELECTION_SELECT_ALL}
              </Button>
              <Button
                id="acc-agents-pick-pause"
                variant="on-surface"
                size="ui-small"
                onClick={() => {
                  onPause(rows.selection.selectedKeys());
                  rows.clear();
                }}
              >
                {SDK_DEMO_TABLE_PAUSE}
              </Button>
            </>
          ),
        }}
      />
    </div>
  );
};
```

Delete with a confirmation: a More row opens `DeleteConfirmDialog`. Right after the update that removes the row (after
the `await` when the delete waits on the hub), call `focusAfterRemoval` with the neighbor row's More, else the empty
state's action. With no call, a row that leaves before the dialog closes hands focus to the same control in the row
now at its place; a row that leaves after an `await` takes focus with it to the page. Each row's More has the id
`<actionsColumn id>-<rowKey>-action-more`.

```tsx
import React from 'react';
import { Table, actionsColumn } from '../../sdk/patterns/table/Table.tsx';
import { focusAfterRemoval, removeForUndo } from '../../sdk/patterns/toast/removeForUndo.ts';
import { DeleteConfirmDialog } from '../../ui/overlays/dialogs/DeleteConfirmDialog.tsx';
import { SDK_DEMO_TABLE_COL_AGENT, SDK_DEMO_TABLE_SECTION, sdkDemoTableMore } from '../../copy/sdkTable.ts';
import { SDK_DEMO_ALERT_BODY, SDK_DEMO_ALERT_CONFIRM, SDK_DEMO_ALERT_HEADING } from '../../copy/sdkPopups.ts';

const ID = 'acc-my-agents';
const moreOf = (name: string) => document.getElementById(`${ID}-${name}-action-more`);

export const AgentsWithDelete: React.FC<{ agents: readonly { name: string }[]; onDelete: (name: string) => void }> = ({
  agents,
  onDelete,
}) => {
  const [asked, setAsked] = React.useState<string | null>(null);
  const confirm = () => {
    if (asked === null) return;
    const next = removeForUndo(agents, (a) => a.name, asked)?.neighbor ?? null;
    onDelete(asked); // the update that removes the row
    // The neighbor row's More, else the empty state's action (`<AsyncSurface id>-empty-action`): never the page.
    focusAfterRemoval(() => (next ? moreOf(next.name) : document.getElementById('acc-agents-empty-action')));
  };
  return (
    <>
      <Table
        id={ID}
        title={SDK_DEMO_TABLE_SECTION}
        columns={[
          { key: 'agent', label: SDK_DEMO_TABLE_COL_AGENT, value: (a) => a.name, cell: (a) => a.name },
          actionsColumn<{ name: string }>({
            id: ID,
            rowKey: (a) => a.name,
            actions: () => [],
            more: (a) => [{ id: 'delete', label: SDK_DEMO_ALERT_CONFIRM, onSelect: () => setAsked(a.name) }],
            moreLabel: (a) => sdkDemoTableMore(a.name),
          }),
        ]}
        rows={agents}
        rowKey={(a) => a.name}
      />
      <DeleteConfirmDialog
        open={asked !== null}
        onClose={() => setAsked(null)}
        onConfirm={confirm}
        title={SDK_DEMO_ALERT_HEADING}
        body={SDK_DEMO_ALERT_BODY}
        confirmLabel={SDK_DEMO_ALERT_CONFIRM}
      />
    </>
  );
};
```

Every string comes from `src/copy/*.ts`. The gallery demo is `#/tune/sdk` (`gallery/demos/table.demo.tsx`).

## While it loads

Design spec: "in the table view, the table structure
should be there, and the skeleton loader should only be applied to each of the text in the cell". A table that waits on
its rows shows `TableSkeleton`: the same title line, section card, header labels in their columns, 48px rows and lines,
with one bone per cell (a checkbox column's box with `bone: 'box'`, nothing with `bone: 'none'`). The glint runs inside
each bone only. In `src/features` and `src/archetypes`, give `AsyncSurface` the table's columns and it draws the skeleton,
with no loading words on screen (its `label` names the status for a screen reader); TypeScript requires `table` with
`shape: 'table'`. Name the columns the loaded table draws, in
its order (the person's picked columns when it has Edit columns), and its `title` when it has one.

```tsx
import React from 'react';
import { AsyncSurface, type AsyncSource } from '../../platform/asyncState/index.ts';
import type { TableSkeletonColumn } from '../../sdk/patterns/table/Table.tsx';
import {
  ACC_DATASETS_AGENT_EMPTY_BODY,
  ACC_DATASETS_START_CMD_LIST,
  ADK_DATASETS_COL_UPDATED,
  ADK_DATASETS_EMPTY_TITLE,
  ADK_DATASETS_FORMAT,
  ADK_EVAL_CASES,
  ADK_PAGE_LOADING,
  LABEL_NAME,
} from '../../copy.ts';

/** The columns the loaded table draws, in its order (`DatasetsView.tsx`). */
const COLUMNS: readonly TableSkeletonColumn[] = [
  { key: 'name', label: LABEL_NAME, shrink: true },
  { key: 'format', label: ADK_DATASETS_FORMAT },
  { key: 'cases', label: ADK_EVAL_CASES, numeric: true },
  { key: 'updated', label: ADK_DATASETS_COL_UPDATED },
];

export const DatasetsList: React.FC<{ source: AsyncSource<readonly string[], Error>; children: React.ReactNode }> = ({ source, children }) => (
  <AsyncSurface
    id="adk-datasets-list"
    source={source}
    loading={{ shape: 'table', label: ADK_PAGE_LOADING, table: { columns: COLUMNS } }}
    empty={{ scene: 'datasets', scope: 'page', title: ADK_DATASETS_EMPTY_TITLE, body: ACC_DATASETS_AGENT_EMPTY_BODY, command: ACC_DATASETS_START_CMD_LIST }}
  >
    {() => children}
  </AsyncSurface>
);
```

A page whose table sits under other blocks passes their skeletons as `lead` (the Evaluations page: `EvalRunsKpiSkeleton`
over `evalRunsSkeletonTable()`), and a view of cards passes `shape: 'cards'` with its own `skeleton`
(`KeyMetricsSkeleton`, `ObjectCardGallerySkeleton`, `SectionSkeleton`). A bone of your own is `SkeletonBone` or
`SkeletonLine` (`src/ui/feedback/Skeleton.tsx`); never put the glint's class on a block.

## A row opens a page

Design spec: "do not show another card when
selecting an item on the table. You should always lead to a details view, like a subpage".

- `onOpen` goes to the row's item page: a drill-in titled by the item, one more breadcrumb, the parent crumb as the way
  back, and an address that names the item (`?deployment=<id>`), so a link and the browser's Back land on it.
- The keyboard path: the row is a Tab stop; Enter or Space opens it; a press on a control in a cell never does
  (`ROW_PRESS_GUARD`). The row carries `data-sdk-row-opens="page"`.
- A row with nothing more to show takes no `onOpen`: it is no control (no pointer, hover layer, focus stop or name;
  `data-sdk-row-opens="nothing"`). A cut cell shows whole in its tooltip (`TruncatedText`).
- The item page states its facts on its first section card with `FactList` and `Fact` (`ui/shared/FactList.tsx`):
  label | value rows, every fact, long values whole. Then its sections.
- Never a side panel, inspector (`Workbench`), `SettingsPanel`, drawer, popover card or dialog from a row. A row may
  unfold its own payload in place (a log entry's JSON under it): that fold is part of the table.
- A side panel is still right for a pick that is not a table row: a node in a graph, a window picked on a chart, a
  capability card in a gallery, the Playground session. The trace step tree is the one intentional exception.

```tsx
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Table } from '../../sdk/patterns/table/Table.tsx';
import { Fact, FactList } from '../../ui/shared/FactList.tsx';
import {
  SDK_DEMO_ROW_PAGE_COL_NAME,
  SDK_DEMO_ROW_PAGE_COL_REGION,
  SDK_DEMO_ROW_PAGE_FACT_REGION,
  SDK_DEMO_ROW_PAGE_TABLE,
  sdkDemoRowPageOpen,
} from '../../copy/sdkStates.ts';

interface Deployment {
  id: string;
  region: string;
}

// The table: a row press, Enter or Space goes to the deployment's page; the address names it.
export const DeploymentsList: React.FC<{ rows: Deployment[] }> = ({ rows }) => {
  const navigate = useNavigate();
  return (
    <Table
      id="acc-deployments"
      label={SDK_DEMO_ROW_PAGE_TABLE}
      rows={rows}
      rowKey={(d) => d.id}
      rowLabel={(d) => sdkDemoRowPageOpen(d.id)}
      onOpen={(d) => navigate(`?deployment=${encodeURIComponent(d.id)}`)}
      columns={[
        { key: 'name', label: SDK_DEMO_ROW_PAGE_COL_NAME, value: (d) => d.id, cell: (d) => d.id },
        { key: 'region', label: SDK_DEMO_ROW_PAGE_COL_REGION, value: (d) => d.region, cell: (d) => d.region },
      ]}
    />
  );
};

// The page it opens: the facts card first, every fact as a label | value row.
export const DeploymentFacts: React.FC<{ deployment: Deployment }> = ({ deployment }) => (
  <FactList>
    <Fact label={SDK_DEMO_ROW_PAGE_COL_NAME}>{deployment.id}</Fact>
    <Fact label={SDK_DEMO_ROW_PAGE_FACT_REGION}>{deployment.region}</Fact>
  </FactList>
);
```

Checks: `checkTreatment(root, tableRowOpensTreatment)` and `rowOpensFaults(root, sideCardsBefore)`
(`patterns/table/rowOpens.ts`); test `patterns/table/__tests__/rowOpensPage.test.tsx` (the keyboard and pointer
paths, no card beside the table, and the hand-built `<dl>` debt). The gallery demo is `gallery/demos/rowOpensPage.demo.tsx`.

## What you get

| Part | Treatment | Rule |
| :--- | :--- | :--- |
| Header | The title in Headline S, the row count in muted Body M (simply showing the number of rows currently in the table, defaulting to `rows.length` and following active column filters and search; 0 draws nothing), icon-only actions hidden at rest (`headerActions`), and no filter toggles or buttons. Pass `allowSearch={false}` on `AllAgentsTable` (`src/features/fleet/tables/AllAgentsTable.tsx`) when a page search box already sits above (as on Home views) so no duplicate search icon appears in the table header | |
| Card | One section card that holds the table alone; nothing between the header and the card | |
| Head | Labels in primary ink, 15/20 inside the card, no band and no line at rest | |
| Sticky head | Every table pins its column header to its enclosing vertical scroller while scrolling through a tall table (native `position: sticky` when fitting horizontally; vertical transform synced on `ScrollX` when horizontally overflowing). While stuck it paints the container's surface role edge to edge over a 1px `on-surface-low` hairline, with no shadow | |
| Rows | 48px, Body M in primary ink, hairlines only between two rows; with `onOpen` the row lights whole on hover, and Enter or a press on the row opens it (a press on a control in a cell, or in a popup it opened, does not) | |
| Filters | Every table filter lives in the column header it filters (`column.filter` puts a funnel in that column's header); never a toggle button, chip bar, or pill outside column headers | |
| Status | `statusColumn`: the words, error and warning in their ink, no glyph or dot. `TableStatusTone` is `'error' \| 'warning' \| 'neutral'`; a healthy status is `'neutral'` | |
| Actions | `actionsColumn`: the last column, headed "Actions", glyph buttons with tooltips, then the row's More (`more`, an icon-only `more_vert` menu button); a press never opens the row | |
| Selection | `selection`: a box per row (no select-all box in the header), picked rows drawn selected, the selection row while rows are picked | |
| Name | `title` names the table (`aria-labelledby`); with no title, `label` does (`aria-label`) | |
| Columns | Widths fit the content; a column never hides; the table scrolls sideways when short of room | |
| Configure columns | When a table has an Edit columns modal (`PickOrderDialog`), every available non-fixed column (built-in, dynamic metric, and extension-contributed such as Channels) appears in the modal's catalog; opt-in columns stay off by default and reset to hidden on Reset to default. Pass `columnConfig` (`configurableColumnCatalogOf`, `defaultConfigurableColumnKeys`, `checkConfigurableColumns`, `tableColumnConfigData`) so the SDK warns on omissions and `tableTreatment` checks every column | |
| Keyboard | The Tab order of a plain table: every row target, link, button, checkbox, menu button and resize edge is a Tab stop, and the role stays `table`. From a control in a body row, ArrowDown and ArrowUp reach the same control in the next and the previous row, Home and End the first and the last row, Page Down and Page Up a page of rows. Fields, menu buttons, modifiers and composition keep their keys | |

Sort and resize come only from the columns: a column with a `value` sorts, `resize={false}` draws no resize edge. A
new table sorts each column whose values order (give it a `value`). On an existing table, keep its sort and resize as
they are (open design question).

## Do not hand-build

- No `<table>` with your own `<tr>` and `<td>` classes. A design guard test fails on a new one.
- No muted ink, Body S, `text-[13px]`, `font-medium` or the code face in a body cell (the same guard).
- No toolbar, count line, filter toggle button (such as "Show unregistered"), filter chips, or segmented switch above
  the table or in its section header. Every table filter goes in its column header
  (`column.filter`). A filter for the whole page is a quiet menu button in the page header (`PillSelect`, the page's
  `controls`).
- No pre-filter total or hidden-subset count in the table header: omit `count` on `Table` (it
  defaults to `rows.length`), or pass the exact matching row count on paginated kit tables (`TableSection`).
- No non-fixed data column (built-in, dynamic metric, or extension-contributed) appended outside a configurable table's
  Edit columns dialog catalog: derive the catalog from all non-fixed available columns
  (`configurableColumnCatalogOf`), keep extension columns off by default on core tables, and pass `columnConfig` (or
  `checkConfigurableColumns` + `tableColumnConfigData` on kit tables) so omissions fail `tableTreatment` and strict SDK
  checks.
- No labeled button in the Actions column, no generic arrow glyph on every row, no `MoreMenu` in a column of your own
  (a press on it also opens the row): pass `more`.
- No navigation in `more`: a row's More holds actions on that row's item only (pause, defer, remove, copy, feedback),
  never "Open ..." to a page that the row press or a link in the row already reaches, such as the agent's Overview.
- No checkbox column, `aria-selected` rows or selection bar of your own, and no header checkbox that selects all rows:
  pass `selection`, with a labeled Select all in `selection.actions` when the screen needs one.
- No title row of your own over the table (`<h2>` plus `TableTitleCount`): pass `title` and `count`.
- No `onKeyDown={(e) => e.stopPropagation()}` on a control in a cell: spread `ROW_PRESS_GUARD`
  (`ui/shared/table/cellKeys.ts`), which stops only Enter, Space and the click, so the row keys still reach the table.
- No `<table>` without a name: a hand-built kit table takes `aria-labelledby` of its section title.

## Checks

- `checkTreatment(root, tableTreatment)` (`patterns/table/treatment.ts`): class and attribute facts in jsdom, the head's
  line and band in a real browser. It reads pattern roots: it proves the owner's look. To also fail a hand-built copy
  on the page, a contract names a `copy` selector (`testing.md`); the source guards catch copies in code
  (`tableKitOnly.test.ts`, the `raw-table` lint check).
- Tests: `sdk/patterns/table/__tests__/table.test.tsx`, `ui/shared/table/__tests__/tableGrid.test.tsx`.
- The contract's optional parts: `row`, `cell`, `status`, `actions`, `select` (an empty table or one with no status
  column still passes).
- Harness: `node conformance.cjs --base http://localhost:3054/sample/ --only pattern=grid`.

## Hand-built tables already on the page

`ScrollX` (`ui/shared/table/ScrollX.tsx`, also exported from `platform/shared/PageFrame.tsx`) gives every table it wraps
sticky column headers (on by default; never disable `stickyHead` on a product table) and the
same row keys through `createTableGrid` (`ui/shared/table/tableGrid.ts`). It changes no `tabindex` and nothing at
rest. A table that moves its own focus (a `grid` or `treegrid`) passes `grid={false}` to `ScrollX`, or carries
`data-sdk-grid="off"`.

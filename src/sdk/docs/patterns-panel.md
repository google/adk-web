# Pattern: panel

One owner for the body of a right panel: its views as tab pills with the tabs keys, the active view in a tabpanel,
and rows that are one line each.

## When to use it

- The body of a `SettingsPanel` that holds more than one view (Details, Activity), and any panel list of things
  that open (a tool, a sub-agent, a run, a trace). Also used via `PanelHost` (`src/platform/shared/PanelHost.tsx`,
  default 480px resizable width) for live side-by-side editing panels such as `/views/new` (`NewViewPage.tsx`) hosting
  `ViewYamlPanel` (`src/features/views/ViewYamlPanel.tsx`) beside the YAML live preview.
- Not for page content tabs (`SubTabs`) or the canvas strip (`TabStrip`, which shares the pill and the keys).

## The one import

```ts
import { Panel, PanelRows, PanelRow } from '../../sdk/patterns/panel/Panel.tsx';
```

Also exported from `src/sdk/index.ts`. Adjust the `../` to your file.

## Example

The example is a file in `src/features/<feature>/` and compiles as written
(`src/sdk/docs/__tests__/docsExamples.test.ts`). Its words come from the gallery's demo copy so that it compiles: take
yours from your own `src/copy/` file.

```tsx
import React, { useState } from 'react';
import { Panel, PanelRow, PanelRows } from '../../sdk/patterns/panel/Panel.tsx';
import { EmptyLine } from '../../sdk/patterns/empty-state/EmptyState.tsx';
import { SettingsPanel } from '../../ui/shared/SettingsPanel.tsx';
import {
  SDK_DEMO_PANEL_ACTIVITY,
  SDK_DEMO_PANEL_ACTIVITY_EMPTY,
  SDK_DEMO_PANEL_DETAILS,
  SDK_DEMO_PANEL_TITLE,
  SDK_DEMO_PANEL_VIEWS,
} from '../../copy/sdkFrames.ts';

const VIEWS = [
  { id: 'details', label: SDK_DEMO_PANEL_DETAILS },
  { id: 'activity', label: SDK_DEMO_PANEL_ACTIVITY, icon: 'history' },
];

interface Tool {
  name: string;
  tokens: string;
}

export const ToolsPanel: React.FC<{ tools: readonly Tool[]; onOpen: (name: string) => void; onClose: () => void }> = ({
  tools,
  onOpen,
  onClose,
}) => {
  const [view, setView] = useState('details');
  return (
    <SettingsPanel id="acc-x-panel" title={SDK_DEMO_PANEL_TITLE} onClose={onClose}>
      <Panel
        tabsId="acc-x-panel-tabs"
        bodyId="acc-x-panel-body"
        tabId={(id) => `acc-x-panel-tab-${id}`}
        label={SDK_DEMO_PANEL_VIEWS}
        views={VIEWS}
        selected={view}
        onSelect={setView}
      >
        {view === 'details' ? (
          <PanelRows>
            {tools.map((tool) => (
              <PanelRow
                key={tool.name}
                id={`acc-x-tool-${tool.name}`}
                icon="build"
                title={tool.name}
                status={tool.tokens}
                target={tool.name}
                onOpen={() => onOpen(tool.name)}
              />
            ))}
          </PanelRows>
        ) : (
          <EmptyLine id="acc-x-panel-activity-empty" text={SDK_DEMO_PANEL_ACTIVITY_EMPTY} />
        )}
      </Panel>
    </SettingsPanel>
  );
};
```

## What you get

| Part | Treatment | Rule |
| :--- | :--- | :--- |
| Tabs | TabStrip's tab pill: 32px, the medium tab corner, Body S, 16px glyph, surface-dim when selected, the hover layer on `::after`, 6px apart | |
| Keys | One Tab stop on the selected tab; Left and Right wrap (swapped in right-to-left text); Home, End; selection follows focus | APG tabs |
| Wiring | The selected tab controls the one tabpanel, which it labels; one view keeps the tablist for screen readers only | APG tabs |
| Rows | `PanelRow`: one 36px line, a 20px ink glyph, the title in Body M, its value in Body S muted, a chevron | |

## Do not hand-build

- No `role="tablist"` of your own in a panel: a design guard test fails on it in the
  Inspector, and on a chip button (`rounded-full` with a fill) or text under 13px in a panel body.
- No chips, text pills, arrow links or cards in a panel; no second line under a row's name.

## Checks

`checkPattern(root, 'tabs')` and `checkTreatment(root, panelTreatment)` from `patterns/panel/treatment.ts`; add
`panelRowsTreatment` when the active view lists rows.
Tests: `patterns/panel/__tests__/` (the canvas `TabStrip` passes `checkPattern('tabs')` there too).

## Open with design

The tab corner (10px or the 12px token) and the unselected tab ink (muted or on-surface) keep
today's owner values.

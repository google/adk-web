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

import React, { useState } from 'react';
import {
  SDK_DEMO_PANEL_ACTIVITY,
  SDK_DEMO_PANEL_ACTIVITY_EMPTY,
  SDK_DEMO_PANEL_DETAILS,
  SDK_DEMO_PANEL_ROWS,
  SDK_DEMO_PANEL_ROW_VALUES,
  SDK_DEMO_PANEL_TITLE,
  SDK_DEMO_PANEL_VIEWS,
  sdkDemoPanelOpened,
} from '../../../copy/sdkFrames.ts';
import { Panel, PanelRow, PanelRows } from '../../patterns/panel/Panel.tsx';
import { EmptyLine } from '../../patterns/empty-state/EmptyState.tsx';
import type { SdkDemo } from '../registry.ts';

const VIEWS = [
  { id: 'details', label: SDK_DEMO_PANEL_DETAILS },
  { id: 'activity', label: SDK_DEMO_PANEL_ACTIVITY, icon: 'history' },
];
const GLYPHS = { graph: 'account_tree', trace: 'view_timeline', events: 'bolt' } as const;
const ROWS = Object.keys(SDK_DEMO_PANEL_ROWS) as (keyof typeof SDK_DEMO_PANEL_ROWS)[];

/** A right panel's body: two views on the tab pill (Tab in, then the arrows, Home, End), rows on one line. */
const PanelDemo: React.FC = () => {
  const [view, setView] = useState('details');
  const [said, setSaid] = useState('');
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-72 w-[340px] flex-col rounded-large-max bg-ui-surface-bright p-3">
        <Panel
          tabsId="sdk-demo-panel-tabs"
          bodyId="sdk-demo-panel-body"
          tabId={(id) => `sdk-demo-panel-tab-${id}`}
          label={SDK_DEMO_PANEL_VIEWS}
          views={VIEWS}
          selected={view}
          onSelect={setView}
        >
          {view === 'details' ? (
            <PanelRows>
              {ROWS.map((row) => (
                <PanelRow
                  key={row}
                  id={`sdk-demo-panel-row-${row}`}
                  icon={GLYPHS[row]}
                  title={SDK_DEMO_PANEL_ROWS[row]}
                  status={SDK_DEMO_PANEL_ROW_VALUES[row]}
                  target={SDK_DEMO_PANEL_ROWS[row]}
                  onOpen={() => setSaid(sdkDemoPanelOpened(SDK_DEMO_PANEL_ROWS[row]))}
                />
              ))}
            </PanelRows>
          ) : (
            <div className="px-2 pt-2">
              <EmptyLine id="sdk-demo-panel-empty" text={SDK_DEMO_PANEL_ACTIVITY_EMPTY} />
            </div>
          )}
        </Panel>
      </div>
      <p className="body-small text-ui-on-surface-variant" aria-live="polite">
        {said}
      </p>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'panel',
  kind: 'pattern',
  family: 'panel',
  title: SDK_DEMO_PANEL_TITLE,
  helpers: ['Panel', 'PanelRows', 'PanelRow', 'TabPill', 'useTabRoving', 'panelTreatment', 'panelRowsTreatment'],
  Component: PanelDemo,
};

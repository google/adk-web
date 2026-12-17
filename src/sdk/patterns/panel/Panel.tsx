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

// The right panel's body: the views as tab pills on the shared pill (TabStrip's `TabPill`,
// one owner with the canvas tabs) with the SDK's tabs behavior, the active view in a tabpanel, and rows that are one
// 36px line each (`PanelEntryRow`: a 20px ink glyph, Body M title, Body S muted value, chevron). No chips, text pills or
// cards in a panel: a row that opens something is a `PanelRow`.

import React from 'react';
import { TabPill, useTabRoving } from '../../../ui/shared/canvas/TabStrip.tsx';
import { PanelEntryRow } from '../../../ui/shared/panel/PanelEntryRow.tsx';

const cn = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(' ');

export interface PanelView {
  /** The view's key, unique in the panel. */
  id: string;
  /** Its tab label, from `src/copy*`. */
  label: string;
  /** A 16px glyph before the label. */
  icon?: string;
}

export interface PanelProps {
  /** The tablist's id (and test id). */
  tabsId: string;
  /** The tabpanel's id (and test id). */
  bodyId: string;
  /** Each tab's DOM id. */
  tabId: (view: string) => string;
  /** The tablist's accessible name, from `src/copy*`. */
  label: string;
  views: readonly PanelView[];
  /** The selected view's key; the first view when it names none. */
  selected: string | undefined;
  onSelect: (view: string) => void;
  /** The active view's body, then anything the host adds under it. */
  children: React.ReactNode;
}

/** The tablist row: 32px pills 6px apart, 8px over the body; a panel with one view keeps the tablist for screen readers only. */
export const PANEL_TABS_CLASS = 'flex min-w-0 items-center gap-1.5 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden';

/**
 * A right panel's tabbed body. One Tab stop on the selected tab, Left and Right (swapped in right-to-left text) wrap,
 * Home and End, selection follows focus; the selected tab controls the one tabpanel, which it labels.
 */
export const Panel: React.FC<PanelProps> = ({ tabsId, bodyId, tabId, label, views, selected, onSelect, children }) => {
  const active = views.find((view) => view.id === selected) ?? views[0];
  const roving = useTabRoving(active?.id ?? '', onSelect);
  return (
    <div data-sdk-pattern="panel" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        id={tabsId}
        data-testid={tabsId}
        data-sdk-part="panel-tabs"
        role="tablist"
        aria-label={label}
        aria-orientation="horizontal"
        className={cn(PANEL_TABS_CLASS, views.length <= 1 && 'sr-only')}
      >
        {views.map((view) => (
          <TabPill
            key={view.id}
            part="panel-tab"
            id={tabId(view.id)}
            label={view.label}
            glyph={view.icon}
            selected={view.id === active?.id}
            // Only the selected tab controls the one tabpanel, which it labels (a hidden view has no panel of its own).
            controls={view.id === active?.id ? bodyId : undefined}
            onSelect={() => onSelect(view.id)}
            rovingProps={roving.props(view.id)}
          />
        ))}
      </div>
      <div
        id={bodyId}
        data-testid={bodyId}
        data-sdk-part="panel-body"
        role="tabpanel"
        aria-labelledby={active ? tabId(active.id) : undefined}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto"
      >
        {children}
      </div>
    </div>
  );
};

/** A panel's rows: one column, no gap, no card; each row is one line. */
export const PanelRows: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div data-sdk-part="panel-rows" className="flex flex-col">
    {children}
  </div>
);

/** A panel row that opens something: the one entry row anatomy (36px, one line, glyph, chevron). Never a chip. */
export const PanelRow: React.FC<React.ComponentProps<typeof PanelEntryRow>> = (props) => (
  <div data-sdk-part="panel-row" className="flex min-w-0 flex-col">
    <PanelEntryRow {...props} />
  </div>
);

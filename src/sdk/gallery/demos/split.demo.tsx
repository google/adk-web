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
  SDK_DEMO_SPLIT_CONVERSATION,
  SDK_DEMO_SPLIT_DETAIL,
  SDK_DEMO_SPLIT_EDITOR,
  SDK_DEMO_SPLIT_LIST,
  SDK_DEMO_SPLIT_LIST_EDGE,
  SDK_DEMO_SPLIT_LOG,
  SDK_DEMO_SPLIT_PANEL,
  SDK_DEMO_SPLIT_PANEL_EDGE,
  SDK_DEMO_SPLIT_STACK_EDGE,
  SDK_DEMO_SPLIT_TITLE,
} from '../../../copy/sdkSplit.ts';
import { createLocalStorage } from '../../core/preferences/storage.ts';
import { Split } from '../../patterns/split/Split.tsx';
import type { SdkDemo } from '../registry.ts';

// The panes are the joined pair's cards (`panes="cards"`: flat, the card surface, the group's corners); the 4px seam
// between them is the edge, which draws nothing until it has keyboard focus.
const PANE = 'p-4 body-medium text-ui-on-surface';

/**
 * Three splits: a list beside its details as a share of the width (saved in this browser), a side panel on the end
 * side that collapses and leaves the conversation at least 120px (`secondaryMin`, so a phone keeps both panes), and an
 * editor over its log. Drag an edge, or Tab to it: arrows step, Home and End go to the
 * limits, Enter collapses and restores (or goes to the default and back), a double click resets.
 */
const SplitDemo: React.FC = () => {
  const [storage] = useState(() => createLocalStorage('acc.sdk-demo.split-pattern'));
  return (
    <div className="flex w-full max-w-2xl flex-col gap-4">
      <Split
        id="sdk-demo-split-share"
        label={SDK_DEMO_SPLIT_LIST_EDGE}
        unit="percent"
        min={30}
        max={70}
        defaultSize={57}
        snap={[50]}
        storage={storage}
        panes="cards"
        className="h-32"
        primary={<div className={PANE}>{SDK_DEMO_SPLIT_LIST}</div>}
        secondary={<div className={PANE}>{SDK_DEMO_SPLIT_DETAIL}</div>}
      />
      <Split
        id="sdk-demo-split-panel"
        label={SDK_DEMO_SPLIT_PANEL_EDGE}
        side="end"
        min={200}
        max={360}
        secondaryMin={120}
        defaultSize={280}
        collapsible
        panes="cards"
        className="h-32"
        primary={<div className={PANE}>{SDK_DEMO_SPLIT_PANEL}</div>}
        secondary={<div className={PANE}>{SDK_DEMO_SPLIT_CONVERSATION}</div>}
      />
      <Split
        id="sdk-demo-split-stack"
        label={SDK_DEMO_SPLIT_STACK_EDGE}
        axis="y"
        min={48}
        max={160}
        defaultSize={96}
        panes="cards"
        className="h-64"
        primary={<div className={PANE}>{SDK_DEMO_SPLIT_EDITOR}</div>}
        secondary={<div className={PANE}>{SDK_DEMO_SPLIT_LOG}</div>}
      />
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'split',
  kind: 'pattern',
  family: 'split',
  title: SDK_DEMO_SPLIT_TITLE,
  helpers: ['Split', 'splitTreatment', 'useResize'],
  Component: SplitDemo,
};

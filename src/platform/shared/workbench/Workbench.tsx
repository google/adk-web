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
 * The workbench: a page's main content with one item's details in an inspector on the right,
 * and no second left column. `AccWorkbench` wraps the page in `AdkPanelHost`: the inspector floats in the side-panel frame
 * (resizable, its width remembered under `storageKey`, ✕ and Escape close it) and the page gives up that width. Nothing
 * selected, no panel. Monitoring uses it for a window picked on a chart. A table row never opens it: a row opens its
 * item's page.
 *
 * It has no title picker, ‹ › stepper or filter chips: a page that opens one item names it in its own title, and its
 * filters sit in its table's heads.
 */
import React from 'react';
import { PanelHost, type PanelHostPanel } from '../PanelHost.tsx';
import { ACC_WORKBENCH_CLOSE } from '../../../copy.ts';

export const Workbench: React.FC<{
  children: React.ReactNode;
  /** What the inspector shows; null closes it. */
  inspector: PanelHostPanel | null;
  onCloseInspector: () => void;
  /** localStorage key for the inspector's width. */
  storageKey: string;
  slide?: boolean;
  /** Incrementing signal from explicit user open actions (e.g. re-clicking the selected window while narrow). */
  openSignal?: number;
}> = ({ children, inspector, onCloseInspector, storageKey, slide, openSignal }) => (
  <PanelHost
    panel={inspector}
    onClosePanel={onCloseInspector}
    closeLabel={ACC_WORKBENCH_CLOSE}
    storageKey={storageKey}
    defaultWidth={480}
    slide={slide}
    openSignal={openSignal}
  >
    {children}
  </PanelHost>
);

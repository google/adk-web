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

// The UI kit side panel beside an ADK page: the page fills the host, and
// while `panel` is set it floats in the settings-panel frame on the right
// (`AccSettingsPanel`, 12px from the edges, resizable, 480px by default) and
// the page gives up that width with the shared padding tween, so no row sits
// under it. A row opens it; the ✕ closes it. Used by Eval runs, Datasets and
// Issues. Nothing floats over the page: a table's selection actions are its own
// last row.
import React, { useCallback } from 'react';
import { SettingsPanel, SettingsPanelSlot } from '../../ui/shared/SettingsPanel.tsx';
import { usePanelDisclosure, usePanelWidth } from '../../ui/shared/PanelResize.tsx';
import { ACC_PAGE_LEADING_INSET, ACC_PANEL_RESERVE_TRANSITION, panelReserve } from '../../ui/shared/panelGeometry.ts';
import { usePanelFloat } from '../../ui/shared/railLayout.ts';
import { useCompact } from '../../ui/shared/viewport.ts';
import { cn } from '../../lib/utils.ts';
import { ADK_EVAL_CLOSE_PANEL } from '../../copy.ts';

export interface PanelHostPanel {
  id: string;
  title: string;
  actions?: React.ReactNode;
  leading?: React.ReactNode;
  body: React.ReactNode;
  viewKey?: string;
  viewDepth?: number;
}

interface AdkPanelHostProps {
  children: React.ReactNode;
  /** The open panel, or null while the page shows nothing beside it. */
  panel: PanelHostPanel | null;
  onClosePanel: () => void;
  /** Accessible name and tooltip of the panel's ✕. Defaults to `ADK_EVAL_CLOSE_PANEL` ("Close"). */
  closeLabel?: string;
  /** localStorage key for the person's panel width (`useAccPanelWidth`). Default 'adk.evalPanelWidth'. */
  storageKey?: string;
  /** Default panel width in px. Default 480. */
  defaultWidth?: number;
  /**
   * Slide the panel in from the right edge as it opens (default true; closing slides out the same way).
   * Pass false when the panel arrives with a view (a link landing, data arriving for a `?id=` already in the URL):
   * then it fades in at rest. Forwarded to `AccSettingsPanelSlot`'s `slide`.
   */
  slide?: boolean;
  /**
   * Replaces the panel body's inset. Default: the settings panel's own, so a body built on the card-panel geometry
   * (`PANEL_STACK`, `PanelFactRow`, `PanelSection`) sits on the Playground Session panel's content edge.
   */
  bodyClassName?: string;
  /**
   * The width of the page's centered column, padding included: `AdkPage`'s `max-w-[1200px]`. Default 1200. The page
   * reserves only what that column needs to clear the panel (`adkPanelReserve`), so a wide window's spare margin
   * takes the panel and the column barely moves.
   */
  contentMaxWidth?: number;
  /** Incrementing signal from explicit user open actions (e.g. re-clicking the selected chart window while narrow). */
  openSignal?: number;
}

/**
 * What the page reserves beside an open panel. `full` is `accPanelReserve(width, float)`; `spare` is the margin a
 * centered column of `contentMaxWidth` has on each side of a host `hostWidth` wide. A column whose spare margin
 * already clears the panel needs no reserve; one that would overlap it needs twice the overlap, since `mx-auto`
 * gives up half of any padding on each side; past the point where the column would have to narrow, the full reserve.
 * An unmeasured host (0) takes the full reserve, so nothing ever sits under the panel.
 */
const panelHostReserve = (full: number, hostWidth: number, contentMaxWidth: number) => {
  if (!(hostWidth > 0)) return full;
  const spare = (hostWidth - contentMaxWidth) / 2;
  return Math.round(Math.min(full, Math.max(0, 2 * (full - spare))));
};

export const PanelHost: React.FC<AdkPanelHostProps> = ({
  children,
  panel,
  onClosePanel,
  closeLabel = ADK_EVAL_CLOSE_PANEL,
  storageKey = 'adk.evalPanelWidth',
  defaultWidth = 480,
  slide = true,
  bodyClassName,
  contentMaxWidth = 1200,
  openSignal = 0,
}) => {
  const resize = usePanelWidth({ defaultWidth, storageKey, leadingInset: ACC_PAGE_LEADING_INSET });
  const float = usePanelFloat();
  const compact = useCompact();
  const onOpenChange = useCallback(
    (next: boolean) => {
      if (!next) onClosePanel();
    },
    [onClosePanel],
  );
  // Route through `usePanelDisclosure` so narrowing while open auto-hides without dropping the selection,
  // widening restores it, and picking or re-clicking a panel while narrow opens it as a real modal sheet.
  const disclosure = usePanelDisclosure(resize.fits && !compact, !!panel, onOpenChange, {
    initialOverlayOpen: !!panel,
    selectionKey: panel ? `${panel.id}:${panel.viewKey ?? ''}` : null,
    openSignal,
    measured: resize.hostWidth > 0,
  });
  // On a phone or when the host cannot hold 360px beside the panel, it opens as a sheet over the page.
  const reserve =
    disclosure.shown && !compact && resize.fits
      ? panelHostReserve(panelReserve(resize.width, float), resize.hostWidth, contentMaxWidth)
      : 0;
  return (
    <div className="relative flex h-full min-h-0 w-full flex-1">
      <div className={cn('relative flex h-full min-h-0 min-w-0 flex-1 flex-col', !resize.resizing && ACC_PANEL_RESERVE_TRANSITION)} style={{ paddingRight: reserve }}>
        {children}
      </div>
      <SettingsPanelSlot
        open={disclosure.shown}
        resize={resize}
        slide={slide}
        onClose={disclosure.hide}
        ariaLabelledBy={panel ? `${panel.id}-title` : undefined}
      >
        {panel && (
          <SettingsPanel
            id={panel.id}
            title={panel.title}
            actions={panel.actions}
            leading={panel.leading}
            onClose={disclosure.hide}
            closeLabel={closeLabel}
            viewKey={panel.viewKey}
            viewDepth={panel.viewDepth}
            bodyClassName={bodyClassName}
          >
            {panel.body}
          </SettingsPanel>
        )}
      </SettingsPanelSlot>
    </div>
  );
};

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

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { smoothCorners } from '../../../styles/cornerSmoothing.ts';
import { cn } from '../../../lib/utils.ts';
import { ACC_CANVAS_CARD_CLASS } from '../../../ui/shared/CanvasFrame.tsx';
import { usePanelRadius } from '../../../ui/shared/railLayout.ts';
import { CanvasFullscreenFrame } from '../../../ui/shared/canvas/CanvasFullscreenFrame.tsx';
import { CanvasFullscreenToggle } from '../../../ui/shared/canvas/CanvasFullscreenToggle.tsx';
import { ExpandedWidthContext, useElementWidth } from '../../../ui/shared/canvas/useElementWidth.ts';
import { useCompact } from '../../../ui/shared/viewport.ts';
import { TabStrip } from '../../../ui/shared/canvas/TabStrip.tsx';
import { HeaderToolButton } from '../../../ui/shared/canvas/PanelIconButton.tsx';
import { CANVAS_CARD_HEADER_CLASS, CANVAS_HEADER_ROW_CLASS } from '../../../ui/shared/canvas/canvasHeader.ts';
import type { AdkEvent } from '../../../platform/core/adkTypes.ts';
import type { CanvasControls } from '../useCanvasTabs.ts';
import type { DeployedTrace } from '../useDeployedTrace.ts';
import { EventTab } from './EventTab.tsx';
import { EventsTab } from './EventsTab.tsx';
import { AgentGraph, type AgentGraphOverlay } from '../../inspector/graph/GraphTab.tsx';
import { TraceTab, type TraceTabProps } from './TraceTab.tsx';
import { useCanvasTrajectory } from './useCanvasTrajectory.ts';
import { moduleCanvasTab } from '../../../archetypes/registry.ts';
import { ADK_CANVAS_ID, ADK_TAB_PANEL_ID, tabGlyph, tabId, tabLabel, isPinnedTab, type PlaygroundCanvasTab } from './canvasTabs.ts';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import {
  ACC_EMPTY_WRITE_PROMPT,
  ADK_CANVAS_CLOSE,
  ADK_EVENT_EMPTY_BODY,
  ADK_EVENT_EMPTY_TITLE,
  ADK_PAGE_LOADING,
} from '../../../copy.ts';

export interface CanvasProps {
  /** The session's tabs and what they inspect (`useAdkCanvasTabs`). */
  canvas: CanvasControls;
  /** The event the Event tab shows: the inspected one, else the last event of the run Graph and Trace show. */
  eventId: string | null;
  /** The tab showing (the canvas renders only while one does). */
  active: PlaygroundCanvasTab;
  /** Optional collapse handler kept for caller compatibility. */
  onCollapse?: () => void;
  /** ✕: closes the canvas and shows the Session panel in its place, tabs kept; from full screen too. */
  onClose: (fromKeyboard?: boolean) => void;
  app: string;
  sessionId: string | null;
  userId?: string | null;
  events: AdkEvent[];
  /** Session spans and model calls are read when the runtime serves each trace route (defaults to `local`). */
  local: boolean;
  sessionTrace?: boolean;
  eventTrace?: boolean;
  localTraces?: boolean;
  envId?: string;
  /** Local repo path when two local repos share the agent's name (`?repo=`). */
  repo?: string | null;
  /** A deployed chat's trace from its telemetry (`useDeployedTrace`); set only for Try it. */
  deployedTrace?: DeployedTrace;
  /** Opens the session on Operate → Traces (deployed chats). */
  onOpenInTraces?: () => void;
  /** "Replay from here" on the Trace tab; see `AdkTraceTabProps`. */
  onReplay?: TraceTabProps['onReplay'];
  /** The session's events are still being read: its tabs wait instead of showing their empty states. */
  loading?: boolean;
  /** True while a local Playground turn is actively streaming. */
  running?: boolean;
  /** Capability currently highlighted across Playground Graph and Thread (harness agents only). */
  highlightedCapability?: string | null;
  /** Updates the highlighted capability when a user selects a capability or root in the Graph tab. */
  onSelectCapability?: (capabilityId: string | null) => void;
  className?: string;
}

/**
 * AdkCanvas — the Playground's expanded view in the shared canvas frame:
 * the card 16px under the top bar and 12px in, with 24px corners and the hairline, the 52px header (its row 24px under
 * the card's top, on the first-row line, `CANVAS_CARD_HEADER_CLASS`) leading with the tabs (Graph | Trace | Event
 * and any opened Events/module tabs), full screen and ✕, then the active tab's 44px toolbar and body.
 */
export const Canvas: React.FC<CanvasProps> = ({
  canvas,
  eventId,
  active,
  onClose,
  app,
  sessionId,
  userId,
  events,
  local,
  sessionTrace,
  eventTrace,
  localTraces,
  envId,
  repo,
  deployedTrace,
  onOpenInTraces,
  onReplay,
  loading = false,
  running = false,
  highlightedCapability,
  onSelectCapability,
  className,
}) => {
  const [fullscreen, setFullscreen] = useState(false);
  const exitFullscreen = useCallback(() => setFullscreen(false), []);
  const compactViewport = useCompact();
  const radius = usePanelRadius();
  const panelRef = useRef<HTMLDivElement>(null);
  const panelWidth = useElementWidth(panelRef);
  const toolbarWidth = panelWidth > 0 ? panelWidth : (compactViewport ? 0 : Infinity);
  const ModuleTab = moduleCanvasTab(active)?.Component;
  const trajectory = useCanvasTrajectory({
    app,
    sessionId,
    events,
    invocationId: canvas.invocationId,
    local,
    sessionTrace,
    localTraces,
    running,
    envId,
    repo,
    deployed: deployedTrace,
  });
  const graphOverlay = useMemo<AgentGraphOverlay>(
    () => ({
      path: trajectory.path,
      runs: trajectory.runs,
      activeRunIndex: trajectory.activeIndex,
      onPickRun: (run) => canvas.setInvocationId(run.invocationId ?? null),
      sessionKey: sessionId,
      ready: trajectory.ready,
    }),
    [trajectory.path, trajectory.runs, trajectory.activeIndex, trajectory.ready, canvas.setInvocationId, sessionId],
  );

  const bodyPending = loading && active !== 'graph';
  const canvasSource = useMemo<AsyncSource<PlaygroundCanvasTab>>(
    () => ({
      data: bodyPending ? undefined : active,
      isPending: bodyPending,
      error: null,
      isEmpty: () => false,
    }),
    [bodyPending, active],
  );

  const body = (
    <AsyncSurface
      id={ADK_CANVAS_ID}
      source={canvasSource}
      resetKey={`${sessionId ?? ''}:${active}`}
      nested
      loading={{
        id: `${ADK_CANVAS_ID}-loading`,
        label: ADK_PAGE_LOADING,
        nested: true,
        wrap: (node) => <div className="px-4 pt-4">{node}</div>,
      }}
      empty={{
        id: `${ADK_CANVAS_ID}-empty`,
        scene: 'events',
        scope: 'section',
        nested: true,
        title: ADK_EVENT_EMPTY_TITLE,
        body: ADK_EVENT_EMPTY_BODY,
        action: { label: ACC_EMPTY_WRITE_PROMPT, onClick: () => {} },
      }}
    >
      {(tab) =>
        tab === 'trace' ? (
          <TraceTab
            app={app}
            sessionId={sessionId}
            events={events}
            invocationId={canvas.invocationId}
            onInvocationChange={canvas.setInvocationId}
            local={local}
            sessionTrace={sessionTrace}
            envId={envId}
            deployed={deployedTrace}
            trajectory={trajectory}
            onOpenInTraces={onOpenInTraces}
            onReplay={onReplay}
          />
        ) : tab === 'event' ? (
          <EventTab
            app={app}
            events={events}
            eventId={eventId}
            onStep={canvas.stepEvent}
            view={canvas.eventView}
            onViewChange={canvas.setEventView}
            local={local}
            eventTrace={eventTrace}
            envId={envId}
            repo={repo}
          />
        ) : tab === 'graph' ? (
          <AgentGraph
            app={app}
            envId={envId}
            repo={repo}
            overlay={graphOverlay}
            events={events}
            onOpenTab={(nextTab) => canvas.open(nextTab)}
            viewSelection={highlightedCapability ?? null}
            onViewSelect={onSelectCapability}
            viewHostDetails={false}
          />
        ) : ModuleTab ? (
          <ModuleTab app={app} sessionId={sessionId} userId={userId} events={events} envId={envId} />
        ) : (
          <EventsTab events={events} selectedId={canvas.eventId} onSelect={(id) => canvas.inspectEvent(id)} />
        )
      }
    </AsyncSurface>
  );

  return (
    <CanvasFullscreenFrame expanded={fullscreen} onExit={exitFullscreen} className={className}>
      <div
        id={ADK_CANVAS_ID}
        data-fullscreen={fullscreen || undefined}
        style={fullscreen ? { borderRadius: 0 } : smoothCorners(radius)}
        className={cn(
          'flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-ui-surface-bright',
          'transition-[border-radius] duration-medium1 ease-standard motion-reduce:transition-none',
          fullscreen ? 'rounded-none' : ACC_CANVAS_CARD_CLASS,
        )}
      >
        <header className={cn(CANVAS_HEADER_ROW_CLASS, !fullscreen && CANVAS_CARD_HEADER_CLASS)}>
          {/* No collapse square: ✕ goes back to the panel, so the header leads with the tabs. */}
          <TabStrip<PlaygroundCanvasTab>
            tabs={canvas.tabs}
            active={active}
            labelOf={tabLabel}
            glyphOf={tabGlyph}
            idOf={tabId}
            panelId={ADK_TAB_PANEL_ID}
            onSelect={(tab) => tab !== active && canvas.open(tab)}
            closable={(tab) => !isPinnedTab(tab)}
            onClose={canvas.close}
          />
          <div className="flex shrink-0 items-center">
            <CanvasFullscreenToggle id={`${ADK_CANVAS_ID}-fullscreen`} size="ui-small" expanded={fullscreen} onToggle={() => setFullscreen((v) => !v)} />
            <HeaderToolButton
              id={`${ADK_CANVAS_ID}-close`}
              icon="close"
              label={ADK_CANVAS_CLOSE}
              onClick={(e) => {
                setFullscreen(false);
                onClose(e.detail === 0);
              }}
            />
          </div>
        </header>
        <div ref={panelRef} role="tabpanel" id={ADK_TAB_PANEL_ID} aria-labelledby={tabId(active)} className="flex min-h-0 flex-1 flex-col">
          <ExpandedWidthContext.Provider value={toolbarWidth}>{body}</ExpandedWidthContext.Provider>
        </div>
      </div>
    </CanvasFullscreenFrame>
  );
};

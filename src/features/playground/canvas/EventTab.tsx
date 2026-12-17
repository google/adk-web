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
import { useQuery } from '@tanstack/react-query';
import { Scrollbar } from '../../../ui/foundation/Scrollbar.tsx';
import { SegmentedSwitch } from '../../../ui/shared/SegmentedSwitch.tsx';
import { DisclosureChevron } from '../../../ui/shared/Disclosure.tsx';
import { AsyncSurface, type AsyncSource } from '../../../platform/asyncState/index.ts';
import { TabToolbar, TAB_TOOLBAR_TEXT_CLASS } from '../../../ui/shared/canvas/TabToolbar.tsx';
import { PanelIconButton } from '../../../ui/shared/canvas/PanelIconButton.tsx';
import { GetCodeSnippet } from '../../../ui/shared/GetCodeSnippet.tsx';
import { getEventTrace } from '../../traces/adkSessions.ts';
import { useHubClient } from '../../../platform/query/index.ts';
import type { AdkEvent } from '../../../platform/core/adkTypes.ts';
import { eventSummary, modelCallEvent } from '../../traces/thread.ts';
import { CanvasEmpty } from './CanvasEmpty.tsx';
import { filterVisibleState, threadActionSets } from '../../../archetypes/registry.ts';
import type { EventView } from './canvasTabs.ts';
import {
  ADK_EVENT_EMPTY_BODY,
  ADK_EVENT_FILE_EVENT,
  ADK_EVENT_FILE_REQUEST,
  ADK_EVENT_FILE_RESPONSE,
  ADK_EVENT_FILE_TOOL_ARGS,
  ADK_EVENT_FILE_TOOL_RESPONSE,
  ADK_EVENT_EMPTY_TITLE,
  ADK_EVENT_FROM_FIRST_CALL,
  ADK_EVENT_NEXT,
  ADK_EVENT_NO_LLM,
  ADK_EVENT_PREV,
  ADK_EVENT_STATE_DELTA,
  ADK_EVENT_TRACE_CLOUD,
  ADK_EVENT_TRACE_UNAVAILABLE,
  ADK_EVENT_VIEW_EVENT,
  ADK_EVENT_VIEW_REQUEST,
  ADK_EVENT_VIEW_RESPONSE,
  ADK_TRACE_LOADING,
  adkEventPosition,
  adkEventStateDeltaCount,
  ADK_EVENT_VIEW_LABEL,
} from '../../../copy.ts';

const ID = 'adk-event';

const LLM_REQUEST = 'gcp.vertex.agent.llm_request';
const LLM_RESPONSE = 'gcp.vertex.agent.llm_response';
const TOOL_ARGS = 'gcp.vertex.agent.tool_call_args';
const TOOL_RESPONSE = 'gcp.vertex.agent.tool_response';

/** A JSON attribute, parsed when it's a JSON string. */
const parse = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

/** adk web writes '{}' for the model call a tool's span doesn't have. */
const present = (value: unknown) => value !== undefined && value !== null && value !== '' && value !== '{}';

/** What Request or Response shows from an event's trace: the model call, or for a tool's event its arguments and result. */
function payloadOf(trace: Record<string, unknown> | undefined, view: 'request' | 'response') {
  if (!trace) return undefined;
  const llm = trace[view === 'request' ? LLM_REQUEST : LLM_RESPONSE];
  if (present(llm)) return { value: llm, file: view === 'request' ? ADK_EVENT_FILE_REQUEST : ADK_EVENT_FILE_RESPONSE };
  const tool = trace[view === 'request' ? TOOL_ARGS : TOOL_RESPONSE];
  if (present(tool)) return { value: tool, file: view === 'request' ? ADK_EVENT_FILE_TOOL_ARGS : ADK_EVENT_FILE_TOOL_RESPONSE };
  return undefined;
}

const timeOf = (ts?: number) =>
  ts ? new Date(ts * 1000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '';

const STATE_DELTA_COLLAPSE_KEYS = 3;
const STATE_DELTA_COLLAPSE_LINES = 6;

const EventStateDeltaBlock: React.FC<{ entries: [string, unknown][] }> = ({ entries }) => {
  const code = JSON.stringify(Object.fromEntries(entries), null, 2);
  const long = entries.length > STATE_DELTA_COLLAPSE_KEYS || code.split('\n').length > STATE_DELTA_COLLAPSE_LINES;
  const [open, setOpen] = useState(!long);
  return (
    <div className="flex flex-col gap-1.5">
      {long ? (
        <button
          id={`${ID}-state-delta-toggle`}
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((was) => !was)}
          className="flex w-fit items-center gap-1.5 rounded-small py-0.5 text-left body-small font-medium text-ui-on-surface-variant hover:text-ui-on-surface"
        >
          <DisclosureChevron open={open} />
          <span>{adkEventStateDeltaCount(entries.length)}</span>
        </button>
      ) : (
        <span className="body-small font-medium text-ui-on-surface-variant">{ADK_EVENT_STATE_DELTA}</span>
      )}
      {open && <GetCodeSnippet code={code} language="json" label={ADK_EVENT_STATE_DELTA} />}
    </div>
  );
};

export interface EventTabProps {
  app: string;
  events: AdkEvent[];
  eventId: string | null;
  /** Previous and next: another event, the view kept. */
  onStep: (id: string) => void;
  /** What shows of the event: the event itself (the default), the model request behind it or the model's response. */
  view: EventView;
  onViewChange: (view: EventView) => void;
  /** Read from a deployment: model calls aren't traced unless `eventTrace` is true. */
  local: boolean;
  eventTrace?: boolean;
  envId?: string;
  repo?: string | null;
}

/**
 * The Event tab: one event as the agent saw it (the dev UI's event panel). The
 * toolbar steps through the session's events and switches between the event
 * itself, the model request behind it and the model's response; each is the
 * shared code block, JSON coloured. The user's message has no model call of
 * its own, so its Request and Response are the turn's first call, the one that
 * carried it; a tool's event shows what the tool got and returned.
 */
export const EventTab: React.FC<EventTabProps> = ({ app, events, eventId, onStep, view, onViewChange, local, eventTrace, envId, repo }) => {
  const hub = useHubClient();
  const canTrace = eventTrace ?? local;
  const index = events.findIndex((e) => e.id === eventId);
  const event = index >= 0 ? events[index] : null;
  const callId = event ? modelCallEvent(events, event)?.id : undefined;
  const trace = useQuery({
    queryKey: envId
      ? ['adk', 'event-trace', app, callId, envId]
      : repo
        ? ['adk', 'event-trace', app, callId, repo]
        : ['adk', 'event-trace', app, callId],
    queryFn: () => getEventTrace(hub, app, callId!, envId, repo),
    enabled: !!callId && canTrace && view !== 'event' && !callId.startsWith('local-'),
    retry: false,
  });

  if (!event) return <CanvasEmpty id="adk-event-empty" scene="event" title={ADK_EVENT_EMPTY_TITLE} body={ADK_EVENT_EMPTY_BODY} />;

  const payload = view === 'event' ? undefined : payloadOf(trace.data, view);
  const traceSource: AsyncSource<ReturnType<typeof payloadOf> | null> = {
    data: trace.isLoading ? undefined : (payload ?? null),
    isPending: trace.isLoading,
    error: null,
    isEmpty: () => false,
  };
  const summary = eventSummary(event);
  // An action a module draws (shell, code, file, skill, search, approval; `playground.actions`) draws as it does in
  // the thread, above the raw event. A call nobody answered yet reads as running while its turn is the latest.
  const latest = event.invocationId === events[events.length - 1]?.invocationId;
  const actions = view === 'event' ? threadActionSets().flatMap((set) => set.inEvent?.(events, event, latest) ?? []) : [];

  return (
    <>
      <TabToolbar
        id={`${ID}-toolbar`}
        start={
          <>
            <span className="-ml-1 flex shrink-0 items-center">
              <PanelIconButton id={`${ID}-prev`} icon="chevron_left" label={ADK_EVENT_PREV} disabled={index <= 0} onClick={() => onStep(events[index - 1].id)} />
              <PanelIconButton
                id={`${ID}-next`}
                icon="chevron_right"
                label={ADK_EVENT_NEXT}
                disabled={index >= events.length - 1}
                onClick={() => onStep(events[index + 1].id)}
              />
            </span>
            <span className={TAB_TOOLBAR_TEXT_CLASS}>{adkEventPosition(index + 1, events.length)}</span>
          </>
        }
        end={
          <SegmentedSwitch
            id={`${ID}-view`}
            label={ADK_EVENT_VIEW_LABEL}
            value={view}
            onChange={(v) => onViewChange(v as EventView)}
            options={[
              { id: 'event', label: ADK_EVENT_VIEW_EVENT },
              { id: 'request', label: ADK_EVENT_VIEW_REQUEST },
              { id: 'response', label: ADK_EVENT_VIEW_RESPONSE },
            ]}
          />
        }
      />
      <Scrollbar className="min-h-0 flex-1">
        <div className="flex flex-col gap-4 px-4 pb-8 pt-4">
          {/* Who and when, then what it carried, before the raw JSON. */}
          <div className="flex flex-col gap-1">
            <div className="flex items-baseline gap-2">
              <span className="body-medium-emphasized text-ui-on-surface">{event.author}</span>
              <span className="body-small tabular-nums text-ui-on-surface-variant">{timeOf(event.timestamp)}</span>
            </div>
            {/* One line (Oct 20 spec S7.2): it names the event; the whole of it is in the JSON right under it. */}
            {summary && (
              <p className="truncate body-medium text-ui-on-surface-variant" title={summary}>
                {summary}
              </p>
            )}
          </div>
          {actions.map(({ key, action }) => (
            <React.Fragment key={key}>{action.render({ id: `${ID}-action-${key}`, readOnly: true })}</React.Fragment>
          ))}
          {view === 'event' && (() => {
            const visibleDelta = filterVisibleState(event.actions?.stateDelta);
            return visibleDelta.length > 0 ? <EventStateDeltaBlock key={event.id} entries={visibleDelta} /> : null;
          })()}
          {view === 'event' ? (
            <GetCodeSnippet code={JSON.stringify(event, null, 2)} language="json" label={ADK_EVENT_FILE_EVENT} />
          ) : !canTrace ? (
            <p className="py-6 body-medium text-ui-on-surface-variant">{local ? ADK_EVENT_TRACE_UNAVAILABLE : ADK_EVENT_TRACE_CLOUD}</p>
          ) : (
            <AsyncSurface
              id={`${ID}-trace`}
              source={traceSource}
              resetKey={`${app}:${callId ?? ''}:${view}:${envId ?? ''}:${repo ?? ''}`}
              nested
              loading={{
                id: 'adk-event-trace-loading',
                label: ADK_TRACE_LOADING,
                nested: true,
              }}
              empty={{
                id: `${ID}-trace-empty`,
                scene: 'event',
                scope: 'section',
                nested: true,
                title: ADK_EVENT_EMPTY_TITLE,
                body: ADK_EVENT_NO_LLM,
                action: { label: ADK_EVENT_VIEW_EVENT, onClick: () => onViewChange('event') },
              }}
            >
              {(resolvedPayload) =>
                resolvedPayload ? (
                  <div className="flex flex-col gap-2">
                    {callId !== event.id && <p className="body-small text-ui-on-surface-variant">{ADK_EVENT_FROM_FIRST_CALL}</p>}
                    <GetCodeSnippet code={JSON.stringify(parse(resolvedPayload.value), null, 2)} language="json" label={resolvedPayload.file} />
                  </div>
                ) : (
                  <p className="py-6 body-medium text-ui-on-surface-variant">{ADK_EVENT_NO_LLM}</p>
                )
              }
            </AsyncSurface>
          )}
        </div>
      </Scrollbar>
    </>
  );
};

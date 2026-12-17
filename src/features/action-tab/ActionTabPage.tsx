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
 * The tab an extension action with a one-time link opens (`actionTab.ts`): "Opening <agent>" with a calm pulse while
 * the action runs, then the tab replaces itself with the link, sending no referrer; or the action's message in plain
 * words with Try again. Any extension's action with `result: url` comes here, not only Substrate's Open.
 *
 * An agent's action that answers it is still waking or being created runs again every few seconds for up to five
 * minutes (the hook gives up waiting long before a cold wake ends). A fleet's own action (New agent) or a confirmed
 * destructive one never runs again by itself: a second run would create or destroy again. The one exception is the
 * agent a fleet action creates (`request.creates`): when it is still starting, the tab shows "Starting <agent>" and
 * runs that agent's Open every few seconds for about a minute, then says to open it from its row.
 *
 * A Google consent link (`same_tab`) is not opened here: the report hands it to the page that opened the tab, and the
 * tab closes.
 */
import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Button } from '../../ui/foundation/Button.tsx';
import { Icon } from '../../styles/Icons.tsx';
import { ACC_CANVAS_SCOPE_CLASS } from '../../ui/shared/shellGeometry.ts';
import type { AgentActionResult } from '../../hub/index.ts';
import { useHubClient, type HubClient } from '../../platform/query/index.ts';
import { fill } from '../../platform/shared/evalFormat.ts';
import { actionFailure, hubReason, isHttpsUrl } from '../../platform/fleet/agentActionsModel.ts';
import { isGoogleAuthOrigin } from '../../platform/fleet/identityModel.ts';
import { reportActionTab, takeActionTabRequest, type ActionTabReport, type ActionTabRequest } from '../../platform/fleet/actionTab.ts';
import {
  ACC_ACTION_TAB_NOTHING_BODY,
  ACC_ACTION_TAB_NOTHING_TITLE,
  ACC_ACTION_TAB_RETRY,
  ACC_ACTION_TAB_SLOW,
  ACC_ACTION_TAB_LEAD,
  ACC_ACTION_TAB_OPEN_TITLE,
  ACC_ACTION_TAB_HANDOFF_BODY,
  ACC_ACTION_TAB_HANDOFF_TITLE,
  ACC_ACTION_TAB_STARTING_LEAD,
  ADK_FLEET_ACTION_DIALOG_TITLE_GROUP,
  ADK_FLEET_ACTION_ERR_OTHER,
  ADK_FLEET_ACTION_URL_REFUSED,
  accActionTabFailedTitle,
  accActionTabGiveUp,
  accActionTabStarting,
  accActionTabGroupFailedTitle,
  accActionTabTitle,
} from '../../copy.ts';

const SLOW_MS = 8_000;
// How long a tab that asked the browser to close has to go before it counts as still open.
const CLOSE_WAIT_MS = 1_000;
// The states in which an agent will have a link soon, how often to ask again, and for how long.
const STARTING = new Set(['waking', 'creating']);
const RERUN_MS = 5_000;
const RERUN_FOR_MS = 5 * 60_000;
// How long a created agent's Open is retried: a first wake takes about 12 s, well inside it.
const START_FOR_MS = 60_000;

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** `replace`, so Back from the extension's page skips this one. */
const replaceTab = (url: string) => window.location.replace(url);

// One run per request and try, whatever StrictMode mounts twice.
const runs = new Map<string, Promise<ActionTabReport>>();
const once = (id: string, run: () => Promise<ActionTabReport>) => {
  let found = runs.get(id);
  if (!found) runs.set(id, (found = run()));
  return found;
};

/** Runs the action and leaves for its link; the report says what to show instead when there is none to open. */
async function openLink(
  hub: HubClient,
  request: ActionTabRequest,
  leave: (url: string) => void,
  starting: (agent: string) => void,
): Promise<ActionTabReport> {
  let created = false;
  try {
    // Asks again while `req` answers with a state that has a link soon, for `ms`.
    const again = async (req: ActionTabRequest, answer: AgentActionResult, ms: number) => {
      const until = Date.now() + ms;
      while (answer.url === undefined && STARTING.has(answer.state ?? '') && Date.now() + RERUN_MS <= until) {
        await new Promise((resolve) => setTimeout(resolve, RERUN_MS));
        answer = await runOnce(hub, req);
      }
      return answer;
    };
    let answer = await runOnce(hub, request);
    created = request.creates !== undefined;
    if (answer.url !== undefined && answer.same_tab && isGoogleAuthOrigin(answer.url)) {
      return { opened: false, text: answer.message, stale: false, created, google: answer.url };
    }
    if (request.creates !== undefined && answer.url === undefined && STARTING.has(answer.state ?? '')) {
      // The hook stopped waiting for the first wake: open the new agent the way its row does.
      starting(request.creates);
      const open = { ...request, agent: request.creates, action: 'open', title: ACC_ACTION_TAB_OPEN_TITLE, params: {}, group: false };
      answer = await again(open, await runOnce(hub, open), START_FOR_MS);
      if (answer.url === undefined && STARTING.has(answer.state ?? '')) return { opened: false, text: accActionTabGiveUp(request.creates), stale: true, created };
    } else if (!request.group && !request.confirmed) {
      answer = await again(request, answer, RERUN_FOR_MS);
    }
    const { url, message, notice } = answer;
    if (url === undefined) return { opened: false, text: message || fill(ADK_FLEET_ACTION_ERR_OTHER, { action: request.title, reason: '' }).trim(), stale: false, created };
    if (!isHttpsUrl(url)) return { opened: false, text: ADK_FLEET_ACTION_URL_REFUSED, stale: false, created };
    const meta = document.createElement('meta');
    meta.name = 'referrer';
    meta.content = 'no-referrer';
    document.head.appendChild(meta);
    leave(url);
    return { opened: true, text: message, stale: false, created, ...(notice ? { notice } : {}) };
  } catch (err) {
    // Created, but a step after it failed (Google access): the page says where to go on.
    const reason = hubReason(err);
    if (request.creates !== undefined && reason.startsWith(`created ${request.creates};`)) return { opened: false, text: reason, stale: true, created: true };
    const failure = actionFailure(err, { title: request.title }, request.agent);
    return { opened: false, text: failure.message, stale: failure.refresh, created };
  }
}

const runOnce = (hub: HubClient, request: ActionTabRequest) =>
  hub.runAgentAction(request.agent, request.action, request.params, { target: request.target, fleet: request.fleet }, undefined, {
    confirmed: request.confirmed,
  });

/** The tab's heading: the agent it opens, or the action and the fleet it acts in. */
const titleOf = (request: ActionTabRequest) =>
  request.group ? fill(ADK_FLEET_ACTION_DIALOG_TITLE_GROUP, { action: request.title, agent: request.agent }) : accActionTabTitle(request.agent);

/** Two rings that swell and fade around a dot; one still dot under reduced motion. */
const Pulse: React.FC = () => {
  const [still] = useState(reducedMotion);
  return (
    <span data-motion={still ? 'still' : 'moving'} aria-hidden className="relative flex size-16 items-center justify-center">
      {!still &&
        [0, 1.2].map((delay) => (
          <motion.span
            key={delay}
            className="absolute inset-0 rounded-full bg-ui-accent-container"
            initial={{ opacity: 0.7, transform: 'scale(0.25)' }}
            animate={{ opacity: 0, transform: 'scale(1)' }}
            transition={{ duration: 2.4, delay, ease: 'easeOut', repeat: Infinity }}
          />
        ))}
      <span className="size-4 rounded-full bg-[color:var(--sys-color-accent-fixed)]" />
    </span>
  );
};

const Screen: React.FC<{ title: string; children: React.ReactNode; art: React.ReactNode }> = ({ title, children, art }) => (
  <main id="acc-action-tab" className={`${ACC_CANVAS_SCOPE_CLASS} flex min-h-screen items-center justify-center bg-ui-surface px-6 text-ui-on-surface`}>
    <div className="flex max-w-[28rem] flex-col items-center gap-4 text-center">
      {art}
      <h1 className="headline-small">{title}</h1>
      {children}
    </div>
  </main>
);

export const ActionTabPage: React.FC<{ leave?: (url: string) => void; close?: () => void }> = ({ leave = replaceTab, close = () => window.close() }) => {
  const hub = useHubClient();
  const key = new URLSearchParams(useLocation().search).get('key') ?? '';
  // Taken once: React keeps the first call of an initializer it calls twice.
  const [request] = useState(() => takeActionTabRequest(key));
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  // The agent a fleet action created, once it is starting; and whether a retry would create it twice.
  const [started, setStarted] = useState<string | null>(null);
  const [created, setCreated] = useState(false);
  // The tab handed a consent link over and is still open after `close()`.
  const [handoff, setHandoff] = useState(false);
  const closing = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  useEffect(() => {
    document.title = request ? (started ? accActionTabStarting(started) : titleOf(request)) : ACC_ACTION_TAB_NOTHING_TITLE;
  }, [request, started]);

  const runOpenLink = useEffectEvent((req: ActionTabRequest) => openLink(hub, req, leave, setStarted));
  const closeTab = useEffectEvent(() => close());

  useEffect(() => {
    if (!request) return;
    let live = true;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    void once(`${key}:${attempt}`, async () => {
      const report = await runOpenLink(request);
      reportActionTab(key, report);
      return report;
    }).then((report) => {
      if (report.google) {
        // StrictMode runs this effect twice over one cached run.
        if (closing.current) return;
        closing.current = true;
        closeTab();
        closeTimer.current = setTimeout(() => setHandoff(true), CLOSE_WAIT_MS);
        return;
      }
      if (live && !report.opened) {
        setCreated(!!report.created);
        setFailure(report.text);
      }
    });
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [request, attempt, key]);

  if (!request)
    return (
      <Screen title={ACC_ACTION_TAB_NOTHING_TITLE} art={<Icon size={32} aria-hidden className="text-ui-on-surface-variant">link_off</Icon>}>
        <p className="body-medium text-ui-on-surface-variant">{ACC_ACTION_TAB_NOTHING_BODY}</p>
      </Screen>
    );
  if (handoff)
    return (
      <Screen title={ACC_ACTION_TAB_HANDOFF_TITLE} art={<Icon size={32} aria-hidden className="text-ui-on-surface-variant">open_in_new</Icon>}>
        <p className="body-medium text-ui-on-surface-variant">{ACC_ACTION_TAB_HANDOFF_BODY}</p>
      </Screen>
    );
  if (failure !== null)
    return (
      <Screen title={created && request.creates ? accActionTabFailedTitle(request.creates) : request.group ? accActionTabGroupFailedTitle(request.title, request.agent) : accActionTabFailedTitle(request.agent)} art={<Icon size={32} aria-hidden className="text-ui-error">error</Icon>}>
        <p role="alert" className="body-medium text-ui-on-surface-variant">
          {failure}
        </p>
        {/* A confirmed destructive action is not run again without asking: the person starts over from ACC. */}
        {!request.confirmed && !request.creates && (
        <Button
          id="acc-action-tab-retry"
          type="button"
          variant="tonal-kit"
          size="ui-small"
          onClick={() => {
            setFailure(null);
            setSlow(false);
            setStarted(null);
            setAttempt((n) => n + 1);
          }}
        >
          {ACC_ACTION_TAB_RETRY}
        </Button>
        )}
      </Screen>
    );
  return (
    <Screen title={started ? accActionTabStarting(started) : titleOf(request)} art={<Pulse />}>
      <p role="status" className="body-medium text-ui-on-surface-variant">
        {started ? ACC_ACTION_TAB_STARTING_LEAD : slow ? ACC_ACTION_TAB_SLOW : ACC_ACTION_TAB_LEAD}
      </p>
    </Screen>
  );
};

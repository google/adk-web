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
 * The actions an extension offers on one row (route 17), as buttons in the row: Open, Suspend, Resume, End and
 * Approve for a Substrate agent, and whatever its hook lists for a fleet's own row, where the dialog names the
 * fleet and a run reads the rows again, as the fleet may have gained or lost an agent. A destructive action confirms first with the hub's own question; a parameter with
 * `choices` is a picker in the same dialog (an approval action's names what waits and since when, and shows what the
 * picked one would do), and a `text` one a text field
 * with the hook's `max_length`, `placeholder` and `hint`, holding the run while the value is too long or misses the `pattern`
 * (core checks the value again). Route 18 never asks, so the
 * confirmation lives here. An action with `result: url` opens a new ACC tab at once, which runs it and goes on to its
 * link (the link may work only once, `actionTab.ts`); `message`
 * shows under the buttons. On the team instance an extension's actions run (on the person's own agents, and approval
 * actions where the extension says they may answer) only when the session names that extension in
 * `capabilities.extension_actions`; for any other the buttons give way to a hint, as
 * they do when the hub dropped every action because the extension runs none of them there (`noneRunRemotely`).
 * A fleet's New agent opens the New agent modal over the page that chose it (`NewAgentDialog`).
 */
import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Button } from '../../ui/foundation/Button.tsx';
import { SkeletonBone } from '../../ui/feedback/Skeleton.tsx';
import { cn } from '../../lib/utils.ts';
import { clearAgentsListCache, hubKeys, type AgentActionResult, type AgentActionSpec, type AgentRow, staleFor } from '../../hub/index.ts';
import { ACC_TEXT_ACTION } from '../../ui/shared/hoverInk.ts';
import { useHubClient, type HubClient } from '../query/index.ts';
import { resolveActionPresentation } from '../extensions/index.ts';
import { fill } from '../shared/evalFormat.ts';
import { ADK_TONAL_ON_DIALOG, FormDialog } from '../shared/fields.tsx';
import { useCapabilities } from '../shared/capabilitiesStore.ts';
import { setAccMode, useMode } from '../shared/mode.ts';
import { setSessionReadOnly } from '../shared/readOnlyStore.ts';
import { openActionTab, watchActionTab } from './actionTab.ts';
import { isGroupRow } from '../core/extensionRowsModel.ts';
import { ActionInfoDialog } from './ActionInfoDialog.tsx';
import { ActionParamFields, useActionParams } from './ActionParamFields.tsx';
import { ApprovalDetail } from './ApprovalDetail.tsx';
import { NewAgentDialog } from './NewAgentDialog.tsx';
import {
  actionFailure,
  confirmQuestion,
  dialogParams,
  hasActions,
  isApprovalAction,
  isInfoAction,
  isHttpsUrl,
  needsDialog,
  noneRunRemotely,
  primaryAction,
} from './agentActionsModel.ts';
import { oneOfFew } from './hookSlots.ts';
import {
  ACC_ACTION_TAB_BLOCKED,
  accActionTabOpened,
  ADK_FLEET_ACTION_ARIA,
  ADK_FLEET_ACTION_DIALOG_TITLE,
  ADK_FLEET_ACTION_DIALOG_TITLE_GROUP,
  ADK_FLEET_ACTION_DONE,
  ADK_FLEET_ACTION_URL_REFUSED,
  ADK_FLEET_ACTIONS_LOADING,
  ADK_FLEET_ACTIONS_REMOTE,
  ADK_FLEET_ACTIONS_RETRY,
  ADK_FLEET_ACTIONS_REMOTE_HINT,
  ACC_ACTIONS_MANAGER_OFF,
  ACC_ACTIONS_MANAGER_OFF_HINT,
  ACC_ACTIONS_MANAGER_VISIT,
  ACC_ACTIONS_SWITCH_TO_BUILDER,
  ADK_FLEET_ACTIONS_UNAVAILABLE,
  BUTTON_CANCEL,
} from '../../copy.ts';

const STALE_MS = staleFor('actions');
// A link action opens a tab and runs there, so its button stays enabled: a second click this soon is the same click.
const REPEAT_CLICK_MS = 2_000;

const actionsKey = (agent: string, fleet: string) => ['hub', 'agent-actions', agent, fleet] as const;

/**
 * Route 17 for one row, as every surface reads it: one shared cache entry per row, a few lists at a time. The row's
 * `approvals_waiting` is part of the key, so a row whose extension says another approval waits is read again.
 */
export const actionsQuery = (
  agent: string,
  target: string,
  fleet: string,
  waiting: number | undefined,
  client: HubClient,
  scopeKey?: string,
) => ({
  queryKey: [...actionsKey(agent, scopeKey ?? fleet), waiting ?? 0] as const,
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    oneOfFew(() => client.listAgentActions(agent, { target, ...(fleet ? { fleet } : {}) }, signal)),
  staleTime: STALE_MS,
  refetchOnWindowFocus: false,
  retry: false,
});

/**
 * The actions a row's own extension offers, from route 17's list: a row an extension returned offers only that
 * extension's. A job action (`result: job`) runs from its extension's own job dialog, never as a row button.
 */
const ownActions = (
  row: AgentRow | null,
  actions: readonly AgentActionSpec[] | undefined,
  extension?: string,
): AgentActionSpec[] => {
  const scope = extension ?? row?.extension;
  return (actions ?? []).filter((a) => a.result !== 'job' && (!scope || a.extension === scope));
};

/** A fleet's page and its extension's entries share a list read this long; a page's own read (5 s) refreshes it. */
export const NAV_STALE_MS = staleFor('detail');

/**
 * Route 17's lists for these rows, from the same per-row cache every surface reads, a few at a time: each row with its
 * own extension's actions, once its list is read. Manager still reads what waits while dropping answers in the
 * caller; a row whose extension runs no actions on this hub is not asked.
 */
export function useRowActionLists(rows: readonly (AgentRow & { fleet: string })[]): { row: AgentRow & { fleet: string }; actions: AgentActionSpec[] }[] {
  const hub = useHubClient();
  const caps = useCapabilities();
  const asked = rows.filter((row) => caps.canRunExtensionAction(row.extension, 'manager'));
  const lists = useQueries({ queries: asked.map((row) => actionsQuery(row.agent, row.target, row.fleet, row.approvals_waiting, hub)) });
  return asked.flatMap((row, i) => {
    const data = lists[i]?.data;
    return data ? [{ row, actions: ownActions(row, data.actions) }] : [];
  });
}

/** After an action on a row: read its list and panels again, and, when the agent changed, the rows too. */
export function refreshAfterAction(queryClient: QueryClient, agent: string, fleet: string, agentsChanged: boolean): void {
  void queryClient.invalidateQueries({ queryKey: actionsKey(agent, fleet) });
  void queryClient.invalidateQueries({ queryKey: hubKeys.agentPanelsAll(agent) });
  if (agentsChanged) {
    // The agent's state moved (asleep, awake, ended): the rows above it say so after the next read.
    clearAgentsListCache(queryClient);
  }
}

/** The action's link was not one to open. The action itself ran. */
class LinkRefused extends Error {}

/**
 * Opens a link a result carries though its action declares none, in a new tab with no opener or referrer. An action
 * that declares `result: url` runs in the tab the click opens instead (`openActionTab`). Never logs or keeps the link.
 */
function openResult(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** True only for the exact `https://accounts.google.com` origin with no credentials in the URL. */
function isGoogleAuthOrigin(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.origin === 'https://accounts.google.com' && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/**
 * Opens an OAuth authorization URL in the current tab with no referrer when its origin is `https://accounts.google.com`.
 * Returns false (removing any inserted referrer meta) if navigation does not happen.
 */
function openSameTab(url: string): boolean {
  if (!isGoogleAuthOrigin(url)) return false;
  const meta = document.createElement('meta');
  meta.name = 'referrer';
  meta.content = 'no-referrer';
  document.head.appendChild(meta);
  try {
    window.location.assign(url);
    return true;
  } catch {
    meta.remove();
    return false;
  }
}

export interface Outcome {
  tone: 'ok' | 'error';
  text: string;
  /** The state the action left the agent in, when its result says. */
  state?: string;
  /** True when the action's link opened. */
  opened?: boolean;
  /** The extension's notice with an ok result, such as what updating an older build keeps. */
  notice?: string;
}

const ActionDialog: React.FC<{
  id: string;
  agent: string;
  group: boolean;
  action: AgentActionSpec;
  /** Values the dialog opens with (a table row's cell for its row action). */
  preset?: Readonly<Record<string, string>>;
  onCancel: () => void;
  onRun: (params: Record<string, string>) => void;
}> = ({ id, agent, group, action, preset, onCancel, onRun }) => {
  const params = useActionParams(action, preset);
  const question = confirmQuestion(action, agent);
  // An approval action shows what the picked tool call would do before it is answered.
  const picked = isApprovalAction(action) ? action.waiting.find((w) => w.id === params.values.approval) : undefined;
  return (
    <FormDialog
      id={id}
      open
      onClose={onCancel}
      width={420}
      title={fill(group ? ADK_FLEET_ACTION_DIALOG_TITLE_GROUP : ADK_FLEET_ACTION_DIALOG_TITLE, {
        action: action.title,
        agent,
      })}
      lead={question ? <p>{question}</p> : undefined}
      onSubmit={() => !params.blocked && onRun(params.body)}
      actions={
        <>
          <Button id={`${id}-cancel`} type="button" variant="on-surface" size="ui-small" onClick={onCancel}>
            {BUTTON_CANCEL}
          </Button>
          <Button id={`${id}-confirm`} type="submit" variant="tonal-kit" size="ui-small" className={ADK_TONAL_ON_DIALOG} disabled={params.blocked}>
            {action.title}
          </Button>
        </>
      }
    >
      {dialogParams(action).length > 0 && (
        <div className="flex flex-col gap-3">
          <ActionParamFields id={id} action={action} params={params} />
          {picked && <ApprovalDetail id={`${id}-approval`} approval={picked} />}
        </div>
      )}
    </FormDialog>
  );
};

/** Everything a surface needs to offer an extension's actions on one agent (routes 17 and 18), however it draws them. */
export interface AgentActionRunner {
  /**
   * `none`: the row has no fleet key (an agent known only from eval sources); `off`: this hub doesn't run the
   * extension's actions, or on the team instance runs none of them on this row.
   */
  status: 'none' | 'off' | 'loading' | 'error' | 'ready';
  /** Manager runs none of the actions shown here (only a group row's `entry: manager` ones run there): the line says why. */
  offInManager: boolean;
  /** Off because the stored mode is Manager while the page shows another mode (a visit): Builder is one tap away. */
  visitFromManager: boolean;
  /** The extension's actions for this person; empty when it lists none, as for another person's agent. */
  actions: AgentActionSpec[];
  /** The hub's notes on the list (a skipped or slow hook). */
  notes: string[];
  /** Why the list could not be read (status `error`). */
  error?: string;
  /** The action running now, if any. */
  running: string | null;
  outcome: Outcome | null;
  /** The action the extension marks `primary` for this row, among `actions`; null when none is. */
  primary: AgentActionSpec | null;
  /** Runs the action, after its dialog when it needs one. */
  choose: (action: AgentActionSpec) => void;
  /** Opens the action's dialog even when it asks nothing, with `preset` filled in (a table row's cell for its row action). */
  ask: (action: AgentActionSpec, preset?: Readonly<Record<string, string>>) => void;
  retry: () => void;
  /** The open dialog, to draw wherever the surface keeps it; null when none is open. */
  dialog: React.ReactNode;
}

/** `staleTime`: how long a read of the list stays fresh (a page the nav opens shares the nav's, `NAV_STALE_MS`). */
export function useAgentActionRunner(
  row: AgentRow | null,
  id: string,
  {
    staleTime = STALE_MS,
    extension,
    onAfterAction,
  }: { staleTime?: number; extension?: string; onAfterAction?: () => void } = {},
): AgentActionRunner {
  const hub = useHubClient();
  const accMode = useMode();
  const caps = useCapabilities();
  const queryClient = useQueryClient();
  const fleet = row && hasActions(row) ? row.fleet : '';
  const scopedExtension = extension ?? row?.extension;
  const scopeKey = fleet || (extension ? `ext:${extension}` : '');
  const agent = row?.agent ?? '';
  const group = !!row && isGroupRow(row);
  // Manager honours `entry: manager` on a group row only, and reads no per-row list.
  const reachable = caps.canRunExtensionAction(scopedExtension, 'manager');
  const actionsOff = !reachable || (caps.sessionReadOnly && !group);
  const list = useQuery({
    ...actionsQuery(agent, row?.target ?? '', fleet, row?.approvals_waiting, hub, scopeKey),
    staleTime,
    enabled: !!row && (!!fleet || !!extension) && !actionsOff,
  });
  const [asking, setAsking] = useState<{ action: AgentActionSpec; preset?: Readonly<Record<string, string>> } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [running, setRunning] = useState<string | null>(null);

  const refresh = (agentsChanged: boolean) => {
    onAfterAction?.();
    refreshAfterAction(queryClient, agent, scopeKey, agentsChanged);
  };

  const run = useMutation<
    { result: AgentActionResult; opened: boolean },
    unknown,
    { action: AgentActionSpec; params: Record<string, string> }
  >({
    mutationFn: async ({ action, params }) => {
      // A destructive action reaches here only through its confirmation dialog.
      const confirmed = action.destructive;
      const { url, ...result } = await hub.runAgentAction(
        agent,
        action.id,
        params,
        { target: row!.target, ...(fleet ? { fleet } : {}) },
        undefined,
        { confirmed },
      );
      // The link may work once: it opens here and never reaches the mutation's cached result.
      if (url !== undefined) {
        if (!isHttpsUrl(url)) throw new LinkRefused();
        const sameTab = action.same_tab && result.same_tab !== false && openSameTab(url);
        if (!sameTab) openResult(url);
      }
      return { result: result as AgentActionResult, opened: url !== undefined };
    },
    onMutate: ({ action }) => {
      setRunning(action.id);
      setOutcome(null);
    },
    onSuccess: ({ result, opened }, { action }) => {
      setOutcome({
        tone: 'ok',
        text: result.message || fill(ADK_FLEET_ACTION_DONE, { action: action.title }),
        ...(result.state ? { state: result.state } : {}),
        ...(opened ? { opened } : {}),
        ...(result.notice ? { notice: result.notice } : {}),
      });
      // A fleet row's action may add or remove an agent, whatever its result says.
      refresh(action.result === 'state' || group);
    },
    onError: (err, { action }) => {
      if (err instanceof LinkRefused) {
        setOutcome({ tone: 'error', text: ADK_FLEET_ACTION_URL_REFUSED });
        refresh(action.result === 'state');
        return;
      }
      const failure = actionFailure(err, action, agent);
      setOutcome({ tone: 'error', text: failure.message });
      if (failure.refresh) refresh(true);
    },
    onSettled: () => setRunning(null),
  });

  // The tabs still running an action; a page that goes away stops listening for them.
  const watching = useRef(new Set<() => void>());
  useEffect(() => () => watching.current.forEach((stop) => stop()), []);
  // When each link action last opened a tab, by `extension/id`.
  const lastOpened = useRef(new Map<string, number>());

  const start = (action: AgentActionSpec, params: Record<string, string>) => {
    if (action.result !== 'url' || action.same_tab) return run.mutate({ action, params });
    const id = `${action.extension}/${action.id}`;
    if (Date.now() - (lastOpened.current.get(id) ?? -Infinity) < REPEAT_CLICK_MS) return;
    // Opened inside the click (or the dialog's submit): the tab runs the action, so its link may take as long as it takes.
    const opened = openActionTab({ agent, action: action.id, title: action.title, params, target: row!.target, fleet, confirmed: action.destructive, group });
    if (opened === null) return setOutcome({ tone: 'error', text: ACC_ACTION_TAB_BLOCKED });
    lastOpened.current.set(id, Date.now());
    const what = group ? fill(ADK_FLEET_ACTION_DIALOG_TITLE_GROUP, { action: action.title, agent }) : agent;
    setOutcome({ tone: 'ok', text: accActionTabOpened(what), opened: true });
    const stop = watchActionTab(
      opened,
      (report) => {
        watching.current.delete(stop);
        // The tab shows a failure itself, with Try again.
        if (report.opened && report.text) setOutcome({ tone: 'ok', text: report.text, opened: true, ...(report.notice ? { notice: report.notice } : {}) });
        // A fleet row's action may add or remove an agent, whatever its result says.
        refresh(group || report.stale);
      },
      () => {
        watching.current.delete(stop);
        // Closed or silent: the action may have run all the same.
        refresh(true);
      },
    );
    watching.current.add(stop);
  };

  // New agent opens its modal over this page, never another page.
  const choose = (action: AgentActionSpec) => (isNewAgentAction(action) || needsDialog(action) ? setAsking({ action }) : start(action, {}));
  const actions = ownActions(row, list.data?.actions, extension).filter((a) => caps.canRunExtensionAction(a.extension, group ? a : undefined));
  const noneHere = caps.isRemote && !!list.data && noneRunRemotely(actions, list.data.notes ?? []);
  const status: AgentActionRunner['status'] =
    !row || (!fleet && !extension)
      ? 'none'
      : actionsOff || noneHere || (caps.sessionReadOnly && !!list.data && actions.length === 0)
        ? 'off' : list.isError ? 'error' : list.isPending ? 'loading' : 'ready';
  return {
    status,
    // The hub's own limit (not named on the team instance) is the reason when it applies.
    offInManager: caps.sessionReadOnly && reachable,
    visitFromManager: caps.sessionReadOnly && accMode.mode !== 'manager' && !caps.pageReadOnly && reachable,
    actions: status === 'ready' ? actions : [],
    primary: status === 'ready' ? primaryAction(actions) : null,
    notes: status === 'ready' ? (list.data?.notes ?? []) : [],
    ...(list.isError && list.error instanceof Error ? { error: list.error.message } : {}),
    running,
    outcome,
    choose,
    ask: (action, preset) => setAsking({ action, ...(preset ? { preset } : {}) }),
    retry: () => void list.refetch(),
    dialog: asking && isInfoAction(asking.action) ? (
      <ActionInfoDialog key={asking.action.id} id={`${id}-dialog`} info={asking.action.info} onClose={() => setAsking(null)} />
    ) : asking && row && isNewAgentAction(asking.action) ? (
      <NewAgentDialog
        // A new ask starts a fresh draft, with its own preset (a Templates row's template).
        key={`new-agent:${JSON.stringify(asking.preset ?? {})}`}
        row={row}
        action={asking.action}
        preset={asking.preset}
        onClose={() => setAsking(null)}
        onRun={(params) => {
          setAsking(null);
          start(asking.action, params);
        }}
      />
    ) : asking ? (
      <ActionDialog
        // A new ask starts a fresh dialog, with its own preset.
        key={`${asking.action.id}:${JSON.stringify(asking.preset ?? {})}`}
        id={`${id}-dialog`}
        agent={agent}
        group={group}
        action={asking.action}
        preset={asking.preset}
        onCancel={() => setAsking(null)}
        onRun={(params) => {
          setAsking(null);
          start(asking.action, params);
        }}
      />
    ) : null,
  };
}

/** Focus to `selector` once it shows (the actions load after the switch), else to the page heading. */
function focusWhenShown(selector: string): void {
  let done = false;
  const find = (): boolean => {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) return false;
    el.focus();
    return (done = true);
  };
  const watch = new MutationObserver(() => find() && watch.disconnect());
  watch.observe(document.body, { childList: true, subtree: true });
  setTimeout(() => {
    watch.disconnect();
    if (done) return;
    const heading = document.querySelector<HTMLElement>('h1');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus();
  }, 3000);
}

/**
 * The read-only line's words: in a visit from Manager they come with the button that saves Builder as the mode. The
 * button's focus goes to `focusSelector` (the first action) once it shows, as the button itself leaves the page.
 */
export const ManagerOffText: React.FC<{ id: string; visit: boolean; focusSelector?: string }> = ({ id, visit, focusSelector = `#${id} button` }) =>
  visit ? (
    <>
      {ACC_ACTIONS_MANAGER_VISIT}{' '}
      <button
        id={`${id}-switch-builder`}
        type="button"
        onClick={() => {
          setSessionReadOnly(false);
          setAccMode('builder');
          focusWhenShown(focusSelector);
        }}
        className={cn(ACC_TEXT_ACTION, '!h-7 mx-0 body-small')}
      >
        {ACC_ACTIONS_SWITCH_TO_BUILDER}
      </button>
    </>
  ) : (
    <>{ACC_ACTIONS_MANAGER_OFF}</>
  );

/** `runner` showing only the actions `keep` picks, its primary among them (an entry's header shows its own). */
export const withActions = (runner: AgentActionRunner, keep: (action: AgentActionSpec) => boolean): AgentActionRunner => {
  const actions = runner.actions.filter(keep);
  return { ...runner, actions, primary: runner.primary && keep(runner.primary) ? runner.primary : null };
};

/**
 * The fleet's New agent action: its presentation names ACC's `new-agent` route, which ACC draws as the New agent modal
 * over the page that chose it (`NewAgentDialog`), never as a page of its own.
 */
export const isNewAgentAction = (action: AgentActionSpec): boolean => {
  const presentation = resolveActionPresentation(action);
  return presentation.kind === 'route' && presentation.route === 'new-agent';
};

/** The outcome line under the actions: the extension's message, or what went wrong, and its notice on a line of its own. */
export const AgentActionOutcome: React.FC<{ id: string; outcome: Outcome | null }> = ({ id, outcome }) =>
  outcome ? (
    <>
      <p id={id} role={outcome.tone === 'error' ? 'alert' : 'status'} className={cn('body-small', outcome.tone === 'error' ? 'text-ui-error' : 'text-ui-on-surface-variant')}>
        {outcome.text}
      </p>
      {outcome.notice && (
        <p id={`${id}-notice`} className="body-small text-ui-on-surface">
          {outcome.notice}
        </p>
      )}
    </>
  ) : null;

/**
 * Keeps a press on the actions from the row (the row opens the agent on Enter and Space); the row keys still reach the
 * table.
 */
const stopPress = (e: React.KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
};

/** The two text actions' label lengths, px, while the actions load. */
const ACTION_BONES = [64, 48] as const;

export const AgentActions: React.FC<{ id: string; row: AgentRow }> = ({ id, row }) => {
  const runner = useAgentActionRunner(row, id);
  const { actions, notes, running, choose } = runner;

  if (runner.status === 'none') return null;
  if (runner.status === 'off')
    return (
      <span
        id={id}
        title={runner.offInManager ? ACC_ACTIONS_MANAGER_OFF_HINT : ADK_FLEET_ACTIONS_REMOTE_HINT}
        className="body-small text-ui-on-surface-variant"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={stopPress}
      >
        {runner.offInManager ? <ManagerOffText id={id} visit={runner.visitFromManager} /> : ADK_FLEET_ACTIONS_REMOTE}
      </span>
    );
  if (runner.status === 'error')
    return (
      <span id={id} title={runner.error} className="body-small text-ui-on-surface-variant" onClick={(e) => e.stopPropagation()} onKeyDown={stopPress}>
        {ADK_FLEET_ACTIONS_UNAVAILABLE}{' '}
        <button id={`${id}-retry`} type="button" onClick={runner.retry} className={cn(ACC_TEXT_ACTION, '!h-7 mx-0 body-small')}>
          {ADK_FLEET_ACTIONS_RETRY}
        </button>
      </span>
    );
  if (runner.status === 'loading')
    return (
      // The actions' place while the hook answers: two text actions' pills, a bone for each label,
      // so the row keeps its height and the words take the bones' place. No words on screen: the status names it.
      <span id={id} role="status" aria-label={ADK_FLEET_ACTIONS_LOADING} className="flex flex-wrap items-center gap-x-1">
        <span className="sr-only">{ADK_FLEET_ACTIONS_LOADING}</span>
        {ACTION_BONES.map((width, i) => (
          <span key={width} aria-hidden className="inline-flex h-8 shrink-0 items-center px-2 body-medium">
            <SkeletonBone width={width} delay={i * 60} />
          </span>
        ))}
      </span>
    );
  return (
    <>
      {/* The row opens the agent on click and on Enter: the buttons must not reach it. */}
      <div id={id} className="flex flex-col gap-1" onClick={(e) => e.stopPropagation()} onKeyDown={stopPress}>
        <div className="flex flex-wrap items-center gap-x-1">
          {actions.map((action) => (
            <button
              key={`${action.extension}/${action.id}`}
              id={`${id}-${action.id}`}
              type="button"
              disabled={running !== null}
              aria-label={fill(ADK_FLEET_ACTION_ARIA, {
                action: action.title,
                agent: row.agent,
              })}
              onClick={() => choose(action)}
              className={cn(ACC_TEXT_ACTION, 'mx-0 disabled:pointer-events-none disabled:text-ui-state-disabled-label')}
            >
              {action.title}
            </button>
          ))}
        </div>
        {notes.length > 0 && (
          <p id={`${id}-notes`} className="body-small text-ui-on-surface-variant">
            {notes.join(' ')}{' '}
            {actions.length === 0 && (
              <button id={`${id}-retry`} type="button" onClick={runner.retry} className={cn(ACC_TEXT_ACTION, '!h-7 mx-0 body-small')}>
                {ADK_FLEET_ACTIONS_RETRY}
              </button>
            )}
          </p>
        )}
        <AgentActionOutcome id={`${id}-outcome`} outcome={runner.outcome} />
      </div>
      {runner.dialog && (
        // Outside the wrapper above: a stopped Escape or Tab never reaches the dialog's own listener on `document`. A click or
        // another key still must not reach the row.
        <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key !== 'Escape' && e.key !== 'Tab' && e.stopPropagation()}>
          {runner.dialog}
        </div>
      )}
    </>
  );
};

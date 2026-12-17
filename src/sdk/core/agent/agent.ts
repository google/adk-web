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

// The agent bridge: the controls a page offers, read from its SDK marks, and steps an AI agent runs on them as the
// agent (source `agent`), with no screenshot and no synthetic pointer. A step on a destructive control waits for a
// person's approval, always: that is the default and no option turns it off.

import {
  sdkAgentApprovalWaiting,
  sdkAgentApproved,
  sdkAgentConfirmFallback,
  sdkAgentDenied,
} from '../../../copy/sdkHistory.ts';
import { announce } from '../kernel/announce.ts';
import { sdkWarn } from '../kernel/dev.ts';
import { messagesOf } from '../kernel/messages.ts';
import { elementOf, withSource } from '../observe/observe.ts';
import { isAgentHidden, listen, nameOf, refOf, type ObservedChange } from '../observe/registry.ts';
import { confirmMarkOf, isShownControl, publicOf, readControl, scanControls, wordsOf, type AgentComponent, type Control, type ControlRules } from './controls.ts';

export type { AgentComponent } from './controls.ts';

/** One step for `act`: a control's ref (or its label, row text or kind), one of its `actions`, and the arguments. */
export interface AgentStep {
  ref: string;
  action: string;
  args?: unknown[];
}

/** A step resolved to its control, as `allow`, `confirm` and an approval see it. */
export interface AgentAction {
  ref: string;
  component: string;
  label: string;
  action: string;
  args: unknown[];
  /** Whether the control is destructive, so a person must approve the step. */
  destructive: boolean;
  /** What the step does, in words a person reads before approving. */
  confirm?: string;
}

/** A change a step made, as the component reported it on the change bus. */
export type AgentChange = Pick<ObservedChange, 'ref' | 'component' | 'label' | 'key' | 'value' | 'previous' | 'kind'>;

/** What one step did. */
export interface AgentStepResult {
  ref: string;
  action: string;
  ok: boolean;
  /** Why it failed. */
  error?: string;
  /** True when the step waited for a person who did not approve it (denied, timed out or canceled). */
  needsPerson?: boolean;
  changes: AgentChange[];
}

/** What `act` returns: every step run until the first failure, and the controls on the page after. */
export interface AgentResult {
  ok: boolean;
  steps: AgentStepResult[];
  error?: string;
}

/** A destructive step waiting for a person. */
export interface PendingApproval {
  id: string;
  action: AgentAction;
  /** What the step does, for the approval's text. */
  what: string;
  /** When it started waiting, in ms since the epoch. */
  since: number;
}

export type AgentMessages = {
  waiting: typeof sdkAgentApprovalWaiting;
  approved: typeof sdkAgentApproved;
  denied: typeof sdkAgentDenied;
  fallback: typeof sdkAgentConfirmFallback;
};

const DEFAULT_MESSAGES: AgentMessages = {
  waiting: sdkAgentApprovalWaiting,
  approved: sdkAgentApproved,
  denied: sdkAgentDenied,
  fallback: sdkAgentConfirmFallback,
};

/** How long a step waits for `allow` or a person before it fails: 5 minutes. */
export const AGENT_WAIT_MS = 5 * 60 * 1000;

export interface AgentOptions extends ControlRules {
  /** Where the bridge looks. Defaults to the document. */
  root?: () => ParentNode | null | undefined;
  /** The app's policy for every step: return false (or a promise of false) to refuse it. It never approves a destructive step. */
  allow?: (action: AgentAction, context: { signal: AbortSignal }) => boolean | Promise<boolean>;
  /**
   * Asks a person about a destructive step, in the app's own dialog, and resolves with their answer. Without it the
   * step waits in `approvals()` until `approve(id, event)` with a trusted event, `deny(id)` or the timeout.
   */
  confirm?: (approval: PendingApproval, context: { signal: AbortSignal }) => boolean | Promise<boolean>;
  /** How long a step waits for `allow`, `confirm` or an approval, in ms. Defaults to `AGENT_WAIT_MS`. */
  timeout?: number;
  /** Whether an approving event came from a person. Defaults to `event.isTrusted`; tests may pass their own. */
  trusted?: (event: Event) => boolean;
  /** Announces approvals in the SDK's live region. Defaults to true. */
  announce?: boolean;
  messages?: Partial<AgentMessages>;
}

export interface Agent {
  /** Every control the page offers now, as an agent sees it. */
  snapshot(): AgentComponent[];
  /** Finds controls: `text` by whole words of the label or row, `kind` by part or pattern, `within` inside one component. */
  query(input: { text?: string; kind?: string; within?: string }): Promise<AgentComponent[]>;
  /** Runs steps in order as the agent; stops at the first that fails. A destructive step waits for a person first. */
  act(input: { steps: AgentStep[] }, options?: { signal?: AbortSignal }): Promise<AgentResult>;
  /** Hears every change to a component outside `data-agent-hidden`, as `observe` reports it. */
  subscribe(listener: (change: ObservedChange) => void): () => void;
  /** The destructive steps waiting for a person, oldest first. */
  approvals(): readonly PendingApproval[];
  /** Hears the approvals list change. */
  onApprovals(listener: () => void): () => void;
  /** Approves a waiting step. Needs the event of a person's press (trusted); returns whether the step may run. */
  approve(id: string, event: Event | { nativeEvent: Event } | undefined): boolean;
  /** Denies a waiting step. Returns whether one was waiting. */
  deny(id: string): boolean;
  /** Denies every waiting step and stops. */
  destroy(): void;
}

// Each agent's `act` with a second `allow` beside its own, for `registerTools`.
export const allowing = new WeakMap<Agent, (input: { steps: AgentStep[] }, allow: NonNullable<AgentOptions['allow']>, signal?: AbortSignal) => Promise<AgentResult>>();

type Answer = { resolve: (ok: boolean, why?: string) => void };

const nativeOf = (event: Event | { nativeEvent: Event } | undefined): Event | undefined =>
  event && 'nativeEvent' in event ? event.nativeEvent : (event as Event | undefined);

// Two frames, so the framework rendered what a step changed. A hidden tab runs no frames, so a timer stands in.
const frames = () =>
  new Promise<void>((resolve) => {
    const raf = typeof requestAnimationFrame === 'function' && !(typeof document !== 'undefined' && document.hidden) ? requestAnimationFrame : null;
    if (!raf) {
      setTimeout(() => setTimeout(resolve, 0), 0);
      return;
    }
    raf(() => raf(() => resolve()));
  });

// Sets a field's value the way typing does, so a framework's own value tracking sees it (React reads the native setter).
function setFieldValue(el: HTMLElement, value: string) {
  if (el.getAttribute('contenteditable') === 'true') {
    el.textContent = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  const proto = Object.getPrototypeOf(el) as object;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, value);
  else (el as HTMLInputElement).value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

const withTimeout = <T>(promise: Promise<T>, ms: number, signal: AbortSignal, fallback: T): Promise<T> =>
  new Promise<T>((resolve) => {
    // A listener added after the abort never runs (review wave5-xfamily XK-04).
    if (signal.aborted) return resolve(fallback);
    const timer = setTimeout(() => resolve(fallback), ms);
    const abort = () => resolve(fallback);
    signal.addEventListener('abort', abort, { once: true });
    promise.then(
      (value) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        resolve(fallback);
      },
    );
  });

/**
 * Starts an agent bridge over the page's SDK controls. `snapshot` lists them, `act` runs steps as the agent, and a step
 * on a destructive control (a `data-agent-confirm` mark, error ink or a destructive word) waits for a person:
 * `approvals()` lists it until `approve(id, event)` with a trusted event, `deny(id)`, or the timeout. Put the approval
 * UI inside `data-agent-hidden`, so the agent never sees or presses it.
 *
 * ```ts
 * const agent = createAgent();
 * const result = await agent.act({ steps: [{ ref: 'Plan', action: 'press' }, { ref: 'Delete agent', action: 'press' }] });
 * // the second step waits in agent.approvals() until a person approves it
 * ```
 */
export function createAgent(options: AgentOptions = {}): Agent {
  const timeout = () => options.timeout ?? AGENT_WAIT_MS;
  const messages = () => messagesOf(DEFAULT_MESSAGES, options.messages);
  const rootOf = (): ParentNode | null => options.root?.() ?? (typeof document === 'undefined' ? null : document);
  const scan = (): Control[] => {
    const root = rootOf();
    return root ? scanControls(root, options) : [];
  };
  const confirmOf = (control: Control, action: string) =>
    control.destructive ? confirmMarkOf(control.el) || messages().fallback(action === 'setValue' ? 'setValue' : 'press', control.label) : undefined;
  const say = (text: string) => {
    if (options.announce !== false) announce(text, { politeness: 'assertive' });
  };

  let pending: (PendingApproval & Answer)[] = [];
  const approvalListeners = new Set<() => void>();
  let snapshotOfApprovals: readonly PendingApproval[] = [];
  const emitApprovals = () => {
    snapshotOfApprovals = pending.map(({ id, action, what, since }) => ({ id, action, what, since }));
    for (const listener of [...approvalListeners]) listener();
  };
  let approvalCount = 0;
  let destroyed = false;
  // Every running call's controller, so `destroy()` aborts a wait for `allow` or `confirm` too (review XJ-10).
  const running = new Set<AbortController>();

  // A control by its ref, or by its label or row text when that names one, by whole words, or by its kind.
  const find = (ref: string, action: string): { control?: Control; error?: string } => {
    const shown = scan();
    const byRef = shown.find((control) => control.ref === ref);
    if (byRef) return { control: byRef };
    const needle = wordsOf(ref);
    if (!needle.trim()) return { error: `No control is named "${ref}".` };
    const tiers = [
      shown.filter((control) => wordsOf(control.label) === needle),
      shown.filter((control) => wordsOf(`${control.label} ${control.row ?? ''}`).includes(needle)),
      shown.filter((control) => wordsOf(control.component) === needle || wordsOf(control.pattern ?? '') === needle),
    ];
    for (const near of tiers) {
      const able = near.filter((control) => control.actions.includes(action));
      const meant = able.length ? able : near;
      if (meant.length === 1) return { control: meant[0] };
      if (meant.length > 1) {
        return { error: `"${ref}" names ${meant.length} controls: ${meant.map((c) => `${c.ref} (${c.label})`).join(', ')}. Use a ref.` };
      }
    }
    const names = shown.slice(0, 20).map((control) => `${control.ref} ${control.label}`);
    return { error: `No control is named "${ref}". On the page: ${names.join('; ') || 'nothing'}.` };
  };

  const waitForPerson = (action: AgentAction, signal: AbortSignal): Promise<{ ok: boolean; why?: string }> => {
    const what = action.confirm ?? `${action.action} ${action.label}`;
    // Aborted before the wait began (an `allow` that answered as the signal aborted): no wait, no approval (XK-04).
    if (destroyed || signal.aborted) return Promise.resolve({ ok: false, why: 'canceled' });
    const approval: PendingApproval = { id: `a${++approvalCount}`, action, what, since: Date.now() };
    say(messages().waiting(what));
    if (options.confirm) {
      // A confirm that throws is a refusal, never a rejected act (review XH-01).
      const confirm = options.confirm;
      const asked = new Promise<boolean>((resolve) => resolve(confirm(approval, { signal }))).catch(() => false);
      return withTimeout(
        asked.then((ok) => ({ ok: ok === true, why: ok === true ? undefined : 'denied' })),
        timeout(),
        signal,
        { ok: false, why: 'timed out' },
      ).then((answer) => (signal.aborted && !answer.ok ? { ok: false, why: 'canceled' } : answer));
    }
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok: boolean, why?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        pending = pending.filter((entry) => entry.id !== approval.id);
        emitApprovals();
        resolve({ ok, why });
      };
      const timer = setTimeout(() => finish(false, 'timed out'), timeout());
      const abort = () => finish(false, 'canceled');
      signal.addEventListener('abort', abort, { once: true });
      pending = [...pending, { ...approval, resolve: finish }];
      emitApprovals();
    });
  };

  const stepOf = async (step: AgentStep, signal: AbortSignal, extraAllow?: AgentOptions['allow']): Promise<AgentStepResult> => {
    const result: AgentStepResult = { ref: step.ref, action: step.action, ok: false, changes: [] };
    const found = find(step.ref, step.action);
    if (!found.control) return { ...result, error: found.error };
    let control = found.control;
    result.ref = control.ref;
    if (!control.actions.includes(step.action)) {
      const takes = control.actions.length ? control.actions.join(', ') : 'nothing now (it is disabled)';
      return { ...result, error: `${control.ref} (${control.label}) can't ${step.action}. It takes: ${takes}.` };
    }
    const action: AgentAction = {
      ref: control.ref,
      component: control.component,
      label: control.label,
      action: step.action,
      args: step.args ?? [],
      destructive: control.destructive,
    };
    const confirm = confirmOf(control, step.action);
    if (confirm) action.confirm = confirm;
    // What the page and the person were shown: the step runs only if the control still says it (review XH-01).
    const seen = { el: control.el, label: control.label, row: control.row, confirm };
    for (const allow of [options.allow, extraAllow]) {
      if (!allow) continue;
      // An allow that throws refuses the step; act() always resolves (XH-01).
      const asked = new Promise<boolean>((resolve) => resolve(allow(action, { signal }))).catch(() => false);
      const ok = await withTimeout(asked, timeout(), signal, false);
      if (ok !== true) return { ...result, error: signal.aborted ? 'Canceled.' : `The page refused ${step.action} on ${control.label}.` };
    }
    if (control.destructive) {
      const answer = await waitForPerson(action, signal);
      if (!answer.ok) {
        say(messages().denied(action.confirm ?? control.label));
        return {
          ...result,
          needsPerson: true,
          error: `Needs a person: ${action.confirm ?? control.label} (${answer.why ?? 'denied'}). Tell the person what it does and let them do it; don't look for another way.`,
        };
      }
      say(messages().approved(action.confirm ?? control.label));
    }
    // The page may have changed while the step waited (for `allow` or a person): it runs only on the same element,
    // still in the page, shown to a person and to agents, able, and saying what was approved. An approval covers one
    // target in the state the person saw; otherwise the agent gets a refusal and nothing runs (review XH-01).
    if (destroyed || signal.aborted) return { ...result, error: 'Canceled.' };
    if (!seen.el.isConnected) return { ...result, error: `${seen.label} left the page while it waited. Nothing ran.` };
    if (isAgentHidden(seen.el) || !isShownControl(seen.el)) return { ...result, error: `${seen.label} is no longer shown (hidden or under a dialog). Nothing ran.` };
    control = readControl(seen.el, options);
    if (control.label !== seen.label || control.row !== seen.row || confirmOf(control, step.action) !== seen.confirm) {
      return { ...result, error: `${seen.label} changed while it waited (it now says ${control.label}). Nothing ran; ask again.` };
    }
    if (!control.actions.includes(step.action)) return { ...result, error: `${control.label} can't ${step.action} any more.` };
    const changes: AgentChange[] = [];
    const stop = listen((change) => {
      if (change.source !== 'agent') return;
      changes.push({ ref: change.ref, component: change.component, label: change.label, key: change.key, value: change.value, previous: change.previous, kind: change.kind });
    }, true);
    try {
      withSource('agent', () => {
        if (step.action === 'setValue') {
          setFieldValue(control.el, String(step.args?.[0] ?? ''));
        } else {
          control.el.click();
        }
      });
      await frames();
    } catch (error) {
      // A handler that throws ends the step, not the call (XH-01).
      return { ...result, changes, error: `${step.action} on ${control.label} failed: ${error instanceof Error ? error.message : String(error)}` };
    } finally {
      stop();
    }
    return { ...result, ok: true, changes };
  };

  // A rule that throws (`root`, `destructive`, `allow`, `confirm`) ends the step with `ok: false`; act() always resolves
  // (review XH-01).
  const runStep = async (step: AgentStep, signal: AbortSignal, extraAllow?: AgentOptions['allow']): Promise<AgentStepResult> => {
    try {
      return await stepOf(step, signal, extraAllow);
    } catch (error) {
      return { ref: step.ref, action: step.action, ok: false, changes: [], error: `${step.action} on ${step.ref} failed: ${error instanceof Error ? error.message : String(error)}` };
    }
  };

  const act = async (steps: AgentStep[], signal: AbortSignal, extraAllow?: AgentOptions['allow']): Promise<AgentResult> => {
    const done: AgentStepResult[] = [];
    const gone = (): AgentResult => ({ ok: false, steps: done, error: 'The agent bridge was destroyed.' });
    if (destroyed) return gone();
    for (const step of steps) {
      // Checked before every step: destroy() during a step stops the rest (review XJ-10), and a signal aborted before
      // the call or during a step cancels the rest (XK-04).
      if (destroyed) return gone();
      if (signal.aborted) return { ok: false, steps: done, error: 'Canceled.' };
      if (!step || typeof step.ref !== 'string' || typeof step.action !== 'string') {
        return { ok: false, steps: done, error: 'Each step needs a ref and an action.' };
      }
      const result = await runStep(step, signal, extraAllow);
      done.push(result);
      if (!result.ok) return { ok: false, steps: done, error: result.error };
    }
    return { ok: true, steps: done };
  };

  // One act or query at a time, in call order. While a step waits for a person, no other call runs, so an agent can't
  // reach the approval itself.
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run);
    queue = next.catch(() => undefined);
    return next;
  };
  const turn = (input: { steps: AgentStep[] }, extraAllow?: AgentOptions['allow'], outer?: AbortSignal) =>
    inTurn(() => {
      const controller = new AbortController();
      if (outer) {
        if (outer.aborted) controller.abort();
        else outer.addEventListener('abort', () => controller.abort(), { once: true });
      }
      running.add(controller);
      return act(input?.steps ?? [], controller.signal, extraAllow).finally(() => running.delete(controller));
    });

  const agent: Agent = {
    snapshot: () => scan().map((control) => publicOf(control, confirmOf(control, 'press'))),
    query: (input) =>
      inTurn(async () => {
        let list = scan();
        if (input?.within) {
          // A component root by its ref or its name (a pattern or a part root), else the root around a named control.
          const scope = rootOf();
          const roots = scope ? [...scope.querySelectorAll<HTMLElement>('[data-sdk-pattern], [data-sdk-part]')].filter((el) => !isAgentHidden(el)) : [];
          const needle = wordsOf(input.within);
          const named =
            roots.find((el) => refOf(el) === input.within) ??
            roots.find((el) => (el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby')) && wordsOf(nameOf(el)) === needle) ??
            find(input.within, 'press').control?.el.parentElement?.closest<HTMLElement>('[data-sdk-pattern], [data-sdk-part]');
          list = named ? scanControls(named, options) : [];
        }
        if (input?.kind) {
          const kind = wordsOf(input.kind);
          list = list.filter((control) => wordsOf(control.component) === kind || wordsOf(control.pattern ?? '') === kind || wordsOf(control.component).endsWith(kind));
        }
        if (input?.text) {
          const text = wordsOf(input.text);
          list = list.filter((control) => wordsOf(`${control.label} ${control.row ?? ''}`).includes(text));
        }
        return list.slice(0, 50).map((control) => publicOf(control, confirmOf(control, 'press')));
      }),
    act: (input, actOptions) => turn(input, undefined, actOptions?.signal),
    // Leaves out changes inside `data-agent-hidden`, which agents never see.
    subscribe: (listener) =>
      listen((change) => {
        const el = elementOf(change.ref);
        if (el && isAgentHidden(el)) return;
        listener(change);
      }),
    approvals: () => snapshotOfApprovals,
    onApprovals(listener) {
      approvalListeners.add(listener);
      return () => {
        approvalListeners.delete(listener);
      };
    },
    approve(id, event) {
      const native = nativeOf(event);
      const trusted = options.trusted ?? ((e: Event) => e.isTrusted);
      if (!native || !trusted(native)) {
        sdkWarn('agent.approve needs the event of a person\'s press (a trusted event); the step stays waiting.');
        return false;
      }
      const entry = pending.find((item) => item.id === id);
      if (!entry) return false;
      entry.resolve(true);
      return true;
    },
    deny(id) {
      const entry = pending.find((item) => item.id === id);
      if (!entry) return false;
      entry.resolve(false, 'denied');
      return true;
    },
    destroy() {
      destroyed = true;
      for (const controller of [...running]) controller.abort();
      for (const entry of [...pending]) entry.resolve(false, 'canceled');
      approvalListeners.clear();
    },
  };
  allowing.set(agent, (input, allow, signal) => turn(input, allow, signal));
  return agent;
}

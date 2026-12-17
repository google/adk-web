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

import React, { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import {
  SDK_DEMO_AGENT_APPROVE,
  SDK_DEMO_AGENT_ASK,
  SDK_DEMO_AGENT_ASK_DELETE,
  SDK_DEMO_AGENT_DELETE,
  SDK_DEMO_AGENT_DELETE_CONFIRM,
  SDK_DEMO_AGENT_DELETED,
  SDK_DEMO_AGENT_DENY,
  SDK_DEMO_AGENT_KEEP,
  SDK_DEMO_AGENT_LOG,
  SDK_DEMO_AGENT_NAME,
  SDK_DEMO_AGENT_NAME_VALUE,
  SDK_DEMO_AGENT_PAGE,
  SDK_DEMO_AGENT_PLAN,
  SDK_DEMO_AGENT_PLANS,
  SDK_DEMO_AGENT_RESTORE,
  SDK_DEMO_AGENT_REVERT,
  SDK_DEMO_AGENT_SAVE,
  SDK_DEMO_AGENT_STAGE,
  SDK_DEMO_AGENT_STAGED,
  SDK_DEMO_AGENT_TITLE,
  SDK_DEMO_AGENT_TOOLS,
  SDK_DEMO_AGENT_UNNAMED,
  SDK_DEMO_AGENT_WAITING,
  sdkDemoAgentResult,
  sdkDemoAgentTool,
} from '../../../copy/sdkHistory.ts';
import { Button } from '../../../ui/foundation/Button.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { ACC_CARD, ACC_CARD_BUTTON, ACC_CARD_INSET_BLOCK } from '../../../ui/shared/card.ts';
import type { Agent, AgentComponent } from '../../core/agent/agent.ts';
import { stageChanges, type Staged } from '../../core/history/stage.ts';
import { useAgent } from '../../react/useAgent.ts';
import { useListbox } from '../../react/useListbox.ts';
import type { SdkDemo } from '../registry.ts';

type Plan = keyof typeof SDK_DEMO_AGENT_PLANS;
const PLANS = Object.keys(SDK_DEMO_AGENT_PLANS) as Plan[];
const PAGE_ID = 'sdk-demo-agent-page';
const PLAN_LABEL_ID = 'sdk-demo-agent-plan';
const NAME_ID = 'sdk-demo-agent-name';

const TITLE = 'body-medium-emphasized text-ui-on-surface';
const LABEL = 'body-small-emphasized text-ui-on-surface';
const NOTE = 'body-small text-ui-on-surface-variant';
const LIST =
  'flex flex-col gap-1 rounded-medium p-1 outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';
const OPTION =
  'flex h-9 cursor-default items-center rounded-small px-3 text-start body-medium text-ui-on-surface outline-none transition-colors duration-150 hover:bg-ui-state-hover aria-selected:bg-ui-surface-dim focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ui-on-surface';
const FIELD =
  'h-9 w-full rounded-small border border-ui-on-surface-low bg-ui-surface-bright px-3 body-medium text-ui-on-surface outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ui-on-surface';

const describeTool = (tool: AgentComponent) => sdkDemoAgentTool(tool.label || SDK_DEMO_AGENT_UNNAMED, tool.actions.join(', '));

// The page's controls as the agent reads them, kept current by watching the page (a store over the DOM).
function usePageTools(agent: Agent | null): readonly AgentComponent[] {
  const cache = useRef<{ key: string; tools: readonly AgentComponent[] }>({ key: '', tools: [] });
  const subscribe = useCallback((notify: () => void) => {
    const page = document.getElementById(PAGE_ID);
    if (!page) return () => undefined;
    const observer = new MutationObserver(notify);
    observer.observe(page, { subtree: true, childList: true, attributes: true, characterData: true });
    page.addEventListener('input', notify);
    return () => {
      observer.disconnect();
      page.removeEventListener('input', notify);
    };
  }, []);
  const read = useCallback(() => {
    const tools = agent?.snapshot() ?? [];
    const key = JSON.stringify(tools);
    if (key !== cache.current.key) cache.current = { key, tools };
    return cache.current.tools;
  }, [agent]);
  return useSyncExternalStore(subscribe, read, () => cache.current.tools);
}

/**
 * The agent bridge on a sample page. "Tools the page offers" is the agent's snapshot, read from the page's
 * `data-sdk-part` marks. "Stage a plan change" puts the agent's suggestion on the real controls, to keep or revert.
 * "Ask it to delete the agent" is destructive, so the step waits until a person approves it here, with a real press:
 * the agent can't see this panel (`data-agent-hidden`) and no script can approve for the person.
 */
const AgentDemo: React.FC = () => {
  const { agent, approvals, approve, deny } = useAgent({ root: () => document.getElementById(PAGE_ID) });
  const tools = usePageTools(agent);
  const plan = useListbox({ defaultValue: 'starter' });
  const [name, setName] = useState<string>(SDK_DEMO_AGENT_NAME_VALUE);
  const [deleted, setDeleted] = useState(false);
  const [staged, setStaged] = useState<Staged | null>(null);
  const [log, setLog] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const say = (line: string) => setLog((lines) => [...lines, line]);

  const stage = async () => {
    if (!agent || busy) return;
    setBusy(true);
    const next = await stageChanges(agent, [
      { ref: SDK_DEMO_AGENT_PLANS.scale, key: 'selected', value: true },
      { ref: SDK_DEMO_AGENT_NAME, value: `${SDK_DEMO_AGENT_NAME_VALUE} (${SDK_DEMO_AGENT_PLANS.scale})` },
    ]);
    setStaged(next);
    say(sdkDemoAgentResult(next.skipped.length === 0, next.applied.map((change) => change.label).join(', ')));
    setBusy(false);
  };
  const askDelete = async () => {
    if (!agent || busy) return;
    setBusy(true);
    const result = await agent.act({ steps: [{ ref: SDK_DEMO_AGENT_DELETE, action: 'press' }] });
    say(sdkDemoAgentResult(result.ok, result.ok ? SDK_DEMO_AGENT_DELETE : (result.error ?? '')));
    setBusy(false);
  };
  const settleStaged = async (keep: boolean) => {
    if (!staged) return;
    if (keep) staged.keep();
    else await staged.revert();
    setStaged(null);
  };

  return (
    <div className="flex flex-wrap items-start gap-6">
      <section id={PAGE_ID} aria-label={SDK_DEMO_AGENT_PAGE} data-sdk-part="agent-demo-page" className={`${ACC_CARD} w-72`}>
        <h3 className={TITLE}>{SDK_DEMO_AGENT_PAGE}</h3>
        {deleted ? (
          <div className="flex flex-col items-start gap-3">
            <p className={NOTE}>{SDK_DEMO_AGENT_DELETED}</p>
            <Button {...ACC_CARD_BUTTON} type="button" data-sdk-part="agent-demo-restore" onClick={() => setDeleted(false)}>
              {SDK_DEMO_AGENT_RESTORE}
            </Button>
          </div>
        ) : (
          <>
            <span id={PLAN_LABEL_ID} className={LABEL}>
              {SDK_DEMO_AGENT_PLAN}
            </span>
            <div {...plan.listProps({ 'aria-labelledby': PLAN_LABEL_ID })} data-sdk-part="agent-demo-plan" className={LIST}>
              {PLANS.map((key) => (
                <div key={key} {...plan.optionProps(key)} data-sdk-part="agent-demo-plan-option" className={OPTION}>
                  {SDK_DEMO_AGENT_PLANS[key]}
                </div>
              ))}
            </div>
            <label htmlFor={NAME_ID} className={LABEL}>
              {SDK_DEMO_AGENT_NAME}
            </label>
            <input id={NAME_ID} data-sdk-part="agent-demo-name" className={FIELD} value={name} onChange={(event) => setName(event.target.value)} />
            <div className="flex items-center gap-2">
              <Button {...ACC_CARD_BUTTON} type="button" data-sdk-part="agent-demo-save">
                {SDK_DEMO_AGENT_SAVE}
              </Button>
              <Button
                variant="on-surface-destructive"
                size="ui-small"
                type="button"
                data-sdk-part="agent-demo-delete"
                data-agent-confirm={SDK_DEMO_AGENT_DELETE_CONFIRM}
                onClick={() => setDeleted(true)}
              >
                {SDK_DEMO_AGENT_DELETE}
              </Button>
            </div>
          </>
        )}
      </section>

      <section data-agent-hidden aria-labelledby="sdk-demo-agent-ask" data-sdk-part="agent-demo-panel" className={`${ACC_CARD} w-96`}>
        <h3 id="sdk-demo-agent-ask" className={TITLE}>
          {SDK_DEMO_AGENT_ASK}
        </h3>
        <div className="flex flex-wrap gap-2">
          <Button {...ACC_CARD_BUTTON} type="button" id="sdk-demo-agent-stage" disabled={busy || !!staged || deleted} onClick={() => void stage()}>
            {SDK_DEMO_AGENT_STAGE}
          </Button>
          <Button {...ACC_CARD_BUTTON} type="button" id="sdk-demo-agent-ask-delete" disabled={busy || deleted} onClick={() => void askDelete()}>
            {SDK_DEMO_AGENT_ASK_DELETE}
          </Button>
        </div>

        {staged ? (
          <div className={`${ACC_CARD_INSET_BLOCK} flex flex-col gap-2`} data-sdk-part="agent-demo-staged">
            <span className={LABEL}>{SDK_DEMO_AGENT_STAGED}</span>
            <ul className="flex flex-col gap-1">
              {staged.applied.map((change) => (
                <li key={`${change.ref}-${change.key}`} className="body-small text-ui-on-surface">
                  {change.label}
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-2">
              <Button {...ACC_CARD_BUTTON} type="button" id="sdk-demo-agent-keep" onClick={() => void settleStaged(true)}>
                {SDK_DEMO_AGENT_KEEP}
              </Button>
              <HeaderIconButton id="sdk-demo-agent-revert" icon="undo" label={SDK_DEMO_AGENT_REVERT} onClick={() => void settleStaged(false)} />
            </div>
          </div>
        ) : null}

        {approvals.map((approval) => (
          <div key={approval.id} role="group" aria-labelledby={`sdk-demo-agent-wait-${approval.id}`} className={`${ACC_CARD_INSET_BLOCK} flex flex-col gap-2`} data-sdk-part="agent-demo-approval">
            <span id={`sdk-demo-agent-wait-${approval.id}`} className={LABEL}>
              {SDK_DEMO_AGENT_WAITING}
            </span>
            <p className="body-small text-ui-on-surface">{approval.what}</p>
            <div className="flex items-center gap-2">
              <Button {...ACC_CARD_BUTTON} type="button" id={`sdk-demo-agent-approve-${approval.id}`} onClick={(event) => approve(approval.id, event)}>
                {SDK_DEMO_AGENT_APPROVE}
              </Button>
              <HeaderIconButton id={`sdk-demo-agent-deny-${approval.id}`} icon="close" label={SDK_DEMO_AGENT_DENY} onClick={() => deny(approval.id)} />
            </div>
          </div>
        ))}

        <span className={LABEL}>{SDK_DEMO_AGENT_TOOLS}</span>
        <ul className="flex flex-col gap-1" data-sdk-part="agent-demo-tools">
          {tools.map((tool) => (
            <li key={tool.ref} className="flex items-center justify-between gap-3 body-small text-ui-on-surface">
              <span className="min-w-0 truncate">{describeTool(tool)}</span>
              <code className="shrink-0 text-ui-on-surface-variant">{tool.ref}</code>
            </li>
          ))}
        </ul>
        {log.length ? (
          <>
            <span className={LABEL}>{SDK_DEMO_AGENT_LOG}</span>
            <ol className="flex flex-col gap-1" data-sdk-part="agent-demo-log">
              {log.map((line, index) => (
                <li key={index} className={NOTE}>
                  {line}
                </li>
              ))}
            </ol>
          </>
        ) : null}
      </section>
    </div>
  );
};

export const demo: SdkDemo = {
  id: 'agent',
  kind: 'behavior',
  family: 'history',
  order: 1,
  title: SDK_DEMO_AGENT_TITLE,
  helpers: ['createAgent', 'agentTools', 'registerTools', 'stageChanges', 'elementOf', 'withSource', 'useAgent'],
  Component: AgentDemo,
};

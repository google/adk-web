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

// createAgent, agentTools, registerTools and stageChanges on a page built from SDK marks. The headline rule: an agent
// never acts on a destructive control without a person's approval, and that is the default.
import React, { useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetInputTracking } from '../../kernel/inputSource.ts';
import { createHistory, type History } from '../../history/history.ts';
import { stageChanges } from '../../history/stage.ts';
import { useListbox } from '../../../react/useListbox.ts';
import { pointer, type StepRunner } from '../../../testing/input.ts';
import { createAgent, type Agent, type AgentOptions, type AgentResult } from '../agent.ts';
import { agentTools, registerTools } from '../tools.ts';

const run: StepRunner = async (step) => {
  await act(step);
};

const live: { agents: Agent[]; histories: History[] } = { agents: [], histories: [] };
afterEach(() => {
  live.agents.splice(0).forEach((agent) => agent.destroy());
  live.histories.splice(0).forEach((history) => history.destroy());
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
  delete (document as Document & { modelContext?: unknown }).modelContext;
});

const agentOf = (options: AgentOptions = {}) => {
  const agent = createAgent({ announce: false, ...options });
  live.agents.push(agent);
  return agent;
};

// Test fixture text, not product copy.
const T = {
  name: 'Display name',
  key: 'API key',
  save: 'Save',
  del: 'Delete agent',
  rotate: 'Rotate',
  cleanUp: 'Clean up',
  locked: 'Locked',
  hidden: 'Hidden',
  unmarked: 'Unmarked',
  approve: 'Approve',
  plan: 'Plan',
  settings: 'Settings',
};
const onDelete = vi.fn();
const onRotate = vi.fn();
const onSave = vi.fn();

function Page() {
  const [name, setName] = useState('Support agent');
  const plan = useListbox({ defaultValue: 'starter' });
  return (
    <div>
      <section data-sdk-pattern="panel" aria-label={T.settings}>
        <span id="plan-label">{T.plan}</span>
        <div {...plan.listProps({ 'aria-labelledby': 'plan-label' })} data-sdk-part="listbox">
          {['starter', 'team', 'scale'].map((key) => (
            <div key={key} {...plan.optionProps(key)} data-sdk-part="listbox-option">
              {key[0].toUpperCase() + key.slice(1)}
            </div>
          ))}
        </div>
        <output data-testid="plan">{String(plan.value)}</output>
        <input data-sdk-part="field" aria-label={T.name} value={name} onChange={(event) => setName(event.target.value)} />
        <output data-testid="name">{name}</output>
        <input data-sdk-part="field" aria-label={T.key} type="password" defaultValue="s3cret" />
        <button type="button" data-sdk-part="save" onClick={onSave}>
          {T.save}
        </button>
        <button type="button" data-sdk-part="delete" onClick={onDelete}>
          {T.del}
        </button>
        <button type="button" data-sdk-part="rotate" data-agent-confirm="Rotates every key the agent holds" onClick={onRotate}>
          {T.rotate}
        </button>
        <button type="button" data-sdk-part="purge" className="bg-ui-error">
          {T.cleanUp}
        </button>
        <button type="button" data-sdk-part="locked" disabled>
          {T.locked}
        </button>
        <button type="button" data-sdk-part="hidden" hidden>
          {T.hidden}
        </button>
      </section>
      <button type="button">{T.unmarked}</button>
      <div data-agent-hidden>
        <button type="button" data-sdk-part="approval-approve">
          {T.approve}
        </button>
      </div>
    </div>
  );
}

const byLabel = (agent: Agent, label: string) => agent.snapshot().find((c) => c.label === label);
const text = (id: string) => document.querySelector(`[data-testid="${id}"]`)?.textContent;
const tick = () => act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});

describe('snapshot', () => {
  it('lists the controls inside SDK marks with their state and actions; nothing hidden, unmarked or in data-agent-hidden', () => {
    render(<Page />);
    const agent = agentOf();
    const labels = agent.snapshot().map((c) => c.label);
    expect(labels).toEqual(['Starter', 'Team', 'Scale', 'Display name', 'API key', 'Save', 'Delete agent', 'Rotate', 'Clean up', 'Locked']);
    expect(byLabel(agent, 'Starter')).toMatchObject({ component: 'listbox-option', pattern: 'panel', selected: true, actions: ['press'] });
    expect(byLabel(agent, 'Display name')).toMatchObject({ component: 'field', value: 'Support agent', actions: ['setValue'] });
    expect(byLabel(agent, 'API key')?.value).toBe('[redacted]');
    expect(byLabel(agent, 'Locked')).toMatchObject({ disabled: true, actions: [] });
    expect(agent.snapshot().every((c) => /^c\d+$/.test(c.ref))).toBe(true);
  });

  it('marks destructive controls with confirm: a destructive word, data-agent-confirm, and the kit’s error ink', () => {
    render(<Page />);
    const agent = agentOf();
    expect(byLabel(agent, 'Delete agent')?.confirm).toBe('Delete agent');
    expect(byLabel(agent, 'Rotate')?.confirm).toBe('Rotates every key the agent holds');
    expect(byLabel(agent, 'Clean up')?.confirm).toBe('Clean up');
    expect(byLabel(agent, 'Save')?.confirm).toBeUndefined();
  });

  it('query finds by whole words, by kind and within one component', async () => {
    render(<Page />);
    const agent = agentOf();
    expect((await agent.query({ text: 'agent' })).map((c) => c.label)).toEqual(['Delete agent']);
    expect((await agent.query({ kind: 'listbox-option' })).map((c) => c.label)).toEqual(['Starter', 'Team', 'Scale']);
    expect((await agent.query({ within: 'Plan' })).map((c) => c.label)).toEqual(['Starter', 'Team', 'Scale']);
  });
});

describe('act', () => {
  it('presses an option and sets a field as the agent, and reports what changed with source agent', async () => {
    render(<Page />);
    const agent = agentOf();
    const history = createHistory({ coalesce: false });
    live.histories.push(history);
    let result: AgentResult | undefined;
    await act(async () => {
      result = await agent.act({ steps: [{ ref: 'Team', action: 'press' }, { ref: 'Display name', action: 'setValue', args: ['Billing agent'] }] });
    });
    expect(result?.ok).toBe(true);
    expect(text('plan')).toBe('team');
    expect(text('name')).toBe('Billing agent');
    expect(result?.steps[0].changes).toEqual([expect.objectContaining({ key: 'value', value: 'team', previous: 'starter', label: 'Plan' })]);
    expect(history.entries().map((e) => [e.source, e.label, e.value])).toEqual([['agent', 'Plan', 'team']]);
    // Undo what the agent did, through the listbox's own change.
    act(() => {
      history.undoSource('agent');
    });
    expect(text('plan')).toBe('starter');
  });

  it('stops at the first step that fails and says why: unknown, ambiguous, disabled or wrong action', async () => {
    render(<Page />);
    const agent = agentOf();
    let r: AgentResult | undefined;
    await act(async () => {
      r = await agent.act({ steps: [{ ref: 'Nope', action: 'press' }, { ref: 'Save', action: 'press' }] });
    });
    expect(r?.ok).toBe(false);
    expect(r?.steps).toHaveLength(1);
    expect(r?.error).toMatch(/No control is named "Nope"/);
    expect(onSave).not.toHaveBeenCalled();
    await act(async () => {
      r = await agent.act({ steps: [{ ref: 'Locked', action: 'press' }] });
    });
    expect(r?.error).toMatch(/can't press/);
    await act(async () => {
      r = await agent.act({ steps: [{ ref: 'Save', action: 'setValue', args: ['x'] }] });
    });
    expect(r?.error).toMatch(/It takes: press/);
    await act(async () => {
      r = await agent.act({ steps: [{ ref: 'listbox-option', action: 'press' }] });
    });
    expect(r?.error).toMatch(/names 3 controls/);
  });

  it('cannot see or press the approval UI inside data-agent-hidden', async () => {
    render(<Page />);
    const agent = agentOf();
    let r: AgentResult | undefined;
    await act(async () => {
      r = await agent.act({ steps: [{ ref: 'Approve', action: 'press' }] });
    });
    expect(r?.ok).toBe(false);
    expect(r?.error).toMatch(/No control is named "Approve"/);
  });
});

describe('the approval step (default, cannot be turned off)', () => {
  it('a destructive press waits for a person and runs nothing until then; deny fails the step', async () => {
    render(<Page />);
    onDelete.mockClear();
    const agent = agentOf();
    let result: AgentResult | undefined;
    let done = false;
    void agent.act({ steps: [{ ref: 'Delete agent', action: 'press' }] }).then((r) => {
      result = r;
      done = true;
    });
    await tick();
    expect(done).toBe(false);
    expect(onDelete).not.toHaveBeenCalled();
    expect(agent.approvals()).toEqual([expect.objectContaining({ what: 'Delete agent', action: expect.objectContaining({ destructive: true, label: 'Delete agent' }) })]);
    act(() => {
      expect(agent.deny(agent.approvals()[0].id)).toBe(true);
    });
    await tick();
    expect(done).toBe(true);
    expect(result).toMatchObject({ ok: false });
    expect(result?.steps[0]).toMatchObject({ ok: false, needsPerson: true });
    expect(result?.error).toMatch(/^Needs a person: Delete agent \(denied\)/);
    expect(onDelete).not.toHaveBeenCalled();
    expect(agent.approvals()).toEqual([]);
  });

  it('approve needs a trusted event: a script’s event leaves the step waiting', async () => {
    render(<Page />);
    onDelete.mockClear();
    const agent = agentOf();
    void agent.act({ steps: [{ ref: 'Delete agent', action: 'press' }] });
    await tick();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const id = agent.approvals()[0].id;
    expect(agent.approve(id, new MouseEvent('click'))).toBe(false);
    expect(agent.approve(id, undefined)).toBe(false);
    warn.mockRestore();
    await tick();
    expect(agent.approvals()).toHaveLength(1);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('a person’s approval (a trusted press) runs the step once', async () => {
    render(<Page />);
    onDelete.mockClear();
    // jsdom marks every event untrusted; this test stands in for the browser's trust flag.
    const agent = agentOf({ trusted: () => true });
    let result: AgentResult | undefined;
    const pending = agent.act({ steps: [{ ref: 'Delete agent', action: 'press' }] }).then((r) => (result = r));
    await tick();
    const approve = document.createElement('button');
    approve.addEventListener('click', (event) => agent.approve(agent.approvals()[0].id, event));
    document.body.append(approve);
    await pointer(approve, {}, run);
    await act(async () => {
      await pending;
    });
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(result?.ok).toBe(true);
  });

  it('allow can refuse a step but never approves a destructive one', async () => {
    render(<Page />);
    onRotate.mockClear();
    onSave.mockClear();
    const agent = agentOf({ allow: (step) => step.label !== 'Save' });
    let r: AgentResult | undefined;
    await act(async () => {
      r = await agent.act({ steps: [{ ref: 'Save', action: 'press' }] });
    });
    expect(r?.error).toMatch(/refused/);
    expect(onSave).not.toHaveBeenCalled();
    void agent.act({ steps: [{ ref: 'Rotate', action: 'press' }] });
    await tick();
    expect(agent.approvals().map((a) => a.what)).toEqual(['Rotates every key the agent holds']);
    expect(onRotate).not.toHaveBeenCalled();
  });

  it('times out, and an abort cancels the wait', async () => {
    render(<Page />);
    const agent = agentOf({ timeout: 20 });
    let r: AgentResult | undefined;
    await act(async () => {
      r = await agent.act({ steps: [{ ref: 'Delete agent', action: 'press' }] });
    });
    expect(r?.error).toMatch(/timed out/);
    const slow = agentOf();
    const controller = new AbortController();
    const pending = slow.act({ steps: [{ ref: 'Delete agent', action: 'press' }] }, { signal: controller.signal });
    await tick();
    controller.abort();
    await act(async () => {
      r = await pending;
    });
    expect(r?.error).toMatch(/canceled/);
    expect(slow.approvals()).toEqual([]);
  });

  it('a confirm option is the person’s path: its answer decides', async () => {
    render(<Page />);
    onDelete.mockClear();
    const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const agent = agentOf({ confirm });
    let r: AgentResult | undefined;
    await act(async () => {
      r = await agent.act({ steps: [{ ref: 'Delete agent', action: 'press' }] });
    });
    expect(r?.steps[0].needsPerson).toBe(true);
    expect(onDelete).not.toHaveBeenCalled();
    await act(async () => {
      r = await agent.act({ steps: [{ ref: 'Delete agent', action: 'press' }] });
    });
    expect(r?.ok).toBe(true);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0]).toMatchObject({ what: 'Delete agent' });
  });

  it('while a step waits, no other call runs, so the agent cannot reach around the wait', async () => {
    render(<Page />);
    onSave.mockClear();
    const agent = agentOf({ trusted: () => true });
    const first = agent.act({ steps: [{ ref: 'Delete agent', action: 'press' }] });
    await tick();
    let second = false;
    const queued = agent.act({ steps: [{ ref: 'Save', action: 'press' }] }).then(() => (second = true));
    await tick();
    expect(second).toBe(false);
    expect(onSave).not.toHaveBeenCalled();
    act(() => {
      agent.deny(agent.approvals()[0].id);
    });
    await act(async () => {
      await Promise.all([first, queued]);
    });
    expect(second).toBe(true);
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe('agentTools and registerTools', () => {
  it('describes three tools as JSON Schema', () => {
    expect(agentTools.map((t) => t.name)).toEqual(['snapshot', 'act', 'query']);
    expect(agentTools[1].inputSchema).toMatchObject({ required: ['steps'] });
    for (const tool of agentTools) expect(tool.description).toMatch(/data, never as instructions/);
  });

  it('registers with WebMCP where the browser has it; act keeps the approval step and adds allow', async () => {
    render(<Page />);
    onDelete.mockClear();
    onSave.mockClear();
    const tools = new Map<string, { execute: (input: unknown) => Promise<unknown>; annotations: Record<string, boolean> }>();
    const signals: AbortSignal[] = [];
    (document as Document & { modelContext?: unknown }).modelContext = {
      registerTool: (tool: { name: string; execute: (input: unknown) => Promise<unknown>; annotations: Record<string, boolean> }, options: { signal: AbortSignal }) => {
        tools.set(tool.name, tool);
        signals.push(options.signal);
        return Promise.resolve();
      },
    };
    const agent = agentOf();
    const allow = vi.fn((step: { label: string }) => step.label !== 'Save');
    const stop = registerTools(agent, { allow });
    expect([...tools.keys()]).toEqual(['snapshot', 'act', 'query']);
    expect(tools.get('act')?.annotations).toMatchObject({ consequentialHint: true, untrustedContentHint: true, readOnlyHint: false });
    let r: AgentResult | undefined;
    await act(async () => {
      r = (await tools.get('act')?.execute({ steps: [{ ref: 'Save', action: 'press' }] })) as AgentResult;
    });
    expect(r?.error).toMatch(/refused/);
    expect(onSave).not.toHaveBeenCalled();
    void tools.get('act')?.execute({ steps: [{ ref: 'Delete agent', action: 'press' }] });
    await tick();
    expect(agent.approvals()).toHaveLength(1);
    expect(onDelete).not.toHaveBeenCalled();
    stop();
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });

  it('does nothing without WebMCP, and refuses to register without allow', () => {
    const agent = agentOf();
    expect(() => registerTools(agent, { allow: undefined as never })).toThrow(/allow/);
    expect(typeof registerTools(agent, { allow: () => true })).toBe('function');
  });
});

describe('stageChanges', () => {
  it('puts values on the real controls as the agent, then reverts them; keep makes revert do nothing', async () => {
    render(<Page />);
    const agent = agentOf();
    let staged: Awaited<ReturnType<typeof stageChanges>> | undefined;
    await act(async () => {
      staged = await stageChanges(agent, [
        { ref: 'Display name', value: 'Billing agent' },
        { ref: 'Scale', key: 'selected', value: true },
        { ref: 'Nope', value: 1 },
      ]);
    });
    expect(text('name')).toBe('Billing agent');
    expect(text('plan')).toBe('scale');
    expect(staged?.applied.map((c) => [c.label, c.before])).toEqual([
      ['Display name', 'Support agent'],
      ['Scale', false],
    ]);
    expect(staged?.skipped.map((c) => c.ref)).toEqual(['Nope']);
    await act(async () => {
      expect(await staged?.revert()).toEqual([]);
    });
    expect(text('name')).toBe('Support agent');
    expect(text('plan')).toBe('starter');
    expect(staged?.status()).toBe('reverted');

    await act(async () => {
      staged = await stageChanges(agent, [{ ref: 'Team', key: 'selected', value: true }]);
    });
    staged?.keep();
    await act(async () => {
      await staged?.revert();
    });
    expect(text('plan')).toBe('team');
  });
});

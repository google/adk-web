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

// An approval covers one target in the state the person saw. A destructive
// step whose target changed, left, became inert or hidden while it waited does not run, and the agent gets a refusal.
// A callback that throws ends the call with `ok: false`, never a rejected promise. The tests marked "failed before"
// failed on the earlier code.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { resetInputTracking } from '../../kernel/inputSource.ts';
import { createAgent, type Agent, type AgentOptions } from '../agent.ts';

const live: Agent[] = [];
afterEach(() => {
  live.splice(0).forEach((agent) => agent.destroy());
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

const agentOf = (options: AgentOptions = {}) => {
  const agent = createAgent({ announce: false, trusted: () => true, ...options });
  live.push(agent);
  return agent;
};
const tick = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 0)));
const press = () => new MouseEvent('click');

// Test fixture names, not product copy.
const STAGING = 'staging-bot';
const PROD = 'production-checkout';
const DELETE = 'Delete';
const SAVE = 'Save';

type PageProps = { name: string; inert?: boolean; hidden?: boolean; agentHidden?: boolean; gone?: boolean; swapped?: boolean };
const deleted: string[] = [];
function Page({ name, inert, hidden, agentHidden, gone, swapped }: PageProps) {
  return (
    <div data-sdk-pattern="card-stack" {...(inert ? { inert: true } : {})} {...(agentHidden ? { 'data-agent-hidden': '' } : {})}>
      {!gone && (
        <button
          key={swapped ? 'b' : 'a'}
          type="button"
          hidden={hidden}
          data-agent-confirm={`Delete ${name}`}
          aria-label={`Delete ${name}`}
          onClick={() => deleted.push(name)}
        >
          {DELETE}
        </button>
      )}
    </div>
  );
}

async function waitingFor(agent: Agent) {
  const pending = agent.act({ steps: [{ ref: `Delete ${STAGING}`, action: 'press' }] });
  await tick();
  const approval = agent.approvals()[0];
  expect(approval?.what).toBe(`Delete ${STAGING}`);
  return { pending, approval: approval! };
}

describe('XH-01: a destructive step runs only on the target the person approved, as they saw it', () => {
  afterEach(() => {
    deleted.length = 0;
  });

  it('runs when nothing changed (guard)', async () => {
    render(<Page name={STAGING} />);
    const agent = agentOf();
    const { pending, approval } = await waitingFor(agent);
    expect(agent.approve(approval.id, press())).toBe(true);
    expect((await pending).ok).toBe(true);
    expect(deleted).toEqual([STAGING]);
  });

  it('refuses when the same element now names another target (failed before: it deleted production-checkout)', async () => {
    const view = render(<Page name={STAGING} />);
    const agent = agentOf();
    const { pending, approval } = await waitingFor(agent);
    view.rerender(<Page name={PROD} />);
    agent.approve(approval.id, press());
    const result = await pending;
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/changed/);
    expect(deleted).toEqual([]);
  });

  it('refuses when the target became inert (a modal opened over it) (failed before)', async () => {
    const view = render(<Page name={STAGING} />);
    const agent = agentOf();
    const { pending, approval } = await waitingFor(agent);
    view.rerender(<Page name={STAGING} inert />);
    agent.approve(approval.id, press());
    expect((await pending).ok).toBe(false);
    expect(deleted).toEqual([]);
  });

  it('refuses when the target became hidden, or hidden from agents (failed before)', async () => {
    for (const change of [{ hidden: true }, { agentHidden: true }]) {
      const view = render(<Page name={STAGING} />);
      const agent = agentOf();
      const { pending, approval } = await waitingFor(agent);
      view.rerender(<Page name={STAGING} {...change} />);
      agent.approve(approval.id, press());
      expect((await pending).ok).toBe(false);
      view.unmount();
    }
    expect(deleted).toEqual([]);
  });

  it('refuses when the target left, or was replaced by a new element with the same words', async () => {
    for (const change of [{ gone: true }, { swapped: true }]) {
      const view = render(<Page name={STAGING} />);
      const agent = agentOf();
      const { pending, approval } = await waitingFor(agent);
      view.rerender(<Page name={STAGING} {...change} />);
      agent.approve(approval.id, press());
      expect((await pending).ok).toBe(false);
      view.unmount();
    }
    expect(deleted).toEqual([]);
  });

  it('a second approve, and an approve after a cancel, do nothing', async () => {
    render(<Page name={STAGING} />);
    const agent = agentOf();
    const first = await waitingFor(agent);
    expect(agent.approve(first.approval.id, press())).toBe(true);
    expect(agent.approve(first.approval.id, press())).toBe(false);
    await first.pending;
    expect(deleted).toEqual([STAGING]);

    const controller = new AbortController();
    const pending = agent.act({ steps: [{ ref: `Delete ${STAGING}`, action: 'press' }] }, { signal: controller.signal });
    await tick();
    const id = agent.approvals()[0]!.id;
    controller.abort();
    const result = await pending;
    expect(result.ok).toBe(false);
    expect(agent.approve(id, press())).toBe(false);
    expect(deleted).toEqual([STAGING]);
  });

  it('two calls at once: the second waits its turn, and one approval runs one step', async () => {
    render(<Page name={STAGING} />);
    const agent = agentOf();
    const one = agent.act({ steps: [{ ref: `Delete ${STAGING}`, action: 'press' }] });
    const two = agent.act({ steps: [{ ref: `Delete ${STAGING}`, action: 'press' }] });
    await tick();
    expect(agent.approvals()).toHaveLength(1);
    agent.approve(agent.approvals()[0]!.id, press());
    expect((await one).ok).toBe(true);
    await tick();
    expect(agent.approvals()).toHaveLength(1);
    expect(deleted).toEqual([STAGING]);
    agent.deny(agent.approvals()[0]!.id);
    expect((await two).ok).toBe(false);
    expect(deleted).toEqual([STAGING]);
  });

  it('a throwing allow, confirm or click resolves with ok: false (failed before: act() rejected)', async () => {
    render(<Page name={STAGING} />);
    const boom = () => {
      throw new Error('boom');
    };
    const step = { steps: [{ ref: `Delete ${STAGING}`, action: 'press' }] };
    await expect(agentOf({ allow: boom }).act(step)).resolves.toMatchObject({ ok: false });
    await expect(agentOf({ confirm: boom }).act(step)).resolves.toMatchObject({ ok: false });
    expect(deleted).toEqual([]);
    cleanup();
    render(
      <div data-sdk-pattern="panel">
        <button type="button">{SAVE}</button>
      </div>,
    );
    // A host whose activation throws synchronously out of `el.click()`.
    (document.querySelector('button') as HTMLButtonElement).click = boom;
    await expect(agentOf().act({ steps: [{ ref: 'Save', action: 'press' }] })).resolves.toMatchObject({ ok: false, error: expect.stringMatching(/boom/) });
  });
});

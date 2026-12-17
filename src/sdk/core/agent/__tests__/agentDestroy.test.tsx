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

// After `agent.destroy()` nothing runs: a pending
// `confirm` or `allow` resolves as refused and its signal aborts, and a multi-step `act()` stops between steps. A
// synchronous throw in `options.destructive` or `options.root` ends the call with `ok: false`, never a rejected promise.
// Every test here failed on the earlier code.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { resetInputTracking } from '../../kernel/inputSource.ts';
import { createAgent, type Agent, type AgentOptions } from '../agent.ts';

const live: Agent[] = [];
const clicked: string[] = [];
afterEach(() => {
  live.splice(0).forEach((agent) => agent.destroy());
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
  clicked.length = 0;
});

const agentOf = (options: AgentOptions = {}) => {
  const agent = createAgent({ announce: false, trusted: () => true, ...options });
  live.push(agent);
  return agent;
};
const tick = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 0)));

// Test fixture names, not product copy.
const PROD = 'Delete prod';
const PLAN = 'Plan';
const NEXT = 'Next';

function Page({ onPlan }: { onPlan?: () => void }) {
  return (
    <div data-sdk-pattern="card-stack">
      <button type="button" data-agent-confirm={PROD} aria-label={PROD} onClick={() => clicked.push(PROD)}>
        {PROD}
      </button>
      <button
        type="button"
        onClick={() => {
          clicked.push(PLAN);
          onPlan?.();
        }}
      >
        {PLAN}
      </button>
      <button type="button" onClick={() => clicked.push(NEXT)}>
        {NEXT}
      </button>
    </div>
  );
}

describe('XJ-10: after destroy() nothing runs', () => {
  it('a confirm that resolves true after destroy() runs nothing, and its signal aborted (failed before: it deleted prod)', async () => {
    render(<Page />);
    let answer!: (ok: boolean) => void;
    let signal: AbortSignal | undefined;
    const agent = agentOf({
      confirm: (_approval, context) => {
        signal = context.signal;
        return new Promise<boolean>((resolve) => {
          answer = resolve;
        });
      },
    });
    const pending = agent.act({ steps: [{ ref: PROD, action: 'press' }] });
    await tick();
    expect(signal?.aborted).toBe(false);
    agent.destroy();
    expect(signal?.aborted).toBe(true);
    answer(true);
    const result = await pending;
    expect(result.ok).toBe(false);
    expect(result.steps[0]?.error).toMatch(/canceled/);
    expect(clicked).toEqual([]);
  });

  it('an allow that resolves true after destroy() runs nothing (failed before: it pressed Plan)', async () => {
    render(<Page />);
    let answer!: (ok: boolean) => void;
    let signal: AbortSignal | undefined;
    const agent = agentOf({
      allow: (_action, context) => {
        signal = context.signal;
        return new Promise<boolean>((resolve) => {
          answer = resolve;
        });
      },
    });
    const pending = agent.act({ steps: [{ ref: PLAN, action: 'press' }] });
    await tick();
    agent.destroy();
    expect(signal?.aborted).toBe(true);
    answer(true);
    expect((await pending).ok).toBe(false);
    expect(clicked).toEqual([]);
  });

  it('a multi-step act stops between steps when destroy() runs during a step (failed before: it pressed Next)', async () => {
    let agent!: Agent;
    // Pressing Plan closes the page, which destroys the agent; the second step must not run.
    render(<Page onPlan={() => agent.destroy()} />);
    agent = agentOf();
    const result = await agent.act({ steps: [{ ref: PLAN, action: 'press' }, { ref: NEXT, action: 'press' }] });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/destroyed/);
    expect(result.steps).toHaveLength(1);
    expect(clicked).toEqual([PLAN]);
  });

  it('an act queued behind a waiting step runs nothing after destroy() (guard)', async () => {
    render(<Page />);
    const agent = agentOf();
    const first = agent.act({ steps: [{ ref: PROD, action: 'press' }] });
    const second = agent.act({ steps: [{ ref: NEXT, action: 'press' }] });
    await tick();
    expect(agent.approvals()).toHaveLength(1);
    agent.destroy();
    expect((await first).ok).toBe(false);
    expect((await second).ok).toBe(false);
    expect(clicked).toEqual([]);
  });
});

describe('XH-01 rest: a throwing destructive or root rule resolves with ok: false', () => {
  const boom = () => {
    throw new Error('boom');
  };

  it('options.destructive that throws (failed before: act() rejected)', async () => {
    render(<Page />);
    const result = await agentOf({ destructive: boom }).act({ steps: [{ ref: PLAN, action: 'press' }] });
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/boom/) });
    expect(clicked).toEqual([]);
  });

  it('options.root that throws (failed before: act() rejected)', async () => {
    render(<Page />);
    const result = await agentOf({ root: boom }).act({ steps: [{ ref: PLAN, action: 'press' }] });
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/boom/) });
    expect(clicked).toEqual([]);
  });
});

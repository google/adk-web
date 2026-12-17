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

// The history and agent demos on the SDK gallery, driven with the testing kit's input helpers.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { resetInputTracking } from '../../kernel/inputSource.ts';
import { demo as agentDemo } from '../../../gallery/demos/agent.demo.tsx';
import { demo as historyDemo } from '../../../gallery/demos/history.demo.tsx';
import { pointer, press, type StepRunner } from '../../../testing/input.ts';

const run: StepRunner = async (step) => {
  await act(step);
};
const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  resetInputTracking();
});

describe('history demo', () => {
  it('records a keyboard reorder and a pointer selection, and undoes and redoes them', async () => {
    const { container } = render(<historyDemo.Component />);
    const steps = () => [...container.querySelectorAll('[data-sdk-part="history-demo-step"] > span')].map((el) => el.textContent);
    const entries = () => [...container.querySelectorAll('[data-sdk-part="history-demo-entries"] li')].map((li) => li.textContent);
    const grip = container.querySelector('[data-sdk-part="history-demo-grip"]') as HTMLElement;
    act(() => grip.focus());
    await press(document, 'ArrowDown', run);
    await wait(50);
    expect(steps()).toEqual(['Plan', 'Intake', 'Search', 'Review']);
    const tokyo = [...container.querySelectorAll('[role="option"]')].find((el) => el.textContent === 'Tokyo') as HTMLElement;
    await pointer(tokyo, {}, run);
    expect(entries()).toEqual(['You set Pipeline steps to Plan, Intake, Search, Review', 'You set Region to Tokyo']);
    const undo = container.querySelector('#sdk-demo-history-undo') as HTMLElement;
    await pointer(undo, {}, run);
    await pointer(undo, {}, run);
    expect(steps()).toEqual(['Intake', 'Plan', 'Search', 'Review']);
    expect(container.querySelector('[role="option"][aria-selected="true"]')?.textContent).toBe('Iowa');
    expect(container.querySelectorAll('[data-undone]')).toHaveLength(2);
    await pointer(container.querySelector('#sdk-demo-history-redo') as HTMLElement, {}, run);
    expect(steps()).toEqual(['Plan', 'Intake', 'Search', 'Review']);
  });
});

describe('agent demo', () => {
  it('lists the page’s tools, stages and reverts a change, and holds the delete for a person', async () => {
    const { container } = render(<agentDemo.Component />);
    await wait(0);
    const tools = [...container.querySelectorAll('[data-sdk-part="agent-demo-tools"] li')].map((li) => li.textContent);
    expect(tools.some((t) => t?.startsWith('Delete agent: press'))).toBe(true);
    expect(tools.some((t) => t?.startsWith('Display name: setValue'))).toBe(true);
    expect(tools.some((t) => t?.includes('Approve') || t?.includes('Ask it'))).toBe(false);

    await pointer(container.querySelector('#sdk-demo-agent-stage') as HTMLElement, {}, run);
    await wait(80);
    expect(container.querySelector('[role="option"][aria-selected="true"]')?.textContent).toBe('Scale');
    await pointer(container.querySelector('#sdk-demo-agent-revert') as HTMLElement, {}, run);
    await wait(80);
    expect(container.querySelector('[role="option"][aria-selected="true"]')?.textContent).toBe('Starter');

    await pointer(container.querySelector('#sdk-demo-agent-ask-delete') as HTMLElement, {}, run);
    await wait(40);
    expect(container.querySelector('[data-sdk-part="agent-demo-approval"]')).not.toBeNull();
    // jsdom events are untrusted, like a script's click: Approve leaves the step waiting and the page as it was.
    await pointer(container.querySelector('[id^="sdk-demo-agent-approve-"]') as HTMLElement, {}, run);
    await wait(40);
    expect(container.querySelector('[data-sdk-part="agent-demo-delete"]')).not.toBeNull();
    await pointer(container.querySelector('[id^="sdk-demo-agent-deny-"]') as HTMLElement, {}, run);
    await wait(40);
    expect(container.querySelector('[data-sdk-part="agent-demo-approval"]')).toBeNull();
    expect(container.querySelector('[data-sdk-part="agent-demo-log"]')?.textContent).toMatch(/Stopped: Needs a person/);
  });
});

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

// An SDK hover card (`createPopup` with `hoverCardPreset`) joins the page's one hover slot: `holdsHoverTarget` matches
// only nodes inside its portaled card surface (never triggers inside its page anchor),
// while `anchor` still lets a scroll keep the arrival for reopen.
import React from 'react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { hoverOpen } from '../../../testing/patterns/tooltip.ts';
import type { RuleContext } from '../../../testing/engine.ts';
import { usePopup } from '../../../react/usePopup.ts';
import { holdsHoverTarget, resetHoverForTests } from '../hover.ts';
import { hoverCardPreset } from '../presets.ts';

// Test fixtures, not product copy.
const T = { title: 'Spend', value: '$3.38', elsewhere: 'elsewhere' };
const run = (step: () => Promise<void>) => act(step);
const ctx = (): RuleContext =>
  ({
    doc: document,
    options: { run },
    settle: () => act(async () => {}),
    step: async (fn: () => void) => {
      await act(async () => fn());
    },
  }) as unknown as RuleContext;

const Card: React.FC = () => {
  const popup = usePopup(hoverCardPreset, {});
  return (
    <>
      <span {...popup.props('trigger')} data-t="">
        <span data-tip-trigger="">{T.value}</span>
      </span>
      <span data-elsewhere="">{T.elsewhere}</span>
      {popup.mounted &&
        createPortal(
          <div {...popup.props('content')} data-c="">
            <h2 {...popup.props('title')}>{T.title}</h2>
          </div>,
          document.body,
        )}
    </>
  );
};

beforeEach(() => resetHoverForTests());
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('SDK hover card in the one hover slot', () => {
  it('holds only nodes inside its portaled content, not triggers inside its page anchor or elsewhere', async () => {
    render(<Card />);
    const trigger = document.querySelector<HTMLElement>('[data-t]')!;
    await hoverOpen(ctx(), trigger);
    expect(document.querySelector('[data-c]')).not.toBeNull();
    expect(holdsHoverTarget(document.querySelector('[data-c] h2'))).toBe(true);
    expect(holdsHoverTarget(document.querySelector('[data-tip-trigger]'))).toBe(false);
    expect(holdsHoverTarget(document.querySelector('[data-elsewhere]'))).toBe(false);
  });
});

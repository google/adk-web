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

// checkPattern's menu rules against the exemplar menu button (all pass), a broken menu (named rules fail) and a
// menu whose exit animation keeps it in the page (closing counts as closed). Also checkTreatment.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MenuButtonDemo } from '../../gallery/demos/menuButton.demo.tsx';
import { checkPattern, supportedPatterns } from '../checkPattern.ts';
import { isShown } from '../aria.ts';
import { formatReport } from '../engine.ts';
import { press } from '../input.ts';
import { checkTreatment, type TreatmentContract } from '../treatment.ts';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

async function openDemoMenu() {
  render(<MenuButtonDemo />);
  const trigger = screen.getByRole('button', { name: 'Agent actions' });
  await act(async () => trigger.focus());
  await press(document, 'Enter', run);
  return trigger;
}

describe('checkPattern("menu")', () => {
  it('lists the patterns it supports', () => {
    expect(supportedPatterns()).toContain('menu');
  });

  it('passes every rule on the exemplar menu button built from the SDK', async () => {
    await openDemoMenu();
    const report = await checkPattern(document.body, 'menu', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.map((result) => result.id)).toEqual([
      'menu/open',
      'menu/trigger-wiring',
      'menu/name',
      'menu/items',
      'menu/references',
      'menu/focus-inside',
      'menu/one-tab-stop',
      'menu/arrow-keys',
      'menu/home-end',
      'menu/typeahead',
      'menu/disabled-items',
      'menu/submenu',
      'menu/escape-closes',
      'menu/tab-closes',
      'menu/enter-activates',
      'menu/focus-kept',
    ]);
    expect(report.results.every((result) => result.status === 'pass')).toBe(true);
  });

  it('names the rules a hand-rolled menu breaks', async () => {
    document.body.innerHTML = `
      <button id="t" aria-haspopup="menu" aria-expanded="true" aria-controls="m">Actions</button>
      <div role="menu" id="m" aria-describedby="missing"><button>One</button><button>Two</button></div>`;
    (document.getElementById('t') as HTMLElement).focus();
    const report = await checkPattern(document.body, 'menu');
    const failed = report.failures.map((result) => result.id);
    expect(failed).toEqual(expect.arrayContaining(['menu/name', 'menu/items', 'menu/references', 'menu/focus-inside']));
    const items = report.failures.find((result) => result.id === 'menu/items');
    expect(items?.pass).toBe(false);
    expect(items?.message).toMatch(/menuitem/);
    expect(report.results.find((result) => result.id === 'menu/arrow-keys')?.status).toBe('skip');
    await expect(checkPattern(document.body, 'menu', { throwOnFailure: true })).rejects.toThrow(/menu\/name/);
  });

  it('reads a menu that is still animating out as closed, and moves focus in when it reopens mid-exit', async () => {
    // An exit animation that has not finished (jsdom has none): presence holds `closing`, the element stays.
    Object.defineProperty(Element.prototype, 'getAnimations', {
      configurable: true,
      value: () => [{ finished: new Promise(() => {}) }],
    });
    try {
      await openDemoMenu();
      const menu = screen.getByRole('menu');
      await press(document, 'Escape', run);
      expect(menu.isConnected).toBe(true);
      expect(menu.getAttribute('data-state')).toBe('closing');
      expect(menu.hasAttribute('inert')).toBe(true);
      expect(isShown(menu)).toBe(false);
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Agent actions' }));
      expect(screen.getByRole('button', { name: 'Agent actions' }).getAttribute('aria-expanded')).toBe('false');
      // Reopened during its exit, the same element stays mounted and focus still moves in.
      await press(document, 'Enter', run);
      expect(screen.getByRole('menu')).toBe(menu);
      expect(menu.getAttribute('data-state')).toBe('open');
      expect(menu.contains(document.activeElement)).toBe(true);
    } finally {
      delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
    }
  });

  it('refuses a pattern it does not have', async () => {
    await expect(checkPattern(document.body, 'carousel')).rejects.toThrow(/no "carousel" pattern/);
  });
});

describe('checkTreatment', () => {
  const contract: TreatmentContract = {
    pattern: 'connected-cards',
    parts: {
      root: [{ kind: 'class', includes: 'gap-[4px]', why: '[connected-columns] 4px seam' }],
      card: [
        { kind: 'attr', name: 'data-state', expect: /^(open|closed)$/, why: 'presence attributes' },
        { kind: 'css', property: 'border-radius', expect: '8px', jsdom: true, why: '[connected-columns] small inner corners' },
        { kind: 'css', property: 'row-gap', expect: '4px', why: 'computed in a browser only' },
      ],
    },
  };

  it('passes, fails and skips facts per part, with ids and reasons', () => {
    document.body.innerHTML = `
      <div data-sdk-pattern="connected-cards" class="grid gap-[4px]">
        <div data-sdk-part="connected-cards-card" data-state="open" style="border-radius: 8px"></div>
        <div data-sdk-part="connected-cards-card" data-state="open" style="border-radius: 24px"></div>
      </div>`;
    const report = checkTreatment(document.body, contract);
    const byId = Object.fromEntries(report.results.map((result) => [result.id, result]));
    expect(byId['connected-cards/root/class:gap-[4px]']?.status).toBe('pass');
    expect(byId['connected-cards/card/data-state']?.status).toBe('pass');
    expect(byId['connected-cards/card/border-radius']?.status).toBe('fail');
    expect(byId['connected-cards/card/border-radius']?.message).toMatch(/24px.*small inner corners/);
    expect(byId['connected-cards/card/row-gap']?.status).toBe('skip');
    expect(report.passed).toBe(false);
  });

  it('fails a missing part', () => {
    document.body.innerHTML = '<div data-sdk-pattern="connected-cards" class="gap-[4px]"></div>';
    const report = checkTreatment(document.body, contract);
    expect(report.failures.map((result) => result.id)).toContain('connected-cards/card/data-state');
  });
});

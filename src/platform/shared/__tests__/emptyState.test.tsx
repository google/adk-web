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

// Guards the scene of every empty-state experience (`AdkEmptyState` draws through `AccEmptyState`, with no card,
// fill or border: the scene, the title, one muted line, then the action or command slot, centred as one block). Every
// call site names its scene and its scope.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { readSource, sourcePaths } from '../../../../test/sourceIndex.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { ACC_CARD_SURFACE } from '../../../ui/shared/card.ts';
import { ACC_SCENE_NAMES } from '../../../ui/shared/illustration/scenes.tsx';
import { EmptyState } from '../PageFrame.tsx';
import { ACC_HV2_COPY_COMMAND, ADK_NAV_LOGS, ADK_SESSIONS_V2_EMPTY_COMMAND } from '../../../copy.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

afterEach(cleanup);

/** The anatomy: scene, header, body, then one CTA container, centred, on no card of its own. */
function expectEmptyAnatomy(root: HTMLElement, scope: 'page' | 'section') {
  expect(root.getAttribute('data-acc-empty')).toBe(scope);
  const kids = [...root.children] as HTMLElement[];
  expect(kids.map((k) => k.tagName.toLowerCase())).toEqual(['svg', 'p', 'p', 'div']);
  const [scene, title, sentence, actions] = kids;
  expect(scene.getAttribute('aria-hidden')).toBe('true');
  expect([scene.getAttribute('width'), scene.getAttribute('height')]).toEqual(scope === 'page' ? ['200', '160'] : ['120', '96']);
  expect(title.className).toMatch(scope === 'page' ? /\bheadline-small\b/ : /\bbody-medium-emphasized\b/);
  expect(sentence.className).toMatch(scope === 'page' ? /\bbody-medium\b.*text-ui-on-surface-variant|text-ui-on-surface-variant.*\bbody-medium\b/ : /\bbody-small\b/);
  expect(sentence.className).toContain(scope === 'page' ? 'max-w-[820px]' : 'max-w-[680px]');
  expect(sentence.className).not.toMatch(/\b(line-clamp-|max-w-\[420px\]|text-pretty)\b/);
  expect(actions.hasAttribute('data-acc-empty-actions')).toBe(true);
  expect(actions.children.length).toBe(1);
  expect(root.className).toMatch(/\bitems-center\b/);
  expect(root.className).toMatch(/\btext-center\b/);
  expect(root.className).not.toMatch(/\b(bg-|ring-|border|rounded-|shadow)/);
  expect(root.closest(`.${ACC_CARD_SURFACE.split(' ')[0]}`)).toBeNull();
}

describe('AdkEmptyState', () => {
  it('page scope: the 200 by 160 scene, Headline S, Body M muted, then the tonal action, centred with no card', () => {
    render(<EmptyState id="e" scene="datasets" scope="page" title={ADK_NAV_LOGS} body={ADK_NAV_LOGS} action={{ label: ADK_NAV_LOGS, onClick: () => {} }} nested />);
    expectEmptyAnatomy(document.getElementById('e')!, 'page');
    const button = document.getElementById('e-action')!;
    expect(button.className).toMatch(/!bg-ui-on-surface-low/);
    expect(document.getElementById('e')!.querySelector('svg')!.getAttribute('data-acc-scene')).toBe('datasets');
  });

  it('uses the accent button at page scope when `action.accent` is set', () => {
    render(<EmptyState id="e" scene="connect" scope="page" title={ADK_NAV_LOGS} body={ADK_NAV_LOGS} action={{ label: ADK_NAV_LOGS, onClick: () => {}, accent: true }} nested />);
    expectEmptyAnatomy(document.getElementById('e')!, 'page');
    expect(document.getElementById('e-action')!.className).toContain('bg-ui-accent');
  });

  it('renders an explicit interactive Copy command pill button on tonal fill, hugging its command width', () => {
    render(
      <ThemeProvider>
        <EmptyState id="e" scene="agents" scope="page" title={ADK_NAV_LOGS} body={ADK_NAV_LOGS} command={ADK_SESSIONS_V2_EMPTY_COMMAND} nested />
      </ThemeProvider>,
    );
    const root = document.getElementById('e')!;
    expectEmptyAnatomy(root, 'page');
    const row = document.getElementById('e-command')!;
    const btn = document.getElementById('e-command-copy')!;
    expect(btn.tagName).toBe('BUTTON');
    expect(btn.className).toContain('bg-ui-on-surface-low');
    expect(btn.textContent).toContain(ACC_HV2_COPY_COMMAND);
    expect(btn.querySelector('code')?.textContent).toBe(ADK_SESSIONS_V2_EMPTY_COMMAND);
    expect(row.className).toContain('w-fit');
    expect(row.className).not.toContain('w-[420px]');
    expect(row.closest('[data-acc-empty-actions]')).not.toBeNull();
  });
});

describe('every empty-state experience is the one streamlined, actionable anatomy (census, `[empty states]`)', () => {
  const files = sourcePaths(ROOT, { ext: /\.tsx?$/ });
  const rel = (abs: string) => path.relative(ROOT, abs).split(path.sep).join('/');

  const emptyStateTags = (src: string): string[] => {
    const tags: string[] = [];
    for (let at = src.indexOf('<EmptyState'); at >= 0; at = src.indexOf('<EmptyState', at + 1)) {
      if (/[A-Za-z0-9_]/.test(src[at + '<EmptyState'.length] ?? '')) continue;
      let depth = 0;
      let j = at + '<EmptyState'.length;
      for (; j < src.length; j++) {
        const c = src[j];
        if (c === '{') depth++;
        else if (c === '}') depth--;
        else if (depth === 0 && c === '>') break;
      }
      tags.push(src.slice(at, j));
    }
    return tags;
  };

  it('every AdkEmptyState call names a scene, scope, header, body, and exactly one CTA (action, command, or slot), with zero glyphs', () => {
    let calls = 0;
    let surfaces = 0;
    const drift: string[] = [];
    for (const f of files) {
      const pathRel = rel(f);
      if (!pathRel.endsWith('.tsx')) continue;
      // AsyncSurface forwards typed AsyncSurfaceEmpty props directly to <EmptyState>; TypeScript enforces scene/scope/CTA.
      if (pathRel === 'platform/asyncState/AsyncSurface.tsx') continue;
      const src = readSource(f);
      surfaces += (src.match(/<AsyncSurface\b/g) ?? []).length;
      for (const tag of emptyStateTags(src)) {
        calls++;
        const scenes = [...tag.matchAll(/'([a-z]+)'|scene="([a-z]+)"/g)].map((m) => m[1] ?? m[2]).filter((n) => (ACC_SCENE_NAMES as readonly string[]).includes(n));
        if (!/\sscene=/.test(tag) || !scenes.length) drift.push(`${pathRel}: no scene`);
        if (!/\sscope=/.test(tag)) drift.push(`${pathRel}: no scope`);
        if (!/\stitle=/.test(tag)) drift.push(`${pathRel}: no title`);
        if (!/\sbody=/.test(tag)) drift.push(`${pathRel}: missing body`);
        const hasAction = /\saction=/.test(tag);
        const hasCommand = /\scommand=/.test(tag);
        const hasSlot = /\sslot=/.test(tag);
        const ctaCount = Number(hasAction) + Number(hasCommand) + Number(hasSlot);
        if (ctaCount === 0) drift.push(`${pathRel}: not actionable (missing action/command/slot)`);
        if (ctaCount > 1) drift.push(`${pathRel}: multiple CTAs (${tag.slice(0, 80)})`);
        if (/\sicon[=:]/.test(tag)) drift.push(`${pathRel}: a glyph`);
      }
    }
    expect(drift).toEqual([]);
    expect(calls).toBeGreaterThan(0);
    expect(calls + surfaces).toBeGreaterThanOrEqual(30);
  });

  it('retires AdkGetStarted and multi-card `<ol>` empty-state lists across the codebase', () => {
    const offenders: string[] = [];
    for (const f of files) {
      const src = readSource(f);
      if (/\bAdkGetStarted\b|\bAdkGetStartedStep\b|data-adk-get-started/.test(src)) {
        offenders.push(rel(f));
      }
    }
    expect(offenders).toEqual([]);
  });

  it('AdkEmptyState hands everything to AccEmptyState with no card wrapper', () => {
    const emptyState = readSource(path.join(ROOT, 'platform/shared/EmptyState.tsx'));
    const owner = emptyState.slice(emptyState.indexOf('export const EmptyState'));
    // The adapter hands to the SDK empty-state pattern, which hands to the illustration.
    expect(owner).toMatch(/<EmptyStatePattern\b/);
    expect(owner).not.toMatch(/\bACC_CARD\b|AdkStateFrame|ACC_EMPTY_/);
    const pattern = readSource(path.join(ROOT, 'sdk/patterns/empty-state/EmptyState.tsx'));
    const lockup = pattern.slice(pattern.indexOf('export const EmptyState'));
    expect(lockup).toMatch(/<EmptyStateIllustration\b/);
    expect(lockup).not.toMatch(/\bACC_CARD\b|SectionCard|ACC_EMPTY_/);
  });

  it('gives Monitoring, Traces, Playground Event and Overview unregistered agent distinct scenes (`[unique tab scenes]`)', () => {
    const read = (f: string) => readSource(path.join(ROOT, f));
    expect(read('features/monitoring/MonitoringView.tsx')).toMatch(/<OperateGate[^>]*\bscene="monitoring"/);
    expect(read('features/monitoring/MonitoringView.tsx')).toMatch(/<AsyncSurface[\s\S]*?id:\s*`\$\{ID\}-unmeasured`,[\s\S]*?\bscene:\s*'monitoring'/);
    expect(read('features/playground/canvas/EventTab.tsx')).toMatch(/<CanvasEmpty[^>]*\bscene="event"/);
    expect(read('features/playground/canvas/EventsTab.tsx')).toMatch(/<CanvasEmpty[^>]*\bscene="events"/);
    expect(read('features/playground/canvas/TraceTab.tsx')).toMatch(/<CanvasEmpty[^>]*\bscene="traces"/);
    expect(read('features/agent/overview/AgentOverviewPage.tsx')).toMatch(/<AsyncSurface[\s\S]*?\bscene:\s*'registry'/);
    expect(read('features/deployments/DeploymentsView.tsx')).toMatch(/<AsyncSurface[\s\S]*?\bscene:\s*'deployments'/);
  });
});

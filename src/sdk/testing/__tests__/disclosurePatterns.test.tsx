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

// checkPattern's disclosure and accordion rules: every rule passes on the gallery demo built on usePanel, and named
// rules fail on hand-rolled markup that breaks them.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { DisclosureDemo } from '../../gallery/demos/disclosure.demo.tsx';
import { checkPattern, supportedPatterns } from '../checkPattern.ts';
import { formatReport } from '../engine.ts';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const part = (name: string) => document.querySelector(`[data-sdk-part="${name}"]`) as HTMLElement;

describe('checkPattern("disclosure")', () => {
  it('is registered by its file, with accordion', () => {
    expect(supportedPatterns()).toEqual(expect.arrayContaining(['disclosure', 'accordion']));
  });

  it('passes every rule on the usePanel disclosure in the gallery demo', async () => {
    render(<DisclosureDemo />);
    const report = await checkPattern(part('disclosure-demo-single'), 'disclosure', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.map((result) => result.id)).toEqual([
      'disclosure/button',
      'disclosure/role',
      'disclosure/name',
      'disclosure/expanded',
      'disclosure/controls',
      'disclosure/panel-follows',
      'disclosure/enter-toggles',
      'disclosure/space-toggles',
      'disclosure/disabled',
      'disclosure/focus-kept',
    ]);
    // The demo's single disclosure has no disabled button.
    expect(report.results.find((result) => result.id === 'disclosure/disabled')?.status).toBe('skip');
  });

  it('names the rules a hand-rolled disclosure breaks: a div toggle, no name, a bad value, no panel, a panel that ignores the state', async () => {
    document.body.innerHTML = `
      <div id="root">
        <div id="a" aria-expanded="yes" tabindex="0"></div>
        <button id="b" aria-expanded="false" aria-controls="p">More</button>
        <div id="p">Always shown</div>
      </div>`;
    const report = await checkPattern(document.getElementById('root') as HTMLElement, 'disclosure');
    const failed = report.failures.map((result) => result.id);
    expect(failed).toEqual(expect.arrayContaining(['disclosure/role', 'disclosure/name', 'disclosure/expanded', 'disclosure/controls', 'disclosure/panel-follows']));
  });

  it('fails enter-toggles when Enter does nothing', async () => {
    document.body.innerHTML = `
      <div id="root"><button id="b" aria-expanded="false" aria-controls="p">More</button><div id="p" hidden>Body</div></div>`;
    const report = await checkPattern(document.getElementById('root') as HTMLElement, 'disclosure');
    expect(report.failures.map((result) => result.id)).toEqual(expect.arrayContaining(['disclosure/enter-toggles', 'disclosure/space-toggles']));
  });

  it('leaves popup triggers to their own patterns', async () => {
    document.body.innerHTML = `<div id="root"><button aria-haspopup="menu" aria-expanded="false">Actions</button></div>`;
    const report = await checkPattern(document.getElementById('root') as HTMLElement, 'disclosure');
    expect(report.failures.map((result) => result.id)).toEqual(['disclosure/button']);
  });
});

describe('checkPattern("accordion")', () => {
  it('passes every rule on the controlled accordion in the gallery demo, its disabled header included', async () => {
    render(<DisclosureDemo />);
    const report = await checkPattern(part('disclosure-demo-accordion'), 'accordion', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(report.results.map((result) => result.id)).toEqual([
      'accordion/headers',
      'accordion/in-heading',
      'accordion/role',
      'accordion/expanded',
      'accordion/controls',
      'accordion/region-label',
      'accordion/panel-follows',
      'accordion/enter-toggles',
      'accordion/space-toggles',
      'accordion/disabled-header',
      'accordion/focus-kept',
    ]);
    expect(report.results.every((result) => result.status === 'pass')).toBe(true);
  });

  it('puts every header back after its key checks, so a one-open accordion ends as it started', async () => {
    render(<DisclosureDemo />);
    const root = part('disclosure-demo-accordion');
    const before = [...root.querySelectorAll('button')].map((el) => el.getAttribute('aria-expanded'));
    await checkPattern(root, 'accordion', { run });
    expect([...root.querySelectorAll('button')].map((el) => el.getAttribute('aria-expanded'))).toEqual(before);
  });

  it('names the rules a hand-rolled accordion breaks: no heading, a second control in the heading, an unlabelled region', async () => {
    document.body.innerHTML = `
      <div id="root">
        <button id="h1" aria-expanded="true" aria-controls="p1">One</button>
        <section id="p1" role="region">Body one</section>
        <div role="heading"><button id="h2" aria-expanded="false" aria-controls="p2">Two</button><button>Edit</button></div>
        <section id="p2" hidden>Body two</section>
      </div>`;
    const report = await checkPattern(document.getElementById('root') as HTMLElement, 'accordion');
    const failed = report.failures.map((result) => result.id);
    expect(failed).toEqual(expect.arrayContaining(['accordion/in-heading', 'accordion/region-label']));
    const inHeading = report.failures.find((result) => result.id === 'accordion/in-heading');
    expect(inHeading?.message).toMatch(/aria-level/);
    expect(inHeading?.message).toMatch(/only element/);
  });
});

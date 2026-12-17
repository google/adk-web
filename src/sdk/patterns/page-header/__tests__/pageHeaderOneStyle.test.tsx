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

// One header style and no page lead as facts of the page header's
// contract, with and without an object page's lockup: the lockup's byline sits in the lockup,
// right after the h1, and is that form's own line; any other line under the title is a lead and fails.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { PageHeaderColumn } from '../PageHeader.tsx';
import { pageHeaderColumnTreatment } from '../treatment.ts';
import { checkTreatment } from '../../../testing/treatment.ts';

// Test fixtures, not product copy.
const T = { title: 'Data sources', scope: ' · demo-project', lead: 'Check which services back your metrics.', byline: 'Example Labs · Finds slow agents' };
const fails = (container: HTMLElement) =>
  checkTreatment(container, pageHeaderColumnTreatment)
    .failures.map((f) => f.message)
    .join('\n');

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('one header style, no page lead', () => {
  it('passes a title with its scope in the title type (PageFrame’s scope span has no class)', () => {
    const { container } = render(<PageHeaderColumn end={null} title={<>{T.title}<span data-adk-page-scope="">{T.scope}</span></>} />);
    expect(fails(container)).toBe('');
  });

  it('fails a scope in muted ink or in a type role of its own', () => {
    const { container } = render(<PageHeaderColumn end={null} title={<>{T.title}<span className="body-small text-ui-on-surface-variant">{T.scope}</span></>} />);
    expect(fails(container)).toContain('[one header style]');
  });

  it('fails a lead line under the title', () => {
    const { container } = render(<PageHeaderColumn end={null} title={T.title} />);
    const lead = document.createElement('p');
    lead.className = 'body-medium text-ui-on-surface-variant';
    lead.textContent = T.lead;
    container.querySelector('[data-sdk-pattern="page-header"]')!.appendChild(lead);
    expect(fails(container)).toContain('[no page lead]');
  });

  it('passes an object page lockup: the byline is the lockup’s own line, right after the h1', () => {
    const { container } = render(<PageHeaderColumn end={null} title={T.title} lockup={{ media: <span className="size-16" />, byline: T.byline }} />);
    expect(container.querySelector('[data-sdk-part="page-header-byline"]')?.textContent).toBe(T.byline);
    expect(fails(container)).toBe('');
  });

  it('fails a byline outside a lockup, or a second line under a lockup', () => {
    const { container } = render(<PageHeaderColumn end={null} title={T.title} lockup={{ media: <span className="size-16" />, byline: T.byline }} />);
    const extra = document.createElement('p');
    extra.className = 'body-medium text-ui-on-surface-variant';
    extra.textContent = T.lead;
    container.querySelector('[data-sdk-part="page-header-byline"]')!.after(extra);
    expect(fails(container)).toContain('[no page lead]');
    extra.remove();

    const stray = document.createElement('p');
    stray.setAttribute('data-sdk-part', 'page-header-byline');
    stray.textContent = T.byline;
    container.querySelector('[data-sdk-part="page-header-row"]')!.appendChild(stray);
    expect(fails(container)).toContain('[no page lead]');
  });
});

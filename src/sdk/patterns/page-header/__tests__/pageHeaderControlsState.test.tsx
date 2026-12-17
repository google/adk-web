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

// The no-page-lead rule speaks for lines under the title, not for the controls cluster at the title
// line's end (`PageFrameHeader`, `data-adk-header-controls`): an agent's extension page says "Filtered to <agent>" with
// Clear there, the page's filter state. The browser audit of every plain screen read that readout as a lead;
// the same line moved under the title, or onto the row outside the cluster, still fails.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { PageHeaderColumn } from '../PageHeader.tsx';
import { pageHeaderColumnTreatment } from '../treatment.ts';
import { checkTreatment } from '../../../testing/treatment.ts';

// Test fixtures, not product copy.
const T = { title: 'Gateway', filter: 'Filtered to promo-triage', clear: 'Clear' };

const fails = (container: HTMLElement) =>
  checkTreatment(container, pageHeaderColumnTreatment)
    .failures.map((f) => f.message)
    .join('\n');
const readout = () => (
  <span data-test="readout" className="flex items-center gap-1 body-small text-ui-on-surface-variant">
    {T.filter}
    <button type="button">{T.clear}</button>
  </span>
);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('no page lead: the controls cluster at the line’s end holds state, not a lead', () => {
  it('passes a filter readout with its Clear in the controls cluster', () => {
    const { container } = render(<PageHeaderColumn title={T.title} end={<div data-adk-header-controls="">{readout()}</div>} />);
    expect(fails(container)).toBe('');
  });

  it('fails the same readout on the title row outside the cluster', () => {
    const { container } = render(<PageHeaderColumn title={T.title} end={readout()} />);
    expect(fails(container)).toContain('[no page lead]');
  });

  it('fails the same readout under the title', () => {
    const { container } = render(<PageHeaderColumn end={null} title={T.title} />);
    const line = document.createElement('p');
    line.className = 'body-small text-ui-on-surface-variant';
    line.textContent = T.filter;
    container.querySelector('[data-sdk-pattern="page-header"]')!.appendChild(line);
    expect(fails(container)).toContain('[no page lead]');
  });
});

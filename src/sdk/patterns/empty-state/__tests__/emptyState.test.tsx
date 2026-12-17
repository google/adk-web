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

// The empty-state pattern: one lockup on the ground with exactly one call to action, the parts named for the
// census, and the one-line look inside a card or a filtered table.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { EmptyLine, EmptyState, type EmptyStatePatternProps } from '../EmptyState.tsx';
import { emptyBannerTreatment, emptyLineTreatment, emptyStateTreatment } from '../treatment.ts';
import { checkTreatment } from '../../../testing/treatment.ts';
import { EmptyStateIllustration } from '../../../../ui/shared/illustration/EmptyStateIllustration.tsx';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Test fixtures, not product copy.
const T = { title: 'No runs yet', body: 'Run an evaluation to compare.', action: 'Run an evaluation', line: 'No runs match.' };

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('the empty-state pattern', () => {
  it('draws the lockup with its parts named and meets its treatment contract', () => {
    const { container } = render(<EmptyState id="e" scope="page" scene="traces" title={T.title} body={T.body} action={{ label: T.action, onClick: () => {} }} />);
    for (const part of ['lockup', 'title', 'body', 'actions']) {
      expect(container.querySelector(`[data-sdk-part="empty-state-${part}"]`), part).not.toBeNull();
    }
    const report = checkTreatment(container, emptyStateTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
  });

  it('keeps its part names when a re-render replaces the lockup (FT-14: they were named once at mount)', () => {
    const { container, rerender } = render(<EmptyState id="e" scope="page" scene="traces" title={T.title} body={T.body} action={{ label: T.action, onClick: () => {} }} />);
    rerender(<EmptyState id="e2" scope="section" scene="traces" title={T.line} body={T.body} slot={<button type="button">{T.action}</button>} />);
    for (const part of ['lockup', 'title', 'body', 'actions']) {
      expect(container.querySelector(`[data-sdk-part="empty-state-${part}"]`), part).not.toBeNull();
    }
    expect(container.querySelector('[data-sdk-part="empty-state-title"]')!.textContent).toBe(T.line);
  });

  it('has exactly one call to action', () => {
    const onClick = vi.fn();
    render(<EmptyState id="e" scope="section" scene="traces" title={T.title} body={T.body} action={{ label: T.action, onClick }} />);
    const actions = document.querySelector('[data-sdk-part="empty-state-actions"]')!;
    expect(actions.querySelectorAll('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: T.action }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('takes a slot element in place of the action, and refuses none at all (types)', () => {
    render(<EmptyState id="e" scope="section" scene="traces" title={T.title} body={T.body} slot={<button type="button">{T.action}</button>} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    // @ts-expect-error a lockup with no call to action does not compile
    const none: EmptyStatePatternProps = { id: 'x', scope: 'page', scene: 'traces', title: T.title, body: T.body };
    // @ts-expect-error null is no call to action
    const nothing: EmptyStatePatternProps = { id: 'x', scope: 'page', scene: 'traces', title: T.title, body: T.body, slot: null };
    expect([none, nothing]).toHaveLength(2);
  });

  it('inside a card or a filtered table: one muted line, no scene, title or lockup', () => {
    const { container } = render(<EmptyLine id="l" text={T.line} />);
    expect(container.querySelector('[data-acc-empty]')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
    const report = checkTreatment(container, emptyLineTreatment);
    expect(report.failures).toEqual([]);
  });

  it('banner variant: horizontal inline banner with mini spot, title, body, one CTA, and its own contract', () => {
    const onClick = vi.fn();
    const { container } = render(
      <EmptyState
        id="eb"
        scope="section"
        variant="banner"
        scene="traces"
        title={T.title}
        body={T.body}
        action={{ label: T.action, onClick }}
      />,
    );
    const root = container.querySelector('[data-sdk-pattern="empty-state"]')!;
    expect(root.getAttribute('data-sdk-variant')).toBe('banner');
    expect(container.querySelector('svg')?.getAttribute('data-acc-scene-size')).toBe('spot');
    expect(checkTreatment(container, emptyBannerTreatment).failures).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: T.action }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('the kit lockup names its own parts from a prop; the pattern queries no DOM for them (F2c request 6)', () => {
    render(<EmptyStateIllustration id="k" scope="section" scene="traces" title={T.title} body={T.body} part="empty-state" action={{ label: T.action, onClick: () => {} }} />);
    expect(document.querySelector('[data-sdk-part="empty-state-lockup"]')!.id).toBe('k');
    expect(document.querySelector('[data-sdk-part="empty-state-title"]')!.textContent).toBe(T.title);
    expect(document.querySelector('[data-sdk-part="empty-state-body"]')!.textContent).toBe(T.body);
    expect(document.querySelector('[data-sdk-part="empty-state-actions"]')!.textContent).toBe(T.action);
    const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'EmptyState.tsx'), 'utf8');
    expect(src).not.toMatch(/querySelector|setAttribute/);
  });
});

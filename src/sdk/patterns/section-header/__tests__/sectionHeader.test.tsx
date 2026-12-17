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

// The section header pattern: the title alone on its 24px line, the section gap token to the body, the
// icon-only actions hidden at rest and revealed on the section's hover or focus, state controls always shown, nothing
// under the title, and a narrow level one role down for drawers.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { SectionHeader, SectionTitleRow, SECTION_HEADER_GROUP } from '../SectionHeader.tsx';
import * as SectionHeaderModule from '../SectionHeader.tsx';
import { ADD_SLOT_PREVIEW_WORD } from '../../../../ui/shared/addSlot.ts';
import {
  sectionHeaderActionsTreatment,
  sectionHeaderCountTreatment,
  sectionHeaderEmptyTreatment,
  sectionHeaderNarrowTreatment,
  sectionHeaderTreatment,
} from '../treatment.ts';
import { EmptyLine, EmptyState } from '../../empty-state/EmptyState.tsx';
import { ErrorState } from '../../error-state/ErrorState.tsx';
import { checkTreatment } from '../../../testing/treatment.ts';
import { press } from '../../../testing/input.ts';
import { HeaderIconButton } from '../../../../ui/shared/HeaderIconButton.tsx';
import { Button } from '../../../../ui/foundation/Button.tsx';

// Test fixtures, not product copy.
const T = { title: 'Agents', add: 'Add agent', body: 'Body', legend: 'Legend', drawer: 'Installed', four: '4 agents', unlisted: 'Show unlisted' };

const run = async (step: () => Promise<void>) => {
  await act(step);
};

/**
 * Whether an element that rests at `opacity-0` is revealed now, read the way Tailwind resolves its variants: an own
 * `focus-within:` variant on the element, or a named `group-*` variant whose group sits on an ancestor.
 * jsdom has no stylesheet, so this is how a test sees the reveal a browser would paint.
 */
const focusWithin = (el: Element) => el.contains(el.ownerDocument.activeElement);
const revealed = (el: Element): boolean => {
  if (!el.classList.contains('opacity-0')) return true;
  for (const c of el.classList) {
    if (!c.endsWith(':opacity-100')) continue;
    const variant = c.slice(0, -':opacity-100'.length);
    if (variant === 'focus-within' && focusWithin(el)) return true;
    const group = /^group-(focus-within|hover)\/(.+)$/.exec(variant);
    if (!group) continue;
    const host = el.parentElement?.closest(`[class~="group/${group[2]}"]`);
    if (!host) continue;
    if (group[1] === 'focus-within' && focusWithin(host)) return true;
    if (group[1] === 'hover' && host.matches('[data-test-hover]')) return true;
  }
  return false;
};

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const Page: React.FC<{ shown?: boolean }> = ({ shown }) => (
  <SectionHeader
    id="s"
    title={T.title}
    actionsShown={shown}
    actions={<HeaderIconButton id="s-add" icon="add_2" label={T.add} />}
    end={<span>{T.legend}</span>}
  >
    <p>{T.body}</p>
  </SectionHeader>
);

describe('the section header pattern', () => {
  it('meets its treatment contracts: the page frame and, with actions, the actions contract', () => {
    const { container } = render(<Page />);
    const passes = [sectionHeaderTreatment, sectionHeaderActionsTreatment].map((contract) => {
      const report = checkTreatment(container, contract);
      expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
      return report.results.filter((r) => r.status === 'pass').length;
    });
    expect(passes[0]! + passes[1]!).toBeGreaterThanOrEqual(12);
  });

  it('meets the page contract with no actions, and a narrow section meets the narrow contract (XG-12)', () => {
    render(
      <>
        <SectionHeader id="bare" title={T.title}>
          <p>{T.body}</p>
        </SectionHeader>
        <SectionHeader id="narrow" title={T.drawer} level="narrow">
          <p>{T.body}</p>
        </SectionHeader>
      </>,
    );
    const fails = (id: string, contract: Parameters<typeof checkTreatment>[1]) =>
      checkTreatment(document.getElementById(id)!, contract).failures.map((f) => `${f.id}: ${f.message}`);
    expect(fails('bare', sectionHeaderTreatment)).toEqual([]);
    expect(fails('narrow', sectionHeaderNarrowTreatment)).toEqual([]);
    // Each contract names its level, so the wrong one fails on the level, not on 13 facts.
    expect(fails('narrow', sectionHeaderTreatment).some((f) => f.includes('data-sdk-level'))).toBe(true);
    expect(fails('bare', sectionHeaderNarrowTreatment).some((f) => f.includes('data-sdk-level'))).toBe(true);
  });

  it('names its section by the title, an h2 on the text axis, with nothing between the title line and the body', () => {
    render(<Page />);
    const section = screen.getByRole('region', { name: T.title });
    expect(section.getAttribute('data-sdk-pattern')).toBe('section-header');
    const heading = screen.getByRole('heading', { level: 2, name: T.title });
    const row = heading.parentElement!;
    expect(row.getAttribute('data-sdk-part')).toBe('section-header-row');
    expect(row.nextElementSibling?.textContent).toBe(T.body);
    expect(heading.nextElementSibling?.getAttribute('data-sdk-part')).toBe('section-header-run');
  });

  it('keeps state controls shown and pins the actions while their dialog is open', () => {
    const { rerender } = render(<Page />);
    const end = document.querySelector('[data-sdk-part="section-header-end"]')!;
    expect(end.className).not.toContain('opacity-0');
    expect(document.querySelector('[data-sdk-part="section-header-actions"]')!.className).toContain('opacity-0');
    rerender(<Page shown />);
    expect(document.querySelector('[data-sdk-part="section-header-actions"]')!.className).toContain('opacity-100');
    expect(document.querySelector('[data-sdk-part="section-header-actions"]')!.className).not.toContain('opacity-0');
  });

  it('steps a narrow column down one role: Emphasized Body L, 12px over the body', () => {
    render(
      <SectionHeader id="d" title={T.drawer} level="narrow" as="h3">
        <p>{T.body}</p>
      </SectionHeader>,
    );
    const heading = screen.getByRole('heading', { level: 3, name: T.drawer });
    expect(heading.className).toContain('body-large-emphasized');
    expect(heading.className).not.toContain('acc-section-title');
    expect(heading.closest('section')!.className).toContain('gap-3');
  });

  it('draws the title line alone for a host that owns its section element', () => {
    render(
      <section className={SECTION_HEADER_GROUP} aria-labelledby="h-title">
        <SectionTitleRow titleId="h-title" title={T.title} actions={<HeaderIconButton id="h-add" icon="add_2" label={T.add} />} />
      </section>,
    );
    expect(screen.getByRole('region', { name: T.title }).className).toContain('group/sdk-section');
    expect(document.querySelector('[data-section-title-row]')).not.toBeNull();
  });

  it('draws the total right after the title: a muted Body M figure, the words for a screen reader, nothing for 0', () => {
    const { container, rerender } = render(
      <SectionHeader id="c" title={T.title} count={4} countLabel={T.four} actions={<HeaderIconButton id="c-add" icon="add_2" label={T.add} />} end={<span>{T.legend}</span>}>
        <p>{T.body}</p>
      </SectionHeader>,
    );
    const heading = screen.getByRole('heading', { level: 2, name: T.title });
    const count = document.getElementById('c-title-count')!;
    expect(heading.nextElementSibling).toBe(count);
    expect(count.getAttribute('data-sdk-part')).toBe('section-header-count');
    expect(count.querySelector('[aria-hidden="true"]')!.textContent).toBe('4');
    expect(count.querySelector('.sr-only')!.textContent).toBe(T.four);
    // The figure sits on the title's line, not under it: the row's next sibling is still the body.
    expect(heading.closest('[data-sdk-part="section-header-row"]')!.nextElementSibling?.textContent).toBe(T.body);
    for (const contract of [sectionHeaderTreatment, sectionHeaderActionsTreatment, sectionHeaderCountTreatment]) {
      const report = checkTreatment(container, contract);
      expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    }
    rerender(
      <SectionHeader id="c" title={T.title} count={0}>
        <p>{T.body}</p>
      </SectionHeader>,
    );
    expect(document.querySelector('[data-sdk-part="section-header-count"]')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: T.title }).parentElement!.getAttribute('data-sdk-part')).toBe('section-header-row');
  });

  it('carries a host\'s data attributes on the title line, so a table section keeps its own hooks', () => {
    render(<SectionTitleRow titleId="r-title" title={T.title} count={2} countId="r-count" rowData={{ 'data-table-section-title-row': '' }} />);
    const row = document.querySelector('[data-table-section-title-row]')!;
    expect(row.getAttribute('data-sdk-part')).toBe('section-header-row');
    expect(document.getElementById('r-count')!.textContent).toBe('2');
  });

  it('shows a focused action although the host put no section group above the row (FT-04)', async () => {
    render(
      <>
        <button type="button">before</button>
        <section aria-labelledby="f-title">
          <SectionTitleRow titleId="f-title" title={T.title} actions={<button type="button" id="f-add" aria-label={T.add} />} />
        </section>
      </>,
    );
    const actions = document.querySelector('[data-sdk-part="section-header-actions"]')!;
    expect(revealed(actions)).toBe(false);
    screen.getByRole('button', { name: 'before' }).focus();
    await press(document, 'Tab', run);
    expect(document.activeElement?.id).toBe('f-add');
    expect(revealed(actions)).toBe(true);
    await press(document, 'Shift+Tab', run);
    expect(revealed(actions)).toBe(false);
    // The line's own hover reveals them too, with no section group.
    actions.closest('[data-sdk-part="section-header-row"]')!.setAttribute('data-test-hover', '');
    expect(revealed(actions)).toBe(true);
  });

  it('keeps every title line\'s end slot 24px tall whatever it holds (FT-06)', () => {
    render(
      <SectionHeader id="h" title={T.title} end={<button type="button" className="h-10">wide</button>}>
        <p>{T.body}</p>
      </SectionHeader>,
    );
    const run = document.querySelector('[data-sdk-part="section-header-run"]')!;
    expect(run.classList.contains('h-6')).toBe(true);
    expect(run.classList.contains('items-center')).toBe(true);
    // No margin pull that only fits a 36px control: the fixed slot absorbs any height.
    expect([...run.classList].some((c) => /^-?my-|^-mt-|^-mb-/.test(c))).toBe(false);
  });

  it('takes a title, a count, icon-only actions and a 36px labeled button on one line, the labeled one outermost and always shown', () => {
    render(
      <SectionHeader
        id="l"
        title={T.title}
        count={4}
        countLabel={T.four}
        actions={<HeaderIconButton id="l-add" icon="add_2" label={T.add} />}
        end={
          <Button id="l-unlisted" variant="on-surface" size="ui-small">
            {T.unlisted}
          </Button>
        }
      >
        <p>{T.body}</p>
      </SectionHeader>,
    );
    const labeled = screen.getByRole('button', { name: T.unlisted });
    const end = labeled.closest('[data-sdk-part="section-header-end"]')!;
    expect(end.className).not.toContain('opacity-0');
    expect(end.className).toContain('gap-3');
    const run = end.parentElement!;
    expect(run.getAttribute('data-sdk-part')).toBe('section-header-run');
    expect(run.lastElementChild).toBe(end);
    expect(run.firstElementChild!.getAttribute('data-sdk-part')).toBe('section-header-actions');
    expect(run.classList.contains('h-6')).toBe(true);
    expect(labeled.className).toContain('h-[36px]');
  });

  it('puts the mark beside the title on the left, Body S muted on one line, and truncates the title before the mark wraps', () => {
    render(
      <SectionHeader id="marked" title={T.title} mark="Preview">
        <p>{T.body}</p>
      </SectionHeader>,
    );
    const section = document.getElementById('marked')!;
    const row = section.querySelector('[data-section-title-row]')!;
    const title = screen.getByRole('heading', { name: T.title });
    const mark = section.querySelector('[data-sdk-part="section-header-mark"]')!;
    // Right after the title inside `section-header-lead`, on the title's baseline.
    expect(mark.textContent).toBe('Preview');
    const lead = mark.parentElement!;
    expect(lead.getAttribute('data-sdk-part')).toBe('section-header-lead');
    expect(lead.parentElement).toBe(row);
    expect(lead.firstElementChild).toBe(title);
    expect(lead.lastElementChild).toBe(mark);
    expect(mark.className.split(/\s+/)).not.toContain('ms-auto');
    // One style everywhere: the owner's word (Body S, muted ink, one line, never shrinks).
    for (const t of ADD_SLOT_PREVIEW_WORD.split(/\s+/)) expect(mark.className.split(/\s+/)).toContain(t);
    expect(ADD_SLOT_PREVIEW_WORD.split(/\s+/)).toEqual(expect.arrayContaining(['body-small', 'text-ui-on-surface-variant', 'whitespace-nowrap', 'shrink-0']));
    // The title truncates before the word moves, and the lead stays on one baseline.
    expect(title.className.split(/\s+/)).toEqual(expect.arrayContaining(['min-w-0', 'truncate']));
    expect(lead.className.split(/\s+/)).toEqual(expect.arrayContaining(['min-w-0', 'items-baseline']));
    expect(title.parentElement).toBe(lead);
    // The section itself takes no opacity and no container: a preview is solid (word 3, "I don't like the opacity treatment").
    expect(section.className).not.toMatch(/opacity|\b(border|outline|bg-|shadow)/);
  });

  it('keeps the mark beside the title on the left when actions are also present', () => {
    render(
      <SectionHeader id="marked-run" title={T.title} mark="Preview" actions={<button type="button" aria-label={T.title} />}>
        <p>{T.body}</p>
      </SectionHeader>,
    );
    const lead = document.querySelector('#marked-run [data-sdk-part="section-header-lead"]')!;
    const run = document.querySelector('#marked-run [data-sdk-part="section-header-run"]')!;
    expect(lead.lastElementChild!.getAttribute('data-sdk-part')).toBe('section-header-mark');
    expect(run.querySelector('[data-sdk-part="section-header-mark"]')).toBeNull();
    expect(document.querySelectorAll('#marked-run [data-sdk-part="section-header-mark"]')).toHaveLength(1);
  });

  it('draws no mark by default, and the ghost is gone from the pattern', () => {
    render(
      <SectionHeader id="plain" title={T.title}>
        <p>{T.body}</p>
      </SectionHeader>,
    );
    const section = document.getElementById('plain')!;
    expect(section.querySelector('[data-sdk-part="section-header-mark"]')).toBeNull();
    expect(section.hasAttribute('data-sdk-ghost')).toBe(false);
    expect(Object.keys(SectionHeaderModule).filter((k) => /GHOST/.test(k))).toEqual([]);
  });

  it('lets a folding title wider than its line shrink and end in an ellipsis, its count kept (round 5 verify R3-M1)', () => {
    // A section renamed to a long name (60 characters) on a phone: the row wraps the run under the title, and the title
    // alone on its line must truncate inside the column, never keep its text's width past the column and the window.
    render(
      <SectionHeader id="long" title={T.title} count={4} fold={{ onToggle: () => {} }} actions={<button type="button" aria-label={T.add} />}>
        <p>{T.body}</p>
      </SectionHeader>,
    );
    const title = screen.getByRole('heading', { name: T.title });
    const classes = title.className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(['min-w-0', 'truncate']));
    expect(classes).not.toContain('shrink-0');
    const lead = title.parentElement!;
    expect(lead.getAttribute('data-sdk-part')).toBe('section-header-lead');
    expect(lead.className.split(/\s+/)).toContain('min-w-0');
    expect(lead.querySelector('[data-sdk-part="section-header-count"]')!.className.split(/\s+/)).toContain('shrink-0');
  });

  it('hides its visible header automatically when an EmptyState lockup mounts inside, and restores it when populated ([empty section no header])', () => {
    const { container, rerender } = render(
      <SectionHeader id="e" title={T.title} actions={<HeaderIconButton id="e-add" icon="add_2" label={T.add} />}>
        <EmptyState id="e-empty" scope="section" scene="traces" title={T.title} body={T.body} action={{ label: T.add, onClick: () => {} }} />
      </SectionHeader>,
    );
    const root = document.getElementById('e')!;
    expect(root.getAttribute('data-sdk-variant')).toBe('empty');
    expect(root.querySelector('[data-sdk-part="section-header-row"]')).toBeNull();
    expect(document.getElementById('e-add')).toBeNull();
    const heading = screen.getByRole('heading', { level: 2, name: T.title });
    expect(heading.className).toContain('sr-only');
    expect(checkTreatment(container, sectionHeaderEmptyTreatment).failures).toEqual([]);

    // Restores the visible header once data replaces the EmptyState lockup.
    rerender(
      <SectionHeader id="e" title={T.title} actions={<HeaderIconButton id="e-add" icon="add_2" label={T.add} />}>
        <p>{T.body}</p>
      </SectionHeader>,
    );
    expect(root.getAttribute('data-sdk-variant')).toBeNull();
    expect(root.querySelector('[data-sdk-part="section-header-row"]')).not.toBeNull();
    expect(document.getElementById('e-add')).not.toBeNull();
    expect(checkTreatment(container, sectionHeaderTreatment).failures).toEqual([]);
  });

  it('keeps its visible header for EmptyLine (filtered zero) and ErrorState lockups', () => {
    const { rerender } = render(
      <SectionHeader id="k" title={T.title}>
        <EmptyLine id="k-line" text={T.body} />
      </SectionHeader>,
    );
    expect(document.getElementById('k')!.getAttribute('data-sdk-variant')).toBeNull();
    expect(document.querySelector('#k [data-sdk-part="section-header-row"]')).not.toBeNull();

    rerender(
      <SectionHeader id="k" title={T.title}>
        <ErrorState id="k-err" scope="section" message={T.body} onRetry={() => {}} />
      </SectionHeader>,
    );
    expect(document.getElementById('k')!.getAttribute('data-sdk-variant')).toBeNull();
    expect(document.querySelector('#k [data-sdk-part="section-header-row"]')).not.toBeNull();
  });

  it('omits the entire section when empty and hideWhenEmpty are both set ([empty attention hidden])', () => {
    const { rerender } = render(
      <SectionHeader id="att" title={T.title} empty hideWhenEmpty>
        <p>{T.body}</p>
      </SectionHeader>,
    );
    expect(document.getElementById('att')).toBeNull();
    rerender(
      <SectionHeader id="att" title={T.title} empty={false} hideWhenEmpty>
        <p>{T.body}</p>
      </SectionHeader>,
    );
    expect(document.getElementById('att')).not.toBeNull();
  });
});

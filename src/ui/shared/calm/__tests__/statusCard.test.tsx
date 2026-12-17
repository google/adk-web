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

// AccStatusCard: trend colors on both arrow and amount,
// change delta on Display M figure baseline with fixed 22px handle corner, 3+2/3+3 balanced grid, text/bar footers,
// standalone cards, AccStatusMenu figure menu, and lifted ghost state.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  ACC_STATUS_CARD,
  ACC_STATUS_CELL,
  ACC_STATUS_CELL_LIFTED,
  ACC_STATUS_CORNER,
  ACC_STATUS_FIGURE,
  ACC_STATUS_FIGURE_XL,
  ACC_STATUS_GRID,
  ACC_STATUS_HANDLE,
  ACC_STATUS_INLINE,
  ACC_STATUS_LINE,
  ACC_STATUS_ROOM,
  ACC_STATUS_ROW,
  ACC_STATUS_TITLE,
  StatusCard,
  StatusCards,
  statusCornersOf,
  statusGridOf,
  type Status,
} from '../../../../platform/shared/calm/StatusCard.tsx';
import { ACC_GROUP_GAP } from '../statusGroup.ts';
import { ACC_STATUS_FOOTER_GRID, ACC_STATUS_FOOTER_ROW } from '../../../../platform/shared/calm/statusFooterRows.tsx';
import { setAccKpiFooterStyle } from '../kpiFooterStyle.ts';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { resetAccHoverForTests } from '../hover.ts';
import { expectHoverAnatomy } from './hoverAnatomy.ts';

afterEach(() => {
  cleanup();
  resetAccHoverForTests();
  setAccKpiFooterStyle('text');
});

const status = (over: Partial<Status> = {}): Status => ({
  id: 's',
  title: 'Tokens this month',
  value: '13.4B',
  change: { direction: 'up', tone: 'neutral', amount: '6.3%', basis: 'vs last month', label: 'up 6.3% vs last month' },
  ...over,
});

const draw = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('AccStatusCard: [movement color]', () => {
  it('colors both arrow and amount in positive/error when upIsGood is set, and keeps neutral in muted ink', () => {
    draw(
      <>
        <StatusCard
          status={status({ id: 'bad', change: { direction: 'up', tone: 'bad', amount: '+1.4 pts', basis: 'vs prior', label: 'up 1.4 pts' } })}
        />
        <StatusCard
          status={status({ id: 'good', change: { direction: 'down', tone: 'good', amount: '2.1%', basis: 'vs prior', label: 'down 2.1%' } })}
        />
        <StatusCard
          status={status({ id: 'neutral', change: { direction: 'up', tone: 'neutral', amount: '6.3%', basis: 'vs prior', label: 'up 6.3%' } })}
        />
        <StatusCard status={status({ id: 'flat', change: undefined })} />
      </>,
    );
    const trend = (id: string) => document.querySelector(`#${id} [data-acc-status-trend]`)!;
    expect(trend('bad').firstElementChild!.className).toContain('text-ui-error');
    expect(trend('bad').querySelector('[data-acc-status-amount]')!.className).toContain('text-ui-error');
    expect(trend('good').firstElementChild!.className).toContain('text-ui-positive');
    expect(trend('good').querySelector('[data-acc-status-amount]')!.className).toContain('text-ui-positive');
    expect(trend('neutral').firstElementChild!.className).toContain('text-ui-on-surface-variant');
    expect(trend('neutral').querySelector('[data-acc-status-amount]')!.className).toContain('text-ui-on-surface-variant');
    expect(trend('neutral').className.split(/\s+/).filter((c) => /^(bg-|rounded|p[xlr]?-|h-)/.test(c))).toEqual([]);
    expect(document.querySelector('#flat [data-acc-status-trend]')).toBeNull();
  });

  it('keeps a standalone card row one line tall even when empty', () => {
    draw(
      <>
        <StatusCard status={status({ id: 'filled', detail: 'healthy', change: undefined })} />
        <StatusCard status={status({ id: 'empty', detail: undefined, change: undefined })} />
      </>,
    );
    expect(document.querySelector('#filled .min-h-\\[1lh\\]')?.className).toBe(ACC_STATUS_ROW);
    expect(document.querySelector('#empty .min-h-\\[1lh\\]')?.className).toBe(ACC_STATUS_ROW);
  });
});

describe('AccStatusCard: [kpi change on figure]', () => {
  it('places the change delta on the Display M figure baseline and keeps 22px corner room for the handle', () => {
    const handleText = 'drag';
    draw(
      <StatusCard
        frame="cell"
        handle={<span>{handleText}</span>}
        status={status({ id: 'trend', detail: 'steady' })}
      />,
    );
    const head = document.querySelector('#trend [data-acc-status-head]')!;
    expect(head.querySelector('[data-acc-status-sub]')).toBeNull();
    const corner = head.querySelector('[data-acc-status-corner]')!;
    expect(corner.className).toBe(ACC_STATUS_CORNER);
    expect(ACC_STATUS_CORNER).toContain('w-[22px]');
    expect(corner.querySelector('[data-acc-status-handle]')!.className).toBe(ACC_STATUS_HANDLE);

    const line = document.querySelector('#trend [data-acc-status-line]')!;
    expect(line.className).toBe(ACC_STATUS_LINE);
    expect(line.querySelector('[data-acc-status-figure]')!.className).toBe(ACC_STATUS_FIGURE_XL);
    expect(line.querySelector('[data-acc-status-sub]')!.className).toContain(ACC_STATUS_INLINE);
  });

  it('draws a detail as its words alone, with no status shape, truncated when detailTruncate is set ([no detail shape])', () => {
    // The retired `detailMark` field, passed as the Manager Home builders did: the card never draws a shape for it.
    const retired = { detailMark: 'warning' } as unknown as Partial<Status>;
    draw(
      <>
        <StatusCard status={status({ id: 'breach', change: undefined, detail: 'Over threshold', detailTruncate: true, ...retired })} />
        <StatusCard frame="cell" status={status({ id: 'breach-cell', change: undefined, detail: 'in 2 projects', ...retired })} />
      </>,
    );
    const sub = document.querySelector('#breach [data-acc-status-sub]')!;
    expect(sub.textContent).toBe('Over threshold');
    expect(sub.className).toContain('truncate');
    expect(sub.children).toHaveLength(0);
    const inline = document.querySelector('#breach-cell [data-acc-status-line] [data-acc-status-sub]')!;
    expect(inline.textContent).toBe('in 2 projects');
    expect(inline.children).toHaveLength(0);
    expect(document.querySelectorAll('svg[data-shape], [data-status-shape], [data-mark]')).toHaveLength(0);
  });
});

describe('AccStatusCard: [kpi grid balance] & cell frames', () => {
  it('balances 5 -> 3+2, 6 -> 3+3, 7 -> 4+3, and caps at 4 columns', () => {
    expect(statusGridOf(1)).toBe(`grid grid-cols-1 ${ACC_GROUP_GAP}`);
    expect(statusGridOf(2)).toBe(`grid grid-cols-2 max-sm:grid-cols-1 ${ACC_GROUP_GAP}`);
    expect(statusGridOf(3)).toBe(`grid grid-cols-2 max-sm:grid-cols-1 ${ACC_GROUP_GAP} min-[900px]:grid-cols-3`);
    expect(statusGridOf(4)).toBe(ACC_STATUS_GRID);
    expect(statusGridOf(5)).toBe(`grid grid-cols-2 max-sm:grid-cols-1 ${ACC_GROUP_GAP} min-[900px]:grid-cols-3`);
    expect(statusGridOf(6)).toBe(`grid grid-cols-2 max-sm:grid-cols-1 ${ACC_GROUP_GAP} min-[900px]:grid-cols-3`);
    expect(statusGridOf(7)).toBe(ACC_STATUS_GRID);
    expect(statusGridOf(8)).toBe(ACC_STATUS_GRID);
  });

  it('frames cells in ACC_STATUS_CELL with connected corners and ACC_STATUS_ROOM, never rendering hover cards or links', () => {
    const onClick = vi.fn();
    draw(<StatusCards statuses={[status({ id: 'one', onClick, details: [{ label: 'Prior', value: '12B' }] }), status({ id: 'two' })]} />);
    const one = document.getElementById('one')!;
    expect(one.tagName).toBe('DIV');
    expect(one.className).toContain(ACC_STATUS_CELL);
    expect(one.querySelector(`.${ACC_STATUS_ROOM.split(' ')[0]}`)).toBeTruthy();
    expect(one.className).toContain(statusCornersOf(0, 2));
    expect(screen.queryByRole('button')).toBeNull();
    fireEvent.pointerEnter(one);
    expect(document.querySelector('[data-acc-status-hovercard]')).toBeNull();
    fireEvent.click(one);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('keeps standalone clickable cards as tonal buttons with state layer', () => {
    const onClick = vi.fn();
    draw(<StatusCard status={status({ id: 'btn', onClick, actionLabel: 'Inspect errors' })} />);
    const btn = screen.getByRole('button', { name: 'Inspect errors' });
    expect(btn.className).toContain(ACC_STATUS_CARD);
    expect(btn.querySelector('[data-acc-status-figure]')!.className).toBe(ACC_STATUS_FIGURE);
    expect(btn.querySelector('span')!.className).toBe(ACC_STATUS_TITLE);
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('AccStatusCard: [kpi footer columns] & lifted ghosts', () => {
  const footerStatus = status({
    id: 'tokens',
    footer: {
      label: 'Top models by tokens',
      rows: [
        { label: 'gemini-2.5-pro', value: '8.4B', share: 0.7 },
        { label: 'gemini-2.5-flash', value: '4.2B', share: 0.35 },
      ],
    },
  });

  it('defaults to C10 plain text footers and switches to 3-column ACC_STATUS_FOOTER_GRID in rows mode', () => {
    const { rerender } = draw(<StatusCard frame="cell" status={footerStatus} />);
    expect(document.querySelector('#tokens [data-acc-footer-plain]')).toBeTruthy();
    expect(document.querySelectorAll('#tokens [data-acc-footer-fill]')).toHaveLength(0);

    setAccKpiFooterStyle('rows');
    rerender(
      <ThemeProvider>
        <StatusCard frame="cell" status={footerStatus} />
      </ThemeProvider>,
    );
    const list = document.querySelector<HTMLElement>('#tokens ul[data-acc-footer-bars]')!;
    expect(list.getAttribute('aria-label')).toBe('Top models by tokens');
    expect(list.className).toContain(ACC_STATUS_FOOTER_GRID);
    const rows = [...list.querySelectorAll('[data-acc-footer-row]')];
    expect(rows[0].className).toContain(ACC_STATUS_FOOTER_ROW);
    const fills = [...list.querySelectorAll<HTMLElement>('[data-acc-footer-fill]')];
    expect(fills.map((f) => f.style.width)).toEqual(['100%', '50%']);
    expect(fills[0].hasAttribute('data-acc-footer-lead')).toBe(true);
    expect(fills[1].hasAttribute('data-acc-footer-lead')).toBe(false);
  });

  it('renders lifted ghosts with ACC_STATUS_CELL_LIFTED, no handle, and no menu button', () => {
    const onSelect = vi.fn();
    draw(
      <StatusCard
        frame="cell"
        lifted
        handle={<span>grip</span>}
        status={status({
          id: 'ghost',
          menu: {
            label: 'Choose source',
            trigger: 'Choose source',
            items: [{ id: 'all', title: 'All', detail: '13.4B', onSelect }],
          },
        })}
      />,
    );
    const ghost = document.getElementById('ghost-ghost')!;
    expect(ghost.getAttribute('aria-hidden')).toBe('true');
    expect(ghost.className).toContain(ACC_STATUS_CELL_LIFTED);
    expect(ghost.querySelector('[data-acc-status-handle]')).toBeNull();
    expect(screen.queryByRole('button', { name: /Choose source/i })).toBeNull();
  });

  it('supports AccStatusMenu items when provided on non-lifted cards', () => {
    const onSelect = vi.fn();
    draw(
      <StatusCard
        frame="cell"
        status={status({
          id: 'sourced',
          menu: {
            label: 'Pick source',
            trigger: 'Pick source',
            items: [{ id: 'prod', title: 'Production', detail: '9.1B', onSelect }],
          },
        })}
      />,
    );
    const trigger = screen.getByRole('button', { name: /Pick source/i });
    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const item = document.querySelector<HTMLElement>('[data-acc-status-menu-item="prod"]')!;
    expect(item.textContent).toContain('Production');
    fireEvent.click(item);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('shows a muted unit beside the figure', () => {
    draw(<StatusCard status={status({ id: 'lat', value: '420', unit: 'ms', change: undefined })} />);
    const fig = document.querySelector('#lat [data-acc-status-figure]')!;
    expect(fig.textContent).toBe('420 ms');
    expect(fig.querySelector('[data-acc-status-unit]')?.textContent).toBe('ms');
  });

  it('truncates long non-numeric figures like model names on one line with TruncatedText instead of wrapping mid-name', () => {
    draw(<StatusCard frame="cell" status={status({ id: 'model', title: 'Model', value: 'gemini-2.5-flash-lite', change: undefined })} />);
    const fig = document.querySelector('#model [data-acc-status-figure]')!;
    const truncated = fig.querySelector('[data-sdk-pattern="truncated-text"]')!;
    expect(truncated).toBeTruthy();
    expect(truncated.textContent).toBe('gemini-2.5-flash-lite');
    expect(truncated.className).toContain('truncate');
  });

  it('shows provenance on hover ONLY when status.hover is set and satisfies expectHoverAnatomy', () => {
    draw(
      <StatusCard
        frame="cell"
        status={status({
          id: 'req',
          title: 'Requests',
          value: '1.2K',
          hover: {
            title: 'Requests',
            meta: 'Last 7 days',
            metaAttr: 'data-acc-readout-window',
            bullets: [
              { text: 'Measured · Cloud Monitoring', attr: 'data-acc-readout-basis' },
              { text: '10 of 10 agents measured', attr: 'data-acc-readout-coverage' },
            ],
          },
        })}
      />,
    );
    const card = document.getElementById('req')!;
    expect(card.textContent).not.toContain('Measured');
    expect(card.textContent).not.toContain('10 of 10 agents measured');
    expect(document.querySelector('[data-acc-status-hovercard]')).toBeNull();

    // Hovering the card shell itself never opens the hover card; title and figure do.
    fireEvent.pointerEnter(card, { pointerType: 'mouse' });
    expect(document.querySelector('[data-acc-status-hovercard]')).toBeNull();

    fireEvent.pointerEnter(card.querySelector('[data-acc-status-hover-trigger="figure"]')!, { pointerType: 'mouse' });
    const hoverEl = document.querySelector<HTMLElement>('[data-acc-status-hovercard]')!;
    expect(hoverEl).toBeTruthy();
    expectHoverAnatomy(hoverEl.firstElementChild as HTMLElement);
    expect(hoverEl.querySelector('[data-acc-readout-basis]')?.textContent).toBe('Measured · Cloud Monitoring');
    expect(hoverEl.querySelector('[data-acc-readout-coverage]')?.textContent).toBe('10 of 10 agents measured');
    expect(hoverEl.querySelector('[data-acc-readout-window]')?.textContent).toBe('Last 7 days');
    // [hover card body] The facts are bullets under the subtitle: no label | value rows, no footnote.
    expect([...hoverEl.querySelectorAll('[data-hover-bullet]')].map((b) => b.textContent)).toEqual(['Measured · Cloud Monitoring', '10 of 10 agents measured']);
    expect(hoverEl.querySelector('dl, [data-hover-rows], [data-acc-readout-caveats]')).toBeNull();
  });

  it('opens target="_blank" with open_in_new only for different-origin URLs and keeps same-origin URLs in-tab with chevron_right', () => {
    const sameOriginHref = `${window.location.origin}/#/agents/a/monitoring`;
    draw(
      <>
        <StatusCard
          frame="cell"
          status={status({
            id: 'in-app',
            title: 'Requests',
            value: '42',
            link: { href: sameOriginHref, label: 'Open monitoring', onOpen: () => {} },
          })}
        />
        <StatusCard
          frame="cell"
          status={status({
            id: 'external',
            title: 'Vulnerabilities',
            value: '2',
            detail: 'Lockfile CVEs · uv.lock',
            link: { href: 'https://osv.dev/vulnerability/GHSA-1', label: 'Open OSV' },
          })}
        />
      </>,
    );
    const inAppLink = document.querySelector<HTMLAnchorElement>('#in-app [data-acc-status-link]')!;
    expect(inAppLink.getAttribute('target')).toBeNull();
    expect(inAppLink.getAttribute('rel')).toBeNull();
    expect(inAppLink.querySelector('[data-acc-status-arrow]')?.textContent).toBe('chevron_right');

    const extLink = document.querySelector<HTMLAnchorElement>('#external [data-acc-status-link]')!;
    expect(extLink.getAttribute('target')).toBe('_blank');
    expect(extLink.getAttribute('rel')).toBe('noopener noreferrer');
    expect(extLink.querySelector('[data-acc-status-arrow]')?.textContent).toBe('open_in_new');
  });

  it('opens the truncation tooltip on keyboard focus when a linked StatusCard figure is cut', () => {
    const sw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth');
    const cw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 260 });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 120 });
    try {
      draw(
        <StatusCard
          frame="cell"
          status={status({
            id: 'model-link',
            title: 'Model',
            value: 'gemini-4-very-long-model-identifier',
            change: undefined,
            link: { href: '#/agents/a/playground', label: 'Open Playground', onOpen: () => {} },
          })}
        />,
      );
      const anchor = document.querySelector<HTMLAnchorElement>('#model-link [data-acc-status-link]')!;
      expect(document.querySelector('[role="tooltip"]')).toBeNull();
      // Pointer focus (:focus-visible false) does not open the tooltip.
      fireEvent.focus(anchor);
      expect(document.querySelector('[role="tooltip"]')).toBeNull();

      // A prior pointerDown (e.g. right-click or drag-off) never swallows subsequent keyboard focus.
      vi.spyOn(anchor, 'matches').mockImplementation((sel) => sel === ':focus-visible');
      fireEvent.pointerDown(anchor, { button: 2 });
      fireEvent.focus(anchor);
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('gemini-4-very-long-model-identifier');
      fireEvent.blur(anchor);
      expect(document.querySelector('[role="tooltip"]')).toBeNull();
    } finally {
      if (sw) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', sw);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollWidth;
      if (cw) Object.defineProperty(HTMLElement.prototype, 'clientWidth', cw);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
    }
  });

  it('constrains footer list rows with minmax(0,1fr) and truncates footer labels and card titles with TruncatedText', () => {
    const latencyCard = status({
      id: 'p95',
      title: 'Active deployments',
      value: '5.1 s',
      change: undefined,
      footer: {
        label: 'Highest p95 latency',
        rows: [
          { label: 'sentiment_monitor', value: '13.0 s', share: 1, agent: 'sentiment_monitor' },
          { label: 'investment_report_bot', value: '12.5 s', share: 0.96, agent: 'investment_report_bot' },
        ],
      },
    });
    const { rerender } = draw(
      <MemoryRouter>
        <StatusCard frame="cell" status={latencyCard} />
      </MemoryRouter>,
    );
    // Card title uses TruncatedText so narrow-card titles expose a tooltip when cut.
    const titleEl = document.querySelector('#p95 [data-acc-status-head] [data-sdk-pattern="truncated-text"]')!;
    expect(titleEl).toBeTruthy();
    expect(titleEl.textContent).toBe('Active deployments');

    // Plain/list footer constrains the grid track to minmax(0,1fr) and min-w-0 on li so values never clip.
    const list = document.querySelector('#p95 ul[data-acc-footer-list]')!;
    expect(list.className).toContain('grid-cols-[minmax(0,1fr)]');
    const items = [...list.querySelectorAll('li[data-acc-footer-row]')];
    expect(items).toHaveLength(2);
    for (const li of items) {
      expect(li.className).toContain('min-w-0');
      const label = li.querySelector('[data-sdk-pattern="truncated-text"]')!;
      expect(label).toBeTruthy();
      // Linked row is itself the Tab stop, so the truncated label inside <a> adds no nested tabIndex.
      expect(label.getAttribute('tabindex')).toBeNull();
    }

    // Bars mode also renders labels through TruncatedText.
    act(() => setAccKpiFooterStyle('rows'));
    rerender(
      <ThemeProvider>
        <MemoryRouter>
          <StatusCard frame="cell" status={latencyCard} />
        </MemoryRouter>
      </ThemeProvider>,
    );
    const barsList = document.querySelector('#p95 ul[data-acc-footer-bars]')!;
    expect(barsList.querySelectorAll('[data-sdk-pattern="truncated-text"]')).toHaveLength(2);
  });

  it('exposes truncated footer labels to keyboard focus on non-linked cards and linked rows, never on lifted ghosts', () => {
    const sw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth');
    const cw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 260 });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 80 });
    try {
      const nonLinkedCard = status({
        id: 'models-card',
        title: 'Tokens',
        value: '13.4B',
        change: undefined,
        footer: {
          label: 'Top models by tokens',
          rows: [{ label: 'gemini-3.8-flash-experimental-long', value: '8.2B', share: 1 }],
        },
      });
      const linkedCard = status({
        id: 'agents-card',
        title: 'p95 latency',
        value: '5.1 s',
        change: undefined,
        footer: {
          label: 'Highest p95 latency',
          rows: [{ label: 'investment_report_bot_long_name', value: '12.5 s', share: 1, agent: 'investment_report_bot' }],
        },
      });
      draw(
        <MemoryRouter>
          <StatusCard frame="cell" status={nonLinkedCard} />
          <StatusCard frame="cell" status={linkedCard} />
          <StatusCard frame="cell" lifted status={{ ...nonLinkedCard, id: 'models-ghost' }} />
        </MemoryRouter>,
      );

      // Non-linked live row: cut label is its own Tab stop and shows the full label tooltip on focus.
      const nonLinkedLabel = document.querySelector<HTMLElement>('#models-card [data-acc-footer-row] [data-sdk-pattern="truncated-text"]')!;
      expect(nonLinkedLabel.getAttribute('tabindex')).toBe('0');
      fireEvent.keyDown(window, { key: 'Tab' });
      fireEvent.focus(nonLinkedLabel);
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('gemini-3.8-flash-experimental-long');
      fireEvent.blur(nonLinkedLabel);

      // Linked row: <a> is the Tab stop (no nested tabIndex), and keyboard focus opens the cut label tooltip.
      const rowLink = document.querySelector<HTMLAnchorElement>('#agents-card [data-acc-footer-link]')!;
      const linkedLabel = rowLink.querySelector<HTMLElement>('[data-sdk-pattern="truncated-text"]')!;
      expect(linkedLabel.getAttribute('tabindex')).toBeNull();
      vi.spyOn(rowLink, 'matches').mockImplementation((sel) => sel === ':focus-visible');
      fireEvent.focus(rowLink);
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('investment_report_bot_long_name');
      fireEvent.blur(rowLink);

      // Lifted ghost: aria-hidden, adds no Tab stop.
      const ghostLabel = document.querySelector<HTMLElement>('#models-ghost-ghost [data-acc-footer-row] [data-sdk-pattern="truncated-text"]')!;
      expect(ghostLabel.getAttribute('tabindex')).toBeNull();
    } finally {
      if (sw) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', sw);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollWidth;
      if (cw) Object.defineProperty(HTMLElement.prototype, 'clientWidth', cw);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
    }
  });

  it('keeps vertical clearance between the 36px grip handle and the hero figure link so their hit boxes never overlap', () => {
    draw(
      <StatusCard
        frame="cell"
        handle={<button type="button">grip</button>}
        status={status({
          id: 'overlap-check',
          title: 'Active deployments',
          value: '343',
          detail: 'of 354 agents',
          change: undefined,
          link: { href: '#/deployments', label: 'Open Active deployments' },
        })}
      />,
    );
    const content = document.querySelector('#overlap-check [data-acc-status-content]')!;
    expect(content.className.split(/\s+/)).toContain('gap-3');
    const heroLink = document.querySelector('#overlap-check [data-acc-status-link]')!;
    expect(heroLink.className.split(/\s+/)).not.toContain('-my-1');
  });
});

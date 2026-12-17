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

import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SettingsPanel, SettingsPanelSlot } from '../SettingsPanel.tsx';
import {
  FieldButton,
  SettingsPanelDivider,
  PanelGroup,
  SettingsSelectField,
  SliderField,
  ToggleRow,
  ACC_FIELD_HEADED_CLASS,
} from '../SettingsFields.tsx';
import { PageHeader } from '../PageHeader.tsx';
import { HeaderIconButton } from '../HeaderIconButton.tsx';
import { usePanelDisclosure, usePanelWidth, type PanelWidth } from '../PanelResize.tsx';
import type { SettingRowSpec } from '../SettingsFields.tsx';
import {
  ACC_PAGE_LEADING_INSET,
  ACC_PANEL_MIN_CONTENT,
  ACC_SETTINGS_PANEL_MIN_WIDTH,
  ACC_SETTINGS_PANEL_WIDTH,
  panelReserve,
} from '../panelGeometry.ts';
import { sheetVariants } from '../canvasMotion.ts';
import { SRC } from '../../../../test/sourceIndex.ts';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { isFocusRestoring, resetInputTracking } from '../../../sdk/core/kernel/inputSource.ts';
import { expectHoverAnatomy } from '../calm/__tests__/hoverAnatomy.ts';
import { resetHoverQuietForTests } from '../../tooltip/hoverQuiet.ts';
import {
  HEADING_SETTINGS,
  ACC_PANEL_ARIA_RESIZE,
  ACC_SETTINGS_PANEL_CLOSE,
  TOOLTIP_HIDE_PANEL,
  TOOLTIP_SHOW_PANEL,
} from '../../../copy.ts';

/** Any header action's name; the test reads only the geometry. */
const COMPARE_LABEL = 'Compare models';

afterEach(cleanup);

const ACC_DIR = SRC;

// Sample content, not product copy.
const INSTRUCTION = 'Instruction';
const CONTENT = 'Generated content';
const PANEL = 'Settings panel';
const GROUP = 'Connectors';
const EMPTY = 'No connector configured';
const ADD = 'Add connector';
const CODE = 'Code';
const MODEL = 'Model';
const MODEL_NAME = 'Gemini 3.5 flash';
const CODE_EXECUTION = 'Code execution';
const PARTNERS = 'Partners grounding';
const TEMPERATURE = 'Temperature';

const rows = (onChange = vi.fn()): SettingRowSpec[] => [
  {
    id: 'test-model',
    label: 'Model',
    value: 'pro',
    options: [
      { value: 'pro', label: 'Gemini Pro' },
      { value: 'flash', label: 'Gemini Flash' },
    ],
    onChange,
  },
  {
    id: 'test-destination',
    label: 'Destination',
    value: 'cloud',
    options: [
      { value: 'cloud', label: '/Googlecloud/repo', icon: 'cloud' },
      { value: 'local', label: 'Local download', icon: 'download' },
    ],
    onChange,
  },
  { id: 'test-agent', label: 'Agent', value: null, placeholder: 'Select agent', options: [], onChange },
];

const panelWidth = (width: number): PanelWidth => ({
  width,
  min: 320,
  max: 560,
  resizing: false,
  setWidth: vi.fn(),
  setResizing: vi.fn(),
  setHostWidth: vi.fn(),
  reset: vi.fn(),
});

describe('AccSettingsPanel', () => {
  it('is a titled region with the actions, then the ✕ last', () => {
    const onClose = vi.fn();
    render(
      <SettingsPanel
        id="panel"
        title={HEADING_SETTINGS}
        ariaLabel={PANEL}
        actions={<button type="button">{CODE}</button>}
        onClose={onClose}
      >
        <p>{CONTENT}</p>
      </SettingsPanel>,
    );
    const region = screen.getByRole('complementary', { name: PANEL });
    expect(within(region).getByRole('heading', { name: HEADING_SETTINGS })).toBeInTheDocument();
    expect(within(region).getByText(CONTENT)).toBeInTheDocument();
    const buttons = within(region.querySelector('header')!).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([CODE, ACC_SETTINGS_PANEL_CLOSE]);
    fireEvent.click(screen.getByRole('button', { name: ACC_SETTINGS_PANEL_CLOSE }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('pushes a sub-view in from the right and back from the left, the outgoing view inert', async () => {
    // The Playground's Settings → Model selection (`accViewPush`).
    const panel = (view: string, depth: number, body: string) => (
      <SettingsPanel id="panel" title={view} viewKey={view} viewDepth={depth}>
        <p>{body}</p>
      </SettingsPanel>
    );
    const { rerender } = render(panel(HEADING_SETTINGS, 0, CONTENT));
    // The first view arrives with the panel, at rest.
    expect(screen.getByText(CONTENT).parentElement!.style.opacity).toBe('1');

    rerender(panel(MODEL, 1, MODEL_NAME));
    const deeper = screen.getByText(MODEL_NAME).parentElement!;
    expect(deeper.style.opacity).toBe('0');
    expect(deeper.style.transform).toBe('translateX(40px)');
    // The leaving view stays for the push, but can't be read or reached.
    const leaving = screen.getByText(CONTENT).parentElement!;
    expect(leaving).toHaveAttribute('aria-hidden', 'true');
    expect(leaving).toHaveAttribute('inert');
    expect(screen.getByRole('heading', { name: MODEL })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: HEADING_SETTINGS })).not.toBeInTheDocument();
    // Once the push finishes, the old view is gone. (Going back mid-push turns the same views around.)
    await waitFor(() => expect(screen.queryByText(CONTENT)).not.toBeInTheDocument());

    rerender(panel(HEADING_SETTINGS, 0, INSTRUCTION));
    expect(screen.getByText(INSTRUCTION).parentElement!.style.transform).toBe('translateX(-40px)');
  });

  it('measures the next push from a depth the host changed in place (`[inspector drill push]`)', () => {
    // The Inspector's tab switch changes the depth with no push; the push after it must still read Back as back.
    const panel = (view: string, depth: number, body: string) => (
      <SettingsPanel id="panel" title={HEADING_SETTINGS} viewKey={view} viewDepth={depth}>
        <p>{body}</p>
      </SettingsPanel>
    );
    const { rerender, container } = render(panel('a', 0, CONTENT));
    rerender(panel('a', 1, MODEL_NAME));
    expect(container.querySelector('[data-acc-panel-views] > [inert]')).toBeNull();
    expect(screen.getByText(MODEL_NAME).parentElement!.style.opacity).toBe('1');

    rerender(panel('b', 0, INSTRUCTION));
    expect(screen.getByText(INSTRUCTION).parentElement!.style.transform).toBe('translateX(-40px)');
  });

  it("hides the edge fades during a drill and gives them back once the leaving view is gone", async () => {
    const panel = (view: string, depth: number, body: string) => (
      <SettingsPanel id="panel" title={HEADING_SETTINGS} viewKey={view} viewDepth={depth}>
        <p>{body}</p>
      </SettingsPanel>
    );
    const { rerender, container } = render(panel('agent', 0, CONTENT));
    const body = container.querySelector<HTMLElement>('[data-acc-panel-body]')!;
    const fades = () => [...container.querySelectorAll<HTMLElement>('[data-acc-panel-fade]')];

    rerender(panel('tool', 1, MODEL_NAME));
    expect(body).toHaveAttribute('data-acc-panel-pushing');
    expect(fades().map((f) => f.style.opacity)).toEqual(['0', '0']);

    await waitFor(() => expect(body).not.toHaveAttribute('data-acc-panel-pushing'));
    expect(container.querySelector('[data-acc-panel-views] > [inert]')).toBeNull();
    expect(fades().map((f) => f.style.opacity)).toEqual(['', '']);
  });

  it('fades the body into the surface at an edge that has more to scroll, and only then', () => {
    // A surface fade at the panel body's edges.
    const { container } = render(
      <SettingsPanel id="panel" title={HEADING_SETTINGS}>
        <p>{CONTENT}</p>
      </SettingsPanel>,
    );
    const fade = (edge: 'top' | 'bottom') => container.querySelector(`[data-acc-panel-fade="${edge}"]`)!;
    // Everything fits: no fades.
    expect(fade('top').className).toContain('opacity-0');
    expect(fade('bottom').className).toContain('opacity-0');

    const scroller = container.querySelector<HTMLElement>('.custom-scrollbar-content')!;
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 400 });
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 1000 });
    act(() => {
      fireEvent.scroll(scroller);
    });
    expect(fade('top').className).toContain('opacity-0');
    expect(fade('bottom').className).not.toContain('opacity-0');

    act(() => {
      scroller.scrollTop = 600;
      fireEvent.scroll(scroller);
    });
    expect(fade('top').className).not.toContain('opacity-0');
    expect(fade('bottom').className).toContain('opacity-0');
  });

  it('reserves the panel, its 12px inset and the 24px air', () => {
    expect(ACC_SETTINGS_PANEL_WIDTH).toBe(340);
    expect(panelReserve()).toBe(340 + 12 + 24);
    expect(panelReserve(480)).toBe(480 + 12 + 24);
  });

  it('the slot floats 16px from the top and 12px from the right, hugs its content up to 12px from the bottom, 340px wide unless resized', () => {
    const { container, rerender } = render(
      <SettingsPanelSlot open>
        <p>{CONTENT}</p>
      </SettingsPanelSlot>,
    );
    const slot = container.querySelector<HTMLElement>('[data-acc-settings-panel-slot]')!;
    // 16px under the top bar's line, 12px from the right.
    expect(slot.style.top).toBe('16px');
    expect(slot.style.right).toBe('12px');
    // Oct 20 spec S6: no forced full height; the panel's own height, capped at the host less both gutters.
    expect(slot.style.bottom).toBe('');
    expect(slot.style.maxHeight).toBe('calc(100% - 28px)');
    expect(slot.style.width).toBe('340px');
    expect(screen.queryByRole('separator', { name: ACC_PANEL_ARIA_RESIZE })).not.toBeInTheDocument();

    rerender(
      <SettingsPanelSlot open resize={panelWidth(480)}>
        <p>{CONTENT}</p>
      </SettingsPanelSlot>,
    );
    expect(container.querySelector<HTMLElement>('[data-acc-settings-panel-slot]')!.style.width).toBe('480px');
    expect(screen.getByRole('separator', { name: ACC_PANEL_ARIA_RESIZE })).toHaveAttribute('aria-valuenow', '480');
  });

  it('a panel leaving with a view switch fades where it stands; only a toggle slides it', () => {
    // AnimatePresence hands a leaving
    // child the props it last rendered with, so the slot passes `travel` through `custom`: the choice made
    // in the render that removes the panel (the canvas taking its spot, Agent details) reaches the exit.
    const hidden = sheetVariants.hidden as (travel: boolean) => Record<string, unknown>;
    expect(hidden(true).transform).toBe('translateX(100%)');
    expect(hidden(false)).not.toHaveProperty('transform');
    const src = fs.readFileSync(path.join(ACC_DIR, 'ui/shared/SettingsPanel.tsx'), 'utf8');
    expect(src).toMatch(/<AnimatePresence[^>]*custom=\{travel\}/);
    expect(src).toMatch(/custom=\{travel\}\s+variants=\{sheetVariants\}/);
  });

  it('an open panel that switches from slide to fade stays in place', async () => {
    // The ADK Playground's New session sets `slide` false while its panel stays open. A shown
    // variant without `transform` let framer-motion return it to the slide-in's start, off-screen.
    const slot = (open: boolean, slide: boolean) => (
      <SettingsPanelSlot open={open} slide={slide}>
        <p>{CONTENT}</p>
      </SettingsPanelSlot>
    );
    const { container, rerender } = render(slot(false, true));
    rerender(slot(true, true));
    const el = () => container.querySelector<HTMLElement>('[data-acc-settings-panel-slot]')!;
    await waitFor(() => expect(el().style.transform).toBe('translateX(0%)'), { timeout: 3000 });
    rerender(slot(true, false));
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(el().style.transform).toBe('translateX(0%)');
    expect(el().style.opacity).toBe('1');
  });
});

describe('settings fields', () => {
  it('a select field shows its label over the value, the option glyph, and picks from its listbox', () => {
    const onChange = vi.fn();
    const [model, destination, agent] = rows(onChange);
    render(
      <>
        <SettingsSelectField row={model} />
        <SettingsSelectField row={destination} />
        <SettingsSelectField row={agent} />
      </>,
    );
    // A select: the field is a combobox named by its label and value.
    const field = screen.getByRole('combobox', { name: 'Model Gemini Pro' });
    expect(field).toHaveAttribute('aria-expanded', 'false');
    // The selected option's glyph leads the value (the mock's cloud).
    expect(screen.getByRole('combobox', { name: /^Destination/ }).textContent).toContain('cloud');
    // Nothing picked yet: the placeholder.
    expect(screen.getByRole('combobox', { name: 'Agent Select agent' })).toBeInTheDocument();

    fireEvent.click(field);
    expect(field).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('option', { name: /Gemini Flash/ }));
    expect(onChange).toHaveBeenCalledWith('flash');
  });

  it('the field button can open something else', () => {
    const onClick = vi.fn();
    render(<FieldButton id="model" label={MODEL} value={MODEL_NAME} aria-haspopup="dialog" onClick={onClick} />);
    fireEvent.click(screen.getByRole('button', { name: `${MODEL} ${MODEL_NAME}` }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('a group says what it holds while empty and adds from its +', () => {
    const onSelect = vi.fn();
    const add = { label: ADD, options: [{ value: 'bq', label: 'BigQuery', icon: 'database' }], onSelect };
    // A click with no pointer returns focus to the + trigger (kit Menu, XF-08), and its Tooltip reads the theme, as in the app.
    render(
      <ThemeProvider>
        <PanelGroup id="g" title={GROUP} add={add} empty={EMPTY} />
      </ThemeProvider>,
    );
    expect(screen.getByRole('heading', { name: GROUP })).toBeInTheDocument();
    expect(screen.getByText(EMPTY)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: ADD }));
    fireEvent.click(screen.getByText('BigQuery'));
    expect(onSelect).toHaveBeenCalledWith('bq');
  });

  it('a group folds from its chevron', () => {
    render(<PanelGroup id="g" title={GROUP} empty={EMPTY} />);
    const toggle = screen.getByRole('button', { name: GROUP });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('a group opens like the animate-ui accordion: chevron down while folded, turned up while open', () => {
    // AccDisclosure.tsx, after animate-ui's Radix accordion.
    render(<PanelGroup id="g" title={GROUP} empty={EMPTY} defaultOpen={false} />);
    const chevron = screen.getByText('keyboard_arrow_down');
    expect(chevron.className).not.toContain('rotate-180');
    expect(document.getElementById('g-body')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: GROUP }));
    expect(chevron.className).toContain('rotate-180');
    expect(document.getElementById('g-body')).not.toBeNull();
  });

  it('a switch row toggles from its label, and a disabled one does not', () => {
    const onChange = vi.fn();
    render(
      <>
        <ToggleRow id="t1" label={CODE_EXECUTION} checked={false} onCheckedChange={onChange} />
        <ToggleRow id="t2" label={PARTNERS} checked={false} onCheckedChange={onChange} disabled />
      </>,
    );
    fireEvent.click(screen.getByText(CODE_EXECUTION));
    expect(onChange).toHaveBeenCalledWith(true);
    onChange.mockClear();
    fireEvent.click(screen.getByText(PARTNERS));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a slider shows its value without float noise', () => {
    render(<SliderField id="temp" label={TEMPERATURE} value={1.2000000000000002} onChange={vi.fn()} range={[0, 2]} step={0.1} />);
    expect(screen.getByText(TEMPERATURE)).toBeInTheDocument();
    expect(screen.getByText('1.2')).toBeInTheDocument();
  });

  it('spaces the controls of a form 12px apart, items in a group included (user call 2026-10-06)', () => {
    render(
      <PanelGroup id="g" title={GROUP}>
        <div id="a">A</div>
        <div id="b">B</div>
      </PanelGroup>,
    );
    expect(document.getElementById('a')!.parentElement!.className).toContain('gap-3');
    // Header → body is 12px too, as the body's top padding so it opens with the body (accordion).
    expect(document.getElementById('g-body')!.firstElementChild!.className).toContain('pt-3');
  });

  it('a headed field sits 16px under the control above it (user call 2026-10-07)', () => {
    // The column's 12px plus the headed wrapper's 4px, so a heading reads as its own control's.
    render(<SliderField id="tokens" label={GROUP} value={8192} onChange={vi.fn()} range={[1, 65535]} step={1} />);
    expect(document.getElementById('tokens')!.className).toContain(ACC_FIELD_HEADED_CLASS);
    expect(ACC_FIELD_HEADED_CLASS).toBe('mt-1');
  });

  it('the divider is the 16px band with its hairline on the content edge (user call 2026-10-26)', () => {
    const { container } = render(<SettingsPanelDivider />);
    expect(container.firstElementChild!.className).toContain('h-4');
    expect(container.firstElementChild!.className).toContain('px-3');
    expect(container.querySelector('hr')).toBeInTheDocument();
  });

});

describe('AccPageHeader panel toggle', () => {
  // No Hide panel button beside an open panel; its ✕ closes it.
  it('only brings the panel back: hidden while the panel is open, Show panel once it closes', () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      <PageHeader title={PANEL} idPrefix="h" entrance="none" panelToggle={{ open: true, onToggle }} />,
    );
    expect(screen.queryByRole('button', { name: TOOLTIP_HIDE_PANEL })).toBeNull();
    rerender(<PageHeader title={PANEL} idPrefix="h" entrance="none" panelToggle={{ open: false, onToggle }} />);
    const show = screen.getByRole('button', { name: TOOLTIP_SHOW_PANEL });
    expect(show).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(show);
    expect(onToggle).toHaveBeenCalled();
  });

  // The toggle ends the row, after More, on the side the panel opens.
  it('puts Show panel last, after the page actions and More', () => {
    render(
      <PageHeader
        title={PANEL}
        idPrefix="h"
        entrance="none"
        actions={<button type="button" id="h-action" aria-label={COMPARE_LABEL} />}
        moreItems={[{ type: 'action', id: 'h-item', label: PANEL, onSelect: vi.fn() }]}
        panelToggle={{ open: false, onToggle: vi.fn() }}
      />,
    );
    const toggle = screen.getByRole('button', { name: TOOLTIP_SHOW_PANEL });
    const buttons: HTMLElement[] = [...(toggle.closest('header')?.querySelectorAll('button') ?? [])];
    expect(buttons.at(-1)).toBe(toggle);
    expect(buttons.indexOf(document.getElementById('h-action') as HTMLElement)).toBeLessThan(buttons.indexOf(toggle));
  });

  // Custom glyphs share the same primary `on-surface` ink and 20px size as ligature action icons.
  it('draws a custom glyph in primary ink at 20px, like the ligature icons beside it', () => {
    const CustomGlyph: React.FC<{ size?: number }> = ({ size = 20 }) => (
      <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" />
    );
    render(
      <PageHeader
        title={PANEL}
        idPrefix="h"
        entrance="none"
        actions={
          <>
            <HeaderIconButton id="h-compare" icon="sync_alt" label={COMPARE_LABEL} />
            <HeaderIconButton id="h-custom" icon={<CustomGlyph />} label={CODE} />
          </>
        }
      />,
    );
    const compare = document.getElementById('h-compare');
    expect(compare).toHaveClass('text-ui-on-surface');
    expect(compare).not.toHaveClass('text-ui-on-surface-variant');
    const compareGlyph = compare?.querySelector<HTMLElement>('[class*="symbols"]');
    expect(compareGlyph?.textContent).toBe('sync_alt');
    expect(compareGlyph?.style.fontSize).toBe('20px');
    const custom = document.getElementById('h-custom');
    expect(custom).toHaveClass('text-ui-on-surface');
    expect(custom?.querySelector('svg')).toHaveAttribute('width', '20');
  });
});

describe('right side panel 360px content floor (#2072)', () => {
  const MeasureHost: React.FC<{
    hostWidth: number;
    leadingInset?: number;
    initialOpen?: boolean;
    initialOverlayOpen?: boolean;
  }> = ({ hostWidth, leadingInset, initialOpen = true, initialOverlayOpen = false }) => {
    const [open, setOpen] = React.useState(initialOpen);
    const panel = usePanelWidth({ storageKey: 'test.panel-floor-2072', leadingInset });
    const { setHostWidth } = panel;
    React.useLayoutEffect(() => {
      setHostWidth(hostWidth);
    }, [hostWidth, setHostWidth]);
    const disclosure = usePanelDisclosure(panel.fits, open, setOpen, {
      initialOverlayOpen,
      measured: panel.hostWidth > 0,
    });
    const reserve = disclosure.shown && panel.fits ? panelReserve(panel.width) : 0;
    return (
      <div
        data-testid="host"
        data-fits={String(panel.fits)}
        data-caller-open={String(open)}
        data-open={String(disclosure.shown)}
        data-width={String(panel.width)}
        data-reserve={String(reserve)}
      >
        <div data-testid="background">
          <button type="button" id="bg-action">
            {CODE}
          </button>
          {!disclosure.shown && (
            <button type="button" id="show-panel-toggle" onClick={disclosure.show}>
              {TOOLTIP_SHOW_PANEL}
            </button>
          )}
        </div>
        <SettingsPanelSlot
          open={disclosure.shown}
          resize={panel}
          onClose={disclosure.hide}
          ariaLabelledBy="panel-title"
          returnFocusTo={() => document.getElementById('show-panel-toggle')}
        >
          <SettingsPanel id="panel" title={HEADING_SETTINGS} onClose={disclosure.hide}>
            <p>{CONTENT}</p>
            <button type="button" id="panel-inner-action">
              {ADD}
            </button>
          </SettingsPanel>
        </SettingsPanelSlot>
      </div>
    );
  };

  it('hides without mutating caller state when narrow, opens as an accessible modal sheet with focus trap/inert/focus return, and keeps manual close on widen', async () => {
    // 960px viewport minus 240px left nav = 720px host: 720 - 24 (left) - 356 (320 panel + 12 + 24) = 340 < 360.
    const { container, rerender } = render(<MeasureHost hostWidth={720} />);
    const host = () => screen.getByTestId('host');
    expect(host().dataset.fits).toBe('false');
    // Caller's open preference stays true while the panel is auto-hidden.
    expect(host().dataset.callerOpen).toBe('true');
    expect(host().dataset.open).toBe('false');
    expect(host().dataset.reserve).toBe('0');
    expect(container.querySelector('[data-acc-settings-panel-slot]')).toBeNull();

    // Header "Show panel" toggle brings it back as a modal dialog sheet over a scrim without reserving content width.
    const showBtn = screen.getByRole('button', { name: TOOLTIP_SHOW_PANEL });
    showBtn.focus();
    fireEvent.click(showBtn);
    expect(host().dataset.open).toBe('true');
    expect(host().dataset.reserve).toBe('0');

    const dialog = screen.getByRole('dialog', { name: HEADING_SETTINGS });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('data-acc-settings-panel-overlay');
    expect(dialog.style.maxWidth).toBe('min(75%, 384px)');
    expect(container.querySelector('[data-acc-settings-panel-scrim]')).not.toBeNull();
    expect(screen.queryByRole('separator', { name: ACC_PANEL_ARIA_RESIZE })).toBeNull();
    // Background behind the scrim goes inert so shortcuts and clicks behind cannot fire.
    expect(screen.getByTestId('background')).toHaveAttribute('inert');

    // Focus enters the modal sheet and Tab stays trapped inside it.
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    const closeBtn = document.getElementById('panel-close')!;
    const innerBtn = document.getElementById('panel-inner-action')!;
    innerBtn.focus();
    fireEvent.keyDown(document, { key: 'Tab', bubbles: true, cancelable: true });
    expect(document.activeElement).toBe(closeBtn);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
    expect(document.activeElement).toBe(innerBtn);

    // Pressing Escape dismisses the modal sheet, clears inert, and returns focus to the remounted Show panel toggle.
    fireEvent.keyDown(document, { key: 'Escape', bubbles: true, cancelable: true });
    await waitFor(() => expect(host().dataset.open).toBe('false'));
    expect(screen.getByTestId('background')).not.toHaveAttribute('inert');
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById('show-panel-toggle')));

    // Reopen and dismiss via scrim click; because the user closed it manually, widening does not force it open.
    fireEvent.click(screen.getByRole('button', { name: TOOLTIP_SHOW_PANEL }));
    expect(host().dataset.open).toBe('true');
    fireEvent.click(container.querySelector('[data-acc-settings-panel-scrim]')!);
    await waitFor(() => expect(host().dataset.open).toBe('false'));
    expect(host().dataset.callerOpen).toBe('false');

    rerender(<MeasureHost hostWidth={908} />);
    expect(host().dataset.fits).toBe('true');
    expect(host().dataset.open).toBe('false');
  });

  it('honors an explicit initialOverlayOpen (such as a ?tab= deep link) on a narrow host', () => {
    render(<MeasureHost hostWidth={720} initialOverlayOpen />);
    const host = screen.getByTestId('host');
    expect(host.dataset.fits).toBe('false');
    expect(host.dataset.open).toBe('true');
    expect(host.dataset.reserve).toBe('0');
    expect(screen.getByRole('dialog', { name: HEADING_SETTINGS })).toHaveAttribute('aria-modal', 'true');
  });

  it('restores an auto-hidden panel when the host widens back above the threshold, non-modally', () => {
    const { rerender } = render(<MeasureHost hostWidth={720} />);
    const host = () => screen.getByTestId('host');
    expect(host().dataset.fits).toBe('false');
    expect(host().dataset.open).toBe('false');

    // Collapsing the left nav at 960px yields a 908px host: panel fits at 340px again and restores non-modally.
    rerender(<MeasureHost hostWidth={908} />);
    expect(host().dataset.fits).toBe('true');
    expect(host().dataset.open).toBe('true');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('background')).not.toHaveAttribute('inert');
    expect(Number(host().dataset.width)).toBe(ACC_SETTINGS_PANEL_WIDTH);
    expect(908 - 24 - Number(host().dataset.reserve)).toBeGreaterThanOrEqual(ACC_PANEL_MIN_CONTENT);
  });

  it('clamps width at 800px collapsed (748px host) so content stays at or above 360px for both 24px and 28px leading insets', () => {
    const { rerender } = render(<MeasureHost hostWidth={748} />);
    const host = () => screen.getByTestId('host');
    expect(host().dataset.fits).toBe('true');
    expect(host().dataset.open).toBe('true');
    expect(Number(host().dataset.width)).toBe(328);
    expect(Number(host().dataset.width)).toBeGreaterThanOrEqual(ACC_SETTINGS_PANEL_MIN_WIDTH);
    expect(748 - 24 - Number(host().dataset.reserve)).toBe(ACC_PANEL_MIN_CONTENT);

    // Inspector uses a 28px leading inset (pl-7): at 748px host, panel clamps to 324px leaving 360px for the graph.
    rerender(<MeasureHost hostWidth={748} leadingInset={ACC_PAGE_LEADING_INSET} />);
    expect(host().dataset.fits).toBe('true');
    expect(Number(host().dataset.width)).toBe(324);
    expect(748 - ACC_PAGE_LEADING_INSET - Number(host().dataset.reserve)).toBe(ACC_PANEL_MIN_CONTENT);
  });

  it('treats an unmeasured (0px) host as fitting so jsdom mounts without layout do not spuriously hide', () => {
    render(<MeasureHost hostWidth={0} />);
    const host = screen.getByTestId('host');
    expect(host.dataset.fits).toBe('true');
    expect(host.dataset.open).toBe('true');
    expect(Number(host.dataset.width)).toBe(ACC_SETTINGS_PANEL_WIDTH);
  });

  it('clears initialOverlayOpen after a wide mount so later narrowing auto-hides and shows the Show panel toggle (#2101)', async () => {
    const { container, rerender } = render(<MeasureHost hostWidth={860} initialOverlayOpen />);
    const host = () => screen.getByTestId('host');
    expect(host().dataset.fits).toBe('true');
    expect(host().dataset.open).toBe('true');
    expect(screen.queryByRole('button', { name: TOOLTIP_SHOW_PANEL })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();

    // Narrow to 620px: must auto-hide cleanly and show the "Show panel" toggle (never stay stuck open or hide behind a mismatched slot state).
    rerender(<MeasureHost hostWidth={620} initialOverlayOpen />);
    expect(host().dataset.fits).toBe('false');
    expect(host().dataset.open).toBe('false');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(container.querySelector('[data-acc-settings-panel-scrim]')).toBeNull();
    const showBtn = screen.getByRole('button', { name: TOOLTIP_SHOW_PANEL });

    // Reopening from Show panel while narrow opens a real modal sheet.
    showBtn.focus();
    fireEvent.click(showBtn);
    const dialog = screen.getByRole('dialog', { name: HEADING_SETTINGS });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('background')).toHaveAttribute('inert');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });

  it('engages a real modal (inert, focus move, Escape) even if a direct SettingsPanelSlot consumer narrows while open, and releases on widen (#2101)', async () => {
    const DirectHost: React.FC<{ hostWidth: number; initialOpen?: boolean }> = ({ hostWidth, initialOpen = true }) => {
      const [open, setOpen] = React.useState(initialOpen);
      const panel = usePanelWidth({ storageKey: 'test.panel-direct-2101' });
      const { setHostWidth } = panel;
      React.useLayoutEffect(() => {
        setHostWidth(hostWidth);
      }, [hostWidth, setHostWidth]);
      return (
        <div>
          <div data-testid="direct-bg">
            <button type="button" id="direct-bg-btn" onClick={() => setOpen(true)}>
              {CODE}
            </button>
          </div>
          <SettingsPanelSlot open={open} resize={panel} onClose={() => setOpen(false)} ariaLabelledBy="direct-panel-title">
            <SettingsPanel id="direct-panel" title={HEADING_SETTINGS} onClose={() => setOpen(false)}>
              <p>{CONTENT}</p>
            </SettingsPanel>
          </SettingsPanelSlot>
        </div>
      );
    };

    // Start wide (860px) with panel open side-by-side (non-modal).
    const { container, rerender } = render(<DirectHost hostWidth={860} />);
    expect(container.querySelector('[data-acc-settings-panel-slot]')).not.toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('direct-bg')).not.toHaveAttribute('inert');

    // Narrow to 620px while open stays true without usePanelDisclosure: modal must fully engage (never a fake modal).
    rerender(<DirectHost hostWidth={620} />);
    const dialog = screen.getByRole('dialog', { name: HEADING_SETTINGS });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(container.querySelector('[data-acc-settings-panel-scrim]')).not.toBeNull();
    expect(screen.getByTestId('direct-bg')).toHaveAttribute('inert');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    // Widening back releases modal effects cleanly and keeps the panel open inline.
    rerender(<DirectHost hostWidth={860} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('direct-bg')).not.toHaveAttribute('inert');
    expect(container.querySelector('[data-acc-settings-panel-slot]')).not.toBeNull();
    await waitFor(() => expect(container.querySelector('[data-acc-settings-panel-scrim]')).toBeNull());

    // Narrow again and verify Escape dismisses cleanly.
    rerender(<DirectHost hostWidth={620} />);
    const dialogAgain = screen.getByRole('dialog', { name: HEADING_SETTINGS });
    await waitFor(() => expect(dialogAgain.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(document, { key: 'Escape', bubbles: true, cancelable: true });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByTestId('direct-bg')).not.toHaveAttribute('inert');
  });

  it('opens a direct SettingsPanelSlot consumer as a real modal (inert, focus move, Escape) when opened while narrow (#2101)', async () => {
    const DirectHost: React.FC<{ hostWidth: number; initialOpen?: boolean }> = ({ hostWidth, initialOpen = false }) => {
      const [open, setOpen] = React.useState(initialOpen);
      const panel = usePanelWidth({ storageKey: 'test.panel-direct-narrow-2101' });
      const { setHostWidth } = panel;
      React.useLayoutEffect(() => {
        setHostWidth(hostWidth);
      }, [hostWidth, setHostWidth]);
      return (
        <div>
          <div data-testid="narrow-bg">
            <button type="button" id="narrow-open-btn" onClick={() => setOpen(true)}>
              {TOOLTIP_SHOW_PANEL}
            </button>
          </div>
          <SettingsPanelSlot open={open} resize={panel} onClose={() => setOpen(false)} ariaLabelledBy="narrow-panel-title">
            <SettingsPanel id="narrow-panel" title={HEADING_SETTINGS} onClose={() => setOpen(false)}>
              <p>{CONTENT}</p>
            </SettingsPanel>
          </SettingsPanelSlot>
        </div>
      );
    };

    const { container } = render(<DirectHost hostWidth={620} />);
    expect(screen.queryByRole('dialog')).toBeNull();

    const trigger = screen.getByRole('button', { name: TOOLTIP_SHOW_PANEL });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: HEADING_SETTINGS });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(container.querySelector('[data-acc-settings-panel-scrim]')).not.toBeNull();
    expect(screen.getByTestId('narrow-bg')).toHaveAttribute('inert');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    fireEvent.keyDown(document, { key: 'Escape', bubbles: true, cancelable: true });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByTestId('narrow-bg')).not.toHaveAttribute('inert');
  });

  it('runs fallback focus return inside withFocusRestore so tooltips on the landing control do not auto-open (#2101)', async () => {
    resetInputTracking();
    let restoringAtFocus: boolean | null = null;
    let calls = 0;
    const FallbackHost: React.FC = () => {
      const [open, setOpen] = React.useState(false);
      const panel = usePanelWidth({ storageKey: 'test.panel-fallback-2101' });
      const { setHostWidth } = panel;
      React.useLayoutEffect(() => {
        setHostWidth(720);
      }, [setHostWidth]);
      return (
        <div>
          {!open && (
            <button type="button" id="fallback-toggle" onClick={() => setOpen(true)}>
              {TOOLTIP_SHOW_PANEL}
            </button>
          )}
          <SettingsPanelSlot
            open={open}
            resize={panel}
            onClose={() => setOpen(false)}
            ariaLabelledBy="fallback-panel-title"
            // First call (usePopup's closed()) returns null so SettingsPanelSlot's fallback layout effect runs.
            returnFocusTo={() => (++calls === 1 ? null : document.getElementById('fallback-toggle'))}
          >
            <SettingsPanel id="fallback-panel" title={HEADING_SETTINGS} onClose={() => setOpen(false)}>
              <p>{CONTENT}</p>
            </SettingsPanel>
          </SettingsPanelSlot>
        </div>
      );
    };

    render(<FallbackHost />);
    fireEvent.click(screen.getByRole('button', { name: TOOLTIP_SHOW_PANEL }));
    const dialog = screen.getByRole('dialog', { name: HEADING_SETTINGS });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    const onFocusIn = (e: Event) => {
      if ((e.target as HTMLElement | null)?.id === 'fallback-toggle') {
        restoringAtFocus = isFocusRestoring();
      }
    };
    document.addEventListener('focusin', onFocusIn);
    try {
      fireEvent.keyDown(document, { key: 'Escape', bubbles: true, cancelable: true });
      await waitFor(() => expect(document.activeElement).toBe(document.getElementById('fallback-toggle')));
      expect(calls).toBeGreaterThanOrEqual(2);
      expect(restoringAtFocus).toBe(true);
    } finally {
      document.removeEventListener('focusin', onFocusIn);
    }
  });

  it('opens a PanelGroup header hover card on pointer hover and closes it on toggle click', () => {
    resetHoverQuietForTests();
    render(
      <PanelGroup
        id="hdr-hover"
        title={GROUP}
        meta="ADK only"
        headerHover={{ title: 'ADK controls only', body: EMPTY, marker: 'data-test-group-hover' }}
        variant="section"
      >
        <div>{CONTENT}</div>
      </PanelGroup>,
    );
    const toggle = document.getElementById('hdr-hover-toggle')!;
    expect(document.querySelector('[data-test-group-hover]')).toBeNull();
    fireEvent.pointerEnter(toggle, { pointerType: 'mouse' });
    const card = document.querySelector<HTMLElement>('[data-test-group-hover]')!;
    expect(card).not.toBeNull();
    expect(card.textContent).toContain('ADK controls only');
    expect(card.textContent).toContain(EMPTY);
    expectHoverAnatomy(card.firstElementChild as HTMLElement);
    // Clicking folds the section and dismisses the hover card.
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(document.querySelector('[data-test-group-hover]')).toBeNull();
  });

  it('exposes a focusable header button for non-collapsible PanelGroups with headerHover', () => {
    render(
      <PanelGroup
        id="hdr-static"
        title={GROUP}
        meta="Unavailable"
        collapsible={false}
        headerHover={{ title: 'Controls unavailable', body: EMPTY, marker: 'data-test-static-hover' }}
        variant="section"
      />,
    );
    expect(document.getElementById('hdr-static-toggle')).toBeNull();
    expect(document.getElementById('hdr-static-body')).toBeNull();
    const info = document.getElementById('hdr-static-info')!;
    expect(info.tagName).toBe('BUTTON');
    fireEvent.click(info);
    const card = document.querySelector<HTMLElement>('[data-test-static-hover]')!;
    expect(card).not.toBeNull();
    expectHoverAnatomy(card.firstElementChild as HTMLElement);
    fireEvent.click(info);
    expect(document.querySelector('[data-test-static-hover]')).toBeNull();
  });
});

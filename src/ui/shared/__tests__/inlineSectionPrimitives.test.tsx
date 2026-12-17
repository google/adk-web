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

import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SDK_ANNOUNCER_ATTR } from '../../../sdk/core/kernel/announce.ts';
import { fire } from '../../../sdk/core/drag/__tests__/dragHarness.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/index.ts';
import { PREVIEW_EDGES } from '../addSlot.ts';
import { CARD_RESIZE_ROW_DRAG_PX, CardResizeHandle } from '../CardResizeHandle.tsx';
import { ACC_ACTION_GLYPH } from '../HeaderIconButton.tsx';
import {
  INLINE_ADD_DRAWER_WIDTH,
  InlineConfirmAddButton,
  InlineConfirmAddGlyph,
} from '../InlineConfirmAddButton.tsx';
import { INLINE_DELETE_SHELL_MS } from '../InlineDeleteButton.tsx';
import { SectionGhostCard, SectionGhostRow } from '../SectionGhostCard.tsx';
import { SectionInlineEditBar } from '../SectionInlineEditBar.tsx';
import {
  ACC_INLINE_EDIT_CANCEL,
  ACC_INLINE_EDIT_SAVE,
  accInlineEditSectionCancel,
  accInlineEditSectionSave,
} from '../../../copy.ts';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  resetInputTracking();
});

const ADD_LABEL = 'Add Cost & usage';
const CANCEL_ARM_LABEL = 'Keep editing';
const CONFIRM_ADD_LABEL = 'Confirm add Cost & usage';
const BACK_OUT_LABEL = 'Back out';
const PROMPT_LABEL = 'Confirm add Cost & usage?';
const DISABLED_REASON = 'Add at least one card first';

const RESIZE_EDGE_LABEL = 'Resize card width';
const RESIZE_CORNER_LABEL = 'Resize card width and height';
const STEPS = [3, 4, 6, 8, 9, 12] as const;
const formatCardSize = (colSpan: number, rowSpan: 1 | 2) => `${colSpan} cols · ${rowSpan === 2 ? 'Tall' : 'Standard'}`;

const GHOST_TITLE = 'Add card';
const GHOST_SUBTITLE = 'Metric, table, or chart';
const GHOST_ARIA = 'Add card to section';

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

describe('InlineConfirmAddButton', () => {
  const draw = (props: Partial<React.ComponentProps<typeof InlineConfirmAddButton>> = {}) => {
    const onConfirm = vi.fn();
    const onArmedChange = vi.fn();
    const view = render(
      <div>
        <button type="button" id="before">
          before
        </button>
        <InlineConfirmAddButton
          id="add-confirm"
          label={ADD_LABEL}
          cancelArmLabel={CANCEL_ARM_LABEL}
          confirmLabel={CONFIRM_ADD_LABEL}
          backOutLabel={BACK_OUT_LABEL}
          promptLabel={PROMPT_LABEL}
          onConfirm={onConfirm}
          onArmedChange={onArmedChange}
          {...props}
        />
        <button type="button" id="after">
          after
        </button>
      </div>,
    );
    const root = () => document.querySelector<HTMLElement>('[data-inline-add-confirm]')!;
    const trigger = () => document.getElementById('add-confirm') as HTMLButtonElement;
    const confirm = () => document.getElementById('add-confirm-confirm') as HTMLButtonElement;
    const backOut = () => document.getElementById('add-confirm-back-out') as HTMLButtonElement;
    const drawer = () => document.getElementById('add-confirm-drawer')!;
    const armed = () => root().hasAttribute('data-armed');
    return { view, onConfirm, onArmedChange, root, trigger, confirm, backOut, drawer, armed };
  };

  it('rests idle as one icon action with closed inert drawer and no confirm buttons drawn', () => {
    const ui = draw();
    expect(screen.getByRole('button', { name: ADD_LABEL })).toBe(ui.trigger());
    expect(ui.trigger().getAttribute('aria-expanded')).toBe('false');
    expect(ui.trigger().getAttribute('aria-controls')).toBe('add-confirm-drawer');
    expect(ui.trigger().querySelector('[data-inline-add-glyph]')).toBeTruthy();
    expect(ui.drawer().hasAttribute('inert')).toBe(true);
    expect(ui.drawer().getAttribute('aria-hidden')).toBe('true');
    expect(ui.drawer().style.width).toBe('0px');
    expect(ui.confirm()).toBeNull();
    expect(ui.backOut()).toBeNull();
  });

  it('arms on click, opens drawer with confirm and back-out discs, announces prompt, and notifies host', async () => {
    const ui = draw();
    fireEvent.click(ui.trigger());
    expect(ui.armed()).toBe(true);
    expect(ui.onArmedChange).toHaveBeenLastCalledWith(true);
    expect(ui.trigger().getAttribute('aria-label')).toBe(CANCEL_ARM_LABEL);
    expect(ui.trigger().getAttribute('aria-expanded')).toBe('true');
    expect(ui.trigger().className).toContain('--sys-color-accent-fixed');
    expect(ui.drawer().hasAttribute('inert')).toBe(false);
    expect(ui.drawer().style.width).toBe(`${INLINE_ADD_DRAWER_WIDTH}px`);
    expect(ui.confirm().getAttribute('aria-label')).toBe(CONFIRM_ADD_LABEL);
    expect(ui.confirm().hasAttribute('data-inline-add-accept')).toBe(true);
    expect(ui.backOut().getAttribute('aria-label')).toBe(BACK_OUT_LABEL);
    expect(ui.backOut().hasAttribute('data-inline-add-back-out')).toBe(true);
    expect(ui.confirm().tabIndex).toBe(0);
    expect(ui.backOut().tabIndex).toBe(0);

    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    const said = [...document.querySelectorAll(`[${SDK_ANNOUNCER_ATTR}]`)].map((el) => el.textContent).join('|');
    expect(said).toContain(PROMPT_LABEL);
    expect(ui.onConfirm).not.toHaveBeenCalled();
  });

  it('disarms on Back out and returns focus to trigger when focus was in drawer', () => {
    const ui = draw();
    fireEvent.click(ui.trigger());
    act(() => ui.backOut().focus());
    fireEvent.click(ui.backOut());
    expect(ui.armed()).toBe(false);
    expect(ui.onArmedChange).toHaveBeenLastCalledWith(false);
    expect(document.activeElement).toBe(ui.trigger());
    expect(ui.onConfirm).not.toHaveBeenCalled();
  });

  it('disarms on Escape inside the control without leaking Escape to an outer handler', () => {
    const ui = draw();
    const outerEscape = vi.fn();
    document.addEventListener('keydown', outerEscape);
    fireEvent.click(ui.trigger());
    expect(ui.root().hasAttribute('data-sdk-own-escape')).toBe(true);
    act(() => ui.confirm().focus());
    fireEvent.keyDown(ui.confirm(), { key: 'Escape' });
    expect(ui.armed()).toBe(false);
    expect(outerEscape).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(ui.trigger());
    document.removeEventListener('keydown', outerEscape);
  });

  it('disarms on second trigger press, outside pointerdown, and focus leaving', () => {
    const ui = draw();
    fireEvent.click(ui.trigger());
    fireEvent.click(ui.trigger());
    expect(ui.armed()).toBe(false);

    fireEvent.click(ui.trigger());
    fireEvent.pointerDown(document.getElementById('after')!);
    expect(ui.armed()).toBe(false);

    act(() => ui.trigger().focus());
    fireEvent.click(ui.trigger());
    act(() => ui.confirm().focus());
    expect(ui.armed()).toBe(true);
    act(() => document.getElementById('after')!.focus());
    expect(ui.armed()).toBe(false);
  });

  it('invokes onConfirm when Confirm disc is clicked', () => {
    const ui = draw();
    fireEvent.click(ui.trigger());
    fireEvent.click(ui.confirm());
    expect(ui.onConfirm).toHaveBeenCalledTimes(1);
  });

  it('unmounts drawer buttons after close animation and respects disabledReason', () => {
    vi.useFakeTimers();
    const ui = draw();
    fireEvent.click(ui.trigger());
    expect(ui.confirm()).toBeTruthy();
    fireEvent.click(ui.trigger());
    expect(ui.confirm()).toBeTruthy();
    expect(ui.confirm().tabIndex).toBe(-1);
    act(() => vi.advanceTimersByTime(INLINE_DELETE_SHELL_MS));
    expect(ui.confirm()).toBeNull();
    expect(ui.backOut()).toBeNull();
    ui.view.unmount();

    const disabled = draw({ disabledReason: DISABLED_REASON });
    expect(disabled.trigger().getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(disabled.trigger());
    expect(disabled.armed()).toBe(false);
    expect(disabled.onConfirm).not.toHaveBeenCalled();
  });

  it('shows custom idle tooltip while preserving aria-label, switches to cancelArmLabel when armed, and falls back to label when omitted', () => {
    vi.useFakeTimers();
    const ui = draw({ tooltip: 'Confirm adding section' });
    expect(ui.trigger().getAttribute('aria-label')).toBe(ADD_LABEL);
    expect(ui.trigger().getAttribute('title')).toBeNull();

    fireEvent.mouseEnter(ui.trigger());
    act(() => vi.advanceTimersByTime(500));
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('Confirm adding section');
    fireEvent.mouseLeave(ui.trigger());
    act(() => vi.advanceTimersByTime(500));

    // Armed trigger switches tooltip to cancelArmLabel.
    fireEvent.click(ui.trigger());
    fireEvent.mouseEnter(ui.trigger());
    act(() => vi.advanceTimersByTime(500));
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(CANCEL_ARM_LABEL);
    fireEvent.mouseLeave(ui.trigger());
    act(() => vi.advanceTimersByTime(500));
    ui.view.unmount();

    // Without tooltip prop, idle trigger falls back to label.
    const fallback = draw();
    fireEvent.mouseEnter(fallback.trigger());
    act(() => vi.advanceTimersByTime(500));
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(ADD_LABEL);
    fireEvent.mouseLeave(fallback.trigger());
  });

  it('draws InlineConfirmAddGlyph as a geometric checkmark glyph at action glyph size on 20x20 viewBox', () => {
    render(<InlineConfirmAddGlyph />);
    const svg = document.querySelector<SVGSVGElement>('[data-inline-add-glyph]')!;
    expect(svg.getAttribute('width')).toBe(String(ACC_ACTION_GLYPH));
    expect(svg.getAttribute('height')).toBe(String(ACC_ACTION_GLYPH));
    expect(svg.getAttribute('viewBox')).toBe('0 0 20 20');
    expect(Number(svg.getAttribute('stroke-width'))).toBeCloseTo(1.3, 2);
    expect(svg.querySelector('[data-inline-add-body]')).toBeTruthy();
    expect(svg.querySelector('[data-inline-add-check]')).toBeTruthy();
  });

  it('forwards triggerData, disarms on unmount while armed, and disarms if disabledReason appears', () => {
    const ui = draw({ triggerData: { 'data-stage-confirm': 'cost' } });
    expect(ui.trigger().getAttribute('data-stage-confirm')).toBe('cost');
    fireEvent.click(ui.trigger());
    expect(ui.onArmedChange).toHaveBeenLastCalledWith(true);
    ui.view.unmount();
    expect(ui.onArmedChange).toHaveBeenLastCalledWith(false);

    const onConfirm = vi.fn();
    const onArmedChange = vi.fn();
    const at = (reason?: string) => (
      <InlineConfirmAddButton
        id="add-dyn"
        label={ADD_LABEL}
        cancelArmLabel={CANCEL_ARM_LABEL}
        confirmLabel={CONFIRM_ADD_LABEL}
        backOutLabel={BACK_OUT_LABEL}
        promptLabel={PROMPT_LABEL}
        onConfirm={onConfirm}
        onArmedChange={onArmedChange}
        disabledReason={reason}
      />
    );
    const view = render(at());
    const trigger = () => document.getElementById('add-dyn') as HTMLButtonElement;
    fireEvent.click(trigger());
    act(() => (document.getElementById('add-dyn-confirm') as HTMLButtonElement).focus());
    view.rerender(at(DISABLED_REASON));
    expect(document.querySelector('[data-inline-add-confirm]')!.hasAttribute('data-armed')).toBe(false);
    expect(onArmedChange).toHaveBeenLastCalledWith(false);
    expect(document.activeElement).toBe(trigger());
  });
});

describe('CardResizeHandle', () => {
  const Harness: React.FC<{
    initialColSpan?: number;
    initialRowSpan?: 1 | 2;
    defaultColSpan?: number;
    onChangeSpy?: (next: { colSpan: number; rowSpan: 1 | 2 }) => void;
    onDraggingSpy?: (dragging: boolean) => void;
    onCardClick?: () => void;
    onCardPointerDown?: () => void;
  }> = ({
    initialColSpan = 6,
    initialRowSpan = 1,
    defaultColSpan,
    onChangeSpy,
    onDraggingSpy,
    onCardClick,
    onCardPointerDown,
  }) => {
    const [size, setSize] = useState<{ colSpan: number; rowSpan: 1 | 2 }>({
      colSpan: initialColSpan,
      rowSpan: initialRowSpan,
    });
    return (
      <div data-acc-status-grid="">
        <div
          data-testid="card"
          className="relative"
          onClick={onCardClick}
          onPointerDown={onCardPointerDown}
        >
          <CardResizeHandle
            id="card-resize"
            colSpan={size.colSpan}
            rowSpan={size.rowSpan}
            defaultColSpan={defaultColSpan}
            steps={STEPS}
            resizeLabel={RESIZE_EDGE_LABEL}
            cornerLabel={RESIZE_CORNER_LABEL}
            formatValueText={formatCardSize}
            onChange={(next) => {
              setSize(next);
              onChangeSpy?.(next);
            }}
            onDraggingChange={onDraggingSpy}
          />
        </div>
      </div>
    );
  };

  it('steps colSpan with ArrowRight/ArrowLeft, jumps bounds with Home/End, and resets on Enter', () => {
    const onChangeSpy = vi.fn();
    render(<Harness initialColSpan={6} onChangeSpy={onChangeSpy} />);
    const edge = document.querySelector<HTMLElement>('[data-card-resize-edge]')!;
    expect(edge.getAttribute('role')).toBe('separator');
    expect(edge.getAttribute('aria-label')).toBe(RESIZE_EDGE_LABEL);
    expect(edge.getAttribute('aria-valuenow')).toBe('6');
    expect(edge.getAttribute('aria-valuemin')).toBe('3');
    expect(edge.getAttribute('aria-valuemax')).toBe('12');
    expect(edge.getAttribute('aria-valuetext')).toBe('6 cols · Standard');

    fireEvent.keyDown(edge, { key: 'ArrowRight' });
    expect(edge.getAttribute('aria-valuenow')).toBe('8');
    expect(onChangeSpy).toHaveBeenLastCalledWith({ colSpan: 8, rowSpan: 1 });

    fireEvent.keyDown(edge, { key: 'ArrowLeft' });
    expect(edge.getAttribute('aria-valuenow')).toBe('6');
    expect(onChangeSpy).toHaveBeenLastCalledWith({ colSpan: 6, rowSpan: 1 });

    fireEvent.keyDown(edge, { key: 'End' });
    expect(edge.getAttribute('aria-valuenow')).toBe('12');
    expect(onChangeSpy).toHaveBeenLastCalledWith({ colSpan: 12, rowSpan: 1 });

    fireEvent.keyDown(edge, { key: 'Home' });
    expect(edge.getAttribute('aria-valuenow')).toBe('3');
    expect(onChangeSpy).toHaveBeenLastCalledWith({ colSpan: 3, rowSpan: 1 });

    fireEvent.keyDown(edge, { key: 'Enter' });
    expect(edge.getAttribute('aria-valuenow')).toBe('6');
    expect(onChangeSpy).toHaveBeenLastCalledWith({ colSpan: 6, rowSpan: 1 });
  });

  it('steps rowSpan with ArrowDown/ArrowUp on corner handle and resets both dimensions on Enter', () => {
    const onChangeSpy = vi.fn();
    render(<Harness initialColSpan={6} initialRowSpan={1} onChangeSpy={onChangeSpy} />);
    const corner = document.querySelector<HTMLElement>('[data-card-resize-corner]')!;
    expect(corner.getAttribute('role')).toBe('separator');
    expect(corner.getAttribute('aria-label')).toBe(RESIZE_CORNER_LABEL);

    fireEvent.keyDown(corner, { key: 'ArrowDown' });
    expect(onChangeSpy).toHaveBeenLastCalledWith({ colSpan: 6, rowSpan: 2 });
    expect(corner.getAttribute('aria-valuetext')).toBe('6 cols · Tall');

    fireEvent.keyDown(corner, { key: 'ArrowRight' });
    expect(onChangeSpy).toHaveBeenLastCalledWith({ colSpan: 8, rowSpan: 2 });
    expect(corner.getAttribute('aria-valuetext')).toBe('8 cols · Tall');

    fireEvent.keyDown(corner, { key: 'ArrowUp' });
    expect(onChangeSpy).toHaveBeenLastCalledWith({ colSpan: 8, rowSpan: 1 });
    expect(corner.getAttribute('aria-valuetext')).toBe('8 cols · Standard');

    fireEvent.keyDown(corner, { key: 'ArrowDown' });
    expect(onChangeSpy).toHaveBeenLastCalledWith({ colSpan: 8, rowSpan: 2 });

    fireEvent.keyDown(corner, { key: 'Enter' });
    expect(onChangeSpy).toHaveBeenLastCalledWith({ colSpan: 6, rowSpan: 1 });
    expect(corner.getAttribute('aria-valuetext')).toBe('6 cols · Standard');
  });

  it('stops click and pointerdown propagation so card click and reorder drag never fire', () => {
    const onCardClick = vi.fn();
    const onCardPointerDown = vi.fn();
    render(<Harness onCardClick={onCardClick} onCardPointerDown={onCardPointerDown} />);
    const edge = document.querySelector<HTMLElement>('[data-card-resize-edge]')!;
    const corner = document.querySelector<HTMLElement>('[data-card-resize-corner]')!;

    fireEvent.click(edge);
    fireEvent.click(corner);
    fireEvent.pointerDown(edge, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(window, { pointerId: 1 });
    fireEvent.pointerDown(corner, { button: 0, pointerId: 2 });
    fireEvent.pointerUp(window, { pointerId: 2 });

    expect(onCardClick).not.toHaveBeenCalled();
    expect(onCardPointerDown).not.toHaveBeenCalled();
  });

  it('shows live size badge only while actively dragging and snaps 2D corner drag', async () => {
    const onDraggingSpy = vi.fn();
    render(<Harness initialColSpan={6} initialRowSpan={1} onDraggingSpy={onDraggingSpy} />);
    const corner = document.querySelector<HTMLElement>('[data-card-resize-corner]')!;

    expect(document.querySelector('[data-card-resize-badge]')).toBeNull();

    await act(async () => void fire(corner, 'pointerdown', { x: 100, y: 100 }));
    expect(onDraggingSpy).toHaveBeenLastCalledWith(true);
    expect(document.querySelector('[data-card-resize-badge]')?.textContent).toBe('6 cols · Standard');

    await act(async () => {
      fire(window, 'pointermove', { x: 185, y: 100 + CARD_RESIZE_ROW_DRAG_PX + 4 });
      await nextFrame();
    });
    expect(document.querySelector('[data-card-resize-badge]')?.textContent).toBe('8 cols · Tall');

    await act(async () => void fire(corner, 'pointerup', { x: 185, y: 100 + CARD_RESIZE_ROW_DRAG_PX + 4 }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(onDraggingSpy).toHaveBeenLastCalledWith(false);
    expect(document.querySelector('[data-card-resize-badge]')).toBeNull();
  });

  it('restores original size when Escape cancels an in-flight edge or corner drag', async () => {
    const onDraggingSpy = vi.fn();
    render(<Harness initialColSpan={6} initialRowSpan={1} onDraggingSpy={onDraggingSpy} />);
    const edge = document.querySelector<HTMLElement>('[data-card-resize-edge]')!;
    const corner = document.querySelector<HTMLElement>('[data-card-resize-corner]')!;

    // Edge drag canceled with Escape
    await act(async () => void fire(edge, 'pointerdown', { x: 100, y: 20 }));
    await act(async () => {
      fire(window, 'pointermove', { x: 190, y: 20 });
      await nextFrame();
    });
    expect(edge.getAttribute('aria-valuenow')).toBe('8');
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await act(async () => void fire(edge, 'pointerup', { x: 190, y: 20 }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(edge.getAttribute('aria-valuenow')).toBe('6');
    expect(document.querySelector('[data-card-resize-badge]')).toBeNull();

    // Corner 2D drag canceled with Escape restores both colSpan and rowSpan
    await act(async () => void fire(corner, 'pointerdown', { x: 100, y: 100 }));
    await act(async () => {
      fire(window, 'pointermove', { x: 190, y: 100 + CARD_RESIZE_ROW_DRAG_PX + 10 });
      await nextFrame();
    });
    expect(corner.getAttribute('aria-valuetext')).toBe('8 cols · Tall');
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    await act(async () => void fire(corner, 'pointerup', { x: 190, y: 100 + CARD_RESIZE_ROW_DRAG_PX + 10 }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(corner.getAttribute('aria-valuetext')).toBe('6 cols · Standard');
    expect(onDraggingSpy).toHaveBeenLastCalledWith(false);
    expect(document.querySelector('[data-card-resize-badge]')).toBeNull();
  });
});

describe('SectionGhostCard', () => {
  it('renders an accessible full-opacity button with title, subtitle, preview edge, and click handler', () => {
    const onClick = vi.fn();
    render(
      <SectionGhostCard
        id="ghost-add"
        title={GHOST_TITLE}
        subtitle={GHOST_SUBTITLE}
        ariaLabel={GHOST_ARIA}
        corners="rounded-ss-small rounded-se-card rounded-es-small rounded-ee-card"
        onClick={onClick}
      />,
    );

    const btn = screen.getByRole('button', { name: GHOST_ARIA });
    expect(btn.id).toBe('ghost-add');
    expect(btn.hasAttribute('data-section-ghost-card')).toBe(true);
    expect(btn.className).toContain('opacity-100');
    expect(btn.className).not.toMatch(/opacity-(?:[0-9]|[1-9][0-9])\b/);
    expect(btn.className).toContain(PREVIEW_EDGES);
    expect(btn.className).toContain('rounded-se-card');
    expect(btn.querySelector('[data-section-ghost-edge]')).toBeTruthy();
    expect(btn).toHaveTextContent(GHOST_TITLE);
    expect(btn).toHaveTextContent(GHOST_SUBTITLE);

    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('defaults corners to rounded-card when omitted', () => {
    render(
      <SectionGhostCard
        id="ghost-default"
        title={GHOST_TITLE}
        subtitle={GHOST_SUBTITLE}
        ariaLabel={GHOST_ARIA}
        onClick={vi.fn()}
      />,
    );
    expect(document.getElementById('ghost-default')!.className).toContain('rounded-card');
  });

  it('reveals and hides inside SectionGhostRow with the 4px connected seam gap and inert drag gate', () => {
    const { rerender } = render(
      <SectionGhostRow open={false} reduce>
        <SectionGhostCard id="ghost-row-btn" title={GHOST_TITLE} subtitle={GHOST_SUBTITLE} ariaLabel={GHOST_ARIA} onClick={vi.fn()} />
      </SectionGhostRow>,
    );
    expect(document.querySelector('[data-section-ghost-row]')).toBeNull();

    rerender(
      <SectionGhostRow open gap inert reduce>
        <SectionGhostCard id="ghost-row-btn" title={GHOST_TITLE} subtitle={GHOST_SUBTITLE} ariaLabel={GHOST_ARIA} onClick={vi.fn()} />
      </SectionGhostRow>,
    );
    const row = document.querySelector<HTMLElement>('[data-section-ghost-row]')!;
    expect(row).toBeTruthy();
    expect(row.className).toContain('pointer-events-none');
    expect(row.firstElementChild!.className).toContain('pt-[4px]');
    expect(document.getElementById('ghost-row-btn')).toBeTruthy();
  });

  it('clips overflow immediately on open and close while leaving overflow visible at rest', () => {
    const { rerender } = render(
      <SectionGhostRow open={false} reduce={false}>
        <SectionGhostCard id="ghost-clip-btn" title={GHOST_TITLE} subtitle={GHOST_SUBTITLE} ariaLabel={GHOST_ARIA} onClick={vi.fn()} />
      </SectionGhostRow>,
    );
    rerender(
      <SectionGhostRow open reduce={false}>
        <SectionGhostCard id="ghost-clip-btn" title={GHOST_TITLE} subtitle={GHOST_SUBTITLE} ariaLabel={GHOST_ARIA} onClick={vi.fn()} />
      </SectionGhostRow>,
    );
    const row = document.querySelector<HTMLElement>('[data-section-ghost-row]')!;
    expect(row.style.overflow).toBe('clip');

    // Simulate settled rest state before closing.
    row.style.overflow = 'visible';
    rerender(
      <SectionGhostRow open={false} reduce={false}>
        <SectionGhostCard id="ghost-clip-btn" title={GHOST_TITLE} subtitle={GHOST_SUBTITLE} ariaLabel={GHOST_ARIA} onClick={vi.fn()} />
      </SectionGhostRow>,
    );
    expect(row.style.overflow).toBe('clip');
  });
});

describe('SectionInlineEditBar', () => {
  it('renders icon-only Cancel and tonal Save buttons with clear kit tooltips and no Reset/YAML/Done controls', () => {
    const onCancel = vi.fn();
    const onSave = vi.fn();
    render(
      <SectionInlineEditBar
        id="km"
        sectionLabel="Key metrics"
        alignEnd
        onCancel={onCancel}
        onSave={onSave}
      />,
    );

    const bar = document.querySelector<HTMLElement>('[data-section-inline-edit-bar]')!;
    expect(bar).toBeTruthy();
    expect(bar.className).toContain('me-2');
    const buttons = [...bar.querySelectorAll('button')];
    expect(buttons.map((b) => b.id)).toEqual(['km-cancel', 'km-save']);

    const cancelBtn = document.getElementById('km-cancel') as HTMLButtonElement;
    const saveBtn = document.getElementById('km-save') as HTMLButtonElement;
    expect(cancelBtn.getAttribute('aria-label')).toBe(accInlineEditSectionCancel('Key metrics'));
    expect(saveBtn.getAttribute('aria-label')).toBe(accInlineEditSectionSave('Key metrics'));
    expect(cancelBtn.textContent).toContain('close');
    expect(saveBtn.querySelector('[data-inline-add-glyph]')).toBeTruthy();
    expect(saveBtn.className).toContain('bg-ui-surface-dim');
    expect(cancelBtn.getAttribute('title')).toBeNull();
    expect(saveBtn.getAttribute('title')).toBeNull();

    // Kit tooltips show clear short labels on hover.
    vi.useFakeTimers();
    fireEvent.mouseEnter(cancelBtn);
    act(() => vi.advanceTimersByTime(500));
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(ACC_INLINE_EDIT_CANCEL);
    fireEvent.mouseLeave(cancelBtn);
    act(() => vi.advanceTimersByTime(500));

    fireEvent.mouseEnter(saveBtn);
    act(() => vi.advanceTimersByTime(500));
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(ACC_INLINE_EDIT_SAVE);
    fireEvent.mouseLeave(saveBtn);

    fireEvent.click(cancelBtn);
    fireEvent.click(saveBtn);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

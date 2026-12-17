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

// Review findings in the popup family, one test each, written to fail on the earlier code, plus the `window`
// target.
import React from 'react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { createController } from '../../kernel/controller.ts';
import { checkPattern } from '../../../testing/checkPattern.ts';
import { danglingReferences } from '../../../testing/aria.ts';
import { pointer } from '../../../testing/input.ts';
import { hoverOpen, markKeyboard, pointerAt } from '../../../testing/patterns/tooltip.ts';
import type { RuleContext } from '../../../testing/engine.ts';
import { usePopup } from '../../../react/usePopup.ts';
import { bindLayer } from '../bindLayer.ts';
import type { PopupControllerMethods, PopupOptions, PopupPreset } from '../createPopup.ts';
import { insideBridge, resetHoverForTests } from '../hover.ts';
import { createModal } from '../modal.ts';
import { dialogPreset, hoverCardPreset, popoverPreset, tooltipPreset } from '../presets.ts';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const cleanups: (() => void)[] = [];
// Test fixtures, not product copy.
const FIXTURE = { heading: 'External heading', copy: 'External copy' };

beforeEach(() => resetHoverForTests());
afterEach(() => {
  cleanups.splice(0).reverse().forEach((fn) => fn());
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
});

const html = (markup: string) => {
  document.body.innerHTML = markup;
  return (selector: string) => document.querySelector<HTMLElement>(selector) as HTMLElement;
};
const $ = (selector: string) => document.querySelector<HTMLElement>(selector) as HTMLElement;
const pointerDown = (target: Element) => {
  const event = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};
const escape = (target: EventTarget) => {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};

const ctx = (): RuleContext =>
  ({
    doc: document,
    options: { run },
    settle: () => act(async () => {}),
    step: async (fn: () => void) => {
      await act(async () => fn());
    },
  }) as unknown as RuleContext;

/** Boxes for jsdom: elements carrying `data-box="x,y,w,h"` report that rect (and render a box). */
function stubBoxes() {
  const rectOf = (el: Element) => {
    const spec = el.getAttribute('data-box');
    const [x = 0, y = 0, width = 0, height = 0] = spec ? spec.split(',').map(Number) : [];
    return { x, y, left: x, top: y, width, height, right: x + width, bottom: y + height, toJSON: () => ({}) } as DOMRect;
  };
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return rectOf(this);
  });
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
    const list = this.hasAttribute('data-box') ? [rectOf(this)] : [];
    return Object.assign(list, { item: (index: number) => list[index] ?? null }) as unknown as DOMRectList;
  });
}

describe('XF-07 part 1: a touch tap that opens a layer on pointerdown keeps it', () => {
  it('does not dismiss the new layer on the click of the same tap', async () => {
    const at = html('<div id="closing"></div><button id="open">open</button><div id="layer"></div>');
    // A layer already in the stack (animating out) keeps the window listening, as in the review's reproduction.
    cleanups.push(bindLayer(at('#closing'), { onDismiss: () => {}, active: () => false }));
    const onDismiss = vi.fn();
    at('#open').addEventListener('pointerdown', () => {
      cleanups.push(bindLayer(at('#layer'), { onDismiss }));
    });
    let clicked = false;
    at('#open').addEventListener('click', () => {
      clicked = true;
    });
    await pointer(at('#open'), { type: 'touch' });
    expect(onDismiss).not.toHaveBeenCalled();
    expect(clicked).toBe(true);
    // A later tap outside still closes it.
    await pointer(document.body, { type: 'touch' });
    expect(onDismiss).toHaveBeenCalledWith('outside-press', expect.anything());
  });
});

describe('XF-09: a layer reopened while closing takes its new parent and the top of the stack', () => {
  it('a menu closed from the page and reopened from inside a modal dialog nests under the dialog', () => {
    const at = html('<button id="page-trigger"></button><div id="menu"><button id="item"></button></div><div id="dialog"><button id="dialog-trigger"></button></div>');
    let menuOpen = true;
    let trigger = at('#page-trigger');
    const onMenu = vi.fn();
    const onDialog = vi.fn();
    cleanups.push(bindLayer(at('#menu'), { onDismiss: onMenu, trigger: () => trigger, active: () => menuOpen }));
    menuOpen = false; // closing, still mounted
    cleanups.push(bindLayer(at('#dialog'), { onDismiss: onDialog, modal: true }));
    trigger = at('#dialog-trigger');
    menuOpen = true; // reopened from the dialog's button during its exit
    pointerDown(at('#item'));
    expect(onDialog).not.toHaveBeenCalled();
    expect(onMenu).not.toHaveBeenCalled();
    escape(at('#item'));
    expect(onMenu).toHaveBeenCalledWith('escape-key', expect.anything());
    expect(onDialog).not.toHaveBeenCalled();
  });
});

describe('XF-12: the modal holds an element whose inert was transient', () => {
  it('keeps a closing drawer inert after its own inert goes, and gives it back on release', async () => {
    const at = html('<div id="drawer" inert="" data-state="closing"></div><div id="modal"><button>ok</button></div>');
    const release = createModal({ trap: false, scrollLock: false }).hold(at('#modal'));
    at('#drawer').removeAttribute('inert');
    at('#drawer').setAttribute('data-state', 'open');
    await Promise.resolve();
    expect(at('#drawer').hasAttribute('inert')).toBe(true);
    release();
    expect(at('#drawer').hasAttribute('inert')).toBe(false);
  });

  it('keeps caller-owned inert after the release', () => {
    const at = html('<div id="owned" inert=""></div><div id="modal"></div>');
    const release = createModal({ trap: false, scrollLock: false }).hold(at('#modal'));
    release();
    expect(at('#owned').hasAttribute('inert')).toBe(true);
  });

  it('createModal counts each hold: held() stays true until the last release', () => {
    const at = html('<div id="one"></div><div id="two"></div>');
    const modal = createModal({ trap: false, inert: false, scrollLock: false });
    const first = modal.hold(at('#one'));
    const second = modal.hold(at('#two'));
    second();
    expect(modal.held()).toBe(true);
    first();
    expect(modal.held()).toBe(false);
  });
});

/** A popup whose content can render before its trigger, with author ids on any part. */
const Popup: React.FC<{
  preset: PopupPreset;
  name: string;
  options?: PopupOptions;
  contentFirst?: boolean;
  ids?: { trigger?: string; content?: string; title?: string; description?: string };
  box?: { trigger?: string; content?: string };
}> = ({ preset, name, options = {}, contentFirst = false, ids = {}, box = {} }) => {
  const popup = usePopup(preset, options);
  const tooltip = preset.role === 'tooltip';
  const trigger = (
    <button type="button" key="t" {...popup.props('trigger', {}, ids.trigger ? { id: ids.trigger } : undefined)} data-t={name} data-box={box.trigger}>
      {name}
    </button>
  );
  const content = popup.mounted
    ? createPortal(
        <div {...popup.props('content', {}, ids.content ? { id: ids.content } : undefined)} data-c={name} data-box={box.content}>
          {tooltip ? `${name} tip` : <h2 {...popup.props('title', {}, ids.title ? { id: ids.title } : undefined)}>{`${name} title`}</h2>}
          {tooltip ? null : <p {...popup.props('description', {}, ids.description ? { id: ids.description } : undefined)}>{`${name} text`}</p>}
          {tooltip ? null : <button type="button">inner</button>}
        </div>,
        document.body,
        'c',
      )
    : null;
  return <>{contentFirst ? [content, trigger] : [trigger, content]}</>;
};

describe('XF-13: createPopup lifecycle', () => {
  it('places content that bound before its trigger', async () => {
    stubBoxes();
    render(<Popup preset={popoverPreset} name="pop" contentFirst options={{ defaultOpen: true }} box={{ trigger: '100,100,40,20', content: '0,0,120,60' }} />);
    await act(async () => {});
    expect($('[data-c="pop"]').getAttribute('data-side')).toBeTruthy();
    expect($('[data-c="pop"]').style.position).toBe('fixed');
  });

  it('attaches a controller passed after mount, and detaches the one it replaced', async () => {
    const first = createController<PopupControllerMethods>();
    const second = createController<PopupControllerMethods>();
    const view = render(<Popup preset={popoverPreset} name="pop" />);
    view.rerender(<Popup preset={popoverPreset} name="pop" options={{ controller: first }} />);
    expect(first.attached).toBe(true);
    await act(async () => {
      first.open();
    });
    expect($('[data-c="pop"]')).not.toBeNull();
    view.rerender(<Popup preset={popoverPreset} name="pop" options={{ controller: second }} />);
    expect(first.attached).toBe(false);
    expect(second.attached).toBe(true);
  });
});

describe('F-01: author ids on popup parts keep every reference', () => {
  const ids = { trigger: 'my-trigger', content: 'my-content', title: 'my-title', description: 'my-description' };

  it('a dialog: aria-controls, aria-labelledby and aria-describedby follow the author ids', async () => {
    render(<Popup preset={dialogPreset} name="dlg" ids={ids} options={{ defaultOpen: true }} />);
    await act(async () => {});
    const trigger = $('#my-trigger');
    const content = $('#my-content');
    expect(trigger.getAttribute('aria-controls')).toBe('my-content');
    expect(content.getAttribute('aria-labelledby')).toBe('my-title');
    expect(content.getAttribute('aria-describedby')).toBe('my-description');
    expect(danglingReferences(document.body)).toEqual([]);
  });

  it('a hover card: aria-details to the content and aria-describedby to the description', async () => {
    render(<Popup preset={hoverCardPreset} name="card" ids={ids} />);
    await act(async () => {
      markKeyboard(document);
      $('#my-trigger').focus();
    });
    const trigger = $('#my-trigger');
    expect(trigger.getAttribute('aria-details')).toBe('my-content');
    expect(trigger.getAttribute('aria-describedby')).toBe('my-description');
    expect($('#my-content').getAttribute('aria-labelledby')).toBe('my-title');
    expect(danglingReferences(document.body)).toEqual([]);
  });

  it('a tooltip: aria-describedby names the author id', async () => {
    render(<Popup preset={tooltipPreset} name="tip" ids={ids} />);
    await act(async () => {
      markKeyboard(document);
      $('#my-trigger').focus();
    });
    expect($('#my-trigger').getAttribute('aria-describedby')).toBe('my-content');
    expect(danglingReferences(document.body)).toEqual([]);
  });

  it('the dialog rule set fails a reference that resolves to nothing', async () => {
    document.body.innerHTML =
      '<button id="t" aria-haspopup="dialog">open</button><div role="dialog" aria-modal="true" aria-labelledby="gone" tabindex="-1" id="d"><button>x</button></div>';
    const report = await checkPattern($('#d'), 'dialog', { run });
    expect(report.failures.map((result) => result.id)).toContain('dialog/references');
  });
});

describe('F-03: the tooltip preset follows the tooltip canon (tooltips.01, .07)', () => {
  // A 36px trigger with a wider tip under it, 6px away: the strip beside the trigger's lower half lies inside the hull.
  const box = { trigger: '268,432,36,36', content: '204,474,164,29' };

  it('a plain tip does not take the pointer', async () => {
    render(<Popup preset={tooltipPreset} name="tip" box={box} />);
    await hoverOpen(ctx(), $('[data-t="tip"]'));
    expect($('[data-c="tip"]').style.pointerEvents).toBe('none');
  });

  it('leaves in the same frame when the pointer leaves the trigger sideways, and stays gone at rest', async () => {
    stubBoxes();
    render(<Popup preset={tooltipPreset} name="tip" box={box} />);
    await hoverOpen(ctx(), $('[data-t="tip"]'));
    expect($('[data-c="tip"]')).not.toBeNull();
    const beside = { x: 268 + 36 + 6, y: 432 + 36 * 0.85 };
    await act(async () => pointerAt($('[data-t="tip"]'), 'pointerleave', beside, document.body));
    expect(document.querySelector('[data-c="tip"]')).toBeNull();
    await wait(60);
    expect(document.querySelector('[data-c="tip"]')).toBeNull();
  });

  it('the hoverable option keeps a tip while the pointer crosses onto it, and never for a sideways leave', async () => {
    stubBoxes();
    render(<Popup preset={tooltipPreset} name="tip" box={box} options={{ hoverable: true }} />);
    const trigger = $('[data-t="tip"]');
    await hoverOpen(ctx(), trigger);
    expect($('[data-c="tip"]').style.pointerEvents).toBe('');
    // Down through the gap, toward the tip: crossing.
    await act(async () => pointerAt(trigger, 'pointerleave', { x: 286, y: 471 }, document.body));
    expect($('[data-c="tip"]')).not.toBeNull();
    await act(async () => pointerAt($('[data-c="tip"]'), 'pointerenter', { x: 286, y: 480 }, document.body));
    await wait(40);
    expect($('[data-c="tip"]')).not.toBeNull();
    await act(async () => pointerAt($('[data-c="tip"]'), 'pointerleave', { x: 900, y: 900 }, document.body));
    expect(document.querySelector('[data-c="tip"]')).toBeNull();
    // Sideways off the trigger, beside its lower half: gone.
    await hoverOpen(ctx(), trigger);
    await act(async () => pointerAt(trigger, 'pointerleave', { x: 310, y: 463 }, document.body));
    expect(document.querySelector('[data-c="tip"]')).toBeNull();
  });

  it('insideBridge is the corridor from the trigger edge that faces the popup, not the strip beside the trigger', () => {
    const trigger = { left: 268, top: 432, width: 36, height: 36 };
    const tip = { left: 204, top: 474, width: 164, height: 29 };
    expect(insideBridge({ x: 286, y: 471 }, trigger, tip)).toBe(true);
    expect(insideBridge({ x: 310, y: 463 }, trigger, tip)).toBe(false);
    expect(insideBridge({ x: 340, y: 472 }, trigger, tip)).toBe(true);
    expect(insideBridge({ x: 205, y: 475 }, trigger, tip)).toBe(true);
  });

  it('with the hoverable option, checkPattern("tooltip") passes every rule', async () => {
    render(<Popup preset={tooltipPreset} name="tip" options={{ hoverable: true }} />);
    const report = await checkPattern($('[data-t="tip"]'), 'tooltip', { run });
    expect(report.failures.map((result) => result.id)).toEqual([]);
  });

  it('checkPattern("tooltip") on the canon preset fails only `hoverable`, by design', async () => {
    render(<Popup preset={tooltipPreset} name="tip" />);
    const report = await checkPattern($('[data-t="tip"]'), 'tooltip', { run });
    expect(report.failures.map((result) => result.id)).toEqual(['tooltip/hoverable']);
  });
});

describe('F-06: a modal stops what scrolls, not only <html>', () => {
  const scrollable = (el: HTMLElement, height: number, scrollHeight: number) => {
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: height });
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scrollHeight });
  };
  const wheel = (target: Element, deltaY: number) => {
    const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };

  it('a wheel over an inner page scroller behind the modal does not scroll it (inert off)', () => {
    const at = html(
      '<div id="scroller" style="overflow-y: auto"><div id="row">row</div></div><div id="dlg"><div id="body" style="overflow-y: auto"><p id="text">t</p></div><p id="plain">p</p></div>',
    );
    scrollable(at('#scroller'), 900, 4000);
    scrollable(at('#body'), 200, 600);
    const release = createModal({ inert: false, trap: false }).hold(at('#dlg'));
    expect(wheel(at('#row'), 100).defaultPrevented).toBe(true);
    // Inside the modal, a box that can still scroll keeps the wheel; one at its end, or none, does not chain out.
    expect(wheel(at('#text'), 100).defaultPrevented).toBe(false);
    at('#body').scrollTop = 400;
    expect(wheel(at('#text'), 100).defaultPrevented).toBe(true);
    expect(wheel(at('#text'), -100).defaultPrevented).toBe(false);
    expect(wheel(at('#plain'), 100).defaultPrevented).toBe(true);
    release();
    expect(wheel(at('#row'), 100).defaultPrevented).toBe(false);
  });

  it('a touchmove behind the modal is stopped too', () => {
    const at = html('<div id="page">page</div><div id="dlg"></div>');
    const release = createModal({ inert: false, trap: false }).hold(at('#dlg'));
    const move = new Event('touchmove', { bubbles: true, cancelable: true });
    at('#page').dispatchEvent(move);
    expect(move.defaultPrevented).toBe(true);
    release();
  });
});

describe('a keydown aimed at window', () => {
  it('reaches the layer stack without throwing, and goes to the top layer', () => {
    const at = html('<div id="layer"></div>');
    const onDismiss = vi.fn();
    cleanups.push(bindLayer(at('#layer'), { onDismiss }));
    expect(() => escape(window)).not.toThrow();
    expect(onDismiss).toHaveBeenCalledWith('escape-key', expect.anything());
  });
});

// ── second-family review ──────────────────────────────────────────────────────────────

describe('XG-01: an author aria-labelledby or aria-describedby survives', () => {
  it('a dialog with no title part keeps the author label and description; a hover card trigger keeps its hint', async () => {
    const Dlg: React.FC = () => {
      const popup = usePopup(dialogPreset, { defaultOpen: true });
      return (
        <>
          <h2 id="ext-h2">{FIXTURE.heading}</h2>
          <p id="ext-copy">{FIXTURE.copy}</p>
          <button type="button" {...popup.props('trigger')}>open</button>
          {popup.mounted &&
            createPortal(
              <div {...popup.props('content', {}, { id: 'my-dlg', 'aria-labelledby': 'ext-h2', 'aria-describedby': 'ext-copy' } as Record<string, unknown>)}>
                <button type="button">ok</button>
              </div>,
              document.body,
            )}
        </>
      );
    };
    render(<Dlg />);
    await act(async () => {});
    expect($('#my-dlg').getAttribute('aria-labelledby')).toBe('ext-h2');
    expect($('#my-dlg').getAttribute('aria-describedby')).toBe('ext-copy');
    cleanup();
    const Card: React.FC = () => {
      const popup = usePopup(hoverCardPreset);
      return (
        <>
          <p id="hint">hint</p>
          <button type="button" {...popup.props('trigger', {}, { 'aria-describedby': 'hint' } as Record<string, unknown>)} data-t="card">
            card
          </button>
        </>
      );
    };
    render(<Card />);
    await act(async () => {});
    expect($('[data-t="card"]').getAttribute('aria-describedby')).toBe('hint');
  });
});

describe('XG-02: a controlled popup', () => {
  const Controlled: React.FC<{ open: boolean; onOpenChange?: (open: boolean) => void; preset?: PopupPreset; name?: string }> = ({ open, onOpenChange, preset = dialogPreset, name = 'dlg' }) => {
    const popup = usePopup(preset, { open, onOpenChange: (next) => onOpenChange?.(next) });
    return (
      <>
        <button type="button" {...popup.props('trigger')} data-t={name}>
          {name}
        </button>
        <span data-mounted={name}>{String(popup.mounted)}</span>
        {popup.mounted &&
          createPortal(
            <div {...popup.props('content')} data-c={name}>
              {preset.role === 'tooltip' ? 'tip' : <button type="button" data-inner={name} autoFocus>inner</button>}
            </div>,
            document.body,
          )}
      </>
    );
  };

  it('opened by the app from elsewhere, it returns focus there on close, and mounts on the render that opened it', async () => {
    let renders = 0;
    const App: React.FC<{ open: boolean }> = ({ open }) => {
      const [, force] = React.useState(0);
      renders++;
      void force;
      return (
        <>
          <button type="button" data-opener="">opener</button>
          <Controlled open={open} />
        </>
      );
    };
    const view = render(<App open={false} />);
    await act(async () => $('[data-opener]').focus());
    renders = 0;
    view.rerender(<App open={true} />);
    // One render of the app, and the content is in the page from it on (no extra unmounted pass needed to show it).
    expect(renders).toBe(1);
    expect($('[data-c="dlg"]')).not.toBeNull();
    await act(async () => {});
    expect(document.activeElement).toBe($('[data-inner="dlg"]'));
    view.rerender(<App open={false} />);
    await wait(40);
    expect(document.activeElement).toBe($('[data-opener]'));
  });

  // The first version of this test hovered tip a, so the pointer leaving a closed it and the
  // test passed with or without the fix. Here a opens by keyboard focus, so only a hover slot hand-off could close it:
  // a refused open of b must hand the slot nothing. Fails on the earlier popup code ("expected null not to be null").
  it('a refused hover open leaves the hover slot alone: a tip opened by focus stays', async () => {
    const Refused: React.FC = () => {
      const popup = usePopup(tooltipPreset, { open: false });
      return (
        <button type="button" {...popup.props('trigger')} data-t="b">
          b
        </button>
      );
    };
    const view = render(
      <>
        <Popup preset={tooltipPreset} name="a" />
        <Refused />
      </>,
    );
    markKeyboard(document);
    await act(async () => $('[data-t="a"]').focus());
    await wait(700);
    expect($('[data-c="a"]')).not.toBeNull();
    const point = { x: 1, y: 1 };
    await act(async () => {
      pointerAt($('[data-t="b"]'), 'pointerover', point);
      pointerAt($('[data-t="b"]'), 'pointerenter', point);
      pointerAt($('[data-t="b"]'), 'pointermove', point);
    });
    await wait(900);
    expect(document.querySelector('[data-c="b"]')).toBeNull();
    expect($('[data-c="a"]')).not.toBeNull();
    view.unmount();
  });
});

describe('XG-03: two modals never mark each other inert', () => {
  it('only the topmost holds the page; the lower one comes back when it releases', () => {
    const at = html('<div id="host-a"><div id="m1"><button id="b1">One</button></div></div><div id="host-b"><div id="m2"><button id="b2">Two</button></div></div><main id="page"></main>');
    const r1 = createModal({ scrollLock: false, trap: false }).hold(at('#m1'));
    const r2 = createModal({ scrollLock: false, trap: false }).hold(at('#m2'));
    expect(at('#m2').closest('[inert]')).toBeNull();
    expect(at('#m1').closest('[inert]')).not.toBeNull();
    expect(at('#page').hasAttribute('inert')).toBe(true);
    r2();
    expect(at('#m1').closest('[inert]')).toBeNull();
    expect(at('#page').hasAttribute('inert')).toBe(true);
    r1();
    expect(document.querySelectorAll('[inert]').length).toBe(0);
  });
});

describe('XG-05: a ref forwarder that calls the ref with null tears the binding down', () => {
  it('useLayer leaves no layer in the stack after ref(null), and binds a new element once', async () => {
    const { useLayer } = await import('../../../react/useLayer.ts');
    const { openLayers } = await import('../layers.ts');
    const box: { callback: ((el: HTMLElement | null) => void) | null } = { callback: null };
    const Probe: React.FC<{ onReady: (ref: (el: HTMLElement | null) => void) => void }> = ({ onReady }) => {
      const ref = useLayer({ onDismiss: () => {} }) as (el: HTMLElement | null) => void;
      React.useLayoutEffect(() => {
        onReady(ref);
      });
      return null;
    };
    render(<Probe onReady={(ref) => { box.callback = ref; }} />);
    const callback = box.callback as ((el: HTMLElement | null) => void) | null;
    const a = document.createElement('div');
    const b = document.createElement('div');
    document.body.append(a, b);
    act(() => callback?.(a));
    act(() => callback?.(a));
    expect(openLayers().length).toBe(1);
    act(() => callback?.(null));
    expect(openLayers().length).toBe(0);
    act(() => callback?.(b));
    act(() => callback?.(a));
    expect(openLayers().length).toBe(1);
    act(() => callback?.(null));
    expect(openLayers().length).toBe(0);
  });
});

describe('XG-09: hover', () => {
  it('a leave out of the edge away from the tip, just past the trigger, closes a hoverable tip', async () => {
    stubBoxes();
    render(<Popup preset={tooltipPreset} name="tip" box={{ trigger: '100,100,40,20', content: '80,126,80,24' }} options={{ hoverable: true }} />);
    await hoverOpen(ctx(), $('[data-t="tip"]'));
    await act(async () => pointerAt($('[data-t="tip"]'), 'pointerleave', { x: 120, y: 99.5 }, document.body));
    expect(document.querySelector('[data-c="tip"]')).toBeNull();
  });

  it('a crossing that stops in the gap gives up once the slot cools', async () => {
    stubBoxes();
    render(<Popup preset={hoverCardPreset} name="card" box={{ trigger: '100,100,40,20', content: '80,126,120,60' }} />);
    await hoverOpen(ctx(), $('[data-t="card"]'));
    await act(async () => pointerAt($('[data-t="card"]'), 'pointerleave', { x: 120, y: 123 }, document.body));
    await wait(200);
    expect($('[data-c="card"]')).not.toBeNull();
    await wait(400);
    expect(document.querySelector('[data-c="card"]')).toBeNull();
  });

  it('a hovered card stays when a button inside it drops focus to nothing', async () => {
    render(<Popup preset={hoverCardPreset} name="card" />);
    await hoverOpen(ctx(), $('[data-t="card"]'));
    const card = $('[data-c="card"]');
    await act(async () => pointerAt(card, 'pointerenter', { x: 1, y: 1 }, document.body));
    const inner = card.querySelector('button') as HTMLButtonElement;
    await act(async () => inner.focus());
    await act(async () => {
      inner.disabled = true;
      inner.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    });
    expect($('[data-c="card"]')).not.toBeNull();
  });
});

describe('XG-15: a skipped restore spends its capture', () => {
  it('the next open records its own opener', async () => {
    const { createFocusReturn } = await import('../focusReturn.ts');
    const at = html('<button id="a">a</button><button id="b">b</button><div id="pop"><button id="in">in</button></div>');
    const fr = createFocusReturn();
    fr.capture(at('#a'));
    at('#b').focus();
    expect(fr.restore({ within: at('#pop') })).toBe(false);
    expect(fr.target()).toBeNull();
  });
});

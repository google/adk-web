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

// Testing kit hardening and the rules deferred earlier: menu
// `submenu`, grid `selected-state` and `shift-arrow-extends`, and checkDirection.
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup } from '@testing-library/react';
import { createRoot } from 'react-dom/client';
import { useRovingFocus } from '../../react/useRovingFocus.ts';
import { checkDirection } from '../checkDirection.ts';
import { checkPattern } from '../checkPattern.ts';
import { drag, hover, leave, pointer, pointerCancel, press } from '../input.ts';
import { checkTreatment, type TreatmentContract } from '../treatment.ts';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const byId = (id: string) => document.getElementById(id) as HTMLElement;

describe('press() matches a browser (T1)', () => {
  it('Space never clicks a link; Enter does', async () => {
    document.body.innerHTML = '<a id="a" href="#x">Docs</a>';
    const onClick = vi.fn((event: Event) => event.preventDefault());
    byId('a').addEventListener('click', onClick);
    byId('a').focus();
    await press(document, ' ');
    expect(onClick).not.toHaveBeenCalled();
    await press(document, 'Enter');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('Space does not click the old button when its keydown moved focus elsewhere', async () => {
    document.body.innerHTML = '<button id="trigger">Open</button><button id="other">Other</button>';
    const onTrigger = vi.fn();
    const onOther = vi.fn();
    byId('trigger').addEventListener('click', onTrigger);
    byId('other').addEventListener('click', onOther);
    byId('trigger').addEventListener('keydown', (event) => {
      if (event.key === ' ') byId('other').focus();
    });
    byId('trigger').focus();
    await press(document, ' ');
    expect(onTrigger).not.toHaveBeenCalled();
    expect(onOther).not.toHaveBeenCalled();
    expect(document.activeElement?.id).toBe('other');
  });

  it('Tab skips elements that are not rendered and stops once per radio group, on its checked radio', async () => {
    document.body.innerHTML = `
      <button id="one">One</button>
      <button id="gone" style="display: none">Gone</button>
      <span style="display: none"><button id="inside-gone">Inside gone</button></span>
      <input type="radio" name="size" id="s" value="s"><input type="radio" name="size" id="m" value="m" checked><input type="radio" name="size" id="l" value="l">
      <button id="two">Two</button>`;
    byId('one').focus();
    await press(document, 'Tab');
    expect(document.activeElement?.id).toBe('m');
    await press(document, 'Tab');
    expect(document.activeElement?.id).toBe('two');
    await press(document, 'Shift+Tab');
    expect(document.activeElement?.id).toBe('m');
  });

  it('Tab after the focused element was removed starts from its old place', async () => {
    document.body.innerHTML = '<button id="a">A</button><div><button id="b">B</button><button id="c">C</button></div><button id="d">D</button>';
    byId('b').focus();
    byId('b').remove();
    expect(document.activeElement).toBe(document.body);
    await press(document, 'Tab');
    expect(document.activeElement?.id).toBe('c');
  });

  it('arrows move the check through a native radio group, wrapping, swapped right to left', async () => {
    document.body.innerHTML = `<div id="ltr"><input type="radio" name="g" id="r1" checked><input type="radio" name="g" id="r2"><input type="radio" name="g" id="r3" disabled><input type="radio" name="g" id="r4"></div>`;
    byId('r1').focus();
    await press(document, 'ArrowDown');
    expect(document.activeElement?.id).toBe('r2');
    expect((byId('r2') as HTMLInputElement).checked).toBe(true);
    await press(document, 'ArrowRight');
    expect(document.activeElement?.id).toBe('r4'); // skips the disabled radio
    await press(document, 'ArrowDown');
    expect(document.activeElement?.id).toBe('r1'); // wraps
    byId('ltr').setAttribute('dir', 'rtl');
    await press(document, 'ArrowRight');
    expect(document.activeElement?.id).toBe('r4');
  });
});

describe('pointer helpers (T3)', () => {
  it('a mouse press sends pointerdown, mousedown, focus, pointerup, mouseup, click in order', async () => {
    document.body.innerHTML = '<button id="b">Press</button>';
    const heard: string[] = [];
    for (const type of ['pointerdown', 'mousedown', 'focus', 'pointerup', 'mouseup', 'click']) {
      byId('b').addEventListener(type, (event) => heard.push(`${type}${'pointerType' in event ? `:${(event as PointerEvent).pointerType}` : ''}${type === 'click' ? `:${(event as MouseEvent).detail}` : ''}`));
    }
    await pointer(byId('b'));
    expect(heard).toEqual(['pointerdown:mouse', 'mousedown', 'focus', 'pointerup:mouse', 'mouseup', 'click:1']);
  });

  it('a touch press sends the compatibility mouse events after pointerup', async () => {
    document.body.innerHTML = '<button id="b">Press</button>';
    const heard: string[] = [];
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click']) byId('b').addEventListener(type, () => heard.push(type));
    await pointer(byId('b'), { type: 'touch' });
    expect(heard).toEqual(['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click']);
  });

  it('a canceled pointerdown suppresses mousedown and focus but still clicks', async () => {
    document.body.innerHTML = '<button id="b">Press</button><button id="other">Other</button>';
    byId('other').focus();
    byId('b').addEventListener('pointerdown', (event) => event.preventDefault());
    const mousedown = vi.fn();
    const click = vi.fn();
    byId('b').addEventListener('mousedown', mousedown);
    byId('b').addEventListener('click', click);
    await pointer(byId('b'));
    expect(mousedown).not.toHaveBeenCalled();
    expect(click).toHaveBeenCalledTimes(1);
    expect(document.activeElement?.id).toBe('other');
  });

  it('pointerCancel sends no click; hover and leave send enter and leave', async () => {
    document.body.innerHTML = '<div id="d" tabindex="-1">Card</div>';
    const heard: string[] = [];
    for (const type of ['pointerdown', 'pointercancel', 'click', 'pointerenter', 'mouseenter', 'pointermove', 'pointerleave', 'mouseleave']) {
      byId('d').addEventListener(type, () => heard.push(type));
    }
    await pointerCancel(byId('d'), { type: 'touch' });
    expect(heard).toEqual(['pointerdown', 'pointercancel']);
    heard.length = 0;
    await hover(byId('d'));
    await leave(byId('d'));
    expect(heard).toEqual(['pointerenter', 'mouseenter', 'pointermove', 'pointerleave', 'mouseleave']);
  });

  it('drag sends one pointermove per point and releases at the last point, reaching window listeners', async () => {
    document.body.innerHTML = '<div id="grip" tabindex="0">Grip</div>';
    const moves: number[] = [];
    let upAt = -1;
    const onMove = (event: Event) => moves.push((event as PointerEvent).clientY);
    const onUp = (event: Event) => {
      upAt = (event as PointerEvent).clientY;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    try {
      await drag(byId('grip'), [
        { x: 10, y: 10 },
        { x: 10, y: 20 },
        { x: 10, y: 40 },
      ]);
    } finally {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    }
    expect(moves).toEqual([20, 40]);
    expect(upAt).toBe(40);
  });
});

/** A hand-built menu button that passes the menu rules unless a flag breaks one. */
function plainMenu(flags: { swallowEnter?: boolean; tabDropsFocus?: boolean; stuckClosing?: boolean; submenu?: 'ok' | 'stuck' } = {}) {
  document.body.innerHTML = `
    <button id="t" aria-haspopup="menu" aria-expanded="false" aria-controls="m">Actions</button>
    <div role="menu" id="m" aria-labelledby="t" hidden>
      <div role="menuitem" tabindex="-1" id="open">Open</div>
      <div role="menuitem" tabindex="-1" id="rename">Rename</div>
      ${flags.submenu ? '<div role="menuitem" tabindex="-1" id="more" aria-haspopup="menu" aria-expanded="false" aria-controls="sub">More</div>' : ''}
    </div>
    <div role="menu" id="sub" aria-labelledby="more" hidden><div role="menuitem" tabindex="-1" id="copy">Copy</div></div>
    <button id="after">After</button>`;
  const trigger = byId('t');
  const menu = byId('m');
  const sub = byId('sub');
  const actions: string[] = [];
  const items = () => [...menu.querySelectorAll<HTMLElement>(':scope > [role="menuitem"]')];
  const setOpen = (open: boolean) => {
    if (open) {
      menu.hidden = false;
      menu.removeAttribute('data-state');
      trigger.setAttribute('aria-expanded', 'true');
      items()[0]?.focus();
      return;
    }
    if (flags.stuckClosing) menu.setAttribute('data-state', 'closing');
    else menu.hidden = true;
    sub.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  };
  trigger.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
    }
  });
  for (const item of [...items(), byId('copy')]) item.addEventListener('click', () => actions.push(item.id));
  const keys = (list: () => HTMLElement[], event: KeyboardEvent) => {
    const all = list();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => all[(index + all.length) % all.length]?.focus();
    if (event.key === 'ArrowDown') go(at + 1);
    else if (event.key === 'ArrowUp') go(at - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(all.length - 1);
    else if (event.key.length === 1 && event.key !== ' ') {
      const found = all.findIndex((el, index) => index > at && el.textContent?.toLowerCase().startsWith(event.key));
      go(found === -1 ? all.findIndex((el) => el.textContent?.toLowerCase().startsWith(event.key)) : found);
    } else return false;
    event.preventDefault();
    return true;
  };
  menu.addEventListener('keydown', (event) => {
    if (sub.contains(event.target as Node)) return;
    if (keys(items, event)) return;
    const active = document.activeElement as HTMLElement;
    if (event.key === 'ArrowRight' && active.id === 'more' && flags.submenu) {
      event.preventDefault();
      sub.hidden = false;
      active.setAttribute('aria-expanded', 'true');
      byId('copy').focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      trigger.focus();
    } else if (event.key === 'Tab') {
      setOpen(false);
      if (flags.tabDropsFocus) {
        // Takes the key and moves focus nowhere: focus falls to the page.
        event.preventDefault();
        active.blur();
      } else trigger.focus();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (!flags.swallowEnter) active.click();
      setOpen(false);
      trigger.focus();
    }
  });
  sub.addEventListener('keydown', (event) => {
    if (keys(() => [byId('copy')], event)) return;
    if ((event.key === 'ArrowLeft' || event.key === 'Escape') && flags.submenu === 'ok') {
      event.preventDefault();
      sub.hidden = true;
      byId('more').setAttribute('aria-expanded', 'false');
      byId('more').focus();
    }
  });
  trigger.focus();
  setOpen(true);
  return { actions };
}

describe('menu rules: activation probe, stuck exits, focus kept on Tab, submenu (T2, T5)', () => {
  it('the hand-built menu passes every rule, its submenu included', async () => {
    plainMenu({ submenu: 'ok' });
    const report = await checkPattern(document.body, 'menu');
    expect(report.failures).toEqual([]);
    expect(report.results.find((result) => result.id === 'menu/submenu')?.status).toBe('pass');
  });

  it('fails enter-activates when Enter closes the menu without running the item', async () => {
    plainMenu({ swallowEnter: true });
    const report = await checkPattern(document.body, 'menu');
    expect(report.failures.map((result) => result.id)).toEqual(['menu/enter-activates']);
  });

  it('fails focus-kept when Tab drops focus to the page while something follows the menu', async () => {
    plainMenu({ tabDropsFocus: true });
    const report = await checkPattern(document.body, 'menu');
    expect(report.failures.map((result) => result.id)).toContain('menu/focus-kept');
  });

  it('fails escape-closes when the menu reads closing forever', async () => {
    plainMenu({ stuckClosing: true });
    const report = await checkPattern(document.body, 'menu');
    const escape = report.results.find((result) => result.id === 'menu/escape-closes');
    expect(escape?.status).toBe('fail');
    expect(escape?.message).toMatch(/still reads closing/);
  });

  it('fails submenu when ArrowLeft leaves the submenu open', async () => {
    plainMenu({ submenu: 'stuck' });
    const report = await checkPattern(document.body, 'menu');
    expect(report.failures.map((result) => result.id)).toContain('menu/submenu');
  });
});

/** A plain grid: rows of focusable cells, arrows move, Shift+ArrowDown extends a row selection unless broken. */
function plainGrid(flags: { multi?: boolean; missingSelected?: boolean; shiftSelects?: boolean } = {}) {
  const rows = 3;
  document.body.innerHTML = `<div role="grid" aria-label="Runs" id="g" ${flags.multi ? 'aria-multiselectable="true"' : ''}>${Array.from(
    { length: rows },
    (_, r) =>
      `<div role="row" ${flags.missingSelected && r === 2 ? '' : 'aria-selected="false"'}><div role="gridcell" tabindex="${r === 0 ? 0 : -1}" data-r="${r}" data-c="0">r${r}c0</div><div role="gridcell" tabindex="-1" data-r="${r}" data-c="1">r${r}c1</div></div>`,
  ).join('')}</div>`;
  const grid = byId('g');
  const cell = (r: number, c: number) => grid.querySelector<HTMLElement>(`[data-r="${r}"][data-c="${c}"]`);
  const focusCell = (next: HTMLElement | null) => {
    if (!next) return;
    for (const el of grid.querySelectorAll<HTMLElement>('[role="gridcell"]')) el.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  };
  grid.addEventListener('keydown', (event) => {
    const active = event.target as HTMLElement;
    const r = Number(active.dataset.r);
    const c = Number(active.dataset.c);
    const moves: Record<string, [number, number]> = { ArrowDown: [r + 1, c], ArrowUp: [r - 1, c], ArrowRight: [r, c + 1], ArrowLeft: [r, c - 1], Home: [r, 0], End: [r, 1] };
    let target = moves[event.key];
    if (event.ctrlKey && event.key === 'Home') target = [0, 0];
    if (event.ctrlKey && event.key === 'End') target = [rows - 1, 1];
    if (!target) return;
    event.preventDefault();
    const next = cell(target[0], target[1]);
    if (event.shiftKey && flags.shiftSelects && next) {
      active.closest('[role="row"]')?.setAttribute('aria-selected', 'true');
      next.closest('[role="row"]')?.setAttribute('aria-selected', 'true');
    }
    focusCell(next ?? active);
  });
}

describe('grid rules: selected-state and shift-arrow-extends', () => {
  it('a multi-select grid whose Shift+ArrowDown selects both rows passes', async () => {
    plainGrid({ multi: true, shiftSelects: true });
    const report = await checkPattern(document.body, 'grid');
    expect(report.failures).toEqual([]);
    expect(report.results.find((result) => result.id === 'grid/shift-arrow-extends')?.status).toBe('pass');
  });

  it('fails selected-state when a selectable row has no aria-selected', async () => {
    plainGrid({ missingSelected: true });
    const report = await checkPattern(document.body, 'grid');
    expect(report.failures.map((result) => result.id)).toEqual(['grid/selected-state']);
  });

  it('fails shift-arrow-extends when Shift+ArrowDown selects nothing', async () => {
    plainGrid({ multi: true });
    const report = await checkPattern(document.body, 'grid');
    expect(report.failures.map((result) => result.id)).toEqual(['grid/shift-arrow-extends']);
  });

  it('two selected rows without aria-multiselectable fail selected-state', async () => {
    plainGrid();
    for (const row of document.querySelectorAll('[role="row"]')) row.setAttribute('aria-selected', 'true');
    const report = await checkPattern(document.body, 'grid');
    expect(report.failures.find((result) => result.id === 'grid/selected-state')?.message).toMatch(/aria-multiselectable/);
  });
});

describe('checkTreatment reports skipped facts (T4)', () => {
  const contract: TreatmentContract = {
    pattern: 'seam',
    parts: { root: [{ kind: 'css', property: 'row-gap', expect: '4px', why: '[connected-columns] 4px seam' }] },
  };

  it('a CSS-only contract under jsdom passes nothing: complete is false and skipped lists the fact', () => {
    document.body.innerHTML = '<div data-sdk-pattern="seam"></div>';
    const report = checkTreatment(document.body, contract);
    expect(report.passed).toBe(true);
    expect(report.complete).toBe(false);
    expect(report.skipped.map((result) => result.id)).toEqual(['seam/root/row-gap']);
  });

  it('strict turns a skipped fact into a failure', () => {
    document.body.innerHTML = '<div data-sdk-pattern="seam"></div>';
    const report = checkTreatment(document.body, contract, { strict: true });
    expect(report.passed).toBe(false);
    expect(report.failures.map((result) => result.id)).toEqual(['seam/root/row-gap']);
  });
});

const TABS_LABEL = 'Views';

/** Tabs on useRovingFocus, horizontal: arrows follow `dir` from an ancestor. */
function Tabs({ fixed = false }: { fixed?: boolean }) {
  const [selected, setSelected] = useState('a');
  const roving = useRovingFocus({
    orientation: 'horizontal',
    remember: false,
    // A broken copy that ignores the reading direction.
    move: fixed
      ? (event, { from, items }) => {
          const at = items.findIndex((item) => item.key === from.key);
          if (event.key === 'ArrowRight') return items[Math.min(at + 1, items.length - 1)]?.key;
          if (event.key === 'ArrowLeft') return items[Math.max(at - 1, 0)]?.key;
          return undefined;
        }
      : undefined,
    onMove: (move) => setSelected(move.key),
  });
  return (
    <div role="tablist" aria-label={TABS_LABEL}>
      {['a', 'b', 'c'].map((key) => (
        <button key={key} type="button" role="tab" data-key={key} aria-selected={selected === key} {...roving.itemProps(key, { preferred: selected === key })}>
          {key}
        </button>
      ))}
    </div>
  );
}

const mountTabs = (fixed: boolean) => (host: HTMLElement) => {
  const root = createRoot(host);
  root.render(<Tabs fixed={fixed} />);
  return () => root.unmount();
};

describe('checkDirection', () => {
  it('passes tabs whose arrows follow the reading direction, starting from the middle tab', async () => {
    const start = (host: HTMLElement) => host.querySelector<HTMLElement>('[data-key="b"]')?.focus();
    const report = await checkDirection(mountTabs(false), { run, start });
    expect(report).toEqual({ passed: true, problems: [] });
  });

  it('names the keys of tabs that ignore the reading direction', async () => {
    const start = (host: HTMLElement) => host.querySelector<HTMLElement>('[data-key="b"]')?.focus();
    const report = await checkDirection(mountTabs(true), { run, start });
    expect(report.passed).toBe(false);
    expect(report.problems.join('\n')).toMatch(/ArrowLeft right to left focuses tab "a", where ArrowRight left to right focuses tab "c"/);
    await expect(checkDirection(mountTabs(true), { run, start, throwOnFailure: true })).rejects.toThrow(/checkDirection found/);
  });

  it('fails a widget whose ArrowRight does nothing', async () => {
    const report = await checkDirection((host) => {
      host.innerHTML = '<button>Still</button>';
    });
    expect(report.problems[0]).toMatch(/ArrowRight changes nothing/);
  });
});

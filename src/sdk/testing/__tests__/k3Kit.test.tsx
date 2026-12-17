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

// "The test passes and the widget is broken". The press('Tab') helper and the menu `tab-closes` rule, the menu rule
// set and fields, activation probes in the toolbar and tree rule sets. Each test failed before the fix.
import { afterEach, describe, expect, it } from 'vitest';
import { checkPattern } from '../checkPattern.ts';
import { press } from '../input.ts';
import { auditTreatments, checkTreatment, type TreatmentContract } from '../treatment.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

const byId = (id: string) => document.getElementById(id) as HTMLElement;

describe('press(Tab) matches a browser on aria-hidden (F-07)', () => {
  it('Tab reaches a button under aria-hidden, as Chromium does', async () => {
    document.body.innerHTML = '<button id="a">A</button><div aria-hidden="true"><button id="b">B</button></div><button id="c">C</button>';
    byId('a').focus();
    await press(document, 'Tab');
    expect(document.activeElement?.id).toBe('b');
  });
});

type MenuFlags = { tab?: 'next' | 'body' | 'first' | 'trigger'; field?: boolean };

/** A hand-built menu button whose Tab behavior and contents a test picks. */
function menu(flags: MenuFlags) {
  document.body.innerHTML = `
    <button id="first">First</button>
    <button id="t" aria-haspopup="menu" aria-expanded="false" aria-controls="m">Actions</button>
    <button id="after">After</button>
    <div role="menu" id="m" aria-labelledby="t" hidden>
      ${flags.field ? '<input id="search" type="text" aria-label="Search">' : ''}
      <div role="menuitem" tabindex="${flags.field ? '0' : '-1'}" id="open">Open</div>
      <div role="menuitem" tabindex="-1" id="rename">Rename</div>
    </div>`;
  const trigger = byId('t');
  const m = byId('m');
  const items = () => [...m.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const setOpen = (open: boolean) => {
    m.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open) items()[0]?.focus();
  };
  trigger.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
    }
  });
  for (const item of items()) {
    item.addEventListener('click', () => {
      setOpen(false);
      trigger.focus();
    });
  }
  m.addEventListener('keydown', (event) => {
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => all[(index + all.length) % all.length]?.focus();
    if (event.key === 'ArrowDown') go(at + 1);
    else if (event.key === 'ArrowUp') go(at - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(all.length - 1);
    else if (event.key.length === 1 && event.key !== ' ') go(all.findIndex((el) => el.textContent?.toLowerCase().startsWith(event.key)));
    else if (event.key === 'Escape') {
      setOpen(false);
      trigger.focus();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      (document.activeElement as HTMLElement).click();
    } else if (event.key === 'Tab') {
      setOpen(false);
      if (flags.tab === 'body') {
        event.preventDefault();
        (document.activeElement as HTMLElement).blur();
      } else if (flags.tab === 'first') {
        event.preventDefault();
        byId('first').focus();
      } else if (flags.tab === 'trigger') {
        event.preventDefault();
        trigger.focus();
      } else {
        trigger.focus(); // The key is not taken: the browser then moves on to the stop after the trigger.
        return;
      }
    } else return;
    event.preventDefault();
  });
  trigger.focus();
  setOpen(true);
}

const statusOf = async (id: string) => (await checkPattern(document.body, 'menu')).results.find((result) => result.id === id);

describe('menu tab-closes expects the Tab stop after the trigger (M4)', () => {
  it('passes a menu whose Tab moves on to the stop after the trigger', async () => {
    menu({ tab: 'next' });
    const report = await checkPattern(document.body, 'menu');
    expect(report.failures).toEqual([]);
  });

  it('fails a menu whose Tab drops focus to the page', async () => {
    menu({ tab: 'body' });
    expect((await statusOf('menu/tab-closes'))?.status).toBe('fail');
  });

  it('fails a menu whose Tab jumps to the first control of the page', async () => {
    menu({ tab: 'first' });
    const result = await statusOf('menu/tab-closes');
    expect(result?.status).toBe('fail');
    expect(result?.message).toMatch(/After/);
  });

  it('fails a menu whose Tab only returns focus to the trigger', async () => {
    menu({ tab: 'trigger' });
    expect((await statusOf('menu/tab-closes'))?.status).toBe('fail');
  });
});

describe('the menu rule set sees fields (XF-03)', () => {
  it('fails a text field inside role="menu" in items and one-tab-stop', async () => {
    menu({ tab: 'next', field: true });
    const report = await checkPattern(document.body, 'menu');
    const failed = report.failures.map((result) => result.id);
    expect(failed).toContain('menu/items');
    expect(failed).toContain('menu/one-tab-stop');
    expect(report.results.find((result) => result.id === 'menu/items')?.message).toMatch(/field inside role="menu"/);
  });
});

/** A toolbar of three buttons; `swallow` makes its keydown take Enter and Space without running the button. */
function toolbar(swallow: boolean) {
  document.body.innerHTML = `
    <div role="toolbar" aria-label="Format">
      <button id="bold" aria-pressed="false" tabindex="0">Bold</button>
      <button id="italic" aria-pressed="false" tabindex="-1">Italic</button>
      <button id="clear" tabindex="-1">Clear</button>
    </div>`;
  const buttons = ['bold', 'italic', 'clear'].map(byId);
  for (const button of buttons) {
    button.addEventListener('click', () => {
      if (button.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
    });
    button.addEventListener('focus', () => buttons.forEach((other) => (other.tabIndex = other === button ? 0 : -1)));
  }
  (byId('bold').parentElement as HTMLElement).addEventListener('keydown', (event) => {
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowRight') buttons[Math.min(at + 1, buttons.length - 1)]?.focus();
    else if (event.key === 'ArrowLeft') buttons[Math.max(at - 1, 0)]?.focus();
    else if (event.key === 'Home') buttons[0]?.focus();
    else if (event.key === 'End') buttons.at(-1)?.focus();
    else if (swallow && (event.key === 'Enter' || event.key === ' ')) {
      // A roving handler that eats the activation keys.
    } else return;
    event.preventDefault();
  });
}

describe('toolbar enter-activates probes the action (T2)', () => {
  it('passes a toolbar whose Enter and Space click the control, and leaves a toggle as it was', async () => {
    toolbar(false);
    const report = await checkPattern(document.body, 'toolbar');
    expect(report.failures).toEqual([]);
    expect(report.results.find((result) => result.id === 'toolbar/enter-activates')?.status).toBe('pass');
    expect(byId('bold').getAttribute('aria-pressed')).toBe('false');
  });

  it('fails a toolbar whose keydown swallows Enter', async () => {
    toolbar(true);
    const report = await checkPattern(document.body, 'toolbar');
    expect(report.failures.map((result) => result.id)).toEqual(['toolbar/enter-activates']);
  });
});

/** A tree with one branch and two end items; `act` decides whether Enter on an end item does anything. */
function tree(act: boolean) {
  document.body.innerHTML = `
    <ul role="tree" aria-label="Files">
      <li role="treeitem" id="src" aria-expanded="true" tabindex="0">src
        <ul role="group">
          <li role="treeitem" id="app" tabindex="-1" aria-selected="false">app.ts</li>
          <li role="treeitem" id="main" tabindex="-1" aria-selected="false">main.ts</li>
        </ul>
      </li>
    </ul>`;
  const items = () => [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].filter((el) => el.offsetParent !== null || true);
  for (const item of items()) item.addEventListener('focus', () => items().forEach((other) => (other.tabIndex = other === item ? 0 : -1)));
  (byId('src').closest('[role="tree"]') as HTMLElement).addEventListener('keydown', (event) => {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const current = list[at] as HTMLElement;
    if (event.key === 'ArrowDown') list[Math.min(at + 1, list.length - 1)]?.focus();
    else if (event.key === 'ArrowUp') list[Math.max(at - 1, 0)]?.focus();
    else if (event.key === 'Home') list[0]?.focus();
    else if (event.key === 'End') list.at(-1)?.focus();
    else if (event.key === 'Enter') {
      if (act && !current.hasAttribute('aria-expanded')) list.forEach((el) => el.hasAttribute('aria-selected') && el.setAttribute('aria-selected', String(el === current)));
    } else return;
    event.preventDefault();
  });
}

describe('tree enter-activates probes the action (T2)', () => {
  it('passes a tree whose Enter selects the end item', async () => {
    tree(true);
    const report = await checkPattern(document.body, 'tree', { skip: ['tree/branch-keys', 'tree/typeahead'] });
    expect(report.results.find((result) => result.id === 'tree/enter-activates')?.status).toBe('pass');
  });

  it('fails a tree whose Enter does nothing', async () => {
    tree(false);
    const report = await checkPattern(document.body, 'tree', { skip: ['tree/branch-keys', 'tree/typeahead'] });
    expect(report.results.find((result) => result.id === 'tree/enter-activates')?.status).toBe('fail');
  });
});

describe('treatment contracts: a root that lost a required part fails (T4, runner)', () => {
  const card = {
    pattern: 'demo-card',
    parts: {
      root: [{ kind: 'class', includes: 'card', why: 'test' }],
      title: [{ kind: 'class', includes: 'title', why: 'test' }],
      action: [{ kind: 'attr', name: 'aria-label', expect: /\S/, why: 'test' }],
    },
    optional: ['action'],
  } as const satisfies TreatmentContract;
  const line = { pattern: 'demo-card', parts: { line: [{ kind: 'class', includes: 'line', why: 'test' }] } } as const satisfies TreatmentContract;
  const html = (inner: string) => `<div data-sdk-pattern="demo-card" class="card">${inner}</div>`;
  const TITLE = '<h3 data-sdk-part="demo-card-title" class="title">T</h3>';

  it('an absent optional part passes; a present one is checked', () => {
    document.body.innerHTML = html(TITLE);
    expect(checkTreatment(document.body, card).failures).toEqual([]);
    document.body.innerHTML = html(`${TITLE}<button data-sdk-part="demo-card-action"></button>`);
    expect(checkTreatment(document.body, card).failures.map((r) => r.id)).toEqual(['demo-card/action/aria-label']);
  });

  it('auditTreatments checks each root against the contract of its variant and fails a root that lost its title', () => {
    document.body.innerHTML = `${html(TITLE)}${html('<p data-sdk-part="demo-card-line" class="line">x</p>')}${html('<button data-sdk-part="demo-card-action" aria-label="Go"></button>')}`;
    const report = auditTreatments(document, [
      { name: 'card', contract: card },
      { name: 'line', contract: line },
    ]);
    const byName = Object.fromEntries(report.contracts.map((audit) => [audit.name, audit]));
    expect(byName.card?.checked).toBe(2);
    expect(byName.card?.failures.map((r) => r.id)).toEqual(['demo-card/title/class:title']);
    expect(byName.line?.checked).toBe(1);
    expect(byName.line?.passed).toBe(true);
    expect(report.passed).toBe(false);
  });

  it('lists a root that no contract covers, and fails a contract with no root when roots are required', () => {
    document.body.innerHTML = html('<span>bare</span>');
    const report = auditTreatments(document, [{ name: 'line', contract: line }], { requireRoots: true });
    expect(report.uncovered).toHaveLength(1);
    expect(report.contracts[0]?.passed).toBe(false);
    expect(report.passed).toBe(false);
  });

  it('a variant root is checked only by the contract of its variant, and is uncovered without one', () => {
    document.body.innerHTML = `${html(TITLE)}<div data-sdk-pattern="demo-card" data-sdk-variant="narrow" class="card"><h3 data-sdk-part="demo-card-title" class="small">T</h3></div>`;
    const before = auditTreatments(document, [{ name: 'card', contract: card }]);
    expect(before.contracts[0]?.checked).toBe(1);
    expect(before.uncovered.map((u) => u.pattern)).toEqual(['demo-card']);
    const narrow = { ...card, variant: 'narrow', parts: { ...card.parts, title: [{ kind: 'class', includes: 'small', why: 'test' }] } } as TreatmentContract;
    const after = auditTreatments(document, [{ name: 'card', contract: card }, { name: 'narrow', contract: narrow }]);
    expect(after.passed).toBe(true);
  });

  it('checkTreatment on a container checks every root, and a part with no facts must exist (XG-12)', () => {
    const marked = { pattern: 'demo-card', parts: { title: [{ kind: 'class', includes: 'title', why: 'test' }], more: [] } } as const satisfies TreatmentContract;
    const MORE = '<button data-sdk-part="demo-card-more"></button>';
    document.body.innerHTML = `${html(`${TITLE}${MORE}`)}${html(`<h3 data-sdk-part="demo-card-title" class="wrong">T</h3>${MORE}`)}`;
    expect(checkTreatment(document.body, marked).failures.map((r) => r.id)).toEqual(['demo-card/title/class:title']);
    document.body.innerHTML = html(TITLE);
    expect(checkTreatment(document.body, marked).failures.map((r) => r.id)).toEqual(['demo-card/more']);
  });
});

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

// The rendered census: interactive elements by role (SDK part versus hand-rolled), pattern roots, checkPattern per
// root with a rule set, checkTreatment per root with a contract, read-only target size and role checks, and drift.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { demo as rovingDemo } from '../../gallery/demos/rovingFocus.demo.tsx';
import {
  census,
  censusCounts,
  contractsFrom,
  diffCensus,
  formatCensus,
  interactiveRoleOf,
  nativeRoleOf,
  type Census,
} from '../census.ts';
import type { TreatmentContract } from '../treatment.ts';

const run = (step: () => Promise<void>) => act(step);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const mount = (html: string) => {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.append(host);
  return host;
};

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

describe('census: interactive elements by role', () => {
  it('splits every interactive element into SDK parts and hand-rolled ones, grouped by role', () => {
    mount(`
      <button data-sdk-part="menu-button-trigger">Actions</button>
      <button>Save</button>
      <div role="button" tabindex="0">Fake</div>
      <a href="#runs">Runs</a>
      <a>No href, not a link</a>
      <input type="checkbox" aria-label="Pin">
      <input type="range" aria-label="Volume">
      <input type="number" aria-label="Count">
      <input type="hidden" name="token">
      <select aria-label="Region"><option>us</option></select>
      <select multiple aria-label="Tags"><option>a</option></select>
      <textarea aria-label="Notes"></textarea>
      <div contenteditable="true">Edit <span contenteditable="true">nested host is one textbox</span></div>
      <details><summary>More</summary><p>text</p></details>
      <div role="tablist" data-sdk-part="tabs-list"><div role="tab" data-sdk-part="tabs-tab" tabindex="0">A</div></div>
    `);
    const c = censusCounts(document);
    expect(c.roles.button).toMatchObject({ total: 4, sdk: 1, other: 3, native: 3 });
    expect(c.roles.link).toMatchObject({ total: 1, sdk: 0, other: 1 });
    expect(c.roles.checkbox?.total).toBe(1);
    expect(c.roles.slider?.total).toBe(1);
    expect(c.roles.spinbutton?.total).toBe(1);
    expect(c.roles.combobox?.total).toBe(1);
    expect(c.roles.listbox?.total).toBe(1);
    expect(c.roles.textbox?.total).toBe(2);
    expect(c.roles.tablist).toMatchObject({ total: 1, sdk: 1, other: 0 });
    expect(c.roles.tab).toMatchObject({ total: 1, sdk: 1 });
    expect(c.totals.interactive).toBe(14);
    expect(c.totals.sdk).toBe(3);
    expect(c.totals.other).toBe(11);
    expect(c.totals.coverage).toBe(0.214);
    expect(Object.keys(c.roles)).toEqual([...Object.keys(c.roles)].sort());
  });

  it('keeps each hand-rolled control as a sample with a description and a CSS path that finds it again', () => {
    mount('<main><section><div role="button" tabindex="0">Fake</div></section></main>');
    const sample = censusCounts(document).roles.button?.samples[0];
    expect(sample?.where).toContain('role=button');
    expect(document.querySelector(sample?.path ?? '')?.textContent).toBe('Fake');
  });

  it('maps native semantics per HTML-AAM and ignores presentation on an element that takes focus', () => {
    const make = (html: string) => mount(html).firstElementChild as Element;
    expect(nativeRoleOf(make('<input type="search">'))).toBe('searchbox');
    expect(nativeRoleOf(make('<input type="email" list="x">'))).toBe('combobox');
    expect(nativeRoleOf(make('<input type="submit">'))).toBe('button');
    expect(nativeRoleOf(make('<select size="4"></select>'))).toBe('listbox');
    expect(nativeRoleOf(make('<area href="#a">'))).toBe('link');
    expect(interactiveRoleOf(make('<button role="presentation">x</button>'))).toEqual({ role: 'button', native: true });
    expect(interactiveRoleOf(make('<span role="presentation">x</span>'))).toEqual({ role: '', native: false });
    expect(interactiveRoleOf(make('<div role="separator"></div>')).role).toBe('');
    expect(interactiveRoleOf(make('<div role="separator" tabindex="0"></div>')).role).toBe('separator');
    expect(interactiveRoleOf(make('<div role="region" tabindex="0"></div>')).role).toBe('');
  });

  it('counts disabled controls, by aria-disabled, the disabled attribute and a disabled fieldset', () => {
    mount('<button disabled>A</button><div role="button" aria-disabled="true" tabindex="-1">B</div><fieldset disabled><input aria-label="C"></fieldset><button>D</button>');
    const c = censusCounts(document);
    expect(c.totals.disabled).toBe(3);
    expect(c.roles.button?.disabled).toBe(2);
    expect(c.roles.button?.samples.filter((s) => s.disabled)).toHaveLength(2);
  });

  it('leaves out what nobody meets (hidden, aria-hidden, inert, display none, visibility hidden, a closing exit) and counts it as hidden', () => {
    mount(`
      <button>Shown</button>
      <button hidden>A</button>
      <div aria-hidden="true"><button>B</button></div>
      <div inert><button>C</button></div>
      <div style="display:none"><button>D</button></div>
      <div style="visibility:hidden"><button>E</button></div>
      <div role="menu" data-state="closing"><div role="menuitem" tabindex="-1">F</div></div>
    `);
    const c = censusCounts(document);
    expect(c.totals.interactive).toBe(1);
    expect(c.totals.hidden).toBe(7);
    const all = censusCounts(document, { includeHidden: true });
    expect(all.totals.interactive).toBe(8);
    expect(all.totals.hidden).toBe(7);
  });

  it('lists focusable elements that have no interactive role (a div with tabindex 0, a scroll region)', () => {
    mount('<div tabindex="0">clickable div</div><div role="region" aria-label="Log" tabindex="0">log</div><div tabindex="-1">not a stop</div>');
    const c = censusCounts(document);
    expect(c.totals.focusableWithoutRole).toBe(2);
    expect(c.focusableWithoutRole.samples.map((s) => s.where)).toEqual([expect.stringContaining('clickable div'), expect.stringContaining('role=region')]);
  });

  it('caps every sample list at limit and reports how many it left out', () => {
    mount(Array.from({ length: 30 }, (_, i) => `<button>B${i}</button>`).join(''));
    const c = censusCounts(document, { limit: 5 });
    expect(c.roles.button).toMatchObject({ total: 30, other: 30, omitted: 25 });
    expect(c.roles.button?.samples).toHaveLength(5);
  });

  it('walks open shadow roots and same-origin iframes, and paths cross them with >>> and |>', () => {
    const host = mount('<div id="host"></div>').querySelector('#host') as HTMLElement;
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<button data-sdk-part="x-trigger">In shadow</button><div role="switch" tabindex="0" aria-checked="false">S</div>';
    const frame = document.createElement('iframe');
    document.body.append(frame);
    frame.contentDocument?.body.insertAdjacentHTML('beforeend', '<a href="#x">In frame</a>');
    const c = censusCounts(document);
    expect(c.roles.button).toMatchObject({ total: 1, sdk: 1 });
    expect(c.roles.switch?.samples[0]?.path).toBe('div#host >>> div');
    expect(c.roles.link?.samples[0]?.path).toBe('body > iframe |> body > a');
    expect(censusCounts(document, { frames: false }).roles.link).toBeUndefined();
  });

  it('a shadow host renders only slotted light children', () => {
    const host = mount('<div id="card"><button slot="action">Slotted</button><button>Unslotted</button></div>').querySelector('#card') as HTMLElement;
    host.attachShadow({ mode: 'open' }).innerHTML = '<slot name="action"></slot>';
    expect(censusCounts(document).roles.button?.total).toBe(1);
  });

  it('takes a subtree as the scope, and a subtree inside a hidden ancestor counts as hidden', () => {
    const host = mount('<div id="a"><button>In</button></div><button>Out</button><div hidden><div id="b"><button>Hidden</button></div></div>');
    expect(censusCounts(host.querySelector('#a') as Element).totals.interactive).toBe(1);
    expect(censusCounts(host.querySelector('#b') as Element).totals).toMatchObject({ interactive: 0, hidden: 1 });
  });

  it('returns plain JSON: a round trip through JSON changes nothing', async () => {
    mount('<div data-sdk-pattern="cards"><div data-sdk-part="cards-card" role="button" tabindex="0">A</div></div>');
    const c = await census(document, { checks: false, contracts: [{ pattern: 'cards', parts: { card: [{ kind: 'class', includes: 'x', why: 'w' }] } }] });
    expect(JSON.parse(JSON.stringify(c))).toEqual(c);
    expect(c.version).toBe(1);
  });
});

describe('census: parts and pattern roots', () => {
  it('counts parts by name and groups pattern roots by name, with their nearest pattern on each sample', () => {
    mount(`
      <div data-sdk-pattern="connected-cards"><div data-sdk-part="connected-cards-card"><button>Open</button></div><div data-sdk-part="connected-cards-card"></div></div>
      <div data-sdk-pattern="connected-cards"></div>
      <div data-sdk-pattern="section-header"></div>
    `);
    const c = censusCounts(document);
    expect(c.parts).toEqual({ 'connected-cards-card': 2 });
    expect(c.patterns['connected-cards']).toMatchObject({ count: 2, ruleSet: null, contract: false });
    expect(c.patterns['section-header']?.count).toBe(1);
    expect(c.totals).toMatchObject({ parts: 2, patterns: 3 });
    expect(c.roles.button?.samples[0]?.pattern).toBe('connected-cards');
  });
});

describe('census: checkPattern per pattern root', () => {
  it('runs checkPattern on a pattern root whose name is a rule set, and the SDK demo passes', async () => {
    const { container } = render(
      <div data-sdk-pattern="toolbar">
        <rovingDemo.Component />
      </div>,
    );
    expect(container).toBeTruthy();
    const c = await census(document, { run });
    expect(c.checks).toHaveLength(1);
    expect(c.checks[0]).toMatchObject({ name: 'toolbar', ruleSet: 'toolbar', source: 'pattern', sdk: true, passed: true });
    expect(c.checks[0]?.counts.fail).toBe(0);
    expect(c.patterns.toolbar?.ruleSet).toBe('toolbar');
  });

  it('maps an ACC pattern name to a rule set with ruleSets, and false turns the check off', async () => {
    render(
      <div data-sdk-pattern="view-switcher">
        <rovingDemo.Component />
      </div>,
    );
    const mapped = await census(document, { run, ruleSets: { 'view-switcher': 'toolbar' } });
    expect(mapped.checks.map((check) => [check.name, check.ruleSet, check.passed])).toEqual([['view-switcher', 'toolbar', true]]);
    expect((await census(document, { run })).checks).toEqual([]);
    expect((await census(document, { run, ruleSets: { 'view-switcher': false } })).checks).toEqual([]);
  });

  it('finds the rule set from the pattern root role when the name is not one', async () => {
    mount('<div data-sdk-pattern="segmented" role="radiogroup" aria-label="View"><div role="radio" aria-checked="true" tabindex="0">A</div></div>');
    const c = await census(document, { run });
    expect(c.checks[0]).toMatchObject({ name: 'segmented', ruleSet: 'radio-group', source: 'pattern' });
  });

  it('reports structured failures: rule id, element path and the APG source parsed from the message', async () => {
    mount('<div data-sdk-pattern="tabs"><div role="tablist" aria-label="Views"><div role="tab" tabindex="0">A</div><div role="tab" tabindex="0">B</div></div></div>');
    const c = await census(document, { run });
    const check = c.checks[0];
    expect(check?.passed).toBe(false);
    const failure = check?.failures.find((f) => f.rule === 'tabs/selected' || f.rule.startsWith('tabs/'));
    expect(failure?.rule).toMatch(/^tabs\//);
    expect(failure?.source).toBe('APG tabs');
    expect(failure?.path).not.toBe('');
  });

  it('widgets mode also checks hand-rolled containers by explicit role, skips native ones and a listbox a combobox owns', async () => {
    render(<rovingDemo.Component />);
    mount(`
      <select aria-label="Native"><option>a</option></select>
      <input role="combobox" aria-label="Find" aria-expanded="false" aria-controls="lb">
      <div role="listbox" id="lb" aria-label="Results"><div role="option" aria-selected="false">x</div></div>
    `);
    const c = await census(document, { run, checks: 'widgets' });
    const names = c.checks.map((check) => `${check.source}:${check.name}:${check.ruleSet}`);
    expect(names).toContain('role:toolbar:toolbar');
    expect(names).toContain('role:combobox:combobox');
    expect(names.some((n) => n.includes('listbox'))).toBe(false);
    expect(c.checks.find((check) => check.name === 'toolbar')).toMatchObject({ sdk: true, passed: true });
    expect((await census(document, { run })).checks).toEqual([]);
  });

  it('never activates an item by default (activate false), and passes skip through to every check', async () => {
    const onClick = vi.fn();
    render(
      <div data-sdk-pattern="toolbar">
        <rovingDemo.Component />
      </div>,
    );
    document.querySelectorAll('[role="toolbar"] button').forEach((el) => el.addEventListener('click', onClick));
    const c = await census(document, { run, skip: ['toolbar/wraps'] });
    expect(onClick).not.toHaveBeenCalled();
    expect(c.checks[0]?.counts.skip).toBeGreaterThanOrEqual(1);
  });

  it('puts focus back where it was after the checks pressed keys', async () => {
    render(
      <div data-sdk-pattern="toolbar">
        <rovingDemo.Component />
      </div>,
    );
    const outside = mount('<button>Outside</button>').querySelector('button') as HTMLButtonElement;
    await act(async () => outside.focus());
    await census(document, { run });
    expect(document.activeElement).toBe(outside);
  });

  it('checks: false runs no pattern check but still runs treatments', async () => {
    mount('<div data-sdk-pattern="toolbar" class="a"><div role="toolbar" aria-label="T"><button>x</button></div></div>');
    const c = await census(document, { checks: false, contracts: [{ pattern: 'toolbar', parts: { root: [{ kind: 'class', includes: 'a', why: 'w' }] } }] });
    expect(c.checks).toEqual([]);
    expect(c.treatments).toHaveLength(1);
  });
});

describe('census: checkTreatment per pattern root', () => {
  const contract: TreatmentContract = {
    pattern: 'connected-cards',
    parts: {
      root: [{ kind: 'class', includes: 'gap-[4px]', why: '[connected-columns] 4px seam' }],
      card: [{ kind: 'attr', name: 'data-seam', expect: /^(inner|outer)$/, why: '[connected-columns] seam corner' }],
    },
  };

  it('runs the contract on every root of its pattern and reports failures per root with expected, actual and why', async () => {
    mount(`
      <div data-sdk-pattern="connected-cards" class="flex gap-[4px]"><div data-sdk-part="connected-cards-card" data-seam="inner"></div></div>
      <div data-sdk-pattern="connected-cards" class="flex gap-3"><div data-sdk-part="connected-cards-card" data-seam="none"></div></div>
    `);
    const c = await census(document, { contracts: [contract] });
    expect(c.patterns['connected-cards']?.contract).toBe(true);
    expect(c.treatments.map((t) => t.passed)).toEqual([true, false]);
    const failures = c.treatments[1]?.failures ?? [];
    expect(failures.map((f) => f.rule)).toEqual(['connected-cards/root/class:gap-[4px]', 'connected-cards/card/data-seam']);
    expect(failures[0]).toMatchObject({ expected: 'gap-[4px]', actual: 'flex gap-3', source: '[connected-columns] 4px seam' });
    expect(failures[1]).toMatchObject({ expected: '/^(inner|outer)$/', actual: 'none' });
    expect(c.treatments[1]?.counts).toEqual({ pass: 0, fail: 2, skip: 0 });
  });

  it('takes contracts as a record and collects them from glob-style module records with contractsFrom', async () => {
    mount('<div data-sdk-pattern="connected-cards" class="gap-[4px]"><div data-sdk-part="connected-cards-card" data-seam="outer"></div></div>');
    const modules = { './patterns/connected-cards/treatment.ts': { treatment: contract, other: 3 }, './x.ts': { nothing: 'here' }, './y.ts': contract };
    expect(contractsFrom(modules)).toEqual([contract, contract]);
    const c = await census(document, { contracts: { cards: contract }, checks: false });
    expect(c.treatments[0]?.passed).toBe(true);
  });

  it('skips css facts in jsdom, as checkTreatment does, without failing', async () => {
    mount('<div data-sdk-pattern="connected-cards"></div>');
    const c = await census(document, { checks: false, contracts: [{ pattern: 'connected-cards', parts: { root: [{ kind: 'css', property: 'gap', expect: '4px', why: 'seam' }] } }] });
    expect(c.treatments[0]).toMatchObject({ passed: true, counts: { pass: 0, fail: 0, skip: 1 } });
  });
});

describe('census: target size (WCAG 2.2 SC 2.5.8)', () => {
  it('flags a control under 24 by 24 CSS px', () => {
    mount('<button id="tiny">x</button><button id="big">Save</button>');
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.id === 'tiny' ? rect(0, 0, 16, 16) : this.id === 'big' ? rect(18, 0, 80, 36) : rect(0, 0, 0, 0);
    });
    const c = censusCounts(document);
    expect(c.targets).toMatchObject({ measured: true, size: 24, checked: 2, small: 1, exempt: 0 });
    expect(c.targets.samples[0]?.where).toContain('#tiny');
  });

  it('passes a small target by spacing only when its 24px circle meets no other target', () => {
    mount('<button id="a">a</button><button id="b">b</button>');
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.id === 'a' ? rect(0, 0, 16, 16) : this.id === 'b' ? rect(18, 0, 16, 16) : rect(0, 0, 0, 0);
    });
    const c = censusCounts(document);
    expect(c.targets).toMatchObject({ checked: 2, small: 2, exempt: 0 });
    expect(c.targets.samples[0]?.where).toContain('16x16');
  });

  it('exempts an inline link in a sentence and counts a native control with its label', () => {
    mount('<p>Read the <a id="l" href="#d">docs</a> first.</p><label id="lab"><input id="c" type="checkbox"> Pin</label><button id="n">n</button>');
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const boxes: Record<string, DOMRect> = { l: rect(40, 0, 30, 14), c: rect(0, 50, 13, 13), lab: rect(0, 45, 120, 32), n: rect(60, 40, 20, 20) };
      return boxes[this.id] ?? rect(0, 0, 0, 0);
    });
    const c = censusCounts(document);
    expect(c.targets.small).toBe(1);
    expect(c.targets.samples[0]?.where).toContain('button');
    expect(c.targets.exempt).toBe(1);
  });

  it('does not judge targets where there is no layout (jsdom), and targetSize false skips it', () => {
    mount('<button>x</button>');
    expect(censusCounts(document).targets).toMatchObject({ measured: false, checked: 0, small: 0 });
    expect(censusCounts(document, { targetSize: false }).targets.size).toBe(0);
  });
});

describe('census: misplaced roles', () => {
  it('flags a checkbox inside a menu with the exact APG role to use, menuitemcheckbox', () => {
    mount('<div role="menu" aria-label="Filter"><div role="group"><input type="checkbox" aria-label="Errors"></div><div role="menuitemcheckbox" aria-checked="false" tabindex="-1">Warnings</div></div>');
    const [problem, ...rest] = censusCounts(document).conflicts;
    expect(rest).toEqual([]);
    expect(problem).toMatchObject({ rule: 'census/owned-role', expected: 'menuitemcheckbox', actual: 'checkbox' });
    expect(problem?.message).toContain('role="menuitemcheckbox"');
    expect(problem?.source).toContain('APG menu');
  });

  it('flags a control nested in an option, and leaves a button in a toolbar alone', () => {
    mount('<div role="listbox" aria-label="L"><div role="option" aria-selected="false">Row <button>Delete</button></div></div><div role="toolbar" aria-label="T"><button>Ok</button></div>');
    const conflicts = censusCounts(document).conflicts;
    expect(conflicts.map((c) => [c.rule, c.actual])).toEqual([['census/nested-interactive', 'button']]);
  });
});

describe('census: drift between two runs', () => {
  const take = async (html: string) => {
    document.body.innerHTML = '';
    mount(html);
    return census(document, { checks: false });
  };

  it('measures migration: coverage up, hand-rolled down, by role', async () => {
    const before = await take('<div role="button" tabindex="0">A</div><button>B</button>');
    const after = await take('<button data-sdk-part="x-a">A</button><button>B</button>');
    const diff = diffCensus(before, after);
    expect(diff.coverage).toEqual({ before: 0, after: 0.5, delta: 0.5 });
    expect(diff.roles.button).toEqual({ sdk: { before: 0, after: 1, delta: 1 }, other: { before: 2, after: 1, delta: -1 } });
    expect(diff.regressed).toBe(false);
  });

  it('flags drift: a new hand-rolled control, a new failure, and a lost pattern root', async () => {
    const before = await take('<div data-sdk-pattern="cards"></div><button data-sdk-part="x-a">A</button>');
    const after = await take('<button data-sdk-part="x-a">A</button><div id="new" role="button" tabindex="0">B</div><div role="menu" aria-label="m"><input type="checkbox" aria-label="c"></div>');
    const diff = diffCensus(before, after);
    expect(diff.regressed).toBe(true);
    expect(diff.patterns.removed).toEqual(['cards']);
    expect(diff.newHandRolled.map((ref) => ref.path)).toContain('div#new');
    expect(diff.failures.added).toEqual([expect.stringContaining('census/owned-role @ ')]);
    expect(diffCensus(after, before).failures.fixed).toHaveLength(1);
  });

  it('refuses to compare two census versions', () => {
    const c = censusCounts(document);
    expect(() => diffCensus(c, { ...c, version: 2 } as unknown as Census)).toThrow(/version/);
  });

  it('formats a short text report with totals, hand-rolled roles and failures', async () => {
    const c = await take('<button data-sdk-part="x-a">A</button><div role="button" tabindex="0">B</div><div tabindex="0">C</div><div role="menu" aria-label="m"><input type="checkbox" aria-label="c"></div>');
    const text = formatCensus(c);
    expect(text).toContain('on the SDK');
    expect(text).toContain('hand-rolled by role: button 1/2');
    expect(text).toContain('1 focusable element(s) with no interactive role');
    expect(text).toContain('census/owned-role');
  });
});

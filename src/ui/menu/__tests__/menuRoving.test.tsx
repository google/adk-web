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

// `createMenuRoving` without React: it finds a kit menu's rows in the DOM, joins them to one roving group, writes the
// one Tab stop, follows DOM changes, and leaves the rows as it found them when it detaches.
import { afterEach, describe, expect, it } from 'vitest';
import { createMenuRoving, type MenuRoving } from '../menuRoving.ts';

const live: MenuRoving[] = [];
afterEach(() => {
  live.splice(0).forEach((roving) => roving.destroy());
  document.body.innerHTML = '';
});

function mount(html: string, manage = true) {
  document.body.innerHTML = `<div role="menu"><div id="rows">${html}</div></div><button id="outside">Outside</button>`;
  const container = document.getElementById('rows') as HTMLElement;
  const roving = createMenuRoving({ manageTabStops: () => manage });
  live.push(roving);
  roving.setContainer(container);
  return { container, roving };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const key = (el: Element, init: KeyboardEventInit) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(event);
  return event;
};
const byId = (id: string) => document.getElementById(id) as HTMLElement;

describe('createMenuRoving', () => {
  it('joins menu item roles, kit rows and plain buttons, but not a control inside a row or one taken out of the Tab order', () => {
    const { roving } = mount(`
      <div role="menuitem" id="a">Alpha</div>
      <div role="menuitemcheckbox" aria-checked="false" id="b">Beta <button id="nested">x</button></div>
      <button id="c">Gamma</button>
      <button id="clear" tabindex="-1">Clear</button>`);
    expect(roving.rows().map((el) => el.id)).toEqual(['a', 'b', 'c']);
  });

  it('writes one Tab stop (the selected row first) and restores what it found when it detaches', () => {
    const { roving } = mount(`
      <button id="a">Alpha</button>
      <button id="b" data-selected="true">Beta</button>
      <button id="c" tabindex="0">Gamma</button>`);
    expect(['a', 'b', 'c'].map((id) => byId(id).getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
    roving.setContainer(null);
    expect(byId('a').hasAttribute('tabindex')).toBe(false);
    expect(byId('c').getAttribute('tabindex')).toBe('0');
  });

  it('leaves the Tab order alone for an inline menu', () => {
    mount('<button id="a">Alpha</button><button id="b">Beta</button>', false);
    expect(byId('a').hasAttribute('tabindex')).toBe(false);
    expect(byId('b').hasAttribute('tabindex')).toBe(false);
  });

  it('moves with arrows (wrapping), Home and End, skips disabled rows, and reports the move', () => {
    const { roving } = mount(`
      <button id="a">Alpha</button>
      <button id="b" disabled>Beta</button>
      <button id="c" aria-disabled="true">Gamma</button>
      <button id="d">Delta</button>`);
    byId('a').focus();
    const down = key(byId('a'), { key: 'ArrowDown' });
    expect(roving.keydown(down)?.key).toBeDefined();
    expect(document.activeElement).toBe(byId('d'));
    roving.keydown(key(byId('d'), { key: 'ArrowDown' }));
    expect(document.activeElement).toBe(byId('a'));
    roving.keydown(key(byId('a'), { key: 'End' }));
    expect(document.activeElement).toBe(byId('d'));
    roving.keydown(key(byId('d'), { key: 'Home' }));
    expect(document.activeElement).toBe(byId('a'));
  });

  it('typeahead reads the visible label, skipping hidden glyph text', () => {
    const { roving } = mount(`
      <button id="a"><span aria-hidden="true">settings</span>Alpha</button>
      <button id="b"><span aria-hidden="true">science</span>Bravo</button>`);
    byId('a').focus();
    const move = roving.keydown(key(byId('a'), { key: 'b' }));
    expect(move?.reason).toBe('typeahead');
    expect(document.activeElement).toBe(byId('b'));
  });

  it('ignores a key from an input method composition, a modifier chord, and a handled key', () => {
    const { roving } = mount('<button id="a">Alpha</button><button id="b">Beta</button>');
    byId('a').focus();
    expect(roving.keydown(key(byId('a'), { key: 'ArrowDown', isComposing: true }))).toBeUndefined();
    expect(roving.keydown(key(byId('a'), { key: 'ArrowDown', altKey: true }))).toBeUndefined();
    const handled = new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true, bubbles: true });
    handled.preventDefault();
    byId('a').dispatchEvent(handled);
    expect(roving.keydown(handled)).toBeUndefined();
    expect(document.activeElement).toBe(byId('a'));
  });

  it('joins a row added later and drops one removed, through its DOM observer', async () => {
    const { container, roving } = mount('<button id="a">Alpha</button>');
    const added = document.createElement('button');
    added.id = 'b';
    added.textContent = 'Beta';
    container.append(added);
    await flush();
    expect(roving.rows().map((el) => el.id)).toEqual(['a', 'b']);
    expect(added.getAttribute('tabindex')).toBe('-1');
    byId('a').remove();
    await flush();
    expect(roving.rows().map((el) => el.id)).toEqual(['b']);
    expect(added.getAttribute('tabindex')).toBe('0');
  });

  it('focuses the row that now stands where a removed focused row stood', async () => {
    const { roving } = mount('<button id="a">Alpha</button><button id="b">Beta</button><button id="c">Gamma</button>');
    byId('b').focus();
    roving.keydown(key(byId('b'), { key: 'ArrowDown' }));
    expect(document.activeElement).toBe(byId('c'));
    byId('c').remove();
    await flush();
    expect(document.activeElement).toBe(byId('b'));
  });

  it('does not take focus back when a removed row lost it to somewhere the person chose', async () => {
    mount('<button id="a">Alpha</button><button id="b">Beta</button>');
    byId('b').focus();
    byId('outside').focus();
    byId('b').remove();
    await flush();
    expect(document.activeElement).toBe(byId('outside'));
  });

  it('focusEdge focuses the first, last or selected row', () => {
    const { roving } = mount('<button id="a">Alpha</button><button id="b" data-selected="true">Beta</button><button id="c">Gamma</button>');
    expect(roving.focusEdge('last')?.id).toBe('c');
    expect(roving.focusEdge('preferred')?.id).toBe('b');
    expect(roving.focusEdge('first')?.id).toBe('a');
    expect(roving.rowOf(byId('a').firstChild)).toBe(byId('a'));
  });

  it('after destroy it holds no row, observes nothing, and answers no key', async () => {
    const { container, roving } = mount('<button id="a">Alpha</button><button id="b">Beta</button>');
    roving.destroy();
    expect(byId('a').hasAttribute('tabindex')).toBe(false);
    container.append(document.createElement('button'));
    await flush();
    expect(roving.rows()).toEqual([]);
    byId('a').focus();
    expect(roving.keydown(key(byId('a'), { key: 'ArrowDown' }))).toBeUndefined();
  });
});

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

// createFocusRecovery and keepFocus against plain DOM (dom project).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFocusRecovery, lostReason, type FocusRecoveryOptions } from '../focusRecovery.ts';
import { ACC_KEEP_FOCUS_ARRIVAL, ACC_KEEP_FOCUS_SETTLE, elementById, keepFocus, type KeepFocusResult } from '../keepFocus.ts';

const task = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const settle = async () => {
  await Promise.resolve();
  await task();
  await task();
};
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A list of rows, each a focusable `li` with a Done button inside; `nested` adds child rows under `b`. */
function setup(keys: string[], options: FocusRecoveryOptions = {}, nested: string[] = []) {
  const child = (key: string) => `<li tabindex="-1" data-key="${key}">${key}<button data-sdk-part="done">Done ${key}</button></li>`;
  document.body.innerHTML = `<ul id="list">${keys
    .map((key) => (key === 'b' && nested.length ? `<li tabindex="-1" data-key="b">b<ul>${nested.map(child).join('')}</ul></li>` : child(key)))
    .join('')}</ul><button id="outside">outside</button>`;
  const destroyers: (() => void)[] = [];
  const recovery = createFocusRecovery({ onDestroy: (cleanup) => destroyers.push(cleanup) }, options);
  const el = (key: string) => document.querySelector<HTMLElement>(`[data-key="${key}"]`) as HTMLElement;
  const unbind = new Map<string, () => void>();
  for (const key of [...keys, ...nested]) unbind.set(key, recovery.bind(el(key), { key, props: { key } }));
  /** Removes a row the way a framework does: its cleanup, then the element. */
  const remove = (key: string) => {
    const node = el(key);
    unbind.get(key)?.();
    node.remove();
  };
  return { recovery, el, remove, unbind, destroy: () => destroyers.splice(0).forEach((cleanup) => cleanup()) };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('createFocusRecovery', () => {
  it('returns focus to the next sibling, else previous, else parent when the focused row is deleted, with no fallback callback written', async () => {
    const { el, remove } = setup(['a', 'b', 'c'], {}, ['b1', 'b2']);
    el('b1').focus();
    remove('b1');
    await settle();
    expect(document.activeElement).toBe(el('b2'));
    remove('b2');
    await settle();
    expect(document.activeElement).toBe(el('b'));
    remove('b');
    await settle();
    expect(document.activeElement).toBe(el('c'));
    remove('c');
    await settle();
    expect(document.activeElement).toBe(el('a'));
  });

  it('skips siblings removed in the same change (a bulk delete) and lands on the next survivor', async () => {
    const { el, remove } = setup(['a', 'b', 'c', 'd']);
    el('b').focus();
    remove('b');
    remove('c');
    await settle();
    expect(document.activeElement).toBe(el('d'));
  });

  it('moves to the outer row next sibling when an outer row leaves while its inner row holds focus', async () => {
    const { el, unbind } = setup(['a', 'b', 'c'], {}, ['b1']);
    el('b1').focus();
    unbind.get('b')?.();
    unbind.get('b1')?.();
    el('b').remove();
    await settle();
    expect(document.activeElement).toBe(el('c'));
  });

  it('recovers focus when the focused item becomes disabled, hidden or inert, not only removed', async () => {
    const el = (key: string) => document.querySelector<HTMLElement>(`[data-key="${key}"]`) as HTMLElement;
    const reasons: string[] = [];
    const recover = createFocusRecovery(
      { onDestroy: () => undefined },
      { onRecover: (_target, lost) => reasons.push(lost.reason) },
    );
    document.body.innerHTML = `<div><button data-key="a">a</button><span><button data-key="b">b</button></span><button data-key="c">c</button><button data-key="d">d</button><button data-key="e">e</button></div>`;
    for (const key of ['a', 'b', 'c', 'd', 'e']) recover.bind(el(key), { key, props: null });

    el('a').focus();
    (el('a') as HTMLButtonElement).disabled = true;
    await settle();
    expect(document.activeElement).toBe(el('b'));

    el('b').parentElement?.setAttribute('inert', '');
    await settle();
    expect(document.activeElement).toBe(el('c'));

    el('c').setAttribute('hidden', '');
    await settle();
    expect(document.activeElement).toBe(el('d'));

    el('d').style.display = 'none';
    await settle();
    expect(document.activeElement).toBe(el('e'));
    expect(reasons).toEqual(['disabled', 'inert', 'hidden', 'hidden']);
  });

  it('gives focus back to the row when the control focused inside it turns disabled', async () => {
    const { el } = setup(['a', 'b']);
    const done = el('a').querySelector('button') as HTMLButtonElement;
    done.focus();
    done.disabled = true;
    await settle();
    expect(document.activeElement).toBe(el('a'));
  });

  it('follows the same key when it renders again by the next task (a card moved to another column)', async () => {
    const { el, remove, recovery } = setup(['a', 'b', 'c']);
    el('b').focus();
    remove('b');
    const moved = document.createElement('li');
    moved.tabIndex = -1;
    moved.dataset.key = 'b';
    document.getElementById('outside')?.before(moved);
    recovery.bind(moved, { key: 'b', props: null });
    await settle();
    expect(document.activeElement).toBe(moved);
  });

  it('lands on the same control inside the next row (Done of the next row, not the row)', async () => {
    const { el, remove } = setup(['a', 'b', 'c']);
    (el('b').querySelector('button') as HTMLElement).focus();
    remove('b');
    await settle();
    expect(document.activeElement).toBe(el('c').querySelector('button'));
  });

  it('never takes focus back from something that took it meanwhile, like a dialog the removal opened', async () => {
    const { el, remove } = setup(['a', 'b', 'c']);
    el('b').focus();
    remove('b');
    (document.getElementById('outside') as HTMLElement).focus();
    await settle();
    expect(document.activeElement?.id).toBe('outside');
  });

  it('uses fallback when given: an element, undefined for the default pick, null to leave focus alone', async () => {
    const picked = setup(['a', 'b', 'c'], { fallback: () => document.getElementById('outside') });
    picked.el('b').focus();
    picked.remove('b');
    await settle();
    expect(document.activeElement?.id).toBe('outside');

    const defaults = setup(['a', 'b', 'c'], { fallback: (lost, nearest) => (lost.key === 'b' ? undefined : nearest()) });
    defaults.el('b').focus();
    defaults.remove('b');
    await settle();
    expect(document.activeElement).toBe(defaults.el('c'));

    const leave = setup(['a', 'b', 'c'], { fallback: () => null });
    leave.el('b').focus();
    leave.remove('b');
    await settle();
    expect(document.activeElement).toBe(document.body);
  });

  it('falls back to the container, focusable with tabindex -1 only until it blurs, when no item is left', async () => {
    const { el, remove } = setup(['a'], { container: () => document.getElementById('list') });
    const list = document.getElementById('list') as HTMLElement;
    el('a').focus();
    remove('a');
    await settle();
    expect(document.activeElement).toBe(list);
    expect(list.getAttribute('tabindex')).toBe('-1');
    (document.getElementById('outside') as HTMLElement).focus();
    expect(list.hasAttribute('tabindex')).toBe(false);
  });

  it('skips items canTake refuses (a roving group that skips disabled items)', async () => {
    const { el, remove } = setup(['a', 'b', 'c', 'd'], { canTake: (item) => item.key !== 'c' });
    el('b').focus();
    remove('b');
    await settle();
    expect(document.activeElement).toBe(el('d'));
  });

  it('reports the holder and the default pick for a key', () => {
    const { el, recovery } = setup(['a', 'b', 'c']);
    el('b').focus();
    expect(recovery.holder()).toBe('b');
    expect(recovery.nearest('b')).toBe(el('c'));
    expect(recovery.nearest('c')).toBe(el('b'));
    expect(recovery.nearest('zzz')).toBeNull();
    (document.getElementById('outside') as HTMLElement).focus();
  });

  it('leaves no timer or observer after destroy, and recovers nothing once destroyed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const { el, remove, destroy } = setup(['a', 'b', 'c']);
    el('b').focus();
    const before = vi.getTimerCount();
    remove('b');
    expect(vi.getTimerCount()).toBe(before + 1);
    destroy();
    expect(vi.getTimerCount()).toBe(before);
    expect(disconnect).toHaveBeenCalled();
    vi.useRealTimers();
    await settle();
    expect(document.activeElement).toBe(document.body);
  });

  it('names why an element cannot hold focus', () => {
    document.body.innerHTML = `<button id="ok">ok</button><button id="off" disabled>off</button><div inert><button id="in">in</button></div><button id="hid" hidden>h</button>`;
    expect(lostReason(document.getElementById('ok') as Element)).toBeNull();
    expect(lostReason(document.getElementById('off') as Element)).toBe('disabled');
    expect(lostReason(document.getElementById('in') as Element)).toBe('inert');
    expect(lostReason(document.getElementById('hid') as Element)).toBe('hidden');
    expect(lostReason(document.createElement('button'))).toBe('removed');
  });
});

describe('keepFocus', () => {
  it('focuses a re-rendered element after the framework replaced the focused one', async () => {
    document.body.innerHTML = `<ul id="a"><li><button id="old">Task</button></li></ul><ul id="b"></ul>`;
    (document.getElementById('old') as HTMLElement).focus();
    const results: KeepFocusResult[] = [];
    keepFocus(() => document.getElementById('new') ?? undefined, { onDone: (result) => results.push(result) });
    document.getElementById('old')?.remove();
    const next = document.createElement('button');
    next.id = 'new';
    document.getElementById('b')?.append(next);
    await settle();
    expect(document.activeElement).toBe(next);
    expect(results).toEqual(['focused']);
  });

  it('moves focus from a disabled element or from an ancestor of the target', async () => {
    document.body.innerHTML = `<button id="off">Off</button><div id="wrap" tabindex="-1"><button id="target">Target</button></div>`;
    const off = document.getElementById('off') as HTMLButtonElement;
    off.focus();
    off.disabled = true;
    keepFocus(() => document.getElementById('target') ?? undefined);
    await settle();
    expect(document.activeElement?.id).toBe('target');
    (document.getElementById('wrap') as HTMLElement).focus();
    keepFocus(() => document.getElementById('target') ?? undefined);
    await settle();
    expect(document.activeElement?.id).toBe('target');
  });

  it('stops waiting when the person moves focus first', async () => {
    document.body.innerHTML = `<button id="from">From</button><button id="other">Other</button>`;
    (document.getElementById('from') as HTMLElement).focus();
    const results: KeepFocusResult[] = [];
    keepFocus(() => document.getElementById('late') ?? undefined, { within: 50, onDone: (result) => results.push(result) });
    (document.getElementById('other') as HTMLElement).focus();
    await settle();
    const late = document.createElement('button');
    late.id = 'late';
    document.body.append(late);
    await wait(10);
    expect(document.activeElement?.id).toBe('other');
    expect(results).toEqual(['moved']);
  });

  it('waits within the window for a late element, then the page heading with tabindex -1 until it blurs (ACC arrival)', async () => {
    expect(ACC_KEEP_FOCUS_ARRIVAL.within).toBe(3000);
    document.body.innerHTML = `<h1>Agent</h1><button id="from">Save as mode</button>`;
    (document.getElementById('from') as HTMLElement).focus();
    keepFocus(() => document.querySelector<HTMLElement>('#actions button') ?? undefined, { ...ACC_KEEP_FOCUS_ARRIVAL, within: 40 });
    document.getElementById('from')?.remove();
    await wait(10);
    const actions = document.createElement('div');
    actions.id = 'actions';
    actions.innerHTML = '<button>Run</button>';
    document.body.append(actions);
    await settle();
    expect(document.activeElement).toBe(actions.querySelector('button'));

    document.body.innerHTML = `<h1>Agent</h1><button id="from">Save as mode</button>`;
    (document.getElementById('from') as HTMLElement).focus();
    const results: KeepFocusResult[] = [];
    keepFocus(() => document.querySelector<HTMLElement>('#never') ?? undefined, { ...ACC_KEEP_FOCUS_ARRIVAL, within: 30, onDone: (r) => results.push(r) });
    document.getElementById('from')?.remove();
    await wait(50);
    const heading = document.querySelector('h1') as HTMLElement;
    expect(document.activeElement).toBe(heading);
    expect(heading.getAttribute('tabindex')).toBe('-1');
    expect(results).toEqual(['fallback']);
    heading.blur();
    expect(heading.hasAttribute('tabindex')).toBe(false);
  });

  it('holds focus on the element for the whole window when hold is set (ACC settle after onboarding)', async () => {
    expect(ACC_KEEP_FOCUS_SETTLE).toEqual({ within: 1500, hold: true });
    document.body.innerHTML = `<main><h1 id="title">Fleet</h1><div id="canvas"><button id="gone">Gone</button></div></main>`;
    const title = () => document.getElementById('title') ?? undefined;
    keepFocus(title, { ...ACC_KEEP_FOCUS_SETTLE, within: 60 });
    await settle();
    expect(document.activeElement?.id).toBe('title');
    (document.getElementById('gone') as HTMLElement).focus();
    document.getElementById('gone')?.remove();
    await settle();
    expect(document.activeElement?.id).toBe('title');
  });

  it('waits while a closing modal keeps the page inert, then focuses the opener (dialog return recipe)', async () => {
    document.body.innerHTML = `<main inert><button id="new">New</button></main><div role="dialog"><button id="ok">OK</button></div>`;
    (document.getElementById('ok') as HTMLElement).focus();
    const results: KeepFocusResult[] = [];
    keepFocus(() => elementById('new') ?? undefined, { within: 200, onDone: (r) => results.push(r) });
    await settle();
    expect(document.activeElement?.id).toBe('ok');
    document.querySelector('[role="dialog"]')?.remove();
    document.querySelector('main')?.removeAttribute('inert');
    await settle();
    expect(document.activeElement?.id).toBe('new');
    expect(results).toEqual(['focused']);
  });

  it('scrolls the element smoothly, or at once when motion is reduced', async () => {
    document.body.innerHTML = `<button id="t">T</button>`;
    const target = document.getElementById('t') as HTMLElement;
    const scroll = vi.fn();
    target.scrollIntoView = scroll;
    keepFocus(() => target, { scroll: true, feedback: { reducedMotion: () => false } });
    await settle();
    expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: 'smooth' }));
    target.blur();
    keepFocus(() => target, { scroll: true, feedback: { reducedMotion: () => true } });
    await settle();
    expect(scroll).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: 'auto' }));
  });

  it('leaves no timer or observer after cancel', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const results: KeepFocusResult[] = [];
    const cancel = keepFocus(() => undefined, { within: 3000, onDone: (r) => results.push(r) });
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    cancel();
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
    expect(disconnect).toHaveBeenCalled();
    expect(results).toEqual(['canceled']);
  });
});

describe('elementById', () => {
  it('skips a copy of the id inside a leaving, inert view', () => {
    document.body.innerHTML = `<section inert><button id="dup">Old</button></section><section><button id="dup">New</button></section>`;
    expect(elementById('dup')?.textContent).toBe('New');
    expect(elementById('missing')).toBeNull();
  });
});

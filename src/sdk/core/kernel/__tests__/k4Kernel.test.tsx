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

// Kernel findings: a redirect back to the stored value reports success and a
// no-op notice, and a live part removes only the attributes it owns. The tests marked "failed
// before" failed on the earlier code; the others guard behavior that already held and must keep holding.
import { afterEach, describe, expect, it } from 'vitest';
import { createChange, listenChanges, type ChangeNotice } from '../change.ts';
import { definePrimitive } from '../primitive.ts';
import { createStore } from '../store.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('B-08: a redirect back to the stored value is no change', () => {
  function setup() {
    const store = createStore({ value: 'a' });
    const heard: string[] = [];
    const notices: ChangeNotice[] = [];
    let inner: boolean | undefined;
    let change!: ReturnType<typeof createChange<{ onValueChange?: (v: string) => void }, { value: string }>>;
    const options = {
      onValueChange: (v: string) => {
        heard.push(v);
        // Validation that refuses 'b' by asking for the value the store already holds.
        if (v === 'b') inner = change('value', 'a', { reason: 'imperative' });
      },
    };
    change = createChange({ store, options: () => options });
    const stop = listenChanges((notice) => {
      if (notice.store === store) notices.push(notice);
    });
    return { store, heard, notices, change, stop, inner: () => inner };
  }

  it('returns false and sends no notice on the change bus (failed before: true and one notice with previous === value)', () => {
    const { store, notices, change, stop, inner } = setup();
    const went = change('value', 'b', { reason: 'item-press' });
    stop();
    expect(store.get().value).toBe('a');
    expect(went).toBe(false);
    expect(inner()).toBe(false);
    expect(notices).toEqual([]);
  });

  it('a redirect to a third value still wins, reports it once, and the outer call says its own value did not land', () => {
    const store = createStore({ value: 'a' });
    const notices: ChangeNotice[] = [];
    let change!: ReturnType<typeof createChange<{ onValueChange?: (v: string) => void }, { value: string }>>;
    const options = {
      onValueChange: (v: string) => {
        if (v === 'b') change('value', 'c', { reason: 'imperative' });
      },
    };
    change = createChange({ store, options: () => options });
    const stop = listenChanges((notice) => {
      if (notice.store === store) notices.push(notice);
    });
    const went = change('value', 'b', { reason: 'item-press' });
    stop();
    expect(store.get().value).toBe('c');
    expect(went).toBe(false);
    expect(notices.map((n) => [n.kind, n.value, n.kind === 'change' ? n.previous : null])).toEqual([['change', 'c', 'a']]);
  });

  it('a plain change still returns true and sends one notice', () => {
    const { store, notices, change, stop } = setup();
    expect(change('value', 'd', { reason: 'item-press' })).toBe(true);
    stop();
    expect(store.get().value).toBe('d');
    expect(notices).toHaveLength(1);
  });
});

// P3 6 test plan. A `live` part writes attributes straight to its element after React committed it. The question is
// which attributes a live pass that returns `undefined` (or leaves a name out) may remove:
//   1. An attribute the live part wrote before: removed (it owns it).                       Held before, must hold.
//   2. An attribute the part's own `attrs` renders through React: removed (the integrator's case: React rendered it
//      first, the live part clears it, it must not stay stale).                                Held before, must hold.
//   3. An attribute an earlier binding's live pass wrote on the same element (a ref forwarder that binds again):
//      removed, though this binding never wrote it.                                           Held before, must hold.
//   4. An attribute only the author rendered (a consumer's `aria-describedby`, a `title`): left alone.  Failed before.
//   5. An author attribute the live part covered with its own value, then cleared: the author's value comes back.
//                                                                                                Failed before.
describe('P3 6: a live part removes only the attributes it owns', () => {
  const makeTip = () =>
    definePrimitive({
      name: 'k4-tip',
      state: () => ({ open: false, label: 'x' as string | undefined }),
      live: ['open', 'label'],
      api: (context) => ({
        set: (open: boolean) => context.store.set({ open }),
        label: (label: string | undefined) => context.store.set({ label }),
      }),
      parts: (part) => ({
        trigger: part({
          attrs: (state) => ({ 'aria-label': state.label }),
          live: (state) => ({
            'aria-describedby': state.open ? 'tip' : undefined,
            'aria-label': state.label,
            'data-open': state.open ? '' : undefined,
          }),
        }),
      }),
    });

  it('1. removes an attribute it wrote, once it stops writing it', () => {
    const tip = makeTip().create({});
    const el = document.createElement('button');
    document.body.append(el);
    const unbind = tip.bindPart('trigger', '', el);
    tip.api.set(true);
    expect(el.getAttribute('data-open')).toBe('');
    tip.api.set(false);
    expect(el.hasAttribute('data-open')).toBe(false);
    unbind();
  });

  it("2. removes an attribute the part's own attrs rendered through React (the integrator's stale case)", () => {
    const tip = makeTip().create({});
    tip.api.label(undefined);
    const el = document.createElement('button');
    // React rendered `aria-label` from `attrs` while the label was still 'x'.
    el.setAttribute('aria-label', 'x');
    document.body.append(el);
    const unbind = tip.bindPart('trigger', '', el);
    expect(el.hasAttribute('aria-label')).toBe(false);
    unbind();
  });

  it('3. removes an attribute an earlier binding of the same element wrote', () => {
    const tip = makeTip().create({});
    const el = document.createElement('button');
    document.body.append(el);
    tip.api.set(true);
    const first = tip.bindPart('trigger', '', el);
    expect(el.getAttribute('data-open')).toBe('');
    first();
    tip.api.set(false);
    const second = tip.bindPart('trigger', '', el);
    expect(el.hasAttribute('data-open')).toBe(false);
    second();
  });

  it("4. leaves an attribute only the author rendered (failed before: the first live pass stripped it)", () => {
    const tip = makeTip().create({});
    const el = document.createElement('button');
    el.setAttribute('aria-describedby', 'author-hint');
    document.body.append(el);
    const unbind = tip.bindPart('trigger', '', el);
    expect(el.getAttribute('aria-describedby')).toBe('author-hint');
    unbind();
  });

  it("5. puts the author's value back after covering it (failed before: the attribute was gone)", () => {
    const tip = makeTip().create({});
    const el = document.createElement('button');
    el.setAttribute('aria-describedby', 'author-hint');
    document.body.append(el);
    const unbind = tip.bindPart('trigger', '', el);
    tip.api.set(true);
    expect(el.getAttribute('aria-describedby')).toBe('tip');
    tip.api.set(false);
    expect(el.getAttribute('aria-describedby')).toBe('author-hint');
    unbind();
  });
});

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

import { SDK_PART_ATTR, idPart, type Attrs, type CssDeclarations } from './attrs.ts';
import { sdkWarn } from './dev.ts';
import { isNativelyActivated, isNativelyFocusable } from './dom.ts';
import { createOrder, type BoundPart, type Order } from './elements.ts';
import { hasModifier, isComposing } from './events.ts';
import {
  isFocusRole,
  isKeyedRole,
  isPressRole,
  isUnneeded,
  type FocusMode,
  type HandledKey,
  type Role,
  type Unneeded,
} from './roles.ts';
import { createStore, type Store } from './store.ts';

/**
 * The event a part's element receives after a key press activated it (Enter, or Space released). A click already
 * says a pointer activated it; this one lets a checker see a keyboard activation that sends no click.
 */
export const SDK_PRESS_EVENT = 'acc-sdk-press';

const announcePress = (el: HTMLElement) => {
  const View = el.ownerDocument.defaultView;
  const Ctor = View?.CustomEvent ?? (typeof CustomEvent === 'undefined' ? undefined : CustomEvent);
  if (Ctor) el.dispatchEvent(new Ctor(SDK_PRESS_EVENT, { bubbles: false }));
};

/** The DOM events a part may handle, with their event types. The React binding maps each to its prop. */
export interface PartEventMap {
  click: MouseEvent;
  dblclick: MouseEvent;
  contextmenu: MouseEvent;
  mouseenter: MouseEvent;
  mouseleave: MouseEvent;
  keydown: KeyboardEvent;
  keyup: KeyboardEvent;
  pointerdown: PointerEvent;
  pointerup: PointerEvent;
  pointermove: PointerEvent;
  pointerenter: PointerEvent;
  pointerleave: PointerEvent;
  pointercancel: PointerEvent;
  focusin: FocusEvent;
  focusout: FocusEvent;
  input: Event;
  wheel: WheelEvent;
}
export type PartEventName = keyof PartEventMap;

/** What a part's functions see: its ids, key, newest props, and the instance's api and store. */
export interface PartContext<S extends object, A, P> {
  /** This part's element id: `<instance>-<part>`, plus `-<escaped key>` for a keyed part. */
  readonly id: string;
  readonly instanceId: string;
  readonly name: string;
  /** The item key for a keyed part, `''` otherwise. */
  readonly key: string;
  readonly props: P;
  readonly api: A;
  readonly store: Store<S>;
  /**
   * Another part's element id, for a reference (`aria-controls`, `aria-labelledby`). It follows an author's own `id`
   * on that part, so build every reference through it rather than from `instanceId`.
   */
  partId(part: string, key?: string): string;
}

/** A part context with the element an event reached. */
export interface BoundPartContext<S extends object, A, P> extends PartContext<S, A, P> {
  readonly el: HTMLElement;
}

type StateFn<S extends object, A, P, T> = (state: S, part: PartContext<S, A, P>) => T;

/** One part of a primitive. Keep `attrs`, `state`, `present` and `role` pure: they run on every render. */
export interface PartDefinition<S extends object, A, P, R extends Role> {
  /** Types the part's props: `props: propsOf<{ disabled?: boolean }>()`. No runtime value. */
  props?: P;
  /** The WAI-ARIA role core writes. Never put `role` in `attrs`. A function picks it from state, with `roles` listing every pick. */
  role?: R | StateFn<S, A, P, R | undefined>;
  roles?: readonly R[];
  /** How the part takes focus, required for a role that takes focus. */
  focus?: FocusMode | Unneeded | StateFn<S, A, P, FocusMode | Unneeded>;
  /** Activation: a click, plus Enter and Space on an element the browser doesn't activate itself. */
  press?: ((part: BoundPartContext<S, A, P>, event: Event) => void) | Unneeded;
  /** The keys its `on.keydown` handles, required for a role whose pattern moves with keys. */
  keys?: readonly HandledKey[] | ((state: S) => readonly HandledKey[]) | Unneeded;
  attrs?: StateFn<S, A, P, Attrs>;
  /** What render functions see, like `{ highlighted, disabled }`. */
  state?: StateFn<S, A, P, unknown>;
  /** Whether the part should be in the page. Defaults to always. */
  present?: StateFn<S, A, P, boolean>;
  /** Attributes written straight to the element on every store change, for state that changes often (`live` keys). */
  live?: StateFn<S, A, P, Attrs>;
  /** DOM event handlers. A handler the component's user passes runs first; `preventDefault()` there skips these. */
  on?: { [K in PartEventName]?: (event: PartEventMap[K], part: BoundPartContext<S, A, P>) => void };
  /** Client-only work with the element (observers, a layer, a roving item). Return a cleanup. */
  bind?: (el: HTMLElement, part: PartContext<S, A, P>) => void | (() => void);
}

/** A part definition after the factory checked it. */
export type PartSpec<S extends object, A, P> = PartDefinition<S, A, P, Role> & { readonly __props?: P };

/**
 * Builds a part. The role decides which of `focus`, `press` and `keys` are required; `definePrimitive` checks them
 * when the module loads and throws with the part and the missing field.
 */
export type PartFactory<S extends object, A> = <P = Record<string, never>, R extends Role = Role>(
  definition: PartDefinition<S, A, P, R>,
) => PartSpec<S, A, P>;

/** Types a part's props without a runtime value: `props: propsOf<{ disabled?: boolean }>()`. */
export const propsOf = <P>(): P => undefined as unknown as P;

/** What `api` receives: the store, current options and the bound parts. */
export interface PrimitiveContext<O, S extends object> {
  readonly id: string;
  readonly name: string;
  readonly store: Store<S>;
  options(): O;
  /** Runs when new options are applied. Returns its removal. */
  onOptions(listener: (options: O, previous: O) => void): () => void;
  onDestroy(cleanup: () => void): void;
  /** Whether the app controls a state key (passes it in options). */
  isControlled(key: keyof S & string): boolean;
  /** One bound part's element, by part name and key. */
  element(part: string, key?: string): HTMLElement | null;
  /** The bound parts of one name, in page order. */
  elements(part: string): readonly BoundPart[];
  /** A part's element id: the generated `<instance>-<part>[-<key>]`, or the author's own `id` when one was passed. */
  partId(part: string, key?: string): string;
  /** Whether the instance was destroyed. `createChange`, `createCommit` and `dispatch` read it and do nothing after. */
  destroyed(): boolean;
}

// The parts record keeps `any` props: a primitive mixes parts with different props.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyParts<S extends object, A> = Record<string, PartSpec<S, A, any>>;

export interface PrimitiveDefinition<O, S extends object, A, Parts extends AnyParts<S, A>> {
  /** Kebab case. The root carries `data-sdk-part="<name>"`, other parts `<name>-<part>`. */
  name: string;
  /** The starting state from the first options. Read `default<Key>` here. */
  state: (options: O) => S;
  /** State keys the app may control with `<key>`, `default<Key>` and `on<Key>Change`. Defaults to `open`, `value` and `checked` when present. */
  controlled?: readonly (keyof S & string)[];
  /** Maps controlled options onto state. Return only the controlled keys; `{}` leaves state alone. */
  sync?: (options: O) => Partial<S>;
  /** State keys that change often and never re-render the component: parts follow them through `live`. */
  live?: readonly (keyof S & string)[];
  /** Runs once per instance and returns the api that parts, controllers and the component call. */
  api: (context: PrimitiveContext<O, S>) => A;
  parts: (part: PartFactory<S, A>) => Parts;
}

/** A part resolved for one render. */
export interface ResolvedPart {
  attrs: Attrs;
  state: unknown;
  present: boolean;
  /** Handlers by DOM event name. The binding passes the element the handler sits on. */
  handlers: Partial<Record<PartEventName, (event: Event, el: HTMLElement) => void>>;
}

export interface PrimitiveInstance<O, S extends object, A> {
  readonly id: string;
  readonly name: string;
  readonly store: Store<S>;
  readonly api: A;
  options(): O;
  /** Applies new options: runs `sync` into the store and the `onOptions` listeners. The React binding calls it after commit. */
  setOptions(options: O): void;
  /** Lets a render read the state its new options imply before `setOptions` runs (no write, no notification). */
  preview(options: O): void;
  /** The state a render reads: the store with any previewed controlled values on top. */
  view(): S;
  part(name: string, init?: { key?: string; props?: unknown }): ResolvedPart;
  /** Binds a part to its element: registers it, runs its `bind` and `live`. Returns the cleanup. */
  bindPart(name: string, key: string, el: HTMLElement): () => void;
  /** Hears state changes that affect rendering (changes to `live` keys only are skipped). */
  subscribe(listener: () => void): () => void;
  /**
   * A number that grows with every state change that affects rendering, counted from creation, so a renderer that
   * subscribes late (React subscribes in a passive effect) still sees writes made before it listened.
   */
  version(): number;
  /**
   * Records an author's own `id` for a part (`undefined` drops it). Returns whether the id changed, so the renderer
   * renders again and references built earlier in the pass follow it.
   */
  setPartId(name: string, key: string, id: string | undefined): boolean;
  elements(part: string): readonly BoundPart[];
  destroy(): void;
  /** Whether `destroy` ran. */
  destroyed(): boolean;
}

export interface Primitive<O, S extends object, A, Parts extends AnyParts<S, A>> {
  readonly name: string;
  readonly definition: PrimitiveDefinition<O, S, A, Parts>;
  readonly partNames: readonly (keyof Parts & string)[];
  create(options: O, init?: { id?: string }): PrimitiveInstance<O, S, A>;
}

const identity = <T>(value: T) => value;

function validate(name: string, parts: Record<string, PartSpec<object, unknown, unknown>>) {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`[acc-sdk] definePrimitive: name "${name}" must be kebab case.`);
  for (const [partName, spec] of Object.entries(parts)) {
    const where = `definePrimitive("${name}") part "${partName}"`;
    const roles = typeof spec.role === 'string' ? [spec.role] : typeof spec.role === 'function' ? [...(spec.roles ?? [])] : [];
    if (typeof spec.role === 'function' && !spec.roles?.length) {
      throw new Error(`[acc-sdk] ${where}: a role function lists every role it can pick in \`roles\`.`);
    }
    for (const role of roles) {
      if (isFocusRole(role) && spec.focus === undefined) throw new Error(`[acc-sdk] ${where}: role "${role}" takes focus, so it needs \`focus\`.`);
      if (isPressRole(role) && spec.press === undefined) throw new Error(`[acc-sdk] ${where}: role "${role}" activates, so it needs \`press\`.`);
      if (isKeyedRole(role) && spec.keys === undefined) throw new Error(`[acc-sdk] ${where}: role "${role}" moves with keys, so it needs \`keys\`.`);
    }
    if (spec.keys !== undefined && !isUnneeded(spec.keys) && !spec.on?.keydown) {
      throw new Error(`[acc-sdk] ${where}: it lists \`keys\` but has no \`on.keydown\` to handle them.`);
    }
  }
}

function focusProblem(el: HTMLElement, mode: FocusMode | Unneeded): string | null {
  if (isUnneeded(mode)) return null;
  if (mode === 'native' && !isNativelyFocusable(el)) return `focus "native" needs a button, link or field, not <${el.localName}>`;
  if ((mode === 'roving' || mode === 'tab-stop') && !isNativelyFocusable(el) && !el.hasAttribute('tabindex')) {
    return `focus "${mode}" needs a tabindex on <${el.localName}>`;
  }
  return null;
}

// A style property a live part wrote is recorded as `style:<property>`, so a property it stops writing is removed
// (review XF-14: `css()` drops an undefined value, so the declaration is simply absent next time). Styles the author
// set on the element are never recorded and never touched.
const STYLE_PREFIX = 'style:';

// What live passes did to one element, kept across bindings (a ref forwarder binds the same element again): the names
// they wrote, and the author's value of each attribute a live write covered, so clearing it puts that value back.
type LiveRecord = { written: Set<string>; covered: Map<string, string> };
const liveRecords = new WeakMap<HTMLElement, LiveRecord>();

/**
 * Writes a live pass to its element (integrator item P3 6). A name the pass sets to `undefined`, or leaves out after
 * writing it, is removed only when the part owns it: a live pass wrote it before (this binding or an earlier one of
 * the same element), or the part's own `attrs` renders it through React (`owned`). An attribute only the author
 * rendered is left alone, and one a live write covered gets the author's value back.
 */
function writeAttrs(el: HTMLElement, next: Attrs, owned: (name: string) => boolean): void {
  let record = liveRecords.get(el);
  if (!record) liveRecords.set(el, (record = { written: new Set(), covered: new Map() }));
  const { written: previous, covered } = record;
  const written = new Set<string>();
  const clear = (name: string) => {
    const authored = covered.get(name);
    if (authored !== undefined) {
      covered.delete(name);
      el.setAttribute(name, authored);
    } else if (previous.has(name) || owned(name)) el.removeAttribute(name);
  };
  for (const [name, value] of Object.entries(next)) {
    if (name === 'style') {
      for (const [property, v] of Object.entries((value ?? {}) as CssDeclarations)) {
        if (v === undefined || v === '') {
          el.style.removeProperty(property);
          continue;
        }
        el.style.setProperty(property, String(v));
        written.add(`${STYLE_PREFIX}${property}`);
      }
      continue;
    }
    if (value === undefined) {
      clear(name);
      continue;
    }
    if (!previous.has(name) && !covered.has(name) && !owned(name) && el.hasAttribute(name)) covered.set(name, el.getAttribute(name) ?? '');
    el.setAttribute(name, String(value));
    written.add(name);
  }
  for (const name of previous) {
    if (written.has(name)) continue;
    if (name.startsWith(STYLE_PREFIX)) el.style.removeProperty(name.slice(STYLE_PREFIX.length));
    else if (!(name in next)) clear(name);
  }
  record.written = written;
}

/**
 * Defines a component's options, state, api and parts once, with no styles and no framework. `usePrimitive` renders
 * it in React; the testing kit can bind it to plain DOM. Part definitions are checked here, when the module loads.
 */
export function definePrimitive<O, S extends object, A, Parts extends AnyParts<S, A>>(
  definition: PrimitiveDefinition<O, S, A, Parts>,
): Primitive<O, S, A, Parts> {
  const parts = definition.parts(identity as PartFactory<S, A>);
  validate(definition.name, parts as unknown as Record<string, PartSpec<object, unknown, unknown>>);
  let counter = 0;

  function create(initialOptions: O, init: { id?: string } = {}): PrimitiveInstance<O, S, A> {
    const id = init.id ?? `${definition.name}-${++counter}`;
    let options = initialOptions;
    let previewed: O | null = null;
    const store = createStore(definition.state(options));
    const initialState = store.get() as Record<string, unknown>;
    const controlled =
      definition.controlled ?? (['open', 'value', 'checked'].filter((key) => key in initialState) as (keyof S & string)[]);
    const live = new Set<string>(definition.live ?? []);
    store.set(definition.sync?.(options) ?? {});

    const optionListeners = new Set<(next: O, previous: O) => void>();
    const destroyers: (() => void)[] = [];
    let destroyed = false;
    let version = 0;
    const idOverrides = new Map<string, string>();
    // Elements bound per slot, so per-key maps drop a key once nothing renders it (a long-lived keyed list).
    const boundCount = new Map<string, number>();
    const orders = new Map<string, Order<BoundPart>>();
    const latestProps = new Map<string, unknown>();
    const contexts = new Map<string, PartContext<S, A, unknown>>();
    const slot = (name: string, key: string) => `${name}\u0000${key}`;
    const generatedId = (name: string, key: string) => (key ? `${id}-${name}-${idPart(key)}` : `${id}-${name}`);
    const partIdOf = (name: string, key = '') => idOverrides.get(slot(name, key)) ?? generatedId(name, key);
    const isLive = (key: string) => live.has(key);
    // Counts render-affecting changes from creation on, before any renderer subscribes.
    store.subscribe((state, previous) => {
      for (const key of Object.keys(state) as (keyof S & string)[]) {
        if (!isLive(key) && !Object.is(state[key], previous[key])) {
          version++;
          return;
        }
      }
    });

    const elementsOf = (part: string) => orders.get(part)?.list() ?? [];
    const context: PrimitiveContext<O, S> = {
      id,
      name: definition.name,
      store,
      options: () => options,
      onOptions(listener) {
        optionListeners.add(listener);
        return () => {
          optionListeners.delete(listener);
        };
      },
      onDestroy(cleanup) {
        // A registration after destroy (a late promise) runs at once, so it can't leak.
        if (destroyed) cleanup();
        else destroyers.push(cleanup);
      },
      isControlled: (key) =>
        controlled.includes(key) && (options as Record<string, unknown> | undefined)?.[key] !== undefined,
      element: (part, key = '') => elementsOf(part).find((entry) => entry.key === key)?.el ?? null,
      elements: elementsOf,
      partId: partIdOf,
      destroyed: () => destroyed,
    };
    const api = definition.api(context);

    const partContext = (name: string, key: string): PartContext<S, A, unknown> => {
      const k = slot(name, key);
      let ctx = contexts.get(k);
      if (!ctx) {
        ctx = {
          get id() {
            return partIdOf(name, key);
          },
          instanceId: id,
          name,
          key,
          get props() {
            return latestProps.get(k);
          },
          api,
          store,
          partId: partIdOf,
        };
        contexts.set(k, ctx);
      }
      return ctx;
    };
    // Elements that got a Space keydown, so only they activate on the keyup (a browser presses a button the same way).
    const armed = new WeakSet<HTMLElement>();
    const bound = (ctx: PartContext<S, A, unknown>, el: HTMLElement): BoundPartContext<S, A, unknown> =>
      Object.create(ctx, { el: { value: el, enumerable: true } }) as BoundPartContext<S, A, unknown>;

    const view = (): S => {
      if (!previewed || !definition.sync) return store.get();
      return { ...store.get(), ...definition.sync(previewed) };
    };

    const specOf = (name: string) => {
      const spec = (parts as Record<string, PartSpec<S, A, unknown>>)[name];
      if (!spec) throw new Error(`[acc-sdk] ${definition.name} has no part "${name}".`);
      return spec;
    };

    const instance: PrimitiveInstance<O, S, A> = {
      id,
      name: definition.name,
      store,
      api,
      options: () => options,
      preview(next) {
        previewed = next;
      },
      setOptions(next) {
        previewed = null;
        if (next === options || destroyed) return;
        const previous = options;
        options = next;
        store.batch(() => {
          store.set(definition.sync?.(next) ?? {});
          for (const listener of [...optionListeners]) listener(next, previous);
        });
      },
      view,
      part(name, init = {}) {
        const key = init.key ?? '';
        const spec = specOf(name);
        latestProps.set(slot(name, key), init.props);
        const ctx = partContext(name, key);
        const state = view();
        const role = typeof spec.role === 'function' ? spec.role(state, ctx) : spec.role;
        const own = spec.attrs?.(state, ctx) ?? {};
        if ('role' in own) sdkWarn(`${definition.name} part "${name}": declare the role with \`role\`, not in \`attrs\`.`);
        const attrs: Attrs = {
          ...own,
          [SDK_PART_ATTR]: name === 'root' ? definition.name : `${definition.name}-${name}`,
          role,
        };
        const handlers: ResolvedPart['handlers'] = {};
        for (const [event, handler] of Object.entries(spec.on ?? {}) as [PartEventName, (e: Event, p: BoundPartContext<S, A, unknown>) => void][]) {
          handlers[event] = (e, el) => {
            if (e.defaultPrevented) return;
            if ((event === 'keydown' || event === 'keyup' || event === 'input') && isComposing(e as KeyboardEvent)) return;
            handler(e, bound(ctx, el));
          };
        }
        const press = spec.press;
        if (typeof press === 'function') {
          const onClick = handlers.click;
          handlers.click = (e, el) => {
            if (e.defaultPrevented) return;
            onClick?.(e, el);
            if (!e.defaultPrevented) press(bound(ctx, el), e);
          };
          const onKeyDown = handlers.keydown;
          handlers.keydown = (e, el) => {
            if (e.defaultPrevented) return;
            onKeyDown?.(e, el);
            const key = (e as KeyboardEvent).key;
            if (e.defaultPrevented || isComposing(e as KeyboardEvent) || isNativelyActivated(el) || e.target !== el) return;
            // Cmd, Ctrl or Alt with Enter or Space is a shortcut, not a press (review XF-14).
            if (hasModifier(e as KeyboardEvent)) return;
            if (key === 'Enter') {
              e.preventDefault();
              press(bound(ctx, el), e);
              announcePress(el);
            } else if (key === ' ') {
              e.preventDefault(); // Space activates on release, like a native button, and must not scroll.
              armed.add(el);
            }
          };
          const onKeyUp = handlers.keyup;
          handlers.keyup = (e, el) => {
            // A keyup with no keydown on this element (focus moved here between them) presses nothing.
            const wasArmed = (e as KeyboardEvent).key === ' ' && armed.delete(el);
            if (e.defaultPrevented) return;
            onKeyUp?.(e, el);
            if (e.defaultPrevented || isNativelyActivated(el) || e.target !== el) return;
            if (wasArmed) {
              press(bound(ctx, el), e);
              announcePress(el);
            }
          };
          const onFocusOut = handlers.focusout;
          handlers.focusout = (e, el) => {
            if (e.target === el) armed.delete(el);
            onFocusOut?.(e, el);
          };
        }
        return {
          attrs,
          state: spec.state?.(state, ctx),
          present: spec.present ? spec.present(state, ctx) : true,
          handlers,
        };
      },
      bindPart(name, key, el) {
        const spec = specOf(name);
        const ctx = partContext(name, key);
        const k = slot(name, key);
        let order = orders.get(name);
        if (!order) orders.set(name, (order = createOrder<BoundPart>()));
        const leave = order.add({
          name,
          key,
          el,
          get props() {
            return latestProps.get(k);
          },
        });
        boundCount.set(k, (boundCount.get(k) ?? 0) + 1);
        const mode = typeof spec.focus === 'function' ? spec.focus(store.get(), ctx) : spec.focus;
        const problem = mode ? focusProblem(el, mode) : null;
        if (problem) sdkWarn(`${definition.name} part "${name}": ${problem}.`);
        const unbind = spec.bind?.(el, ctx);
        let unlive: (() => void) | undefined;
        if (spec.live) {
          const liveFn = spec.live;
          // A name the part's own `attrs` renders goes through React too; the live pass owns it as well.
          const owned = (attr: string) => attr in (spec.attrs?.(store.get(), ctx) ?? {});
          writeAttrs(el, liveFn(store.get(), ctx), owned);
          unlive = store.subscribe((state) => writeAttrs(el, liveFn(state, ctx), owned));
        }
        return () => {
          unlive?.();
          if (typeof unbind === 'function') unbind();
          leave();
          const left = (boundCount.get(k) ?? 1) - 1;
          if (left > 0) {
            boundCount.set(k, left);
            return;
          }
          boundCount.delete(k);
          // A renderer that moves the element binds it again in the same commit; a key that left stays gone.
          if (key) {
            queueMicrotask(() => {
              if (boundCount.has(k)) return;
              contexts.delete(k);
              latestProps.delete(k);
              idOverrides.delete(k);
            });
          }
        };
      },
      version: () => version,
      setPartId(name, key, next) {
        const k = slot(name, key);
        const before = idOverrides.get(k);
        if (next === undefined || next === generatedId(name, key)) idOverrides.delete(k);
        else idOverrides.set(k, next);
        return before !== idOverrides.get(k);
      },
      destroyed: () => destroyed,
      subscribe(listener) {
        return store.subscribe((state, previous) => {
          for (const key of Object.keys(state) as (keyof S & string)[]) {
            if (!live.has(key) && !Object.is(state[key], previous[key])) {
              listener();
              return;
            }
          }
        });
      },
      elements: elementsOf,
      destroy() {
        if (destroyed) return;
        destroyed = true;
        for (const cleanup of destroyers.splice(0).reverse()) cleanup();
        optionListeners.clear();
      },
    };
    return instance;
  }

  return {
    name: definition.name,
    definition,
    partNames: Object.keys(parts) as (keyof Parts & string)[],
    create,
  };
}

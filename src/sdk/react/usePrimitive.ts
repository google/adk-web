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

import { useEffect, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore, type Ref, type RefCallback } from 'react';
import type { AnyParts, Primitive, PrimitiveInstance, PartSpec } from '../core/kernel/primitive.ts';
import { managedRef, setRef } from './composeRefs.ts';
import { mergeProps } from './mergeProps.ts';
import { attrsToProps, handlersToProps } from './reactProps.ts';
import { useDestroyOnUnmount } from './useDestroyOnUnmount.ts';
import { useStableId } from './useStableId.ts';

type UserProps = Record<string, unknown> & { ref?: Ref<HTMLElement> };

/** Which instance of a part: its item key (for keyed parts) and its props. */
export interface PartInit<P = unknown> {
  key?: string;
  props?: P;
}

/** A part rendered for this pass: spread `props`, read `state` in children, skip rendering when `present` is false. */
export interface PartRender {
  props: Record<string, unknown> & { ref: RefCallback<HTMLElement> };
  state: unknown;
  present: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PropsOfPart<Parts, Name extends keyof Parts> = Parts[Name] extends PartSpec<any, any, infer P> ? P : never;

export interface UsePrimitiveResult<O, S extends object, A, Parts> {
  api: A;
  /** The state this render reads, previewed controlled values included. */
  state: S;
  instance: PrimitiveInstance<O, S, A>;
  /** Resolves a part: its React props (merged with `user`), public state and presence. */
  part<Name extends keyof Parts & string>(name: Name, init?: PartInit<PropsOfPart<Parts, Name>>, user?: UserProps): PartRender;
  /** Shorthand for `part(name, init, user).props`. */
  props<Name extends keyof Parts & string>(name: Name, init?: PartInit<PropsOfPart<Parts, Name>>, user?: UserProps): PartRender['props'];
}

// The author id each part slot settled on at the last commit. A pass that ends on another id renders once more; a slot
// whose id flips inside one pass (asked for with and without an id) compares only where it ended, so it settles
// (review wave4-xfamily XJ-01: a per-call flag looped forever).
function createIdLedger() {
  const committed = new Map<string, string | undefined>();
  // This pass's author id per part slot: the first id a call names wins over a later call without one.
  let pass = new Map<string, string | undefined>();
  return {
    begin() {
      pass = new Map();
    },
    ask(slot: string, asked: string | undefined): string | undefined {
      const id = asked ?? pass.get(slot);
      pass.set(slot, id);
      return id;
    },
    settle(): boolean {
      let changed = false;
      for (const [slot, id] of pass) {
        if (committed.get(slot) === id) continue;
        committed.set(slot, id);
        changed = true;
      }
      return changed;
    },
  };
}

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Renders a primitive in React: one instance per component, new options applied after each commit (a controlled
 * value shows in the same render through `preview`), and a re-render only for state that isn't `live`. Each part's
 * ref is stable per name and key, so its `bind` runs once per element, not once per render. StrictMode's double
 * effect pass keeps the instance: destroy waits a microtask and a remount cancels it.
 */
export function usePrimitive<O, S extends object, A, Parts extends AnyParts<S, A>>(
  primitive: Primitive<O, S, A, Parts>,
  options: O,
  init: { id?: string } = {},
): UsePrimitiveResult<O, S, A, Parts> {
  const id = useStableId(init.id, primitive.name);
  const [instance] = useState(() => primitive.create(options, { id }));
  instance.preview(options);

  // The snapshot is the instance's own change count, kept from creation: a write made by a part's `bind`, a layout
  // effect or a microtask before React subscribes still differs from the count this render read, so React renders again.
  useSyncExternalStore(instance.subscribe, instance.version, instance.version);

  // An author's own `id` on a part, recorded during the pass, renders once more so references built earlier follow it.
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [ids] = useState(createIdLedger);
  ids.begin();

  useIsomorphicLayoutEffect(() => {
    instance.setOptions(options);
    if (ids.settle()) rerender();
  });

  useDestroyOnUnmount(() => instance.destroy());

  const refs = useRef(new Map<string, { callback: RefCallback<HTMLElement>; user: Ref<HTMLElement> | undefined }>());
  const refFor = (name: string, key: string, user: Ref<HTMLElement> | undefined) => {
    const slot = `${name}\u0000${key}`;
    let entry = refs.current.get(slot);
    if (!entry) {
      const created: { callback: RefCallback<HTMLElement>; user: Ref<HTMLElement> | undefined } = {
        user,
        // `managedRef`: a forwarder that passes null (the kit Tooltip) still unbinds the part (review XG-05).
        callback: managedRef<HTMLElement>((el) => {
          const unbind = instance.bindPart(name, key, el);
          const attachedUser = created.user;
          const userCleanup = setRef(attachedUser, el);
          return () => {
            unbind();
            if (userCleanup) userCleanup();
            else setRef(attachedUser, null);
            // A key that no element renders any more drops its entry, so a long-lived keyed list doesn't grow.
            if (key) {
              const map = refs.current;
              queueMicrotask(() => {
                if (map.get(slot) === created && !instance.elements(name).some((entry) => entry.key === key)) map.delete(slot);
              });
            }
          };
        }),
      };
      entry = created;
      refs.current.set(slot, entry);
    }
    entry.user = user;
    return entry.callback;
  };

  const part = (name: string, partInit: PartInit = {}, user?: UserProps): PartRender => {
    const key = partInit.key ?? '';
    const { ref: userRef, ...userRest } = user ?? {};
    const slot = `${name}\u0000${key}`;
    instance.setPartId(name, key, ids.ask(slot, typeof userRest.id === 'string' ? userRest.id : undefined));
    const resolved = instance.part(name, { key, props: partInit.props });
    const props = mergeProps({ ...attrsToProps(resolved.attrs), ...handlersToProps(resolved.handlers) }, userRest);
    return { props: { ...props, ref: refFor(name, key, userRef) }, state: resolved.state, present: resolved.present };
  };

  return {
    api: instance.api,
    state: instance.view(),
    instance,
    part,
    props: (name, partInit, user) => part(name, partInit, user).props,
  };
}

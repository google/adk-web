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

import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterEach } from 'vitest';
import { installSuiteClock } from './suiteClock.ts';
import { resetHubQueryClientForTests } from '../src/hub/hubQueryClient.ts';
import { resetAllStoredStates } from '../src/platform/storage/storedState.ts';
import { resetAccHoverForTests } from '../src/ui/shared/calm/hover.ts';
import { resetHoverQuietForTests } from '../src/ui/tooltip/hoverQuiet.ts';
import { resetTooltipsForTests } from '../src/ui/tooltip/tooltipWarmth.ts';

installSuiteClock();

// Skip Framer Motion transition timers globally in jsdom so components exit/enter synchronously
// instead of racing wall-clock waitFor timeouts. Explicit motion tests can opt in via `test/motion.ts`.
MotionGlobalConfig.skipAnimations = true;
configure({ asyncUtilTimeout: 4_000 });

// jsdom does not implement the Canvas 2D APIs. Modules that construct canvas
// primitives at import time — e.g. MotionSurface's module-scope
// `const SPARK_PATH = new Path2D(...)` — would otherwise throw
// `ReferenceError: Path2D is not defined` the moment a test imports their
// dependency graph (the ui-library structure test imports the whole component
// tree). Provide a minimal no-op Path2D stub so those modules stay importable
// in the jsdom test environment. This does not affect real rendering.
if (typeof (globalThis as { Path2D?: unknown }).Path2D === 'undefined') {
  class Path2DStub {
    constructor(_path?: unknown) {}
    addPath(): void {}
    moveTo(): void {}
    lineTo(): void {}
    bezierCurveTo(): void {}
    quadraticCurveTo(): void {}
    arc(): void {}
    arcTo(): void {}
    ellipse(): void {}
    rect(): void {}
    roundRect(): void {}
    closePath(): void {}
  }
  (globalThis as { Path2D?: unknown }).Path2D = Path2DStub;
}

// jsdom does not implement the Canvas 2D context — `HTMLCanvasElement.getContext`
// returns null. Some dependencies run canvas code at IMPORT time: e.g.
// `lottie-web` builds a 1×1 canvas and immediately sets `ctx.fillStyle`, which
// throws `TypeError: Cannot set properties of null (setting 'fillStyle')` and
// crashes the WHOLE suite before any test runs — even suites that never render
// a Lottie animation, purely because something in their import graph pulls in
// lottie-web (e.g. registry.test.ts, validateSpec.test.ts). Provide a minimal
// no-op 2D context stub so those modules stay importable. This does not affect
// real rendering; tests that assert on canvas drawing should mock higher up.
{
  const CanvasProto = (globalThis as { HTMLCanvasElement?: typeof HTMLCanvasElement }).HTMLCanvasElement?.prototype;
  const canvasContextMissing =
    !!CanvasProto && document.createElement('canvas').getContext('2d') == null;
  if (CanvasProto && canvasContextMissing) {
    const noop = () => {};
    const make2dContextStub = () =>
      new Proxy(
        {
          canvas: null,
          fillStyle: '#000',
          strokeStyle: '#000',
          measureText: () => ({ width: 0 }),
          getImageData: () => ({ data: new Uint8ClampedArray(4) }),
          createImageData: () => ({ data: new Uint8ClampedArray(4) }),
          createLinearGradient: () => ({ addColorStop: noop }),
          createRadialGradient: () => ({ addColorStop: noop }),
          createPattern: () => null,
        },
        {
          // Any method the stub doesn't explicitly define resolves to a no-op;
          // any unknown property reads as undefined. Writes are swallowed.
          get(target, prop, receiver) {
            if (prop in target) return Reflect.get(target, prop, receiver);
            return noop;
          },
          set() {
            return true;
          },
        },
      );
    CanvasProto.getContext = function getContext(this: HTMLCanvasElement, type: string) {
      return type === '2d' ? (make2dContextStub() as unknown as CanvasRenderingContext2D) : null;
    } as HTMLCanvasElement['getContext'];
  }
}

// jsdom does not implement ResizeObserver. Any component that observes its
// container's size in an effect (e.g. DashboardWidgetChips, PillTabs, NavRail)
// throws `ReferenceError: ResizeObserver is not defined` on mount in the jsdom
// test environment. Provide a minimal no-op stub so those components stay
// mountable in tests that don't assert resize behavior. Tests that DO need to
// drive resize callbacks still `vi.stubGlobal('ResizeObserver', ...)` their own
// mock, which overrides this per-test and is restored afterward.
if (typeof (globalThis as { ResizeObserver?: unknown }).ResizeObserver === 'undefined') {
  class ResizeObserverStub {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = ResizeObserverStub;
}

// Some Node versions ship an experimental global `localStorage` (enabled via
// `--localstorage-file`) that shadows jsdom's implementation and is not a
// working Storage — `localStorage.getItem` ends up undefined, so any module
// that reads localStorage during an effect (e.g. CommentContext's auth
// listener) throws. Guarded: only install an in-memory Storage when the
// current global localStorage is missing/broken, so environments where it
// already works (e.g. CI) are left untouched.
{
  const ls = (globalThis as { localStorage?: Storage }).localStorage;
  if (!ls || typeof ls.getItem !== 'function') {
    const stores = new WeakMap<object, Map<string, string>>();
    // A node-environment test has no Storage: patching Object.prototype would give every object a read-only length.
    // On Node 26, native Storage.prototype.length is non-configurable while Storage.prototype methods stay configurable
    // (and tests spy directly on Storage.prototype.setItem).
    const proto = (typeof Storage !== 'undefined' ? Storage.prototype : Object.create(null)) as Storage;
    const syncKeys = (target: Record<string, string>, store: Map<string, string>) => {
      for (const k of Object.keys(target)) {
        if (!store.has(k)) delete target[k];
      }
      for (const [k, v] of store) {
        target[k] = v;
      }
    };
    const lengthDesc = Object.getOwnPropertyDescriptor(proto, 'length');
    Object.defineProperties(proto, {
      ...(!lengthDesc || lengthDesc.configurable
        ? {
            length: {
              configurable: true,
              get() {
                return stores.get(this)?.size ?? 0;
              },
            },
          }
        : {}),
      clear: {
        configurable: true,
        writable: true,
        value() {
          const store = stores.get(this);
          if (!store) return;
          store.clear();
          syncKeys(this as Record<string, string>, store);
        },
      },
      getItem: {
        configurable: true,
        writable: true,
        value(key: string) {
          const store = stores.get(this);
          return store && store.has(key) ? (store.get(key) as string) : null;
        },
      },
      key: {
        configurable: true,
        writable: true,
        value(index: number) {
          const store = stores.get(this);
          return store ? (Array.from(store.keys())[index] ?? null) : null;
        },
      },
      removeItem: {
        configurable: true,
        writable: true,
        value(key: string) {
          const store = stores.get(this);
          if (!store) return;
          store.delete(key);
          delete (this as Record<string, string>)[key];
        },
      },
      setItem: {
        configurable: true,
        writable: true,
        value(key: string, value: string) {
          const store = stores.get(this);
          if (!store) return;
          const str = String(value);
          store.set(key, str);
          (this as Record<string, string>)[key] = str;
        },
      },
    });
    const makeStorage = (): Storage => {
      const target = Object.create(proto) as Storage;
      stores.set(target, new Map());
      return target;
    };
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: makeStorage(),
    });
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: makeStorage(),
    });
  }
}

// Reset DOM, shared Hub QueryClient, Framer Motion, tooltips/hover state, Web Storage, and stored state snapshots after every test.
afterEach(() => {
  cleanup();
  resetHubQueryClientForTests();
  MotionGlobalConfig.skipAnimations = true;
  resetHoverQuietForTests();
  resetAccHoverForTests();
  resetTooltipsForTests();
  if (typeof window !== 'undefined') {
    window.localStorage?.clear();
    window.sessionStorage?.clear();
  }
  resetAllStoredStates();
});

// A tall window, so the trajectory band opens expanded (it opens collapsed under 1,000 px); a test of that sets its own.
if (typeof window !== 'undefined') Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 1200 });

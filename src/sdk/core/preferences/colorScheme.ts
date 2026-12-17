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

/**
 * A color scheme: the person's pick (`system`, `light` or `dark`), what the system prefers, and what that resolves
 * to. Every scheme on a window shares one `prefers-color-scheme` list and one listener (`mediaFeature.ts`).
 */
import { MEDIA_FEATURES, sharedQuery } from './mediaFeature.ts';
import {
  createPreference,
  followIn,
  type PreferenceChangeInit,
  type PreferenceLike,
  type PreferenceOptions,
  type PreferenceStore,
  type SchemePaint,
} from './preference.ts';
import { createLocalStorage, type StorageStatus, type ValueStorage } from './storage.ts';

export type ColorSchemeValue = 'system' | 'light' | 'dark';
/** The system's scheme: `unknown` on a server, before hydration, and where the browser can't say. */
export type SystemColorScheme = 'light' | 'dark' | 'unknown';

export interface ColorSchemeState {
  value: ColorSchemeValue;
  system: SystemColorScheme;
  /** `value`, or `system` while the pick is `system`. */
  resolved: SystemColorScheme;
}

export interface ColorSchemeOptions
  extends Pick<PreferenceOptions<ColorSchemeValue>, 'storage' | 'global' | 'version' | 'migrate' | 'urlParam' | 'hydrate' | 'value' | 'onValueChange'> {
  /** Defaults to `system`. */
  defaultValue?: ColorSchemeValue | (() => ColorSchemeValue);
  /** Shows the pick. Defaults to `data-color-scheme`. */
  attribute?: `data-${string}`;
  /** The system scheme where it can't be read (a server, a browser without the feature). Defaults to `unknown`; ACC uses `dark`. */
  initial?: SystemColorScheme;
  /** Paints the resolved scheme too (ACC: `data-theme`, the `dark` class, `color-scheme`, `theme-color`). */
  paint?: SchemePaint;
  /** Hears the system scheme change while something subscribes. */
  onSystemValueChange?: (value: 'light' | 'dark') => void;
  view?: Window;
}

export interface ColorScheme extends PreferenceLike {
  readonly values: readonly ColorSchemeValue[];
  readonly defaultValue: ColorSchemeValue;
  readonly initialState: ColorSchemeState;
  /** The same object until the pick or the system scheme changes. */
  get(): ColorSchemeState;
  set(value: ColorSchemeValue, init?: PreferenceChangeInit): boolean;
  reset(): boolean;
  saved(): boolean;
  status(): StorageStatus;
  subscribe(listener: (state: ColorSchemeState) => void): () => void;
  follow<K extends string>(store: PreferenceStore<K, ColorSchemeState>, key: K): () => void;
}

const resolve = (value: ColorSchemeValue, system: SystemColorScheme): SystemColorScheme => (value === 'system' ? system : value);

/** The app's color scheme. Make one per scope (the page, a dark sidebar); they share one query per window. */
export function createColorScheme(options: ColorSchemeOptions = {}): ColorScheme {
  const initial = options.initial ?? 'unknown';
  const choice = createPreference<ColorSchemeValue>({
    values: ['system', 'light', 'dark'],
    defaultValue: options.defaultValue ?? 'system',
    attribute: options.attribute ?? 'data-color-scheme',
    global: options.global,
    storage: options.storage,
    version: options.version,
    migrate: options.migrate,
    urlParam: options.urlParam,
    hydrate: options.hydrate,
    value: options.value,
    onValueChange: options.onValueChange,
  });
  const query = () => sharedQuery(MEDIA_FEATURES.dark, options.view);
  const systemNow = (): SystemColorScheme => {
    const shared = query();
    if (!shared?.supported) return initial;
    return shared.matches() ? 'dark' : 'light';
  };

  const snapshot = (value: ColorSchemeValue, system: SystemColorScheme): ColorSchemeState => ({ value, system, resolved: resolve(value, system) });
  const initialState = snapshot(choice.initialState.value, options.hydrate ? initial : systemNow());
  let state = initialState;

  const get = (): ColorSchemeState => {
    const value = choice.get().value;
    const system = systemNow();
    if (state.value !== value || state.system !== system) state = snapshot(value, system);
    return state;
  };

  const listeners = new Set<(state: ColorSchemeState) => void>();
  let last: ColorSchemeState | undefined;
  const notify = () => {
    const next = get();
    if (next === last) return;
    last = next;
    for (const listener of [...listeners]) listener(next);
  };

  let lastSystem: SystemColorScheme | undefined;
  const onSystem = () => {
    const system = systemNow();
    if (system === lastSystem) return;
    lastSystem = system;
    if (system !== 'unknown') options.onSystemValueChange?.(system);
    notify();
  };

  let stopSystem: (() => void) | undefined;
  let stopChoice: (() => void) | undefined;

  const scheme: ColorScheme = {
    attribute: choice.attribute,
    global: choice.global,
    values: choice.values,
    get defaultValue() {
      return choice.defaultValue;
    },
    storage: choice.storage,
    version: choice.version,
    urlParam: choice.urlParam,
    paint: options.paint,
    initialState,
    get,
    set: (value, init) => choice.set(value, init),
    reset: () => choice.reset(),
    saved: () => choice.saved(),
    status: () => choice.status(),
    subscribe(listener) {
      const entry = (current: ColorSchemeState) => listener(current);
      listeners.add(entry);
      if (listeners.size === 1) {
        last = get();
        lastSystem = last.system;
        stopSystem = query()?.listen(onSystem);
        stopChoice = choice.subscribe(notify);
      }
      return () => {
        if (!listeners.delete(entry) || listeners.size > 0) return;
        stopChoice?.();
        stopSystem?.();
        stopChoice = stopSystem = undefined;
      };
    },
    follow: (store, key) => followIn({ get, subscribe: scheme.subscribe }, store, key, options.hydrate),
  };
  return scheme;
}

/** The system scheme a `Sec-CH-Prefers-Color-Scheme` request header reports, quoted or not; else `unknown`. */
export function colorSchemeOf(hint: string | null | undefined): SystemColorScheme {
  const value = hint?.trim().replace(/^"(.*)"$/, '$1').trim();
  return value === 'light' || value === 'dark' ? value : 'unknown';
}

/**
 * ACC's theme (`src/contexts/themeMode.ts`, `ui/index.html`): System by default, saved per browser under
 * `acc.theme.mode`, `?theme=` in the href wins on load and is saved, `dark` where the system can't say, and the
 * resolved mode painted as `html[data-theme]`, the `dark` class, `color-scheme` and the `theme-color` meta (the canvas
 * surface: `#fcfbfa` light, `#191919` dark).
 */
export const ACC_COLOR_SCHEME = {
  storageKey: 'acc.theme.mode',
  urlParam: 'theme',
  defaultValue: 'system',
  initial: 'dark',
  paint: { attribute: 'data-theme', darkClass: 'dark', colorScheme: true, themeColor: { light: '#fcfbfa', dark: '#191919' }, unknown: 'dark' },
} as const satisfies {
  storageKey: string;
  urlParam: string;
  defaultValue: ColorSchemeValue;
  initial: SystemColorScheme;
  paint: SchemePaint;
};

/** ACC's theme as a color scheme, with `ACC_COLOR_SCHEME`'s key, URL parameter and paint. */
export function createAccColorScheme(options: Omit<ColorSchemeOptions, 'storage' | 'urlParam' | 'initial' | 'paint' | 'global'> & { storage?: ValueStorage } = {}): ColorScheme {
  return createColorScheme({
    defaultValue: ACC_COLOR_SCHEME.defaultValue,
    ...options,
    storage: options.storage ?? createLocalStorage(ACC_COLOR_SCHEME.storageKey),
    urlParam: ACC_COLOR_SCHEME.urlParam,
    initial: ACC_COLOR_SCHEME.initial,
    paint: { ...ACC_COLOR_SCHEME.paint, themeColor: { ...ACC_COLOR_SCHEME.paint.themeColor } },
    global: true,
  });
}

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
 * A preference: one value from a fixed list that a person picks (a theme, a sound, a prototype option), kept in a
 * storage between visits and optionally shown on a `data-*` attribute so CSS styles by it.
 *
 * ACC renders in the browser only, so by default a preference reads its storage when it is made and every reader
 * agrees from the first render (`persistedChoice`'s rule). Pass `hydrate: true` for server-rendered pages: the first
 * render then shows the default (or a cookie's value) and the saved value catches up once something subscribes.
 */
import { createDetails, type ChangeDetails } from '../kernel/change.ts';
import type { InputSource } from '../kernel/inputSource.ts';
import { SAVED_READER, isDataAttribute, scriptLiteral, type StorageStatus, type ValueStorage } from './storage.ts';

/** Why a preference changed. `restore` reads back a saved value; `storage-sync` is another storage or tab's write. */
export type PreferenceReason = 'imperative' | 'item-press' | 'restore' | 'storage-sync' | 'reset' | (string & {});

export interface PreferenceChangeInit {
  reason?: PreferenceReason;
  event?: Event;
  source?: InputSource;
}

/**
 * How a color scheme paints the page before and after load, on top of its choice attribute: the resolved scheme on
 * an attribute, a dark class, `color-scheme`, and the `theme-color` meta. ACC's preset: `ACC_COLOR_SCHEME.paint`.
 */
export interface SchemePaint {
  /** Shows the resolved scheme, `light` or `dark` (ACC: `data-theme`). */
  attribute?: `data-${string}`;
  /** A class present while dark (ACC: `dark`, for Tailwind's dark variant). */
  darkClass?: string;
  /** Whether to write `style.colorScheme`, so native controls and scrollbars follow. */
  colorScheme?: boolean;
  /** The `meta[name="theme-color"]` content per resolved scheme. */
  themeColor?: { light: string; dark: string };
  /** The resolved scheme where the system's can't be read. */
  unknown: 'light' | 'dark';
}

/** What `preferencesScript`, `applyPreferences` and `bindPreferences` take: a preference or a color scheme. */
export interface PreferenceLike {
  attribute?: `data-${string}`;
  global: boolean;
  values: readonly string[];
  /** The value when nothing allowed is saved. */
  readonly defaultValue: string;
  storage?: ValueStorage;
  version?: number;
  urlParam?: string;
  paint?: SchemePaint;
  get(): { value: string; resolved?: string };
  subscribe(listener: () => void): () => void;
}

/** Any state with `get` and `set` that `follow` keeps in step, like a primitive's store. */
export interface PreferenceStore<K extends string, S> {
  get(): { [P in K]: S };
  set(patch: { [P in K]: S }): void;
}

export interface PreferenceOptions<V extends string> {
  /** Every value a person can pick. A saved value off the list is ignored (or migrated). */
  values: readonly V[];
  /** The value before anything is saved and after a reset. A function when it can change (ACC's shipped defaults). */
  defaultValue: V | (() => V);
  /** Shows the value, a lower-case `data-*` name. */
  attribute?: `data-${string}`;
  /** Whether the attribute goes on `<html>` rather than the element `bindPreferences` is given. */
  global?: boolean;
  /** Where the value is kept between visits. Without one, the value lasts for the page. */
  storage?: ValueStorage;
  /**
   * The saved shape's version. With it, values are saved as `v<N>:<value>` in the same readable key; a value saved
   * under another version (or none) goes through `migrate` and is saved back in the new shape, and one from a newer
   * version is dropped (ignored, left in storage until the next pick). Without it, values are saved as they are.
   * Adding `version` to a key that already holds plain values keeps them: an unversioned value on the list is read as
   * it is (when `migrate` is missing or returns undefined) and saved back versioned.
   */
  version?: number;
  /**
   * Turns a saved value of an old shape into a current one (`'on'` to `'crisp-card'`). Without `version` it runs on
   * every read first, with the raw value or null (`persistedChoice`'s rule); a value it returns wins when it is on the
   * list. Return null to drop a saved value, undefined to leave it to the default reading. The pre-paint paths
   * (`preferencesScript`, `applyPreferences`) can't run it: they paint current-shape values (and unversioned values on
   * the list), so a value that needs `migrate` paints the default until the bundle saves it back.
   */
  migrate?: (raw: string | null, details: { version: number | undefined }) => V | null | undefined;
  /** A URL parameter that wins on load and is saved (ACC: `?theme=` anywhere in the href, the hash route included). */
  urlParam?: string;
  /** Server rendering: start at the default or a cookie, read other storages once something subscribes. */
  hydrate?: boolean;
  /** Controls the value: while it returns a value, the preference shows it and `set` only reports. */
  value?: () => V | undefined;
  /** Called before the value changes. `details.cancel()` keeps the current one. */
  onValueChange?: (value: V, details: ChangeDetails<PreferenceReason>) => void;
}

export interface PreferenceState<V extends string = string> {
  value: V;
}

export interface Preference<V extends string = string> extends PreferenceLike {
  readonly values: readonly V[];
  readonly defaultValue: V;
  /** What a server and the first client render show (`hydrate`); otherwise the value read at creation. */
  readonly initialState: PreferenceState<V>;
  /** The current state, the same object until the value changes. */
  get(): PreferenceState<V>;
  /** Picks a value through `onValueChange` and saves it. Returns whether it changed. A value off the list is refused. */
  set(value: V, init?: PreferenceChangeInit): boolean;
  /** Removes the saved value and goes back to the default. */
  reset(init?: PreferenceChangeInit): boolean;
  /** Whether a pick is saved (the storage holds a value). */
  saved(): boolean;
  /** Follows a changed default while nothing is saved (a new shipped default); a saved pick wins. */
  refresh(): void;
  /** `unavailable` once a write failed: the value holds for this visit only. */
  status(): StorageStatus;
  subscribe(listener: (state: PreferenceState<V>) => void): () => void;
  /** Keeps `key` of a store set to the state, from a part's `bind`. Returns the cleanup. */
  follow<K extends string>(store: PreferenceStore<K, PreferenceState<V>>, key: K): () => void;
}

const VERSIONED = /^v(\d+):([\s\S]*)$/;

/** Splits a saved string into its version and value: `v2:dark` is version 2; anything else has no version. */
export function decodeVersioned(raw: string): { version: number | undefined; value: string } {
  const match = VERSIONED.exec(raw);
  return match ? { version: Number(match[1]), value: match[2] ?? '' } : { version: undefined, value: raw };
}

/** The value a URL parameter carries anywhere in an href (`#/agents/x?theme=dark`), or null. */
export function urlParamOf(param: string, href: string | null | undefined): string | null {
  if (!href) return null;
  const match = new RegExp(`[?&]${param.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}=([^&#]*)`).exec(href);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1] ?? '');
  } catch {
    return null;
  }
}

const hrefNow = (): string | null => {
  try {
    return typeof location === 'undefined' ? null : location.href;
  } catch {
    return null;
  }
};

/**
 * Keeps `key` in a store set to a source's state: at once for a browser-only page, or a microtask later (`deferred`),
 * once hydration is done. Returns the cleanup.
 */
export function followIn<S, K extends string>(
  source: { get(): S; subscribe(listener: () => void): () => void },
  store: PreferenceStore<K, S>,
  key: K,
  deferred = false,
): () => void {
  const write = () => {
    const next = source.get();
    if (store.get()[key] !== next) store.set({ [key]: next } as { [P in K]: S });
  };
  let stopped = false;
  let unsubscribe: (() => void) | undefined;
  const start = () => {
    if (stopped) return;
    unsubscribe = source.subscribe(write);
    write();
  };
  if (deferred) queueMicrotask(start);
  else start();
  return () => {
    stopped = true;
    unsubscribe?.();
  };
}

/**
 * A value a person picks from a list, kept in `storage` and shown on `attribute`. Never throws on storage: a failed
 * write keeps the pick for the visit and `status()` turns `unavailable`.
 */
export function createPreference<const V extends string>(options: PreferenceOptions<V>): Preference<V> {
  const { values, storage, version } = options;
  const attribute = options.attribute && isDataAttribute(options.attribute) ? options.attribute : undefined;
  const isValue = (value: unknown): value is V => typeof value === 'string' && (values as readonly string[]).includes(value);
  const defaultOf = (): V => (typeof options.defaultValue === 'function' ? options.defaultValue() : options.defaultValue);
  const encode = (value: V) => (version === undefined ? value : `v${version}:${value}`);

  /** The saved raw value as a current value, or null; migrates an old shape (and saves it back when versioned). */
  const decode = (raw: string | null): V | null => {
    if (version === undefined) {
      const migrated = options.migrate?.(raw, { version: undefined });
      // A migrated value off the list is refused like any other.
      if (migrated !== undefined && migrated !== null && isValue(migrated)) return migrated;
      return isValue(raw) ? raw : null;
    }
    if (raw === null) return null;
    const saved = decodeVersioned(raw);
    if (saved.version === version) return isValue(saved.value) ? saved.value : null;
    // A newer build's shape: drop it (shown as the default), but leave it for that build.
    if (saved.version !== undefined && saved.version > version) return null;
    const asked = options.migrate?.(saved.value, { version: saved.version });
    let migrated: V | null = asked !== undefined && asked !== null && isValue(asked) ? asked : null;
    // A plain value saved before the key had a version, still on the list: kept, unless `migrate` dropped it (null).
    if (migrated === null && asked === undefined && saved.version === undefined && isValue(saved.value)) migrated = saved.value;
    if (migrated === null) return null;
    if (storage) {
      synced = encode(migrated);
      storage.set(synced);
      synced = storage.get();
    }
    return migrated;
  };

  const readStorage = (): string | null => (storage ? storage.get() : null);

  // What the storage held when last read or written, so a first subscriber catches up with changes in between.
  let synced: string | null | undefined;
  let fromUrl: V | null = null;

  const startValue = (): V => {
    const url = options.urlParam ? urlParamOf(options.urlParam, hrefNow()) : null;
    if (isValue(url)) {
      fromUrl = url;
      return url;
    }
    if (!storage) return defaultOf();
    if (options.hydrate && !storage.readsOnServer) return defaultOf();
    synced = readStorage();
    return decode(synced) ?? defaultOf();
  };

  let local: V = startValue();
  if (fromUrl !== null && !options.hydrate && storage) {
    synced = encode(fromUrl);
    storage.set(synced);
    synced = readStorage();
  }
  const initialState: PreferenceState<V> = { value: local };
  let state = initialState;
  const listeners = new Set<(state: PreferenceState<V>) => void>();

  const controlled = (): V | undefined => {
    const value = options.value?.();
    return isValue(value) ? value : undefined;
  };

  const get = (): PreferenceState<V> => {
    const value = controlled() ?? local;
    if (state.value !== value) state = { value };
    return state;
  };

  const notify = () => {
    const current = get();
    for (const listener of [...listeners]) listener(current);
  };

  /** Asks to change the value: the callback first, then the write unless canceled or controlled. */
  const apply = (next: V, init: PreferenceChangeInit, save: boolean): boolean => {
    if (next === get().value) return false;
    const details = createDetails<PreferenceReason>({ reason: init.reason ?? 'imperative', event: init.event, source: init.source });
    options.onValueChange?.(next, details);
    if (details.canceled) return false;
    if (controlled() !== undefined) return true;
    local = next;
    if (save && storage) {
      // Our own write echoes back through the page's listeners: mark it heard first.
      synced = encode(next);
      storage.set(synced);
      synced = readStorage();
    }
    notify();
    return true;
  };

  const heard = (raw: string | null) => {
    if (raw === synced) return;
    synced = raw;
    apply(decode(raw) ?? defaultOf(), { reason: 'storage-sync', source: 'programmatic' }, false);
  };

  let unwatch: (() => void) | undefined;

  const preference: Preference<V> = {
    attribute,
    global: options.global ?? false,
    values,
    get defaultValue() {
      return defaultOf();
    },
    storage,
    version,
    urlParam: options.urlParam,
    initialState,
    get,
    set(value, init = {}) {
      if (!isValue(value)) return false;
      return apply(value, init, true);
    },
    reset(init = {}) {
      if (storage) {
        synced = null;
        storage.remove();
        synced = readStorage();
      }
      return apply(defaultOf(), { reason: 'reset', ...init }, false);
    },
    saved: () => readStorage() !== null,
    refresh() {
      if (readStorage() !== null) return;
      apply(defaultOf(), { reason: 'restore', source: 'programmatic' }, false);
    },
    status: () => storage?.status() ?? 'ok',
    subscribe(listener) {
      const entry = (current: PreferenceState<V>) => listener(current);
      listeners.add(entry);
      if (listeners.size === 1 && storage) {
        if (options.hydrate && fromUrl !== null) {
          synced = encode(fromUrl);
          storage.set(synced);
          synced = readStorage();
        } else if (options.hydrate) {
          // Read back what was saved, now that hydration is done. A browser-only preference read it when made and
          // keeps that value (`persistedChoice`'s read-once rule); later changes arrive through the storage.
          const raw = readStorage();
          if (raw !== synced) {
            const first = synced === undefined;
            synced = raw;
            const value = decode(raw);
            if (value !== null) apply(value, { reason: 'restore', source: 'programmatic' }, false);
            else if (!first) apply(defaultOf(), { reason: 'restore', source: 'programmatic' }, false);
          }
        }
        unwatch = storage.subscribe(heard);
      }
      return () => {
        if (!listeners.delete(entry) || listeners.size > 0) return;
        unwatch?.();
        unwatch = undefined;
      };
    },
    follow: (store, key) => followIn({ get, subscribe: preference.subscribe }, store, key, options.hydrate),
  };
  return preference;
}

// ── Painting: before load (script), from a module (apply), and after load (bind) ───────────────────────────────

/** Writes a resolved scheme the way `paint` says, on `target`. */
export function paintScheme(target: HTMLElement, paint: SchemePaint, resolved: string | undefined): void {
  const mode = resolved === 'light' || resolved === 'dark' ? resolved : paint.unknown;
  if (paint.attribute) target.setAttribute(paint.attribute, mode);
  if (paint.colorScheme) target.style.colorScheme = mode;
  if (paint.darkClass) target.classList.toggle(paint.darkClass, mode === 'dark');
  if (paint.themeColor) target.ownerDocument.querySelector('meta[name="theme-color"]')?.setAttribute('content', paint.themeColor[mode]);
}

/** The value a page should show before load: the URL's, else a saved current value, else the default. */
function savedValueOf(preference: PreferenceLike, href: string | null): string {
  const url = preference.urlParam ? urlParamOf(preference.urlParam, href) : null;
  if (url !== null && preference.values.includes(url)) return url;
  let saved = preference.storage ? preference.storage.get() : null;
  if (saved !== null && preference.version !== undefined) {
    const decoded = decodeVersioned(saved);
    // A current-shape value, or a plain one saved before the key had a version (kept by `createPreference` too).
    saved = decoded.version === preference.version ? decoded.value : decoded.version === undefined ? decoded.value : null;
  }
  return saved !== null && preference.values.includes(saved) ? saved : preference.defaultValue;
}

function systemScheme(view: Window | null): 'light' | 'dark' | undefined {
  try {
    return view?.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return undefined;
  }
}

export interface ApplyPreferencesOptions {
  /** Where non-global attributes go. Defaults to `<html>`. */
  root?: HTMLElement;
  doc?: Document;
  /** The href to read URL parameters from. Defaults to the page's. */
  href?: string;
}

/**
 * Puts each preference's saved value (and a scheme's paint) on the page now, from a module: the strict-CSP route to
 * a first paint with no flash, loaded as a blocking same-origin script, with no inline code to allow.
 */
export function applyPreferences(preferences: readonly PreferenceLike[], options: ApplyPreferencesOptions = {}): void {
  const doc = options.doc ?? (typeof document === 'undefined' ? null : document);
  if (!doc) return;
  const href = options.href ?? doc.defaultView?.location?.href ?? null;
  for (const preference of preferences) {
    try {
      const value = savedValueOf(preference, href);
      const target = preference.global ? doc.documentElement : (options.root ?? doc.documentElement);
      if (preference.attribute) target.setAttribute(preference.attribute, value);
      if (preference.paint) {
        const resolved = value === 'light' || value === 'dark' ? value : systemScheme(doc.defaultView);
        paintScheme(target, preference.paint, resolved);
      }
    } catch {
      // One broken preference never stops the rest.
    }
  }
}

/**
 * The inline script a page renders as the first child of the element its preferences style (or in `<head>` for global
 * ones): before any bundle, it puts each saved value, or its default, on its attribute, and paints a color scheme. A
 * value off a preference's list is never written. Every preference on one storage reads it once. ES5, no globals but
 * one cache. Under a strict CSP, give the script element a nonce, or use `applyPreferences` from a module instead.
 */
export function preferencesScript(preferences: readonly PreferenceLike[]): string {
  const list = preferences.map((preference) => [
    preference.storage?.kind ?? null,
    preference.storage?.id ?? null,
    preference.attribute && isDataAttribute(preference.attribute) ? preference.attribute : null,
    preference.global,
    preference.values,
    preference.defaultValue,
    preference.version ?? null,
    preference.urlParam ?? null,
    preference.paint ?? null,
  ]);
  return (
    `(function(r,p){var t=document.currentScript,e=t&&t.parentElement,h=document.documentElement,u=location.href;` +
    `for(var j=0;j<p.length;j++){try{var x=p[j],s=x[0]?r(x[0],x[1]):null;` +
    `if(s!==null&&x[6]!==null){var m=/^v(\\d+):([\\s\\S]*)$/.exec(s);if(m)s=+m[1]===x[6]?m[2]:null}` +
    `if(x[7]){var q=new RegExp("[?&]"+x[7]+"=([^&#]*)").exec(u);if(q){try{var d=decodeURIComponent(q[1]);if(x[4].indexOf(d)>-1)s=d}catch(y){}}}` +
    `if(x[4].indexOf(s)<0)s=x[5];var o=x[3]?h:e||h;if(x[2])o.setAttribute(x[2],s);var g=x[8];` +
    `if(g){var z=s;if(z!=="light"&&z!=="dark"){try{z=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}catch(y){z=g.unknown}}` +
    `if(g.attribute)o.setAttribute(g.attribute,z);if(g.colorScheme)o.style.colorScheme=z;` +
    `if(g.darkClass){if(z==="dark")o.classList.add(g.darkClass);else o.classList.remove(g.darkClass)}` +
    `if(g.themeColor){var c=document.querySelector('meta[name="theme-color"]');if(c)c.setAttribute("content",g.themeColor[z])}}` +
    `}catch(n){}}})(${SAVED_READER},${scriptLiteral(list)})`
  );
}

/**
 * Keeps each preference's attribute (and a scheme's paint) on the page after load: on `<html>` for a global one,
 * else on `root`. It writes at once, follows every change, and writes again when `<html>` is replaced (a hot reload,
 * a view transition library swapping the root). Returns the cleanup; the attributes stay, so the page keeps its look.
 */
export function bindPreferences(root: HTMLElement, preferences: readonly PreferenceLike[]): () => void {
  const doc = root.ownerDocument;
  const write = (preference: PreferenceLike) => {
    const state = preference.get();
    const target = preference.global ? doc.documentElement : root;
    if (preference.attribute) target.setAttribute(preference.attribute, state.value);
    if (preference.paint) paintScheme(target, preference.paint, state.resolved ?? state.value);
  };
  const writeAll = () => preferences.forEach(write);
  writeAll();
  const stops = preferences.map((preference) => preference.subscribe(() => write(preference)));
  let current = doc.documentElement;
  const View = doc.defaultView as (Window & { MutationObserver?: typeof MutationObserver }) | null;
  const observer = View?.MutationObserver
    ? new View.MutationObserver(() => {
        if (doc.documentElement === current) return;
        current = doc.documentElement;
        writeAll();
      })
    : null;
  observer?.observe(doc, { childList: true });
  return () => {
    stops.forEach((stop) => stop());
    observer?.disconnect();
  };
}

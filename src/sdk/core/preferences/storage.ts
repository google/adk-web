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
 * A string kept under an id between visits: in localStorage, sessionStorage, a cookie, or page memory. Nothing here
 * throws. A store can be missing (a server), blocked (a sandboxed frame, some private modes) or full; then a write
 * returns false, the value lives on in page memory for the visit, `status()` says `unavailable`, and `onUnavailable`
 * hears it once. Storages with the same kind and id share their listeners, so a write through one reaches the others
 * on the page (the browser's `storage` event never reaches the page that wrote). Other tabs arrive through one shared
 * `storage` listener per window, and through `cookieStore` for cookies where the browser has it.
 */

/** Where a value is kept. `memory` lasts until the page unloads. */
export type StorageKind = 'local' | 'session' | 'cookie' | 'memory';

/** `ok` until a read or write fails; `unavailable` until a later write goes through. */
export type StorageStatus = 'ok' | 'unavailable';

/** What `onUnavailable` hears: which storage failed, doing what, and the error the browser threw (if any). */
export interface StorageFailure {
  id: string;
  kind: StorageKind;
  operation: 'read' | 'write' | 'remove';
  error: unknown;
}

export interface StorageOptions {
  /** Hears the first failure after a success (a quota, blocked storage, a cookie the browser dropped). Once per outage. */
  onUnavailable?: (failure: StorageFailure) => void;
  /** The window to use, like a frame's. Defaults to the page's window. */
  view?: Window;
}

export interface CookieStorageOptions extends StorageOptions {
  /** A request's `Cookie` header, so code without a document reads what the browser will send. */
  cookie?: string | null;
  /** Seconds the cookie lasts. Defaults to one year (31536000). */
  maxAge?: number;
  /** Defaults to `/`. */
  path?: string;
  domain?: string;
  /** Defaults to `lax`. */
  sameSite?: 'strict' | 'lax' | 'none';
  /** Defaults to true on an https page. `sameSite: 'none'` always sets it, as browsers require. */
  secure?: boolean;
}

/** What `script` puts on the element right before the script. */
export interface StorageScriptOptions {
  /** A `data-*` attribute in lower case, like `data-color-scheme`. */
  attribute: `data-${string}`;
  /** The values it may show. A saved value not in the list leaves the element alone. */
  values: readonly string[];
}

/** A value kept under an id, from `createLocalStorage`, `createSessionStorage`, `createCookieStorage` or `createMemoryStorage`. */
export interface ValueStorage {
  /** The localStorage or sessionStorage key, or the cookie name. ACC keeps readable `acc.*` keys. */
  readonly id: string;
  readonly kind: StorageKind;
  /** Whether a server can read it from the request (cookies). */
  readonly readsOnServer: boolean;
  /** Whether the store answers now. A later write can still fail. */
  available(): boolean;
  /** The saved value, or null. After a failed write, the value kept in page memory. */
  get(): string | null;
  /** Saves a value. False when the browser refused it (blocked, full, a dropped cookie); the value then lives in page memory. */
  set(value: string): boolean;
  /** Removes the value. False when the browser refused; the removal then holds in page memory. */
  remove(): boolean;
  status(): StorageStatus;
  /** Hears the value change through another storage with this kind and id on the page, or in another tab. */
  subscribe(listener: (value: string | null) => void): () => void;
  /** An inline ES5 script that puts the saved value on the element before it, before any bundle runs. */
  script(options: StorageScriptOptions): string;
}

type Listener = (value: string | null) => void;

// Same-page listeners and page memory, by `<kind>:<id>`. Module-scoped, so a fresh module load starts clean.
const pageListeners = new Map<string, Set<Listener>>();
const memory = new Map<string, string | null>();
const statuses = new Map<string, StorageStatus>();

const slot = (kind: StorageKind, id: string) => `${kind}:${id}`;

function listenersOf(name: string): Set<Listener> {
  let set = pageListeners.get(name);
  if (!set) pageListeners.set(name, (set = new Set()));
  return set;
}

const defaultView = (): Window | undefined => (typeof window === 'undefined' ? undefined : window);

/** The page's localStorage or sessionStorage, or undefined where touching it throws. Read fresh on every call. */
function areaOf(view: Window | undefined, kind: 'local' | 'session'): Storage | undefined {
  if (!view) return undefined;
  try {
    return (kind === 'local' ? view.localStorage : view.sessionStorage) ?? undefined;
  } catch {
    return undefined;
  }
}

// ── Other tabs: one `storage` listener per window, whatever the number of storages ─────────────────────────────
type TabWatcher = (event: StorageEvent) => void;
const tabWatchers = new WeakMap<Window, { watchers: Set<TabWatcher>; stop: () => void }>();

function watchTabs(view: Window, watcher: TabWatcher): () => void {
  let shared = tabWatchers.get(view);
  if (!shared) {
    const watchers = new Set<TabWatcher>();
    const onStorage = (event: StorageEvent) => {
      for (const watch of [...watchers]) watch(event);
    };
    view.addEventListener('storage', onStorage);
    shared = {
      watchers,
      stop: () => {
        view.removeEventListener('storage', onStorage);
        tabWatchers.delete(view);
      },
    };
    tabWatchers.set(view, shared);
  }
  const current = shared;
  current.watchers.add(watcher);
  return () => {
    if (current.watchers.delete(watcher) && current.watchers.size === 0) current.stop();
  };
}

type CookieChange = { changed?: { name: string }[]; deleted?: { name: string }[] };
const cookieWatchers = new WeakMap<EventTarget, { watchers: Set<(names: string[]) => void>; stop: () => void }>();

function watchCookies(view: Window | undefined, watcher: (names: string[]) => void): () => void {
  const store = (view as (Window & { cookieStore?: EventTarget }) | undefined)?.cookieStore;
  if (!store || typeof store.addEventListener !== 'function') return () => {};
  let shared = cookieWatchers.get(store);
  if (!shared) {
    const watchers = new Set<(names: string[]) => void>();
    const onChange = (event: Event) => {
      const { changed = [], deleted = [] } = event as Event & CookieChange;
      const names = [...changed, ...deleted].map((cookie) => cookie.name);
      for (const watch of [...watchers]) watch(names);
    };
    store.addEventListener('change', onChange);
    shared = {
      watchers,
      stop: () => {
        store.removeEventListener('change', onChange);
        cookieWatchers.delete(store);
      },
    };
    cookieWatchers.set(store, shared);
  }
  const current = shared;
  current.watchers.add(watcher);
  return () => {
    if (current.watchers.delete(watcher) && current.watchers.size === 0) current.stop();
  };
}

// ── The pre-paint script ───────────────────────────────────────────────────────────────────────────────────────
/**
 * ES5 source of `read(kind, id)`: the saved value, read once per kind and id however many scripts ask, cached on the
 * window. A cookie read takes the first cookie of that name, as a server parsing the header does.
 */
export const SAVED_READER = `function(k,i){var c=window.__accSdkSaved||(window.__accSdkSaved={}),n=k+":"+i;if(Object.prototype.hasOwnProperty.call(c,n))return c[n];var v=null;try{if(k==="cookie"){var p=document.cookie?document.cookie.split(";"):[],w=encodeURIComponent(i);for(var j=0;j<p.length;j++){var e=p[j].indexOf("=");if(e>0&&p[j].slice(0,e).replace(/^\\s+|\\s+$/g,"")===w){v=decodeURIComponent(p[j].slice(e+1).replace(/^\\s+|\\s+$/g,""));break}}}else if(k!=="memory")v=(k==="local"?window.localStorage:window.sessionStorage).getItem(i)}catch(x){v=null}c[n]=v;return v}`;

/** JSON for an inline script: `<` escaped, so a value can't close the script element. */
export const scriptLiteral = (value: unknown): string => JSON.stringify(value).replace(/</g, '\\u003c');

const ATTRIBUTE = /^data-[a-z0-9-]+$/;
/** Whether an attribute is a lower-case `data-*` name, the only kind a pre-paint script writes. */
export const isDataAttribute = (attribute: string): attribute is `data-${string}` => ATTRIBUTE.test(attribute);

function seedScript(kind: StorageKind, id: string, options: StorageScriptOptions): string {
  if (!isDataAttribute(options.attribute)) return '';
  const args = [kind, id, options.attribute, options.values].map(scriptLiteral).join(',');
  return `(function(r,k,i,a,v){try{var s=r(k,i),t=document.currentScript,e=t&&t.previousElementSibling;if(e&&s!==null&&v.indexOf(s)>-1)e.setAttribute(a,s)}catch(x){}})(${SAVED_READER},${args})`;
}

// ── The shared shape ───────────────────────────────────────────────────────────────────────────────────────────
interface Backend {
  readsOnServer: boolean;
  available(): boolean;
  /** Throws on a blocked store; the caller catches. */
  read(): string | null;
  /** Throws, or returns false when the browser dropped the value silently. */
  write(value: string | null): boolean;
  watch(heard: () => void): () => void;
}

function createStorage(kind: StorageKind, id: string, options: StorageOptions, backend: Backend): ValueStorage {
  const name = slot(kind, id);
  const listeners = listenersOf(name);
  const statusOf = (): StorageStatus => statuses.get(name) ?? 'ok';
  const onPage = () => Boolean(options.view) || typeof window !== 'undefined';

  const fail = (operation: StorageFailure['operation'], error: unknown) => {
    if (statusOf() === 'unavailable') return;
    statuses.set(name, 'unavailable');
    try {
      options.onUnavailable?.({ id, kind, operation, error });
    } catch {
      // A failing report must not turn a guarded write into a thrown one.
    }
  };

  const tell = (value: string | null) => {
    for (const listener of [...listeners]) listener(value);
  };

  const save = (value: string | null): boolean => {
    const operation = value === null ? 'remove' : 'write';
    let ok = false;
    let error: unknown = null;
    if (id) {
      try {
        ok = backend.write(value);
      } catch (thrown) {
        error = thrown;
      }
    }
    if (ok) {
      memory.delete(name);
      statuses.set(name, 'ok');
    } else {
      // Page memory only on a page: on a server it would leak one request's value into the next.
      if (onPage()) memory.set(name, value);
      fail(operation, error);
    }
    tell(value);
    return ok;
  };

  const read = (): string | null => {
    if (memory.has(name)) return memory.get(name) ?? null;
    if (!id) return null;
    try {
      return backend.read();
    } catch (error) {
      fail('read', error);
      return null;
    }
  };

  return {
    id,
    kind,
    readsOnServer: backend.readsOnServer,
    available: () => {
      try {
        return Boolean(id) && backend.available();
      } catch {
        return false;
      }
    },
    get: read,
    set: (value) => save(String(value)),
    remove: () => save(null),
    status: statusOf,
    subscribe(listener) {
      // A wrapper per call, so the same listener subscribed twice stops once per call.
      const entry: Listener = (value) => listener(value);
      listeners.add(entry);
      const unwatch = backend.watch(() => {
        // Another tab wrote: its value wins over anything this page kept in memory.
        memory.delete(name);
        listener(read());
      });
      return () => {
        listeners.delete(entry);
        unwatch();
      };
    },
    script: (scriptOptions) => seedScript(kind, id, scriptOptions),
  };
}

function areaStorage(kind: 'local' | 'session', id: string, options: StorageOptions): ValueStorage {
  const view = () => options.view ?? defaultView();
  return createStorage(kind, id, options, {
    readsOnServer: false,
    available: () => {
      const area = areaOf(view(), kind);
      if (!area) return false;
      const probe = `acc.sdk-probe.${id}`;
      area.setItem(probe, '1');
      area.removeItem(probe);
      return true;
    },
    read: () => {
      const target = view();
      if (!target) return null;
      // Touching the getter throws on blocked storage: let it, so the read counts as a failure.
      const area = kind === 'local' ? target.localStorage : target.sessionStorage;
      return area.getItem(id);
    },
    write: (value) => {
      const target = view();
      if (!target) return false;
      const area = kind === 'local' ? target.localStorage : target.sessionStorage;
      if (value === null) area.removeItem(id);
      else area.setItem(id, value);
      return true;
    },
    watch: (heard) => {
      const target = view();
      if (!target) return () => {};
      return watchTabs(target, (event) => {
        if (event.key !== id && event.key !== null) return;
        if (event.storageArea && event.storageArea !== areaOf(target, kind)) return;
        heard();
      });
    },
  });
}

/**
 * A value kept in localStorage under `id`: every tab on the site, until removed. The server can't read it. Keep
 * ACC's readable keys (`acc.theme.mode`, `acc.traces.cols`), so saved choices survive a move onto this helper.
 */
export function createLocalStorage(id: string, options: StorageOptions = {}): ValueStorage {
  return areaStorage('local', id, options);
}

/** A value kept in sessionStorage under `id`: this tab only, while it stays open. */
export function createSessionStorage(id: string, options: StorageOptions = {}): ValueStorage {
  return areaStorage('session', id, options);
}

/** A value kept in page memory: lost on reload. For tests, and for a store that must never touch the browser. */
export function createMemoryStorage(id: string, options: StorageOptions = {}): ValueStorage {
  const store = new Map<string, string>();
  return createStorage('memory', id, options, {
    readsOnServer: false,
    available: () => true,
    read: () => store.get(id) ?? null,
    write: (value) => {
      if (value === null) store.delete(id);
      else store.set(id, value);
      return true;
    },
    watch: () => () => {},
  });
}

/** The value of cookie `name` (already URI-encoded) in a `Cookie` header: the first of that name, as servers read it. */
export function cookieValue(header: string | null | undefined, name: string): string | null {
  if (!header) return null;
  for (const pair of header.split(';')) {
    const at = pair.indexOf('=');
    if (at < 0 || pair.slice(0, at).trim() !== name) continue;
    try {
      return decodeURIComponent(pair.slice(at + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * A value kept in a cookie named `id`, which a server reads from the request. Prefer localStorage for UI choices:
 * a cookie rides on every request (ACC keeps its preferences out of cookies). Each write is read back, so a cookie
 * the browser drops silently (a third-party frame, cookies off) counts as a failed write instead of a saved one.
 */
export function createCookieStorage(id: string, options: CookieStorageOptions = {}): ValueStorage {
  const name = encodeURIComponent(id);
  const view = () => options.view ?? defaultView();
  const doc = () => view()?.document;
  const enabled = () => {
    const target = view();
    const d = doc();
    return Boolean(target && d && target.navigator?.cookieEnabled !== false && typeof d.cookie === 'string');
  };
  return createStorage('cookie', id, options, {
    readsOnServer: true,
    available: () => (doc() ? enabled() : options.cookie != null),
    read: () => {
      const d = doc();
      return cookieValue(d ? d.cookie : options.cookie, name);
    },
    write: (value) => {
      const d = doc();
      if (!d || !enabled()) return false;
      const sameSite = options.sameSite ?? 'lax';
      const secure = options.secure ?? (sameSite === 'none' || view()?.location?.protocol === 'https:');
      const parts = [
        `${name}=${value === null ? '' : encodeURIComponent(value)}`,
        `path=${options.path ?? '/'}`,
        `max-age=${value === null ? 0 : (options.maxAge ?? 31536000)}`,
        `samesite=${sameSite}`,
      ];
      if (options.domain) parts.push(`domain=${options.domain}`);
      if (secure || sameSite === 'none') parts.push('secure');
      d.cookie = parts.join('; ');
      // Read it back: a frame without cookie access drops the write with no error.
      return cookieValue(d.cookie, name) === value;
    },
    watch: (heard) =>
      watchCookies(view(), (names) => {
        if (names.includes(name)) heard();
      }),
  });
}

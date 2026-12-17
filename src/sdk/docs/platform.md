# Platform and preferences (`core/platform/`, `core/preferences/`)

Shortcuts, the phone viewport, and the choices a person keeps between visits: storage that never throws,
preferences, the color scheme, the pointer kind and media features. Import from `core/platform/index.ts` and
`core/preferences/index.ts` (both also exported from `src/sdk/index.ts`).

## Shortcuts (`core/platform/shortcuts.ts`)

Shortcut text: `mod+k` (Command on Apple, Control elsewhere), `shift+?`, `mod++` (the plus key; `plus` works too),
a sequence `g i`, alternatives as an array (`['meta+k', 'ctrl+k']`).

```ts
matchesShortcut(event, 'mod+k');            // exact modifiers; IME and autofill keydowns never match
formatShortcut('mod+k');                    // '⌘K' or 'Ctrl+K', in a left-to-right isolate
ariaKeyshortcuts(['meta+k', 'ctrl+k']);     // 'Meta+K Control+K'; a sequence is left out
const stop = bindShortcuts(window, [
  { keys: ACC_SHORTCUTS.commandBar, run: toggleCommandBar },
  { keys: ACC_SHORTCUTS.nextTrace, run: next, skipWhilePresent: ACC_SHORTCUT_SKIP.dialogOrMenu },
  { keys: 'g i', run: goInbox },            // a sequence: each key within 1000 ms
], { capture: false });
```

- Letters and digits match by physical key (`event.code`) when the layout types another character (Option+N types
  `˜`, Cyrillic, AZERTY digits). Punctuation matches by the character typed, and Shift counts only when written, so
  `?` and `+` match on US, German and French layouts. A character typed through AltGr (`isAltGraphPress`: Control
  plus Alt off Apple platforms yielding one character, `ł` from AltGr+L on Polish) never matches by physical key.
- `bindShortcuts` guards: IME composition, a key already handled (`ignorePrevented` to override), held keys
  (`repeat`), typing fields (plain and Option keys stay text; Command and Control run, except Control+Alt off Apple
  platforms, which is how AltGr arrives; `allowInInput`),
  `skipInside`, `skipWhilePresent`, `when`. The first matching entry runs once and the key is marked handled.
  `capture: true` runs before a focused toolbar or grid handles the same key. Bind to a frame's window for its own
  set, or to an element for a scoped set (the gallery demo).
- `createShortcutSequence(keys, { timeout })` returns `keydown(event)` (`partial`, `match`, `miss`), `pending`,
  `reset` and `destroy`; a bare modifier never breaks a sequence. In `bindShortcuts` every sequence hears every press
  before an entry is chosen, so an earlier match, `when`, a skip or a typing guard never leaves one half-typed; a key
  typed into a field starts page sequences over.
- Hint words come from `src/copy/sdkPlatform.ts` (`SDK_SHORTCUT_KEY_NAMES`, `SDK_SHORTCUT_APPLE_GLYPHS`,
  `sdkShortcutSequence`); pass `messages` to translate them.
- `setShortcutPlatform('apple' | 'other')` pins the platform for tests and server renders.

ACC presets: `ACC_SHORTCUTS` (the command bar, the debug toggles, new chat, trace and case keys, trajectory keys,
Escape) and `ACC_SHORTCUT_SKIP` (`ownKeys`, `dialogOrMenu`, `modalDialog`, `activatable`), with ACC's exact
modifiers. Recipe for the trajectory's Space: `{ keys: ACC_SHORTCUTS.play, skipInside: ACC_SHORTCUT_SKIP.activatable }`
plus `ownKeys`.

## Viewport (`core/platform/viewport.ts`, `core/platform/breakpoint.ts`)

```ts
const stop = bindViewport(sheet, { onChange: (v) => {} });   // --keyboard-inset, --visual-viewport-*, data-keyboard
const stopLift = bindAvoidKeyboard(composer, { onLift: (px) => {} });
const stopBp = bindBreakpointHysteresis({ collapseBelow: 1080, hysteresis: 48, onCollapse: () => {}, onExpand: () => {} });
```

- `bindBreakpointHysteresis` and `matchesNarrowViewport` (`core/platform/breakpoint.ts`) bind dual edge-triggered `matchMedia` listeners (`collapseBelow - 1px` / `collapseBelow + hysteresis`) so responsive panels collapse without jitter and never overwrite stored user preferences (`UiStateContext.tsx`).

- The keyboard is measured while a field has focus (a hardware keyboard reads 0), kept while focus moves between
  fields, and measured again after the phone turns. Pinch zoom is not a keyboard; iOS panning lowers the inset.
- `bindAvoidKeyboard` lifts through `translate`, keeps the element's own translate (percentages too), leaves an
  element below the layout viewport alone, and re-measures container scrolls once a frame.
- Every binding on a window shares one listener set (`viewportFollowers(window)` counts them). Cleanup removes the
  variables, the probes and the listeners.

## Storage (`core/preferences/storage.ts`)

```ts
const storage = createLocalStorage('acc.theme.mode', { onUnavailable: (failure) => {} });
storage.set('dark');   // false when blocked or full: the value then lives in page memory for the visit
storage.status();      // 'ok' | 'unavailable'
```

- `createLocalStorage`, `createSessionStorage`, `createCookieStorage(id, { maxAge, path, domain, sameSite, secure,
  cookie })`, `createMemoryStorage`. Nothing throws, an empty id included.
- Product code reads and writes a raw key through `platform/storage/webStorage.ts` (`storageItem`, `readStored`,
  `writeStored`), which sits on these; kit code under `src/ui/` uses `createLocalStorage` directly.
- A failed write keeps the value in page memory, sets `status()` to `unavailable`, and calls `onUnavailable` once per
  outage. A later write that goes through clears it.
- Storages with one kind and id share listeners on the page (the browser's `storage` event never reaches the writer),
  even after a failed write. Other tabs arrive through one `storage` listener per window, and `cookieStore` for
  cookies. Another tab's write wins over page memory.
- A cookie write is read back, so a frame that drops cookies counts as a failed write. Keep UI choices out of
  cookies (they ride on every request); ACC uses localStorage.
- Keep ACC's readable keys (`acc.*`) so people's saved choices survive the move. `storage.script({ attribute,
  values })` returns an ES5 seed script.

## Preferences (`core/preferences/preference.ts`)

```ts
const sound = createPreference({
  values: ['crisp-card', 'paper-sheet', 'paper-flick', 'off'],
  defaultValue: () => shippedDefault() ?? 'crisp-card',
  storage: createLocalStorage('demo.sound'),
  migrate: (raw) => (raw === 'on' ? 'crisp-card' : undefined),
});
sound.set('off', { reason: 'item-press', event });   // onValueChange may cancel; returns whether it changed
usePreference(sound).value;                          // React
```

- Browser-only by default: the storage is read when the preference is made, so every reader agrees from the first
  render, and later changes arrive through the storage (`persistedChoice`'s read-once rule). `hydrate: true` for a
  server render: start at the default (or a cookie) and catch up on the first subscribe, reason `restore`.
- `version: 2` saves `v2:<value>` in the same key; an older or unversioned value goes through `migrate(raw,
  { version })` and is saved back; a newer one is dropped and left for that build. Adding `version` to a key that
  holds plain values keeps them: a plain value on the list is read as it is (no `migrate`, or `migrate` returns
  undefined; null drops it) and saved back versioned. Without `version`, `migrate` runs first on each read with the
  raw value or null; a migrated value off the list is refused. The pre-paint paths can't run `migrate`: they paint
  current-shape and plain on-list values, else the default.
- `value: () => controlled` controls it: `set` only reports. `reset()`, `saved()`, `refresh()` (follow a changed
  default while nothing is saved), `status()`, `follow(store, key)`.
- Two preferences on one key stay in step on the page and across tabs (the later write wins; each notifies once).
- `urlParam: 'theme'` reads `?theme=` anywhere in the href, the hash route included, and saves it.
- Painting: `preferencesScript(list)` (inline, before any bundle), `applyPreferences(list, { root })` (the same from
  a module: the strict-CSP route), `bindPreferences(root, list)` (after load; re-applies when `<html>` is replaced).

`src/ui/shared/persistedChoice.ts` is an adapter over `createPreference` with the same API, keys, shipped defaults,
registry and hook, so the sound tier can make its own preference on `acc.gestureSound` and stay in step.

## Color scheme, pointer kind, media features

```ts
const scheme = createAccColorScheme();     // acc.theme.mode, ?theme=, dark where unknown, data-theme + .dark + meta
scheme.get();                              // { value: 'system', system: 'light', resolved: 'light' }
createPointerKind().get();                 // { pointer, hover, anyPointer, anyHover }
createMediaFeature(MEDIA_FEATURES.forcedColors).get();   // { matches, known }
```

- `createColorScheme({ storage, initial, paint, onSystemValueChange, view })`; `colorSchemeOf(hint)` reads
  `Sec-CH-Prefers-Color-Scheme`. `ACC_COLOR_SCHEME` holds ACC's key, parameter and paint (`#fcfbfa` / `#191919`).
- `pointerKindOf(hint)` reads `Sec-CH-UA-Mobile`. `isHoverPointer(event)` is ACC's touch gate (a touch never starts
  hover intent; `strict` for mouse or pen only); `canHover(state)` for choices without an event.
- `MEDIA_FEATURES` (dark, reduced motion, more contrast, forced colors, reduced transparency) and `ACC_MEDIA_QUERIES`
  (compact 639px, narrow 1023px, coarse touch, tap submenu). Every reader of a query on a window shares one list and
  one listener; old Safari's `addListener` works too.

## Checks

- `checkPattern(root, 'keyshortcuts')`: `present`, `syntax` (modifiers then one key; `Plus` for the plus key),
  `named`, `unique`, `hint-agrees` (a `[data-keys]` hint names the same keys). Sources: WAI-ARIA 1.2
  `aria-keyshortcuts`, APG keyboard shortcuts.
- Tests: `core/platform/__tests__/` and `core/preferences/__tests__/`, `src/ui/shared/__tests__/persistedChoice.test.tsx`.
  Demos: `gallery/demos/shortcuts.demo.tsx`, `gallery/demos/preferences.demo.tsx`.

## Differences from UI SDK

| Area | UI SDK | Here |
| :--- | :--- | :--- |
| Shortcut registry | `createShortcuts`, layers | `bindShortcuts` per target with ACC guards; layer scoping stays with popups. Product consumer: `contexts/accShortcuts.ts` (`useAccShortcuts`), one rule: no text field, no composition, no open modal unless `underModal` |
| `aria-keyshortcuts` | written order, `+` key breaks | canonical modifier order, `Plus`, `Space`, alternatives, sequences left out |
| Hints | inline key names | names and glyphs from the copy file, `messages` to translate, sequences |
| Matching | Shift strict | Shift ignored for punctuation unless written; IME guard |
| Storage failure | silent | `status()`, `onUnavailable` once, page memory, same-page notify |
| Preference read | after hydration | at creation by default; `hydrate` for servers |
| Saved shape | none | `version` + `migrate`, ACC's raw `migrate` rule |
| Paint | choice attribute only | resolved scheme paint, `applyPreferences`, `bindPreferences` |
| Media features | color scheme and pointer only | `createMediaFeature` with presets, one list per query |

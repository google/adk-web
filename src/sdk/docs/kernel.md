# Kernel (`core/kernel/`)

The pieces every behavior and primitive is made of.

## A primitive

```ts
import { createChange, definePrimitive, propsOf, type ChangeDetails } from '../core/kernel/index.ts';

type Options = { value?: string; defaultValue?: string; onValueChange?: (value: string, details: ChangeDetails) => void };

export const chips = definePrimitive({
  name: 'chips',
  state: (options: Options) => ({ value: options.value ?? options.defaultValue ?? '' }),
  sync: (options) => (options.value === undefined ? {} : { value: options.value }),
  api: (context) => {
    const change = createChange(context);
    return { choose: (value: string, event?: Event) => change('value', value, { reason: 'item-press', event }) };
  },
  parts: (part) => ({
    root: part({ attrs: () => ({}) }),
    chip: part({
      props: propsOf<{ disabled?: boolean }>(),
      role: 'button',
      focus: 'native',
      press: ({ api, key, props }, event) => {
        if (!props?.disabled) api.choose(key, event);
      },
      attrs: (state, { key }) => ({ type: 'button', 'aria-pressed': String(state.value === key) }),
    }),
  }),
});
```

- `role` decides required fields: `focus` (focusable roles), `press` (activating roles), `keys` plus `on.keydown`
  (key-driven roles). A missing one throws when the module loads.
- `attrs`, `state`, `present`, `role` are pure: they run on every render. Element work goes in `bind`.
- `press` runs on click, and on Enter (keydown) and Space (keyup) for an element the browser doesn't activate. Space
  presses only the element that got its keydown, as a browser button does: a keyup that arrives after focus moved
  (a trigger that opened a menu on keydown) presses nothing. After a key press the element gets the
  `SDK_PRESS_EVENT` (`acc-sdk-press`) event, so a checker can see a keyboard activation that sends no click.
- `live: ['hovered']` plus a part's `live` writes frequent attributes without a render. A style property a `live`
  part stops writing (`css({ '--x': undefined })`) is removed; styles the author set on the element stay. An attribute
  a `live` pass clears is removed only when the part owns it: a live pass wrote it before, or the part's `attrs`
  renders it. An attribute only the author rendered (their own `aria-describedby`, a `title`) stays, and one a live
  value covered for a while gets the author's value back when the live pass clears it.
- Part ids: `<instance>-<part>-<idPart(key)>`. Every part carries `data-sdk-part`.
- References: build `aria-controls`, `aria-labelledby` and the like with `partId(part, key?)` (on the part context
  and the primitive context), never from `instanceId`. An author's own `id` on a part (passed through `usePrimitive`'s
  user props) replaces the generated one there, and `usePrimitive` renders once more so every reference follows it.
- Per-key part state (contexts, props, author ids) is dropped a microtask after a keyed element unbinds and nothing
  binds the key again, so a long-lived keyed list does not grow.
- After `destroy()`: `createChange`, `createCommit` and `dispatch` call nothing and write nothing
  (`context.destroyed()`), and an `onDestroy` registered late runs at once.
- `instance.version()` counts render-affecting changes from creation on. `usePrimitive` reads it as its snapshot, so a
  write made in `bind`, a layout effect or a microtask before React subscribes still renders.

## Changes

| Helper | Use |
| :--- | :--- |
| `createChange(context)` | `change(key, value, { reason, event, source? })`: callback first, write unless canceled or controlled. Inside a callback, asking for the value in flight returns `true`; asking for another value, the current one included, is a redirect and wins. Returns whether the asked value landed: false when it was the same, canceled, or redirected. A redirect back to the stored value changes nothing, so the change bus hears nothing |
| `createCommit(context)` | `commit(key, value, init)`: reports the end of an interaction (`on<Key>Commit`) |
| `dispatch(context, 'onDelete', value, init)` | an action that isn't state; returns true when canceled |
| `isDismissal(reason)` | Escape, outside press, focus out, window blur, swipe |
| `createController()` | a handle code outside the component calls; `attach(api)` returns the detach |
| `createUndoStack(initial, { limit, groupDelay })` | `record`, `seal`, `undo`, `redo`, `map`, `reset` |
| `sourceOf(event?)`, `isFocusFromKeyboard()` | how input happened; lazy listeners, none at import. Without an event, only the input of the last second counts |

## Attributes and helpers

`openAttrs(open | phase)`, `presenceAttrs(phase)` (adds `inert` and `aria-hidden` while closing),
`checkedAttrs(checked)` (`data-checked`), `flagAttr(on)`, `css(declarations)`, `idPart(key)`,
`elements(context, part)` (bound parts in page order), `isComposing(event)`, `isRTL(el)`, `reducedMotionOf(feedback)`,
`cueOf(feedback, cue)`, `messagesOf(defaults, overrides)`, `tabbables(root)`, `canFocus(el)`, `focusElement(el)`.
`canFocus` and `tabbables` answer what the browser focuses: `aria-hidden` does not stop Tab, so it does not count; ask
`isInertOrHidden(el)` for what assistive technology reads. A variant root carries `data-sdk-variant` (`SDK_VARIANT_ATTR`).
`sdkWarn` warns once; `setSdkStrict(true)` makes warnings throw.

## Announcements

`announce(message, { politeness?, lang?, queue?, doc? })` reads a copy-file string to screen readers.

- Each message is a new node in a polite (`role="status"`) or assertive (`role="alert"`) live region, so the same text
  twice is read twice. Only additions speak, so the clear is silent.
- Default: the newest message replaces one not yet read (a count that changes twice reads its last value).
  `queue: true` keeps each message, read in order; an identical queued message within `ANNOUNCE_REPEAT_MS` (150 ms)
  is dropped.
- The regions sit inside the topmost open modal (`aria-modal="true"` or a modal `dialog`), because a reader hides
  everything outside it; otherwise in `body`. `prepareAnnouncements()` adds the `body` regions early.
- A message leaves its region after `ANNOUNCE_CLEAR_MS` (7 s), so no stale text stays at the end of the page.
- `lang` sets the message language; the default is the page language.
- Each region has the `sr-only` class as well as inline hiding styles, so a tool that reads visible text and drops
  `.sr-only` (a test, an eval grader) does not read a message still in its region as page content.

## Store

`createStore(initial)`: `get`, `set(patch | fn)` (equal values ignored), `subscribe(listener(state, previous))`,
`batch(fn)`. React reads it through `useSyncExternalStore`.

- A `set` inside a listener never nests a second notification: the running pass finishes, then one more pass reports
  the newest state with the state the last pass delivered as `previous`. Every listener hears each state once.
- A `batch` that ends where it started notifies nobody.

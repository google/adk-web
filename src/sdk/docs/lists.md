# Lists (`core/lists/`)

Options you pick from, long lists, logs that follow their end, wheels and values edited in place. Import from
`src/sdk/core/lists/index.ts`; hooks from `src/sdk/react/useListbox.ts`, `useVirtualizer.ts`, `useStickToBottom.ts`.
Live demo: `#/tune/sdk`, section "Lists".

| Task | Helper |
| :--- | :--- |
| A list of options to pick one or several (a standalone listbox) | `createListbox` with `focus: 'roving'`, or `useListbox` |
| A field that filters a list as people type (combobox, ACC search menu, MultiSelectField) | `createListbox` with `focus: 'activedescendant'` and `ACC_SEARCH_MENU` |
| Thousands to millions of rows or cells | `createVirtualizer` / `useVirtualizer` (+ `virtualGridMove` for a grid) |
| A chat thread, a log or a terminal that follows new content | `createStickToBottom` / `useStickToBottom` (+ `streamSegments`) |
| A wheel that picks the option at its center | `bindScrollPicker` |
| A name or cell renamed where it shows | `createInlineEdit` (+ `ACC_RENAME`) |
| Sticky table headers batched across a shared vertical scroller | `bindStickyTableHeader`, `syncStickyTableHeader`, `findVerticalScroller` (`core/lists/stickyHeader.ts`, used by `ScrollX.tsx`) |

## `createListbox(context, options)`

```ts
const listbox = createListbox(context, {
  key: 'highlighted',                       // state key for the highlight; start it at null
  focus: 'activedescendant',                // or 'roving' (default)
  items: () => data,                        // ListData; omit (or return undefined while loading) to use bound parts
  query: () => query,
  selection: { key: 'value', multiple: () => true },
  ...ACC_SEARCH_MENU,                       // ACC search menu keys
});
// input part: role 'combobox', attrs: listbox.inputAttrs(state, { expanded }), keydown: listbox.keydown(event, el)
// list part:  role 'listbox', attrs: listbox.listAttrs(state), bind: (el) => listbox.bindList(el)
// option:     role 'option',  attrs: listbox.optionAttrs(state, item), bind: (el, item) => listbox.bind(el, item)
```

- **Focus model, stated.** `roving` moves DOM focus onto the options through `createRovingFocus` (one Tab stop,
  on the selected option first). `activedescendant` keeps DOM focus on the input (or the list) and names the
  highlight with `aria-activedescendant`. A combobox must use `activedescendant`: UI SDK's Select moves DOM focus into
  its options, which `checkPattern(root, 'combobox')` reports as `combobox/focus-stays`.
- Keys: arrows (RTL swaps a horizontal list), Home and End (left to the caret in a text field), PageUp and PageDown
  (10), Cmd+arrows to the ends and Ctrl+N, Ctrl+P on Apple, typeahead (not in a text field; Space continues a query),
  Space selects or toggles, Ctrl+A selects all in a multi-select, Enter returns `choose`. In `roving` mode the
  typeahead is the roving group's (`roving.typeaheadActive()` tells Space a query runs); a typeahead that lands on
  the last option calls `onEnd`, as the arrows do.
- Hover: in `roving` mode the highlight is where DOM focus is, so `pointermove` changes nothing (show hover with CSS
  `:hover`); the next key acts on the option that looks highlighted. In `activedescendant` mode hover highlights.
- `keydown` returns `{ type: 'move' | 'select' | 'choose', key }`; the caller decides what `choose` means.
- Filter: `contains` (default) or `startsWith` fold text with the text family's folder (`core/text/match.ts`): case,
  accents, letters such as `ł` and `ø`, `ß` and full-width forms ("resume" finds "Résumé", "lodz" finds "Łódź"), so a
  listbox, a combobox and a search field agree. They read `keywords`; a function may score to rank. Groups without a
  match drop; separators drop while a query filters.
- `update()` after the query changes: keeps the highlight if it still matches, else clears it (an empty list
  highlights nothing) or moves to the first match with `autoHighlight`, and reads out "N results" from
  `src/copy/sdkLists.ts`.
- Disabled options are skipped (`skipDisabled`, default true) and never selected. Controlled `value` is reported
  through `on<Key>Change` and never written.
- Virtual lists: with `items`, the full key order is walked and unrendered keys go to `reveal` (scroll them in); roving
  focus lands when the row binds. Key presses step over a cached key order, so a million options move in about 10 ms.
- The highlight scrolls into view inside the list only (`scrollIntoList`), never the page.
- `useListbox({ items, query, multiple, value, onValueChange, onChoose, focus, owner })` returns `listProps`,
  `optionProps(key, meta, user)`, `inputProps({ expanded })`, `highlighted`, `value`, `visibleData`, `count`. Every
  option is read when used: items that load after mount render, a selection whose props arrive later works, new
  `messages`, `chooseKeys` and `pageSize` apply. The render reads data, query and filter from props (`entries(view)`).
  `focus` and the typeahead timeout are fixed at mount (a dev warning says so). A ref in `user.ref` (a virtualizer's
  `measure(index)`) is composed with the option's own ref, never replaced; a different ref after mount gets the
  element, and the old one gets null. Behind a ref forwarder that calls the ref with null instead of running its
  cleanup (the kit Tooltip), each option and the list stay bound once, so StrictMode keeps one Tab stop
  (`listboxRefs.test.tsx`).

**ACC presets.** `ACC_SEARCH_MENU` (focus stays in the search field, arrows wrap, Enter, Tab or ArrowRight with the
caret at the end choose, Enter with nothing highlighted chooses the first match) and `ACC_MENU_REVEAL_SELECTED_MS`
(150: an ACC menu centers its selected row 150 ms after it opens). MultiSelectField recipe: a combobox with
`multiple`, `onChoose` toggling, the popup kept open, an empty result as one `role=status` line.

## `createVirtualizer(options)`

```ts
const rows = createVirtualizer({ count: () => data.length, estimate: () => 36, key: (i) => data[i].id });
const unbind = rows.bind(scroller);
// render rows.items() inside a spacer of rows.spacerStyle(): style rows.itemStyle(item), attrs rows.rowAttrs(index),
// ref (el) => rows.measure(el, item.index)
```

- Binary search by row end; measured sizes follow their key across sort and filter; overscan (4); `scrollMargin` for
  a sticky header; `keep` and `keepFocused` (default) keep a row rendered wherever the scroller is; `onEnd` once per
  `count` within `endThreshold` rows.
- A sort or filter that keeps the count: row starts are cached per index, so `sync()` checks the rendered window's
  keys and lays out again only when they moved (cheap; `useVirtualizer` calls it after every render). Pass `key` as
  the row's data id. Call `refresh()` after `estimate`, `gap` or `horizontal` change.
- `keepFocused` finds the focused row from the DOM (its nearest `[data-index]` in the scroller), measured or not, so
  a focused row scrolled far away stays rendered and focused.
- A row with no box (inside a `display: none` panel) keeps its estimate; it reports again once shown.
- A size change wholly above the viewport moves the scroll position with it, so what the reader sees stays still.
- Sizes are read in the next animation frame, never inside the ResizeObserver callback (no loop error in WebKit).
- `maxSize` (8,000,000 px) caps the spacer and scales scroll positions: a million 36 px rows stay under every
  browser's element size limit.
- `lanes` lays out a grid of equal columns; `virtualGridMove({ lanes })` is a `createRovingFocus` `move` for it.
- `horizontal` reads RTL's negative `scrollLeft`; `itemStyle` places cells on the inline start.
- `rowAttrs(index)` writes `aria-setsize`, `aria-posinset` and `data-index`.
- `scrollTarget: 'window'`: the page scrolls, and the element passed to `bind` (the hook's `scroller` ref) is the
  list itself wherever it sits; its distance from the page top is read live and the viewport is the window. Vertical
  lists and left-to-right horizontal ones.
- `useVirtualizer({ count, estimate })` returns `items`, `scroller` and `measure(index)` callback refs, `rowProps`,
  `itemStyle`, `spacerStyle`, `scrollToIndex`. Options are read live (`overscan`, `gap`, `keepFocused`,
  `endThreshold`, `maxSize` apply without a remount); `measure` refs are dropped with their rows, also behind a ref
  forwarder that calls them with null (`virtualizerRefs.test.tsx`).

```tsx
// A virtual listbox: the measure ref goes through optionProps, which composes it.
<div {...v.rowProps(i)} {...lb.optionProps(key, {}, { ref: v.measure(i), style: v.itemStyle(item) })} />
```

ACC today has no virtualizer: long lists use `content-visibility` rows, a 200 line terminal tail and "Show more"
pages of 50 (25 in experiments). Keep those until a list passes about 1,000 rows.

## `createStickToBottom(options)`

```ts
const log = createStickToBottom(STICK_TO_BOTTOM_THREAD);  // threshold 80 px, ACC's thread and jump button
const unbind = log.bind(scroller);
// Jump to latest while !log.get().following: log.scrollToEnd()  (smooth, instant under reduced motion)
// New user turn: log.follow()   Older messages about to go in above: log.keepPlace()
```

- Defaults are ACC's thread (`features/playground/Thread.tsx`): 80 px counts as the end, ResizeObserver ticks follow
  streaming text, a new user turn follows again (`useStickToBottom({ turn })`), the jump scrolls smooth unless motion
  is reduced, and its label comes from the copy file (`jumpLabel`).
- Own scrolls are told apart by position, not a timer. ACC's Scrollbar ignored every scroll for 150 ms after each
  pin, so a reader's scroll up while text streamed could be swallowed; here it stops following at once.
- An upward wheel, an upward key (ArrowUp, PageUp, Home, Shift+Space) or a finger dragging the content down stops
  following before any frame lands; a press on the scrollbar marks what follows as the reader's.
- Reaching the end within 1 CSS px always re-arms, fractional heights included.
- While not following, a row above that grows (an image loads) keeps the first row in view where it was; browser
  scroll anchoring is off while bound and put back after.
- `unseen` turns on when content arrives below while not following; `announceUnseen` reads "New messages below" once.
- `STICK_TO_BOTTOM_TERMINAL` (ACC `HarnessParts.tsx`): opens on its last line, keeps pinning for 800 ms of late
  layout, stops for good on the reader's first wheel, swipe, press or key.
- `streamSegments(text, offset, cursor)` is ACC's `streamWords` (`ui/shared/useStream.tsx`) without React: words
  keyed by reply offset, so an arrived word never fades twice. Render each with `STREAM_WORD_FADE.className`
  (`acc-word-in`, 200 ms on the glide easing, none under reduced motion).

## `bindScrollPicker(list, options)`

```ts
const unbind = bindScrollPicker(list, { onSelect: (index) => setValue(values[index]), feedback });
// options: [role=option] with aria-selected; the picker centers whichever option has aria-selected="true".
```

- Rest from `scrollend`, with a 120 ms timer where it is missing; it settles on the nearest enabled option.
- Keys on the list: arrows (RTL horizontal runs from the right), Home, End, PageUp, PageDown by what fits, and
  typeahead on the option labels (`typeahead: false` turns it off); IME safe.
- Focus stays on the list: give each option an `id` and the list `aria-activedescendant` naming the value's option
  (the lists demo's wheel passes `checkPattern(root, 'listbox')`).
- Mouse drag with a 3 px slop: scroll snap off during the drag, the list's own inline styles put back, the click that
  ends a drag ignored (WebKit). A press on the scrollbar is left to the browser. Touch and wheel scroll natively and
  interrupt the picker's own scroll.
- Feedback cues: `trigger` (drag starts), `nudge` (a new option crosses the center), `rest`, `cancel`
  (pointercancel returns to where it started). Keyboard moves are silent.
- Centers are measured in layout pixels, so a scale transform never skews them; a list bound while hidden centers its
  value once it gets a size. Each option gets `--picker-offset`.

## `createInlineEdit(context, options)`

```ts
const edit = createInlineEdit(context, { key: 'editing', value: (id) => names[id], commit: (id, text) => save(id, text), ...ACC_RENAME });
// display: keydown edit.keydown(event, id), dblclick edit.dblclick(event, id)
// field:   bind edit.bindInput(el), input edit.input(event), keydown edit.inputKeydown(event), focusout edit.blur(event)
```

- Enter or F2 start with the text selected; a printable character starts over with it (a spreadsheet).
- Enter saves (Shift+Enter is a new line in a textarea); Tab saves and returns `tab` so a grid moves on; Escape puts
  the value back and stops the press, so a popup or dialog around stays open; leaving saves.
- A refused commit (`commit` returns false, an empty text) keeps editing on Enter and puts the value back on leaving.
- Focus returns where editing started, else the focusable element around the field, else `fallback` (an id), looked
  up after the render, so a name button that re-renders as a new element still gets focus.
- Every key path ignores IME composition. `ACC_RENAME` is ACC's RenameDialog: trimmed, never empty, unchanged ends
  without a save, focus and select after 60 ms.

## Checks

- `checkPattern(root, 'listbox')`: `present`, `name`, `options`, `multiselectable`, `references`, `focus-model`
  (passes with the model it found: roving tabindex or aria-activedescendant), `one-tab-stop` (none when a combobox
  owns the list), `arrow-keys`, `home-end` (reads `aria-posinset` and `aria-setsize` in a virtual list),
  `typeahead`, `space-selects`, `disabled-options`, `focus-kept`. Sources: APG listbox.
- `checkPattern(root, 'combobox')`: `present`, `name`, `expanded-attr`, `tab-stop`, `opens`, `popup`, `references`,
  `focus-stays` (DOM focus never moves into the options), `active-option`, `arrow-keys`, `escape-closes`,
  `focus-kept`. Sources: APG combobox.
- Tests: `core/lists/__tests__/`, `testing/__tests__/listPatterns.test.tsx`.

## Not covered yet

- Find in page for unrendered virtual rows. Rows outside the window are not in the DOM, so the browser's find can't
  reach them (pinned by `virtualizerReview.test.tsx`, "find in page over unrendered rows"). Give a long list a search
  field (`filterItems` from `core/text`) instead. UI SDK's `findable` stand-ins (hidden `until-found` text per row)
  are the path if this is needed.
- A drag on the virtualizer's own scrollbar track.

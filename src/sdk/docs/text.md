# Text (`core/text/`)

Search matching and highlights, the page's language, input history, Enter and input method (IME) safety, and the
attributes a text field offers a phone. Import from `src/sdk/core/text/index.ts`. Copy: `src/copy/sdkText.ts`.
Modules: `match.ts` and `fuzzy.ts` (search), `inputHistory.ts`, `locale.ts`, `inputHints.ts` (field hints),
`enterKey.ts` (Enter), `committedInput.ts` (IME commits). `inputHints.ts` still re-exports the Enter and committed
input helpers, so older imports keep working. The listbox filter folds with this family's folder too.

## Filter, rank and highlight: `filterItems`, `matchSegments`

Use it for every search box and table filter. It replaces the `q.trim().toLowerCase()` plus `includes` copies.

```tsx
const results = filterItems(agents, query, { ...MATCH_PRESETS.table, text: (a) => [a.name, a.owner, a.team] });
results.map((r) => (
  <li key={r.item.id}>
    {matchSegments(fieldText(r.item, r.field), r.ranges).map((s, i) => (s.match ? <mark key={i}>{s.text}</mark> : s.text))}
  </li>
));
```

- Options: `text` (one string or several fields), `keywords` (find, not shown, 0.95 of a label match), `mode`,
  `sort` (default: true for `fuzzy`), `children` (trees), `keepChildrenOfMatch` (default true),
  `keepAncestors` (default true), `limit`, `locale`.
- A result is `{ item, score, matched, field, ranges, children }`. `field` is the index of the field that matched
  best (-1 for a keyword); `ranges` index into that field's text.
- An empty query keeps every item, in source order.
- Modes: `contains` (the first place it appears), `startsWith` (past leading spaces), `words` (every query word
  starts a word of the text, any order), `fuzzy` (whole query, word start preferred, then letters in order, then
  one swapped pair).
- Presets (`MATCH_PRESETS`), with ACC's rules today:

| Preset | Rule | Today in ACC |
| :--- | :--- | :--- |
| `menu` | `contains`, source order, a matching parent keeps its submenu, a matching child keeps its parent | `ui/menu/Menu.tsx` search (`searchLabel` or `headline`, plus `supportingText`) |
| `table` | `contains`, source order | 17 table and catalog filters (`fleetTableParts.tsx`, `allAgentsModel.ts`, ...) |
| `ask` | `words`, source order | `askResolver.ts` `prefixMatch` |
| `palette` | `fuzzy`, best first | none yet (a command palette) |

Every preset trims the query, collapses its spaces and folds case and accents. ACC's copies did not fold accents
and the menu did not trim: that is the one intended change in behavior.

Lower-level: `matchRanges(text, query, mode, { locale })`, `matchesText(...)`, `fuzzyScore(text, query)` (0 to 1),
`fuzzyFilter({ label, keywords }, query)`, `foldText(text, locale)`, `createFolder(locale)`.

### Edge cases covered

- Folding asks `Intl.Collator` (base sensitivity, search usage) per cluster: "Łódź" finds "lodz" in English, while
  Swedish keeps "ä" apart from "a"; German search spells "ü" as "ue" ("Mueller" finds "Müller"); Turkish
  lowercases "I" to "ı". "ß" finds "ss", "æ" finds "ae", full-width "Ａ" finds "a", half-width katakana find
  full width. A decomposed accent (e plus U+0301) matches a composed query.
- Every folded unit maps back to its source range, so folding may change the length and highlights stay exact.
- Ranges snap outward to grapheme clusters: an emoji ZWJ family, a flag or a letter with its marks is marked
  whole, never half of a surrogate pair.
- Word starts: after a separator (space, punctuation, symbol), at a camel-case hump (`invoiceMatcher`), and at
  `Intl.Segmenter` word boundaries for Chinese, Japanese, Thai, Lao, Khmer and Myanmar: "京" in "東京の京都"
  starts the word "京都".
- Scores: exact 1, prefix 0.9+, word start 0.75+, all words 0.7+, substring 0.6+, letters in order 0.1 to 0.5,
  one transposition under 0.1 (so "teh" finds "the" below every real match). The small "+" is coverage, so
  "Set" ranks above "Settings". A score above 0 always comes with ranges, and the other way round.
- Bounded caches (50,000 texts per locale, 16 locales). The person's language is read per call, so a language
  change applies on the next keystroke with no `languagechange` listener.
- 10,000 labels filter, rank and get ranges in about 5 to 23 ms per keystroke (test budget 50 ms).

### Announce results: `createResultAnnouncer({ delay = 400, messages, speak })`

`update({ count, first })` speaks "3 results. First: Billing agent" or "No results" once typing pauses (the Ask
bar's 400 ms). The same message twice in a row is read once. `cancel`, `reset`, `destroy` (clears the timer).

## Standardized search placeholders, shortcut hint, and deduplicated suggestions

- **`"Search"` ghost placeholder across every search surface**: all search inputs (`HeaderSearch`, `ExpandableSearch`,
  `InlineSearch` in `src/platform/shared/`, `HomeAgentSearch` and `HomeBarSearch` in `src/features/ask/HomeAgentSearch.tsx`
  / `HomeBarSearch.tsx`, `CommandBar` in `src/features/ask/CommandBar.tsx`, and `Menu` search in `src/ui/menu/Menu.tsx`)
  display the plain `"Search"` placeholder (`PLACEHOLDER_SEARCH`, `ACC_ASK_BAR_PLACEHOLDER`,
  `ACC_HOME_SEARCH_PLACEHOLDER_BUILDER`) while keeping a decoupled `ariaLabel` prop for scoped screen-reader labels.
- **Hero vs. compact bar shortcut hint**: `HomeAgentSearch` renders the Body S (`body-small`) muted `"⌘K"` (`"Ctrl K"`
  on non-Apple platforms via `accHomeSearchShortcutHint`) ghost hint inside the hero input while empty and unfocused;
  the compact 32px `HomeBarSearch` omits the visual shortcut hint while retaining `aria-keyshortcuts`.
- **Agent-only deduplicated recents and suggestions**: `HomeAgentSearch` displays agent-only empty-query lists:
  `Recent searches` deduplicates case-insensitively across agent Overview picks, alternate routes, and matching typed
  searches, and `Suggestions` excludes every agent already shown in `Recent searches`. Leaving or returning to Home
  resets the search query to empty cleanly (`?ask="…"` free-text fleet filters remain synced).

## Enter without IME bugs: `handleEnterKey`, `enterIntent`, `isSubmitKey` (`enterKey.ts`)

The one-line fix for every `e.key === 'Enter'` handler. Each returns nothing while an input method composes
(`isComposing`, or key code 229 in Safari) and for a key another handler already prevented.

```tsx
// Chat composer (PromptInput): Shift+Enter is a new line, any other Enter sends.
onKeyDown={(e) => handleEnterKey(e, { policy: 'composer', submit: () => (loading && !submitDisabled ? onCancel?.() : handleSend()) })}
// Rename, settings, hex and search fields: replace `e.key === 'Enter'` with `isSubmitKey(e)`.
if (isSubmitKey(e)) { e.preventDefault(); submit(); }
// Ask bar: Enter goes, Cmd or Ctrl+Enter opens a new tab.
handleEnterKey(e, { policy: 'command', submit: () => activate(current, false), alternate: () => activate(current, true) });
// Chip input: Enter or a comma (the full-width comma too) adds the draft.
handleEnterKey(e, { keys: [','], submit: addDraft });
```

- Policies: `commit` (Enter submits with any modifier), `composer`, `command`, `modifier` (Cmd or Ctrl+Enter
  submits, Enter is a new line).
- `handleEnterKey` prevents the default for `submit` and `alternate`, leaves `newline` to the browser, and a
  held-down Enter (`repeat`) is prevented but sends once. `stop: true` also stops propagation (the settings fields).
- Takes a DOM event or a React synthetic event.
- Escape needs the same guard: the Escape that cancels a candidate must not blur or clear the field
  (TextField, InlineSearch, HeaderSearch, the Ask bar). Recipe: `if (e.key === 'Escape' && !isComposing(e)) blur()`.

## Filter only committed text: `createCommittedInput`, `bindCommittedInput` (`committedInput.ts`)

A filter that runs on every `onChange` filters every IME candidate, and one that skips composing input events
misses the commit in Chrome (its last `input` is still composing). This reports the value per plain keystroke and
once per finished composition, and drops the echo `input` Safari and Firefox send after `compositionend`.

```tsx
const [committed] = useState(() => createCommittedInput({ onCommit: setQuery }));
<input value={draft}
  onChange={(e) => { setDraft(e.target.value); committed.input(e, e.target.value); }}
  onCompositionStart={() => committed.compositionStart()}
  onCompositionEnd={(e) => committed.compositionEnd(e, e.currentTarget.value)} />
```

`bindCommittedInput(el, { onCommit })` does the same on a DOM field and returns the cleanup.

## Input history: `createInputHistory`, `useInputHistory`

Reference consumer: the composer (`ui/prompt/PromptInput.tsx`). A design guard test covers every Enter handler: a text field that reads Enter must call an SDK guard.

ArrowUp brings back the previous entry, ArrowDown the next; past the newest, the draft comes back. Edits to a
recalled entry last until the entries change.

```tsx
// A kit field that owns its value (PromptInput's `prompt`): the hook in controlled mode, one line in onKeyDown,
// one after a send.
const history = useInputHistory({ value: prompt, onValueChange: setPrompt, recall: 'unedited',
  persist: { key: 'acc.composer.history' } });
onKeyDown={(e) => { if (history.onKeyDown(e)) return; handleEnterKey(e, { policy: 'composer', submit: handleSend }); }}
// in handleSend(): history.push(prompt)
// A field with no state of its own: useInputHistory({ recall: 'unedited' }), spread field.inputProps.
// Outside React, or in a primitive: createInputHistory({ read, write, ... }) once per field, history.keydown(event).
```

- Entries: pass `entries: () => thread.messages` (oldest first; `keyOf` keeps place and edits when the list is
  rebuilt), or omit it and call `push(value)` after each send: an own log with `limit` (50), `dedupe` (`all`,
  `consecutive`, `none`), blank values skipped, and `persist: { key, storage, sync, parse }` in localStorage (a
  throwing storage falls back to memory; `sync` follows other tabs and is removed by `destroy`).
- `recall: 'edge'` (default) recalls whenever the caret can't move further that way: a text input always, a
  textarea on its first or last visual row (a wrapped line is measured, not just its line breaks).
  `recall: 'unedited'` recalls only from an empty field or an unchanged recalled entry, so a draft is never
  replaced by an arrow press (the composer's choice).
- Leaves the arrows alone with a modifier, during IME composition, with text selected, on a read-only or disabled
  field, on number, email and password inputs, and while a popup is open on the field (`aria-expanded="true"`, or
  `data-open` on a textarea). Direction never flips in right-to-left text.
- `write(value, details)` gets `{ reason: 'input-history', source, direction, index, count, draft }`; return
  false or `details.cancel()` to refuse a step (the key then reaches the browser). The caret goes to the end, again
  after a framework re-render.
- `announce: true` reads "Earlier message 2 of 5" and "Back to your draft" (`messages` overrides). Silent by
  default: keyboard steps play no feedback cue.
- `step(direction)` for a button or an agent, `reset`, `clear`, `entries`, `position`, `destroy`.
- `useInputHistory({ value | defaultValue, onValueChange, ...options })` returns `{ value, setValue, onKeyDown,
  push, reset, inputProps, history }`; typing reports `reason: 'input'`.
- Every option is read when it is used, in the core and the hook: a new `recall`, `announce`, `messages`, `entries`,
  `keyOf` or `isEmpty` applies to the next key, a new `limit` or `dedupe` to the next push. A new `persist.key` (one
  composer history per agent) reads that key's log on the next key and writes there on the next push
  (`inputHistoryLive.test.tsx`).

## Locale: `toLocale`, `userLocale`, `pageLocale`, `localeOf`

- `toLocale(tag)` repairs `en_US`, `en-US@posix` and `de_DE.UTF-8@euro` into tags `Intl` accepts, else
  undefined. Linear in the input; tags over 255 characters are refused.
- `userLocale()` takes the first of `navigator.languages` that `Intl` accepts (an unusable first entry falls
  through), else `navigator.language`. Undefined on the server.
- `pageLocale(el)` reads the nearest usable `lang`; an unusable one defers to the next ancestor, and `lang=""`
  (unknown) stops at the person's language.
- `localeOf(option, el)`: a component's own locale, else the page's, else `en-US`.

## Field hints: `inputHints`, `inputHintProps`

`inputHints(kind, { enter })` returns DOM-spelled attributes (`inputmode`, `enterkeyhint`, `autocomplete`,
`autocapitalize`, `autocorrect`, `spellcheck`) for a part's `attrs`; `inputHintProps` spells them as React props.
Kinds: `search`, `command` (the Ask bar: Return says go, no autofill, no spelling marks), `message`, `email`, `tel`,
`url`, `one-time-code`, `numeric`, `decimal`, `name`, `username`, `current-password`, `new-password`,
`postal-code`, `code` (an exact token, like a hex color).

## Re-exported here

`isComposing` (kernel), `isTypeaheadKey` and `labelOf` (focus), so text code finds them in one place.

## Checks

- `checkPattern(root, 'switch')`: `present`, `name`, `state`, `references`, `focusable`, `space-toggles`,
  `disabled-stays`, `readonly-stays` (APG switch). Native `<input type="checkbox" switch>` counts.
- `checkPattern(root, 'checkbox')`: the same rules (a mixed checkbox may take three presses), plus `native-state`
  (a native checkbox's `aria-checked` agrees with its own state) and `group-name` (APG checkbox).
- The kit `Switch` and `Checkbox` pass both (`testing/__tests__/controlPatterns.test.tsx`).
- Demo: `#/tune/sdk`, "Text matching, input history and Enter".

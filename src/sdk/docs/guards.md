# Guards: what they protect and what to do when one fails

**Never edit a guard file to pass a check.** Fix the code, or stop and report the failing check, with its message, to
the person who asked for the work.

A guard is a test or a lint rule that keeps the product's design rules true across the whole tree. A guard that you can
pass by editing it protects nothing, so the repo checks the guards themselves. A new, correct file needs no edit to any
guard file: no list entry, no registration, no ratchet line. When a guard fails on correct code, that is a defect in the
guard: report it.

## The guards

| Guard | Protects | Run it (from repo root) |
| :--- | :--- | :--- |
| Design-rule tests: the `SOURCE_SCAN_GUARDS` of `vitest.config.ts` | One design rule each (card gaps, table treatment, hover cards, ...) | `npx vitest run --project design-guards` and the render guards under `npx vitest run --project dom` (the fast loop) |
| Unused files and dependencies (`knip.config.js`) | Retired modules leave the tree instead of going unreached | `npm run check:unused` |
| `acc/no-hand-rolled-behavior` (`eslint-rules/no-hand-rolled-behavior.cjs`) | Behaviors an owner provides are not written again by hand | `npx eslint <files>` |
| The exemption check (`scripts/check-guard-exemptions.cjs`) | The guards above: their lists, their code, their expectations, the lint ratchets, and repo-rule `eslint-disable` counts | `node scripts/check-guard-exemptions.cjs` |
| `acc/layer-boundaries` with `eslint-rules/cross-feature-ratchet.json` | The import layers and feature boundaries | `npx eslint <files>` |
| `checkPattern` and `checkTreatment` (`src/sdk/testing/`) | The rendered behavior and look of a pattern, in your component's test | `npx vitest run <your test>` |

Iterate with `npx vitest run --project design-guards` (the source-scan guards) and the render guards under `npx vitest run --project dom`. They miss the guards that live beside their owners (`dialogActions`, `layerBoundaries`, `oneToastOwner`, ...), so prove a change with every guard file of the exemption snapshot: `npx vitest run $(node -p "Object.keys(require('./eslint-rules/guard-exemptions.snapshot.json').files).join(' ')")`. `npm run check` stays the done check.

## When `no-hand-rolled-behavior` fails

The message names what you wrote, the owner to use and its docs page. Read that page and use the owner. The table below
is generated from the rule's `CHECKS`, so the page and the messages always name the same owner and page
(`node eslint-rules/no-hand-rolled-behavior.cjs --write-docs` writes it; a test fails when they differ).

<!-- generated from CHECKS in eslint-rules/no-hand-rolled-behavior.cjs: node eslint-rules/no-hand-rolled-behavior.cjs --write-docs -->

| Check | You wrote | Use | Read |
| :--- | :--- | :--- | :--- |
| `role-menu` | `role="menu"`, `menubar`, `menuitem`, `menuitemcheckbox`, `menuitemradio` | the kit Menu (`src/ui/menu/Menu.tsx`, `MenuItem`, documented in `src/ui/menu/README.md`) or `MoreMenu`; a value picker is a select, not a menu | `popups.md` |
| `role-listbox` | `role="listbox"`, `option`, `combobox` | the select pattern (`Select` in `src/sdk/patterns/select/Select.tsx`; in product code `PillSelect` or `RangeMenu`), or `useListbox` / `createListbox` from the SDK | `patterns-select.md` |
| `role-tabs` | `role="tablist"`, `tab` | `SubTabs` (`src/platform/shared/SubTabs.tsx`) for page tabs, `TabStrip` for the canvas strip, or `useRovingFocus` | `focus.md` |
| `role-dialog` | `role="dialog"`, `alertdialog`, a native `<dialog>` | the kit `Dialog` or `Sheet` (`src/ui/overlays/`), built on `dialogPreset` and `createModal`; a hover card is `HoverCard` | `popups.md` |
| `role-tooltip` | `role="tooltip"` | the kit `Tooltip` (`src/ui/tooltip/Tooltip.tsx`), or the hover card pattern (`HoverCard`) for a card | `patterns-hover-card.md` |
| `role-slider` | `role="slider"` | the kit `Slider` (`src/ui/switches-controls/Slider.tsx`), or `Split` / `useResize` for a resize edge | `direct-manipulation.md` |
| `role-grid` | `role="grid"`, `treegrid` | the table pattern (`src/sdk/patterns/table/`), or `useGridFocus` for a grid of cards | `patterns-table.md` |
| `role-table` | `role="table"`, `row`, `rowgroup`, `columnheader`, `rowheader`, `cell`, `gridcell` on an element | the table pattern (`src/sdk/patterns/table/`, `Table` from `src/sdk/index.ts`) | `patterns-table.md` |
| `role-tree` | `role="tree"`, `treeitem` | the SDK tree behaviors (`treeKeyAction`, `treeFocusTarget`) | `trees.md` |
| `role-toolbar` | `role="toolbar"` | `ChipGroup` (`src/ui/foundation/chips/ChipGroup.tsx`) or `useRovingFocus` | `focus.md` |
| `focusable-separator` | `role="separator"` with `tabIndex` or `aria-valuenow` (a resize edge) | the split pattern (`Split` in `src/sdk/patterns/split/Split.tsx`) for two panes, or `useResize` / `createResize` from the SDK for one edge | `patterns-split.md` |
| `arrow-keys` | A key handler that tests arrow keys, Home or End (also through a constant, `startsWith('Arrow')` or `keyCode`) | `useRovingFocus` (one Tab stop, arrows, Home, End, typeahead) or `useGridFocus` for two dimensions | `focus.md` |
| `global-listener` | A `keydown`, `keyup`, pointer, mouse or touch listener on `window` or `document` (or an alias of them) | `bindShortcuts` for keys, `usePopup` / `bindLayer` for outside-press dismiss, `useDrag` / `bindDrag` or `useResize` for a pointer drag | `platform.md` |
| `focus-trap` | A Tab key loop over focusable elements (a focus trap) | the kit `Dialog` or `Sheet`, or `createModal` / `trapFocus` from the SDK | `popups.md` |
| `web-storage` | `localStorage` or `sessionStorage`, also as a computed member of `window` | `readStored` / `writeStored` (`src/platform/storage/webStorage.ts`), `createStoredState`, `persistedChoice`, or the SDK's `createLocalStorage` / `createSessionStorage` (none of them throw) | `platform.md` |
| `raw-table` | A raw `<table>`, also through a tag constant or `createElement` | the table pattern (`src/sdk/patterns/table/`, `Table` from `src/sdk/index.ts`) | `patterns-table.md` |

<!-- end of generated table -->

The rule reads one step past a literal: a role, a key, an event name or a storage key through a same-file constant, an
object of constants, a condition or a string concatenation; a key read kept in a variable or taken by destructuring
(`const { key: k } = e`); `e['key']` and `keyCode`; `startsWith('Arrow')` and a regex test of the key; an alias of
`window` or `document`; a computed member of the window (`window['local' + 'Storage']`); a role in an object spread into
an element; `setAttribute('role', ...)`; a native `<dialog>`; a table tag through a constant (`const T = 'table'; <T>`)
or `createElement`.

What the rule does not flag:

- For each check, its owner files and folders (`owners` in the rule's `CHECKS`): the kit owners, each pattern file
  that owns the behavior, and the SDK modules that implement it (the key handling in `core/focus/`, `core/lists/` and
  the other behavior folders, the listeners in `core/popups/`, storage in `core/preferences/`). Nothing else under
  `src/sdk/` is exempt: a new file in a pattern folder, the gallery, the docs or a new `react/` hook is linted like
  product code.
- Tests, copy files, a `typeof localStorage` test, a listener on an element, Escape and Enter.
- A `role` prop on a component imported from an owner (`<MenuItem role="menuitemradio">` configures the owner).
- The role an SDK behavior leaves to its caller: `useRovingFocus` or `createRovingFocus` for a toolbar or tab list,
  `useListbox` for a listbox, the tree behaviors for a tree, `useGridFocus` for a grid and its rows and cells,
  `useResize` for a slider or separator. The file imports the behavior from the SDK and calls it. A menu is always the
  kit `Menu`, whatever behavior it uses.
- The tables inside agent-written markdown (`MarkdownLite`).

The code that existed when the rule landed is listed in `eslint-rules/hand-rolled-ratchet.json`, as a count per file
and check. A count may fall, never rise. A file that is not listed fails on its first use. So:

- In a new file, use the owner. There is no other way to pass.
- In a listed file, do not add a site. When you move a site onto its owner, shrink the ratchet with `--write-ratchet`
  and lock it in with `--prune`.
- An `eslint-disable` comment for a repo rule (`acc/...`) is counted, and fails the exemption check.

## When the exemption check fails

`node scripts/check-guard-exemptions.cjs` compares the guards with `eslint-rules/guard-exemptions.snapshot.json`. It
reads them with the TypeScript compiler, so formatting does not matter. It fails on these acts:

| Act | Example | What to do |
| :--- | :--- | :--- |
| A new entry in a guard's exemption, allow-list or census list, by any spelling | `'features/x/MyGrid.tsx': 'KPI tiles'` in `NOT_COLUMNS`; `[].concat('x.tsx')`; `MAP[k] = v` after the list | Remove it. Build the screen on the owner the guard asks for. |
| A changed line in what a guard computes: a test's code, a module-level statement, an import | `.filter((f) => !f.rel.includes('probe'))`; `offenders.length = 0;` before the `expect`; `if (false) { expect(...) }`; an early `return`; `vi.mock(...)`; `expect(list.splice(0))` (an expectation that writes is no expectation); a new import | Restore it. A guard passed by weakening it proves nothing. |
| A new test that changes state the other tests read | `it('warm up', () => { SOURCES.splice(0); })` | Remove it. A new test may only read and assert. |
| A guard names a new file outside its lists | `if (rel === 'features/x/MyTable.tsx') continue;` | Remove it. |
| A changed vocabulary list (banned classes, the props a guard reads), in either direction | A class removed from a `BANNED` list | Restore it. |
| A removed or changed expectation, test title or pattern in a guard | An `expect(...)` deleted or loosened | Restore it. |
| A skipped guard test, by any spelling | `it.skip`, `it['skip']`, `.only`, `.todo`, `xit`, `describe.skipIf` | Remove the skip. |
| A higher count in a lint ratchet, or a new `eslint-disable` or inline config comment for a repo rule | A file added to `hand-rolled-ratchet.json`; `/* eslint acc/no-inline-user-copy: off */` | Move the code onto the owner. |
| A hand edit of the snapshot | An entry pushed into a list in the JSON | Restore it. The snapshot carries a digest of itself. |
| A deleted guard file | | Restore it, or use `--update --reason` in a PR that intentionally retires the guard. |

A list may shrink, and a guard may gain expectations: a new `expect` added to a test, or a new test that only reads
and asserts, passes. To lock in a shrink: `node scripts/check-guard-exemptions.cjs --prune` (it refuses when anything
grew). A new guard file or a new list is reported as a note and recorded by `--prune`.

## Deliberate changes to guards and design rules

Design rule files, guard helpers, ordinary component tests, pattern contracts, and test/lint
configs are not hashed in the snapshot. They are edited through normal git code review:

- **Design rule files** are the design spec. Agents do not silently edit them to work
  around a failing check; when a change intentionally updates a design rule or marks a retired component `(retired)`,
  edit the rule file in the PR and ask the product designer to review.
- **Deliberate guard or ratchet updates** are owner-neutral: any contributor can accept an intentional guard edit,
  retirement, or ratchet update by recording a clear reason in the snapshot log and putting the PR through normal code
  review:

```sh
node scripts/check-guard-exemptions.cjs --update --reason "Why this guard change is intentional"
```

To accept only specific paths (leaving other pending guard edits visible):

```sh
node scripts/check-guard-exemptions.cjs --update --only <path> --reason "Why this change is intentional" --weaker-ok
```

`--update` requires a non-empty `--reason` and records the git author (`git config user.name`), date, reason, and each
accepted change in `eslint-rules/guard-exemptions.snapshot.json` so reviewers see the exact change in the diff.
`--keep <path>` leaves that file's pending change unaccepted while recording the rest.

**A coding agent never weakens a guard, grows an exemption list, or runs `--update` or `--write-ratchet` just to make
a failing check pass.** Fix the code, or stop and report the failing check with its message. Only run `--update` when
the task explicitly calls for modifying, retiring, or pruning a guard.

## No registration for a new file

- **Census guards are owner-based.** A host that uses the owner needs no entry: a hover card through `HoverCard` or the
  kit hover owners, a `MetricReadout` from `platform/metrics/readout`, a card grid with the owner's gap
  (`ACC_CARD_GAP`) or through `TileGroup`, `MetricGrid` or `ConnectedColumns`. A grid of form fields or of figures
  inside one card is no card grid and needs nothing (`cardGridSites.ts`).
- **What is left.** Two cards side by side that are a gallery of separate objects, not columns of one subject, have no
  owner yet: that is a design call. Stop and ask; do not add the file to `NOT_COLUMNS` or `CARD_GALLERIES`.

## What the static guards do not catch

The guards read source text and syntax trees. They close each bypass class they name, and some classes stay open. A
static guard is one layer; rendered checks, code review, and design QA are the others.

| Class | Why a source check misses it | What closes it |
| :--- | :--- | :--- |
| A value computed at run time (a role, key or class from data, a prop, a fetch) | The value does not exist in the source | `checkPattern` and `checkTreatment` on the rendered component in its test |
| A value one module away (a role or class constant imported from another file) | The rule resolves same-file names only | The same rendered checks; review |
| A widget split across files (a hook here, the element there) | Each file alone looks clean | `checkPattern`; review |
| Text shrunk by a parent's transform | The scale and the text sit on different elements | The rendered type floor (computed size times the transform) |
| A trigger label for a value picker passed through several components | The guard follows one component and its props | `checkPattern(trigger, 'select')` in the picker's test; review |
| An unjustified `--update` or machinery edit | Anyone with a shell can run `--update` or edit configs | Code review on the PR diff (the snapshot log lists every accepted change and reason) |
| A key listener through `el.getRootNode().addEventListener` or another object that holds the window, or an outside-press listener on `document` (`click`, `focusin`) | `global-listener` reads `window`, `document`, a bare `addEventListener` or `onkeydown`, and key, pointer, mouse and touch events only | `checkPattern` (Escape, outside press) in the widget's test; review |
| An arrow key read through a helper in another file, a helper's return value, a `let` written later, `slice`, `Map.get` or a `some` callback | `arrow-keys` follows a key read through direct names, a few string methods and the parameters of same-file helpers the key is passed to | `checkPattern` on the list; review |
| A role on an element exempted by a call to an SDK behavior that does not bind that element (a dead `useGridFocus(...)`) | The rule checks that the file calls the behavior, not that the element receives its result | `checkPattern` on the element; review |
| A role on a local name that shadows an imported owner (`const Ul = 'ul'`), from a function's return, or joined from parts | The owner exemption goes by name, and `strings()` folds no call | `checkPattern`; review |
| A widget with no ARIA role: a `popover` attribute menu, an `aria-modal` panel with no `role`, a records table of CSS-grid rows | The rule is driven by roles and tags | `checkPattern(..., 'menu' / 'dialog')` and `checkTreatment(..., tableTreatment)` in the screen's test; review |
| Equal cards in a `flex` row, in CSS `columns-N`, or in a grid whose column class comes through a variable | `cardGridSites.ts` reads `grid-cols-`, `grid-flow-col` and `gridTemplateColumns` | `checkTreatment(..., tileGroupTreatment)`; review |
| A value picker built on a kit `Menu` whose trigger shows a second state, or on a `MoreMenu` with radio items | `valuePickerOnMenu` reads `MenuItem` rows and the compared variable only | `checkPattern(trigger, 'select')`; review |
| A live region of your own (`role="status"`, `aria-live`) away from the window's bottom edge | No rule reads `role="status"` or `aria-live`; `oneToastOwner` reads only a float pinned to the bottom | Review; the toast page (`patterns-toast.md`) |
| Web Storage through `Reflect.get`, a computed destructuring key, `document.cookie` or `indexedDB` | `web-storage` reads the storage names | Review |
| A row menu in a table `cell` through a component from another file | The check follows same-file components only | `checkPattern(body, 'menu')`; review |
| A dialog footer no test can draw (an inline dialog, or one that renders nothing alone): a label built at run time, buttons from another component, or actions computed in a function | `dialogActions.test.tsx` reads such a footer from source: kit `Button` tags, literal variants and sizes, string constants as labels | The dialog's own test with `dialogFooterFaults`; review |
| An expectation that writes through a computed or borrowed call: `expect(list['splice'](0))`, `Array.prototype.splice.call(list, 0)`, `[].splice.apply(list, [0])`, `Reflect.apply([].splice, list, [0])` | The exemption check sees a mutator only as a plain member name on a named value (`list.splice(0)`) | Review of every changed expectation in a guard file |
| A new guard file | The exemption check reports a new guard file as a note, recorded by `--prune` | Review of each `--prune` and `--update` |
| A hand edge marked with any `data-sdk-*` attribute beside an owner, and a hand table beside `Table` | `checkTreatment`'s copy check trusts any `data-sdk-` attribute; `tableTreatment` names no `copy` selector | Review |

## Regenerate the baselines

```sh
node eslint-rules/no-hand-rolled-behavior.cjs --write-ratchet
node scripts/check-guard-exemptions.cjs --update --reason "Explain the intentional baseline update"
```

`--write-ratchet` refuses a raised count; pass `--allow-growth --reason "<why>"` only for an intentional change
reviewed in git.

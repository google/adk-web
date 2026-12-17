# Kit Menu on the ACC UI SDK (`src/ui/menu/`)

The kit `Menu`, `MenuItem` and their popouts run on the SDK's behaviors (lane P01). The public props did not change,
and nothing looks different: the four menus in the gate below render the same pixels before and after. This page is
for agents who build or change a menu.

## When to use it

A menu runs actions: Rename, Delete, New session, Open, Copy link. It may also hold view options beside those actions
(a density toggle, a sort order in an overflow menu), as `menuitemcheckbox` or `menuitemradio` rows. Use `Menu` for
every floating menu of actions in ACC: an overflow menu (`MoreMenu`), the gear menu, a header filter, a hover menu.
Give it `anchorEl`, `open` and `onClose`, and render `MenuItem` rows inside. Use the embedded variant (no `anchorEl`)
only for a list of rows that sits in the page.

## Not for a value picker

A control that shows its current value and opens a list to change it is a select, not a menu. Never build it on
`Menu`, even with `selectionType="single"` rows. A value picker pops a listbox (`aria-haspopup="listbox"`), keeps focus
on its trigger, and passes `checkPattern(trigger, 'select')`. Use the owner for its kind:

| The picker | Owner | Import |
| :--- | :--- | :--- |
| A header or filter pill (environment, dataset, sort, version) | `PillSelect` | `src/platform/shared/PillSelect.tsx` |
| A time range | `RangeMenu` | `src/platform/shared/RangeMenu.tsx` |
| A field in a dialog or form | `FormSelectField` | `src/platform/shared/fields.tsx` |
| A field in a settings panel | `SettingsSelectField` | `src/ui/shared/SettingsFields.tsx` |
| Several values in one field | `MultiSelectField` | `src/ui/shared/MultiSelectField.tsx` |
| A text field whose options are `MenuItem` children | `TextField` | `src/ui/text-fields/TextField.tsx` |
| Anything else that shows and picks a value | `Select` | `src/sdk/patterns/select/Select.tsx` |

All of them run on one behavior (`useSelect`, `src/sdk/react/useSelect.ts`) and draw one popup with this folder's pieces
(`SelectPopup.tsx`: the menu's surface, motion, `MenuItem` rows and the 20px check), so a select looks like the menus
beside it. Read `src/sdk/docs/patterns-select.md`.

## What the menu does for you

| Behavior | How | SDK piece |
| :--- | :--- | :--- |
| One Tab stop; ArrowUp and ArrowDown (wrapping), Home, End | The rows a caller rendered are found in the DOM and joined to one roving group; the stop is written as `tabindex` | `createRovingFocus` through `menuRoving.ts` |
| Typeahead | Printable keys on a row, 500 ms pause, repeated letter cycles, case and accents folded, hidden glyph text skipped | `createTypeahead` (in `createRovingFocus`) |
| Opens on the selected row | `data-selected="true"` (a `MenuItem` with `selected`) is preferred, else the first row; a plain `focus()`, so a far row scrolls into view | `focusEdge('preferred')` |
| Escape | The menu is an SDK layer: Escape goes to the topmost layer only, marked handled (a kit Dialog under it stays open) | `useLayer` (`bindLayer`) |
| Tab | Tab on a row closes the menu; focus goes back to the trigger first, so the browser's Tab moves on from there. Tab from the trigger of an open menu that took no focus closes it too. A field in the menu keeps its Tab | `createFocusReturn` |
| Focus return | As the exit starts, when a key pressed in this opening closed it (Escape, Enter or Space on a row, ArrowLeft out of a popout) or a click with no pointer did (a screen reader's activation, Voice Control). A pointer, timer or scroll close leaves focus alone, however recent a key press elsewhere was, so the trigger's tooltip or hover card never pops under the pointer | `createFocusReturn`, `sourceOf` |
| Trigger wiring | While open, a trigger that lacks them gets `aria-haspopup="menu"`, `aria-expanded="true"`, `aria-controls`, and the menu gets `aria-labelledby` (the trigger gets an id if it has none). Attributes the caller manages are left alone; all are removed on close | Menu |
| Roles | In a floating menu a `MenuItem` is `menuitem`, `menuitemradio` (`selectionType="single"`), or `menuitemcheckbox` (`selectionType="multi"`, `trailingSwitch`), with `aria-checked`; a popout row has `aria-haspopup`, `aria-expanded`, `aria-controls`. A caller's own `role` and `aria-*` win. Outside a floating menu, and in a `Menu role="dialog"` (a form floated in the menu's surface), a row stays a button and the trigger is told it opens a dialog | `MenuItemRoleContext` |
| Popouts by keyboard | ArrowRight, Enter or Space opens a popout row's menu with focus on its first row; ArrowLeft or Escape closes it back to its row; right to left swaps the arrows; Tab closes the whole chain. A popout the pointer opened takes no focus (it stays in the parent's rows or search field) | Menu, MenuItem |
| Search | Tab picks only a row the person highlighted, and Shift+Tab picks nothing (review XH-12); Enter with words typed and no highlight picks the first match. The field stands above the menu: `role="menu"` and the menu's name sit on the rows' element, and the field is a `combobox` that controls it (a menu owns only menu items and groups). Focus stays in the field; the arrows move a highlight that the field names with `aria-activedescendant`. While the field shows, no row is a Tab stop, and Tab from the field closes the menu and moves on from the trigger (a highlighted row is picked on the way out). "No results" is a status after the menu, not inside it. Every `MenuItem` row has its own stable id, so the highlight never names a row by an index that moves | Menu, `MenuSearchField` |
| Presence | The surface carries `data-state` (`open`, then `closing` while it fades), and leaves the accessibility tree and the Tab order (`inert`) at once; the layer stops hearing keys at `closing` | `usePresence` (`exit: 'external'`, ended by framer-motion's `onExitComplete`) |
| Direction | The portaled surface takes its anchor's direction (`dir="rtl"` on an app container reaches it), so its rows and popout keys follow the trigger | `isRTL` |
| Frame | surface-bright, the 12px float corner, the themed elevation glow. A call site never sets a corner or a shadow (`menuFrame.test.ts` fails it) | Menu |
| Focus never falls to the page | A focused row that a pick removes hands focus to the row that now stands there | `menuRoving.ts` |

Every key path skips input method composition (`isComposing`). Disabled rows (`disabled`, `aria-disabled="true"`,
`data-disabled`) are skipped by the arrows and typeahead.

## Example

```tsx
// Imports: `Menu` from `src/ui/menu/Menu.tsx`, `MenuItem` from `src/ui/menu/MenuItem.tsx`; the words from your copy
// file (`src/copy/*.ts`). The trigger names an action set ("More actions"), never a current value.
const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
const [open, setOpen] = useState(false);
<>
  <button ref={setAnchor} type="button" onClick={() => setOpen((v) => !v)}>{LABEL}</button>
  <Menu anchorEl={anchor} open={open} onClose={() => setOpen(false)}>
    <MenuItem headline={RENAME} onClick={() => { rename(); setOpen(false); }} />
    <MenuItem headline={DUPLICATE} onClick={() => { duplicate(); setOpen(false); }} />
    <MenuItem headline={MOVE_TO} subMenuType="popout" subMenuContent={<MoveRows />} />
  </Menu>
</>
```

You no longer need to return focus by hand in `onClose`, to wire `aria-expanded` or `aria-controls`, to add a Tab
handler, or to set `role` on a `MenuItem`. Callers that still do keep working. Never write your own
`role="menuitem…"` buttons: the lint rule `acc/no-hand-rolled-behavior` rejects them.

## Options that change the keys

- `disableKeyboardNav`: the owner handles every key but Escape (`NavRailPopoutRow`'s popout). The menu joins the layer
  stack and takes the Escapes pressed inside it: they reach no layer beneath, and the menu calls `onClose` (the popout
  puts focus back on its row there), so an owner needs no Escape listener. An Escape pressed elsewhere (focus in the
  parent Settings menu while a hover popout is open) goes on to the layer beneath. The menu adds no arrows, typeahead
  or Tab close: the owner's keys are the only others (`NavRailPopoutRow` gives each option its own Tab stop and keeps
  the slider's arrows). `onPlaced` tells the owner when the menu has its place on screen, the moment to move focus in.
- A form in a floating menu (fields, then Save and Cancel): the menu opens on the first field when it comes before the
  first row, its plain buttons stay in the Tab order (beside fields a plain `button` is a form control, not a row), and
  Tab from a field moves on. Mark any other non-row control `data-menu-control`.
- `disableAutoFocus`: a hover menu that takes no focus. ArrowDown from outside moves to its first row, ArrowUp to its
  last, while it is the topmost layer.
- The embedded variant keeps the page's Tab order and gains the arrows, Home, End and typeahead. It hears only an Escape
  pressed inside it that nobody handled.

## Edge cases covered (tests in `__tests__/menuPattern.test.tsx`, `__tests__/menuRoving.test.tsx`, `__tests__/menuReview.test.tsx`)

- Rows that arrive after the menu opened (a wrapper that loads its rows) join the group, and take the focus the opening
  could not give unless the person moved focus elsewhere meanwhile (review m3).
- The backdrop's panels belong to the menu's layer: a press on one closes the menu and no SDK layer beneath it.
- A forwarded React 19 callback ref gets its cleanup on detach, never a call with null (review m8).
- An inline style write that shows or hides nothing (a sub-list's height on every frame) rescans no rows (review m6).
- A trigger that re-rendered as a new element is found again by its id.
- An SDK layer opened inside a menu takes Escape alone; the menu stays open.
- A popout closes before its menu on Escape.
- Reduced motion: no `closing` phase, focus still returns.
- No layer and no key listener remain after 50 open and close cycles.
- A control nested in a row (the drawn multi-pick box) is not a stop: the box is `inert` in a menu.
- One test per case in `menuReview.test.tsx`: Escape
  from the parent while a `disableKeyboardNav` popout is open (B1), rows in a `role="dialog"` menu (B2), the inert
  leaving surface (M1), no focus return after a key press elsewhere (M2), a form in a menu (M3), `dir` on an app
  container (m1), Tab from the trigger of a menu that took no focus (m5), unique row
  ids and an owned highlight in search mode (XF-03), an assistive click, a hover popout and the inline Escape (XF-08).
- `__tests__/menuWave3.test.tsx`: the search field above the menu, m3, m6, m8, the backdrop in the
  layer, Escape through the layer for a `disableKeyboardNav` menu.
- Not covered yet: a menu whose rows are all disabled keeps focus on its trigger (conformance `menu.focus-in` on the
  playground More with no session).

## Header filters

Every table's column filter is one owner, `ui/shared/table/HeaderFilter.tsx` (`FilterHead` in a header, `HeaderFilter`
for an adapter). The fleet tables' `FleetHeaderFilter` is a thin adapter over it with unchanged props, so every header
filter has one funnel, one 240px menu of 36px `menuitemcheckbox` rows (count, then the check in its slot), labeled
groups (`groups`, each a `role="group"` named by its label row), one Clear row, and one applied-filter hover card (the
hover slot's 100ms grace, width from its words up to 320px). The kit Menu returns focus after a key close; the filter
only keeps the returned focus from opening its card. A form filter (`formFilter`, a number or a date range) holds
fields, so its float is no menu: it is the SDK popover (`popoverPreset`, a non-modal dialog named "<label> filter") in
the menu's frame (`MENU_FLOAT_BASE`) and place (`menuPlacement` under the whole header). Focus moves to its first field;
Tab past the last field closes it and moves on from the funnel; Escape closes it with focus back on the funnel
(`headerFilterForm.test.tsx`). `headerFilter.test.tsx` fails a second owner.

## Value pickers that left this menu

`MenuDeprecated.tsx` is gone: its last caller, the `TextField` with options, is a select now. The
settings, form and multi-pick fields moved off `Menu` onto the select at the same time. Two value pickers still open
`Menu` and wait for their owners: the rows-per-page picker in `ui/data-display/DataTable.tsx` and the base experiment
picker in `features/evals/experiments/ExperimentResults.tsx` (`ExperimentMenu` with `selected`).

## Checks

- `checkPattern(document.body, 'menu', { run, trigger })` passes on the kit Menu (`menuPattern.test.tsx`).
- `checkPattern(trigger, 'select')` passes on every kit value picker (`src/sdk/patterns/select/__tests__/kitPickers.test.tsx`).

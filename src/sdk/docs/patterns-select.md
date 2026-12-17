# Pattern: select

One owner for every control that shows its current value and lets a person pick one value (or several) from a list:
a time range, an environment, a dataset, a sort order, a version, a run. The trigger is a `combobox` that pops a
`listbox` of `option`s (the APG select-only combobox). Focus stays on the trigger while the arrows move, and the popup
is drawn with the kit menu's surface and rows, so a select looks like the menus beside it.

## Select or menu: the one sentence

Use a select when the control shows a value and a pick changes that value; use a menu (`MoreMenu`, the kit `Menu`)
when its rows run actions (Rename, Delete, New session, Open), even if one row is checked.

## The one import

```ts
import { Select } from '../../sdk/patterns/select/Select.tsx';
```

Also exported from `src/sdk/index.ts`. Product code in `src/platform`, `src/features` and `src/archetypes` may import
it. First look for the owner of your picker's kind; each one runs on this select:

| The picker | Owner | Import |
| :--- | :--- | :--- |
| A header or filter pill (environment, dataset, sort, version) | `PillSelect` (`EnvPicker`, `EnvFilter` for environments) | `src/platform/shared/PillSelect.tsx` |
| A time range | `RangeMenu` | `src/platform/shared/RangeMenu.tsx` |
| A trace or graph run | `RunPicker` | `src/platform/shared/RunPicker.tsx` |
| A field in a dialog or form | `FormSelectField` | `src/platform/shared/fields.tsx` |
| A field in a settings panel | `SettingsSelectField` | `src/ui/shared/SettingsFields.tsx` |
| Several values in one field | `MultiSelectField` | `src/ui/shared/MultiSelectField.tsx` |
| A text field whose options are `MenuItem` children | `TextField` | `src/ui/text-fields/TextField.tsx` |
| Anything else that shows and picks a value | `Select` | `src/sdk/patterns/select/Select.tsx` |

## Example

The example is a file in `src/features/<feature>/` and compiles as written
(`src/sdk/docs/__tests__/docsExamples.test.ts`). Its words come from the gallery's demo copy so that it compiles: take
yours from your own `src/copy/` file.

A header picker on a page: its owner is `PillSelect`, passed to `PageFrame`'s `environment` or `controls`:

```tsx
import React from 'react';
import { PillSelect } from '../../platform/shared/PillSelect.tsx';
import { SDK_DEMO_SELECT_ENV_LABEL } from '../../copy/sdkSelect.ts';

interface Env {
  id: string;
  name: string;
}

export const EnvironmentPill: React.FC<{ envs: readonly Env[]; env: string; onEnv: (id: string) => void }> = ({
  envs,
  env,
  onEnv,
}) => (
  <PillSelect
    id="acc-monitoring-env"
    label={SDK_DEMO_SELECT_ENV_LABEL}
    compact // a header picker: the label alone, opening from the end edge
    icon="layers"
    value={env}
    onChange={onEnv}
    options={envs.map((e) => ({ value: e.id, label: e.name }))}
  />
);
```

A picker that no owner above covers draws its trigger through `Select` (here the quiet pill, to show the slots). Only
the owners above draw a drop arrow (`arrow_drop_down`): a design guard test fails any other
file that draws one, so a picker that needs the arrow uses or extends one of them.

```tsx
import React from 'react';
import { Select, SELECT_ALIGN_END } from '../../sdk/patterns/select/Select.tsx';
import { ACC_QUIET_BUTTON } from '../../ui/shared/calm/calm.ts';
import { cn } from '../../lib/utils.ts';
import { SDK_DEMO_SELECT_ENV_LABEL } from '../../copy/sdkSelect.ts';

interface Env {
  id: string;
  name: string;
  where: string;
  live: boolean;
}

export const EnvironmentPicker: React.FC<{ envs: readonly Env[]; env: string; onEnv: (id: string) => void }> = ({
  envs,
  env,
  onEnv,
}) => (
  <Select
    id="acc-monitoring-env"
    label={SDK_DEMO_SELECT_ENV_LABEL} // the trigger is named "Environment: Production"
    value={env}
    options={envs.map((e) => ({ value: e.id, label: e.name, supporting: e.where, disabled: !e.live }))}
    onValueChange={onEnv} // called only when the value changes
    placement={SELECT_ALIGN_END}
    renderTrigger={(trigger) => (
      <button {...trigger.props({ className: cn(ACC_QUIET_BUTTON, trigger.open && 'after:bg-ui-state-pressed') })}>
        {trigger.valueText}
      </button>
    )}
  />
);
```

- `renderTrigger` draws the trigger with the kit piece the screen uses (the quiet pill, the bordered pill, the filled
  field). Spread `trigger.props(...)` on a `<button>`: it adds the role, `aria-haspopup="listbox"`,
  `aria-expanded`, `aria-controls`, `aria-activedescendant`, the id and the keys. Your own props win and your
  handlers run first.
- The name: by default `label: value` in `aria-label`. A trigger that shows its label as text (the filled field) passes
  `'aria-labelledby': '<label id> <value id>'` instead. A form label outside the trigger: pass its id as `labelledBy`
  too, so the listbox is named by it.
- Several values: `multiple`, `value` an array, `onValueChange(values)`. Space and Enter toggle and the popup stays
  open; `trigger.valueText` reads "3 selected".
- `name` puts the value in a hidden form input (one per value).
- `search: { query, onQueryChange, matched? }` with `searchPlaceholder`: the kit search field on top of the popup. Focus
  moves into it on open and goes back to the trigger on close. The field keeps letters, Space, Home and End; the list
  takes the arrows, Enter, Tab and Escape. Enter with words typed and no highlight picks the first match. The trigger
  is then a button with `aria-haspopup="listbox"` (the field is the combobox). `matched: true` when a server already
  filtered.
- `trigger.props({ ref })`: your ref and the select's both get the trigger.
- Look options, all named: `placement` (`SELECT_ALIGN_START`, `SELECT_ALIGN_END`, or kit origins), `rowInset` (rows'
  fill edges on the trigger's text), `matchWidth` (a field's options), `maxVisibleItems` (`8.5`),
  `hideSelectedBackground` (quiet header pickers), `supportingMaxLines`, `width="wide"` (at least 240px).
- Options: `{ value, label, supporting?, icon?, leading?, disabled?, reason?, group?, divider?, rowAttrs? }`. A
  disabled option shows and is skipped by the arrows; `reason` is its tooltip and its description.
- The field and header owners (`SettingsSelectField`, `FormSelectField`, `PillSelect`, `RangeMenu`) take the same two
  on an option, `disabled` and `reason`, both off by default, with the same meaning: pass them there, never a
  hand-built row or a second field.

## Keys and pointer

| Input | Closed | Open |
| :--- | :--- | :--- |
| ArrowDown, ArrowUp, Enter, Space | open on the selected option | arrows move (they wrap); Enter or Space pick and close (multiple: toggle, stay open) |
| Home, End | open on the first or last enabled option | move to the first or last enabled option |
| A letter | open on the next option after the value that starts with it; a letter no option starts with does nothing, so a page shortcut still runs | move to the next option that starts with it |
| Escape | | close, no pick, focus stays on the trigger |
| Tab | | pick the highlighted option, close, move on |
| Alt+ArrowUp | | pick and close |
| A press on the trigger | open (the rows show the pointer's hover only) | close |
| A press on an option | | pick and close (multiple: toggle); focus stays on the trigger |
| A press outside | | close, no pick; the press does not reach the page under it, as the kit menu's backdrop did |

## What you get

| Part | Treatment | Contract |
| :--- | :--- | :--- |
| Trigger | yours (the kit piece); `role="combobox"`, `aria-haspopup="listbox"`, `aria-expanded` | `selectTriggerTreatment` |
| Popup | the kit menu surface: 8px padding, the medium corner token, the float glow, at least 112px wide, the menu layer | `selectPopupTreatment` (variant `popup`) |
| Rows | kit `MenuItem`: 36px, Body S, the small corner; the selected row on surface-dim unless `hideSelectedBackground` | `selectPopupTreatment` |
| Check | the kit 20px `check` in ink (multiple: the kit checkbox, inert) | optional part `check` |
| Placement | the kit Menu's numbers (`menuPlacement`: 6px gap, 8px window margin, flip, cap) | |

`selectKitParity.test.tsx` holds the popup's classes equal to the kit Menu's, token for token.

## Checks

- `checkPattern(trigger, 'select', { run })`, with or without a search field: `present`, `name`, `closed-state`,
  `tab-stop`, `opens` (on the selected option), `options`, `focus-stays`, `arrow-keys` (disabled skipped), `home-end`,
  `typeahead`, `escape-closes` (no pick, focus kept), `enter-commits` (pick, close, focus kept; it puts the first value
  back), `focus-kept`. Pass `activate: false` to leave out the pick.
- With `search`, pass the same trigger (the button; the search field is the combobox): `opens` presses Enter and wants
  focus in the field, `text-keys` wants letters, Space, Home and End left to the field, and `escape-closes` and
  `enter-commits` want focus back on the trigger. `home-end` and `typeahead` report skip.
- `checkPattern(document.body, 'combobox')` passes on a select too; `checkPattern(listbox, 'listbox')` passes on the
  open popup (skip `listbox/space-selects`: Space picks and closes).
- `checkTreatment(trigger, selectTriggerTreatment)`; `checkTreatment(document.body, selectPopupTreatment)` while open.
- Conformance: `node conformance.cjs --only pattern=select`.

## Never hand-build these

- A `role="combobox"`, `"listbox"` or `"option"` of your own, or a button that opens the kit `Menu` to pick a value.
- A key handler for arrows, Home, End, Escape or typeahead on a picker; a focus return after a pick.
- A native `<select>` (a design guard keeps the one that is left).

## Kit owners

The behavior is `useSelect` in the React tier (`src/sdk/react/useSelect.ts`) and the popup is the kit's
`SelectPopup` (`src/ui/menu/SelectPopup.tsx`), so the kit's own pickers in `src/ui` use them under the layer rule:
`SettingsSelectField` (and `FormSelectField` through it), `MultiSelectField` and the `TextField` with options. Their
props did not change and they look as before; they are comboboxes that pop a listbox now
(`__tests__/kitPickers.test.tsx`). `Select.tsx` re-exports both, so the pattern's one import still holds.

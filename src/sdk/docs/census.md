# Census (`testing/census.ts`)

The rendered census measures what a page is built from, on the live DOM. Use it to measure migration onto the SDK
and to catch drift: hand-rolled controls that come back, pattern roots that disappear, checks that start to fail.
Browser-safe: it runs in jsdom under Vitest and in a real page (import it from the dev server). No Node API.

## When to use it

- Before and after a migration lane: take a census of the same page twice and compare them with `diffCensus`.
- In a test for a page or a pattern: assert coverage, no `census/owned-role` conflict, no treatment failure.
- In a harness or a browser console: `census(document)` gives JSON that a scoreboard can store.

Use `checkPattern` (`docs/testing.md`) to prove one widget. Use the census to count a whole page and to run the
right check on every pattern root in it.

## API

```ts
// In a browser page on the dev server (or a Playwright `page.evaluate`):
const { census, formatCensus } = await import('/src/sdk/testing/census.ts');
const result = await census(document, { checks: 'widgets' });
console.log(formatCensus(result));

// In a React test, with contracts collected by glob:
const contracts = contractsFrom(import.meta.glob('/src/sdk/patterns/*/treatment.ts', { eager: true }));
const result = await census(document, { run: (step) => act(step), contracts });
expect(result.treatments.flatMap((t) => t.failures)).toEqual([]);
```

| Export | Does |
| :--- | :--- |
| `census(root, options)` | The full census of a `Document` or an `Element`, as a promise of JSON. Treatments run first (read-only), then pattern checks (they press keys). Focus goes back to where it was. |
| `censusCounts(root, options)` | The same counts without `checkPattern` and `checkTreatment`: synchronous, presses nothing. |
| `diffCensus(before, after)` | Migration and drift between two censuses of one page: coverage, per-role SDK and hand-rolled deltas, pattern roots added and removed, failures added and fixed, new hand-rolled controls, `regressed`. |
| `formatCensus(result)` | A short text report for a test message or a terminal. |
| `contractsFrom(modules)` | Collects every exported treatment contract from module records, such as an `import.meta.glob` result. |
| `interactiveRoleOf(el)`, `nativeRoleOf(el)` | The role the census counts an element under, and whether it comes from native semantics. |

### Options

| Option | Default | Effect |
| :--- | :--- | :--- |
| `checks` | `'patterns'` | `'patterns'`: `checkPattern` on each `data-sdk-pattern` root that has a rule set. `'widgets'`: also on each shown container with an explicit role that has a rule set (SDK or hand-rolled). `false`: no pattern check. |
| `ruleSets` | none | The rule set for a pattern name that is not one (`{ 'view-switcher': 'toolbar' }`); `false` turns its check off. |
| `contracts` | none | Treatment contracts, a list or a record; matched to roots by `contract.pattern`. |
| `run` | direct | Wraps each key press and wait, like `(step) => act(step)`. |
| `activate` | `false` | Whether checks may activate an item. Off by default, so a census never runs an action. |
| `skip` | none | Rule ids left out of every check. |
| `limit` | `25` | Samples kept per list; the rest is counted in `omitted`. |
| `includeHidden` | `false` | Count elements nobody meets as well. |
| `frames` | `true` | Walk into same-origin iframes. Open shadow roots are always walked. |
| `targetSize` | `24` | The minimum target size in CSS px (WCAG 2.2 SC 2.5.8), or `false`. |

### The JSON

- `totals`: `interactive`, `sdk` (carries `data-sdk-part`), `other` (hand-rolled), `coverage` (`sdk / interactive`,
  3 places), `disabled`, `hidden`, `parts`, `patterns`, `focusableWithoutRole`.
- `roles[role]`: `total`, `sdk`, `other`, `native`, `disabled`, and `samples` of the hand-rolled ones (`where`, a CSS
  `path`, the enclosing `pattern`), with `omitted`.
- `parts[name]`: shown elements per `data-sdk-part` value. `patterns[name]`: `count`, `roots`, `ruleSet`, `contract`.
- `checks[]`: one per checked root: `name`, `ruleSet`, `source` (`pattern` or `role`), `sdk`, `root`, `passed`,
  `counts` (pass, fail, skip), `failures`.
- `treatments[]`: one per pattern root that has a contract: `pattern`, `root`, `passed`, `counts`, `failures`.
- `targets`: `size`, `measured`, `checked`, `small`, `exempt`, `samples`. `conflicts[]`: misplaced roles.
- Every problem is `{ rule, message, where, path, expected?, actual?, source? }`: a treatment failure carries the
  fact's expected value, the value found and its `why`; a pattern failure carries the APG source from its message.
- No element references and no timestamp, so the same page gives the same JSON and two runs compare cleanly.
  Paths cross a shadow root with ` >>> ` and an iframe with ` |> `.

## What counts as interactive

- Explicit widget roles (`button`, `checkbox`, `gridcell`, `link`, `menuitem*`, `option`, `radio`, `scrollbar`,
  `searchbox`, `slider`, `spinbutton`, `switch`, `tab`, `textbox`, `treeitem`, and `separator` when it takes focus),
  composite roles (`combobox`, `grid`, `listbox`, `menu`, `menubar`, `radiogroup`, `tablist`, `toolbar`, `tree`,
  `treegrid`) and `dialog`, `alertdialog`.
- Native semantics per HTML-AAM: `button`, `a[href]`, `area[href]`, `textarea`, `select` (combobox, or listbox with
  `multiple` or `size > 1`), the first `summary` of a `details`, `dialog`, the `input` types (not `hidden`), and an
  editing host (`contenteditable`; a nested host is not counted twice).
- `role="none"` or `presentation` on an element that takes focus is ignored (ARIA presentational conflict
  resolution). Other roles with `tabindex >= 0` go to `focusableWithoutRole`.

## Edge cases it covers

- Elements nobody meets are left out and counted as `hidden`: `hidden`, `aria-hidden="true"`, `inert`, `display:
  none` or `visibility: hidden` on it or an ancestor, and a presence exit (`data-state="closing"`). A scoped census
  of a subtree inside a hidden ancestor counts that subtree as hidden.
- A shadow host renders only its slotted light children; unslotted ones are skipped.
- A listbox a combobox owns (`aria-controls`, `aria-owns`) is checked through the combobox, not twice. Native
  containers (`select`) are never checked by `checkPattern`: the browser owns their keys.
- A pattern root whose name is not a rule set falls back to its explicit role (`role="radiogroup"` runs
  `radio-group`). A check that throws becomes a `census/check-threw` failure, never an exception.
- Targets: where there is no layout (jsdom) nothing is judged (`measured: false`). A native control counts with its
  largest label. WCAG 2.5.8 exceptions: an inline link in a sentence, and a small target whose 24px circle meets no
  other target or small target's circle. Disabled controls are not judged.
- Misplaced roles: `census/owned-role` for a role a container does not own, naming the role to use inside a menu
  (a checkbox in a menu asks for `menuitemcheckbox`); `census/nested-interactive` for a control inside a button,
  link, option, tab, treeitem or menu item.

## Its checks

`src/sdk/testing/__tests__/census.test.tsx` (jsdom), and in a real browser a probe that imports this module from the
dev server and runs it on the SDK gallery (`#/tune/sdk`) and on the sample fleet Home (`/sample/`).

## Differences from UI SDK

UI SDK has no census. Its testing kit checks one widget at a time and finds widgets by `data-slot`. Here the census
reads `data-sdk-part` and `data-sdk-pattern` across a whole page, so migration and drift are numbers from day one.

# ACC UI SDK

One in-repo package for everyone who builds an ACC surface (an agent type under `src/archetypes/`, an extension
tab, a page). It gives four things: headless, accessible, tested **behaviors**; ACC's hardened visual **patterns**
with ACC's design treatments by default; **checks** that prove a control or pattern is built properly; and **docs**
written for coding agents (`docs/index.md`). Vocabulary and behavior model credit: `NOTICE.md`.

## Tiers

| Folder | Holds | May import |
| :--- | :--- | :--- |
| `core/` | Framework-free behaviors: no React, JSX, Tailwind or DOM access at import time. One helper per module. | `core/`, `src/copy/sdk*.ts` |
| `sound/` | Gesture feedback (`Feedback.cue`); takes over `src/ui/shared/gestureSound.ts` | `core/`, `src/copy/sdk*.ts` |
| `react/` | Hooks and bindings over core | `core/`, `sound/`, `src/copy/sdk*.ts` |
| `testing/` | `checkPattern`, `checkTreatment`, key input. Runs in jsdom and in a browser; no Node API. | `core/`, `src/copy/sdk*.ts` |
| `patterns/` | Styled ACC pattern owners | lower tiers, `src/ui/`, `src/copy*`, `src/styles/`, framer-motion |
| `index.ts` | The facade: core, react, patterns | the same as `patterns/` |
| `gallery/` | Dev-only demo page, `#/tune/sdk` (out of the hub bundle) | everything above |
| `docs/` | Docs for agents | (Markdown) |

- `core`, `sound`, `react`, `testing` sit **below the kit**: `src/ui/**` may import them; they never import `src/ui`.
- `patterns` and `index.ts` sit **above the kit and below `src/platform`**: never `hub`, `platform`, `features`,
  `archetypes` or `app`. `src/ui` never imports them. Production code never imports `gallery` or `testing`.
- `acc/layer-boundaries` enforces all of this (tests in `src/__tests__/layerBoundaries.test.ts`).
  `src/sdk/` is in `ARCHETYPE_KIT`, minus `gallery/` and `testing/`.

## Behavior convention

A behavior is one file in `core/<family>/`, named after its helper (`rovingFocus.ts` exports `createRovingFocus`).

- **Shapes.** `create<Thing>(context, options)` for state that lives with a primitive, returning an object of
  methods. `bind<Thing>(el, options)` for work on one element, returning its cleanup. Plain functions for pure
  helpers (`stepFor`, `labelOf`). `use<Thing>` is the React hook in `react/`, never in core.
- **Exports.** The factory, `<Thing>Options`, the return type `<Thing>`, and the item, move or details types it
  hands back. No default exports. The family `index.ts` re-exports them.
- **Context.** A behavior takes the smallest slice it needs, usually `{ store, onDestroy }`, so it works inside a
  primitive and inside a hook. It writes only the state key its caller names (`key: 'focused'`).
- **Options.** A rule that can change is a function (`orientation: () => 'vertical'`), read when needed. A fixed
  setting is a value (`remember: true`). Item rules take the item (`disabled: (item) => boolean`).
- **Methods and handlers.** Verbs (`focus`, `check`). Event handlers take the event and the element and return
  what happened (`keydown(event, el) => RovingMove | undefined`); the caller decides what the move means.
- **Attribute getters.** Pure functions of state (`tabIndex(state, item)`), so a part's `attrs` may call them.
- **Cleanup.** `bind` returns a cleanup; subscriptions register with `context.onDestroy`.
- **Names.** Keep UI SDK's helper name when the behavior is equivalent. `create*` stateful,
  `bind*` element-bound, `*Attrs` attribute helpers, `is*` predicates, `*Message` announcement defaults.
- **Controlled and uncontrolled.** `value` / `defaultValue` / `onValueChange(value, details)` (same for `open`,
  `checked`). The primitive lists `controlled` keys and maps them in `sync`; `createChange` calls the callback, then
  writes only when the key is uncontrolled and nobody called `details.cancel()`.
- **Change versus commit.** `change` on every step (each drag move); `commit` once when the interaction ends
  (`on<Key>Commit`, reports only). Actions that aren't state use `dispatch` (`onDelete`, cancelable).
- **Reasons and source.** Use `ReasonVocabulary` when a reason fits. `details.source` comes from `sourceOf(event)`;
  an agent bridge passes `source: 'agent'`. Source feeds analytics, focus choices and feedback, never availability.
- **Ids.** Instance ids come from `useStableId` (selector-safe). Part ids are `<instance>-<part>[-<idPart(key)>]`;
  build references from `part.id`. An author's own `id` wins and references follow it: build them with
  `partId(part, key?)`, never from `instanceId`.
- **RTL.** Read `isRTL(el)` at event time. No provider.
- **Reduced motion.** `reducedMotionOf(options.feedback)`; presence skips `closing` when it is on.
- **IME.** Every key path returns early on `isComposing(event)`. `definePrimitive` already filters `keydown`,
  `keyup` and `input` handlers; typeahead uses `isTypeaheadKey`.
- **Feedback.** Every behavior with a gesture takes `feedback?: Feedback` and calls `cueOf(feedback, { phase,
  target, source })` at `trigger`, `nudge`, `rest`, `cancel`. Keyboard and programmatic moves are silent by default.
  Core never plays sound or reads a preference; `sound/` supplies `cue`, `react/` passes the user's setting.
- **Presence.** Anything that comes and goes uses `createPresence`: `open`, `closing` while the exit plays,
  `closed` at unmount. A layer stops hearing dismissals at `closing`, focus returns at `closing`, and the checker
  reads `closing` as closed. Reopening during an exit keeps the same element mounted: open-time work (focusing the
  first item) must not wait for a mount (the exemplar runs it on bind *and* on a microtask after the change).
- **Announcements.** Every string a behavior announces is a `messages` option whose defaults live in the family's
  copy file `src/copy/sdk<Family>.ts`, imported directly (never the `src/copy.ts` barrel). Core never writes
  user copy inline. Developer messages (warnings, check results) are not copy.
- **Dev checks.** `sdkWarn` warns once; `setSdkStrict(true)` turns warnings into errors in tests.

## Primitives (`core/kernel/primitive.ts`)

`definePrimitive({ name, state, controlled?, sync?, live?, api, parts })` defines a component once. `parts(part)`
returns named parts built with `part({ props: propsOf<P>(), role, focus, press, keys, attrs, state, present, live,
on, bind })`. The role decides required fields (`focus` for focusable roles, `press` for activating roles, `keys`
for key-driven roles); `definePrimitive` checks them when the module loads and throws. Attributes use DOM spelling
(`tabindex`, `aria-*`, `data-*`); `role` goes in `role`, never `attrs`. Every part carries `data-sdk-part`
(`<name>` on `root`, `<name>-<part>` on others). `live` keys never re-render: parts follow them through `live`
(written straight to the element). Kept from UI SDK: `present`, `bind`, `live` (merged with `direct`). Dropped,
because React is the only renderer: option kinds, `selects`, `connect`, `asleep`, `label`, `commits`, `agent`
(the agent bridge, `core/agent/`, brings its own key).

## React binding (`react/`)

- `usePrimitive(primitive, options, { id? })` returns `{ api, state, instance, part, props }`.
  `part(name, { key, props }, userProps)` gives `{ props, state, present }`; spread `props`, skip the element when
  `present` is false. New options apply after commit; a controlled value shows in the same render (`preview`).
- Each part's ref is stable per name and key, so `bind` runs once per element. Destroy waits a microtask
  (`useDestroyOnUnmount`), so StrictMode keeps the instance.
- `mergeProps`: the user's handler runs first, and its `preventDefault()` skips ours; `className` joins; `style`
  merges; other user props win. Pass your own ref in user props as a stable callback (a ref object passed into
  `props()` during render trips `react-hooks/refs`). `composeRefs` composes refs outside render.
- Core handlers get the native event and the element; their `preventDefault` and `stopPropagation` reach React's
  synthetic event. `focusin`/`focusout` map to `onFocus`/`onBlur` (`REACT_EVENT_PROPS`).
- A behavior hook keeps its core objects in one `useState(() => createKit(options))`, applies fresh options in a
  layout effect (`kit.setOptions`), and never reads a ref during render. `useRovingFocus` is the exemplar.

## Pattern convention (`patterns/<name>/`)

- One folder per pattern: `<Name>.tsx` (the owner), `treatment.ts` (its contract), tests in `__tests__/`; its demo
  is `gallery/demos/<name>.demo.tsx`.
- The root carries `data-sdk-pattern="<name>"`; every part `data-sdk-part="<name>-<part>"`, so a rendered census,
  the testing kit and an agent bridge find it.
- Tokens only (`ui-*` colors, the radius and type classes, kit constants such as `ACC_GROUP_GAP`), as complete
  static Tailwind strings. No `className` or `style` escape hatch: variants are named props.
- ACC's design treatments are the default (seams, drag physics, gesture sound, hover cards), taken from the kit's owners.
  Copy from `src/copy*`. framer-motion is allowed here and only here.

## Testing convention

- Every behavior ships unit tests beside it in `__tests__/`: pure logic as `*.test.ts` (Vitest `unit` project,
  node), DOM work as `*.test.tsx` (`dom` project, jsdom). Run `npx vitest run src/sdk`.
- Where a WAI-ARIA pattern applies, ship its rule set: one file `testing/patterns/<name>.ts` exporting `pattern`
  (`locate` plus rules with ids and APG sources); `checkPattern` finds it by glob. `testing/patterns/menu.ts` is
  the exemplar. `checkPattern(root, name, { run })` returns a report (`id`, `status`, `pass`, `message`,
  `element`); `throwOnFailure` throws. Pass `run: (step) => act(step)` in React tests.
- Every pattern ships a treatment contract (`TreatmentContract`: measurable facts per part, each with `why`) and a
  test calling `checkTreatment`. CSS facts run in a real browser; class and attribute facts run anywhere.
- Prove a demo in a real browser too: the testing modules load as ES modules from the dev server
  (`await import('/src/sdk/testing/index.ts')`), so `checkPattern` runs on the gallery page.

## Docs convention

`docs/index.md` is the agent entry: what to read for which task. One page per family (`docs/<family>.md`): when to
use it, the API with one example, the edge cases it covers, its checks. Update it in the same change as the code.

## Add a behavior

1. Check UI SDK for an equivalent helper and its documented edge cases; keep its name when the behavior matches, then
   write original code.
2. Create `core/<family>/<helper>.ts` (+ `index.ts` for a new family) and its tests.
3. Strings it announces go in `src/copy/sdk<Family>.ts` with a `messages` option.
4. Add `react/use<Thing>.ts` when a component needs it without a primitive.
5. Add `gallery/demos/<helper>.demo.tsx` exporting `demo`; add `testing/patterns/<name>.ts` if an APG pattern fits.
6. Write `docs/<family>.md` and run the checks below.

## Add a pattern

1. Find the kit owner it replaces; keep its treatment, move its values into the pattern or reuse kit constants.
2. Create `patterns/<name>/<Name>.tsx` on SDK behaviors, with the data attributes, and `treatment.ts`.
3. Add its demo, its `checkTreatment` test, and `checkPattern` if it is interactive.

## Shared files

`core/index.ts`, `react/index.ts`, `index.ts` and `patterns/index.ts` are the facade: a new family, hook or pattern
needs its export line there. `src/copy.ts`, the lint rules and `vitest.config.ts` are shared by the whole UI. Registries for demos and pattern checks
are globs, so a new demo or rule set needs no shared edit.

## Checks

From `ui/`: `npx tsc --noEmit -p .`, `npx eslint src/sdk`, `npx vitest run src/sdk`. Never the full suite.

## Differences from UI SDK

| Area | UI SDK | Here |
| :--- | :--- | :--- |
| Parts | `slots(slot)`, `data-slot` | `parts(part)`, `data-sdk-part`; patterns add `data-sdk-pattern` |
| Role duties | compile-time | checked at define time (throws); types stay simple |
| Attributes | DOM names, five renderers | DOM names in core, translated by one React binding |
| `createTypeahead` | `createTypeahead(timeout)` returns a callable | `createTypeahead({ timeout })` returns `{ search, reset, active, query }` |
| `createRovingFocus` | `slot` option, binds via part | no `slot`; adds `skipDisabled`, `order` + `reveal` (virtual lists), `typeahead`, neighbor focus on removal |
| `bindLayer` | returns cleanup | adds `trigger` (nesting), `active` (presence), `dismissible`, `closeOnFocusOut`; foreign-modal guard |
| Presence | `animateIn` / `animateOut` on attributes | `createPresence` phases shared by layers, focus return and checks |
| Focus return | inside popups | `createFocusReturn`: id, `data-sdk-return`, fallback, ancestor chain |
| `checkPattern` | throws | returns a report per rule; `throwOnFailure`; `run` wraps steps in `act` |
| `css()` | returns a style string | returns declarations; React gets a style object |
| Option kinds, `selects`, `asleep` | present | dropped (React only) |

## Improvements over UI SDK

- Exit-aware presence: dismissals, focus return and checks agree on `closing` versus `closed`.
- `feedback` on every gesture behavior (sound cue, reduced motion), silent for keyboard moves.
- Focus return survives a removed or re-rendered trigger.
- IME guard on every key path, including roving keys (UI SDK guards Escape and text only).
- All announcements come from copy files (`src/copy/sdk*.ts`); `src/sdk/` is in `no-inline-user-copy` scope.
- Stable data attributes on every part and pattern root, for census, checks and an agent bridge.
- Escape coexists with the kit during migration: window capture plus `preventDefault`, a guard for a kit modal
  above the layer, and `data-sdk-own-escape` for content that uses Escape itself.
- `press` handles Enter and Space on non-native elements, so a `div` part activates like a button.
- Selector-safe ids from `useStableId` (React 19's `useId` output contains characters CSS must escape).
- Glob registries for demos and pattern checks, so a new demo or rule set needs no shared edit.
- Treatment contracts make design's visual rules checkable per pattern part.
- Tier rules in ESLint keep core framework-free and below the kit.

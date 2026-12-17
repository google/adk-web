# Popups and layers (`core/popups/`)

Use this family for anything that floats over the page or opens from a trigger: a dialog, an alert dialog, a popover,
a tooltip, a hover card, a non-modal side panel. Build it on `createPopup` with a preset (or `usePopup` in React).
Do not hand-build a focus trap, an Escape listener, an outside-press listener, a hover timer or `aria-hidden` on a
card: the presets carry them, and `checkPattern` checks them.

## The one import (React)

```tsx
import { usePopup } from '../react/usePopup.ts';
import { tooltipPreset } from '../core/popups/presets.ts';

const tip = usePopup(tooltipPreset);
<button type="button" {...tip.props('trigger')} aria-label={PIN}>{glyph}</button>
{tip.mounted && createPortal(<div {...tip.props('content')} className={TIP}>{PIN_HINT}</div>, document.body)}
```

Render the content (and `backdrop`, `viewport`) only while `mounted`: it stays mounted through its exit (`data-state`
reads `closing`). Pass the preset as a module-level value; the first one wins for the component's life.

Your own `id` on any part is kept, and every reference to it follows: pass it as the third argument,
`props('content', {}, { id: 'rename-dialog' })`. The trigger's `aria-controls`, `aria-describedby` and `aria-details`
and the content's `aria-labelledby` and `aria-describedby` are built with the kernel's `partId`, never from the
instance id. An author's own `aria-labelledby` or `aria-describedby` on the content (a dialog named by a heading
outside it, with no `title` part) or on a hover card's trigger wins and is never removed. On a tooltip trigger, the
author's `aria-describedby` replaces the tip's id today (the merge does not join id lists yet); give the trigger its
name with `aria-label` instead.

A controlled popup (`open` from the app: a menu item or a row action flips it) works like a pressed one: the content
mounts on the render where `open` turns true, focus moves in, and on close it goes back to what had focus when `open`
turned true (read during that render, before a child's `autoFocus`). A controller's `open()` returns focus to where the
person was. A change the owner refuses (a controlled `open` it keeps, `details.cancel()`) touches neither the hover
slot nor focus return.

A dialog example that follows the product canon: no close X (Cancel in the footer closes it), the float glow on the
panel, a tonal confirm beside a text Cancel. Copy `gallery/demos/dialog.demo.tsx`, not an older kit dialog.

## Presets

| Preset | Content role | Opens | Modal | Trigger wiring | Focus | Dismissal | ACC owner it reproduces |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `popoverPreset` | `dialog` | press | no | `aria-haspopup="dialog"`, `aria-expanded`, `aria-controls` | moves in; back on close; Tab past the end goes on after the trigger | Escape, outside press, focus out | kit popovers |
| `dialogPreset` | `dialog` | press | yes | as popover | moves in (first control, else the content); back on close | Escape, press on the scrim | `ui/overlays/Dialog.tsx`, `Sheet.tsx` |
| `alertDialogPreset` | `alertdialog` | press | yes | as popover | as dialog; mark the least destructive answer `data-sdk-autofocus` | Escape only | kit confirms |
| `tooltipPreset` | `tooltip` | hover, keyboard focus | no | `aria-describedby` while open | never takes focus | takes no pointer; leaves in the same frame as the pointer leaves the trigger; Escape; a press on the trigger | `ui/tooltip/Tooltip.tsx` |
| `hoverCardPreset` | `dialog` (non-modal) | hover, keyboard focus | no | `aria-details` (and `aria-describedby` at its description) | stays on the trigger; Tab goes in | 100ms grace, then a 100ms fade; Escape; focus out | `ui/shared/calm/hoverCard.tsx` |
| `sidePanelPreset` | `dialog` (non-modal) | press | no | as popover | moves in; back on close | Escape with focus inside only; never outside presses | the studio frame side panel |

A preset is a plain value (`PopupPreset`): copy one and change a field for a variant (`{ ...tooltipPreset, name:
'tooltip-cursor', placement: () => tooltipPlacement({ cursor: true }) }`). `definePopup(preset)` returns its primitive.

A preset may set `consumeOutsidePress: true`: a press outside closes the popup and goes no further (the column header
under the pointer does not sort), as a kit menu's backdrop does, while the popup stays non-modal. The header filter's
form float uses it.

## `createPopup(context, { preset })` in a primitive

```ts
const popover = definePrimitive({
  name: 'filter-popover',
  state: popupState,                                         // open, phase, titled, described, exit
  sync: (o: PopupOptions) => (o.open === undefined ? {} : { open: o.open }),
  api: (context) => createPopup(context, { preset: popoverPreset }),
  parts: popupSlots,                                         // or popupTrigger(part), popupContent(part), ...
});
```

Options (`PopupOptions`): `open` / `defaultOpen` / `onOpenChange(open, details)` (reasons: `trigger-press`,
`trigger-hover`, `trigger-focus`, `close-press`, `escape-key`, `outside-press`, `focus-out`, `window-blur`, `tab-key`,
`pointer-leave`, `handoff`, `scroll`, `imperative`), `onOpenChangeComplete`, `disabled`, `dismissible` with
`onDismissAttempt`, `modal`, `placement` (merged over the preset's), `initialFocus`, `finalFocus`, `openDelay`,
`closeDelay`, `hoverable` (overrides the preset's bridge; see decision 1), `exit` (`css` or `external` for
framer-motion, which calls `api.presence.done()`), `feedback`, `controller`.

The api (`Popup`): `isOpen()`, `open(reason?)`, `close(reason?)`, `toggle()`, `setOpen(open, reason?, event?)`,
`modal()`, `hoverable()`, `presence`. A controller: `createController<PopupControllerMethods>()` passed as
`controller` opens and closes it from a shortcut, an agent or a test. A controller passed after mount, or swapped for
another, is attached then, and the one it replaced lets go.

### Parts (`popupSlots.ts`)

| Part | What it writes | Notes |
| :--- | :--- | :--- |
| `trigger` | `id`, `data-state`, the preset's wiring | role `button` for press presets; a hover trigger keeps its own element (a button or a link) |
| `content` | the role, `tabindex="-1"` (not on a tooltip), `aria-modal`, `aria-labelledby` (title), `aria-describedby` (description), `data-sdk-preset`, `data-exit`, presence attributes; `pointer-events: none` on a plain tooltip | joins the layer stack, holds the modal effects, is placed beside the trigger when the preset places it (whichever of the two binds last) |
| `title` | `id` | names the content; render it as a heading |
| `description` | `id` | describes the content; a hover card's describes its trigger |
| `close` | role `button` | closes with `close-press`; give several a `key` |
| `arrow` | `aria-hidden` | placed along the edge facing the trigger (`--sdk-arrow-offset`) |
| `backdrop` | `aria-hidden`, presence attributes | a press on it is a press outside the content |
| `viewport` | `data-state` | centres a dialog; a press on it, outside the content, dismisses |

Style the exit with `data-[state=closing]:...` and skip the transition with `data-[exit=instant]:transition-none`.
The content is placed in its bind, before the first paint. A trigger with no box (jsdom, a hidden trigger) leaves it
unplaced but visible.

## ACC's hover rules (`hover.ts`)

`ACC_HOVER_TIMING`: open at once (0ms), `grace` 100ms, `exit` fade 100ms, `glide` 120ms, `warm` 320ms; curve
`ACC_HOVER_EASE`. These are the kit's numbers (`ui/shared/calm/hover.ts`).

- One hover surface on the page: tooltips (uncontrolled and controlled,
  such as sparkline skims and row-focus truncation tips), hover cards and hover menus all share one slot (`claimHover`).
  Opening one takes the previous surface down in the same frame (`handoff`), including any fading hover card, even when
  a tooltip's trigger sits inside the open card's anchor container (a Key metrics card's footer, grip or sparkline).
  Only a tooltip on a control mounted inside the portaled hover surface itself (`holdsHoverTarget` checks `holder.el()`
  alone) keeps that dialog alive so its control remains clickable. Check rendered pages with `activeHoverSurfaces` and
  `hoverExclusivityFaults` (`core/popups/hover.ts`); `checkPattern` runs it on `'tooltip'` and `'hovercard'`.
- Glide: while one shows, or within 320ms of one leaving, the next glides from where the last one showed when the two
  are neighbours (`glideFrom`, Web Animations on `translate`, none under reduced motion).
- A scroll or a resize takes the surface down at once and the slot goes cold; after a scroll an arrival waits until
  the pointer really moves (`isHoverQuiet`, `whenPointerMoves`).
- Exits: a hover card fades only when the pointer left (`fade-on-leave`); Escape, a press, a hand-off or a scroll are
  instant. A tooltip is always instant.
- Keyboard focus opens a hover preset; focus from a pointer press does not; focus coming back to the trigger after
  Escape does not reopen it.
- `createHoverIntent` is the per-popup timer; `insideBridge(point, triggerRect, popupRect)` is the bridge test: the
  corridor from the trigger's edge that faces the popup to the popup. The strip beside the trigger is outside it, so a
  sideways leave closes at once even when the popup is wider than its trigger, and so does a leave out of the edge
  away from the popup. A crossing also ends when the pointer leaves the window, the window blurs, or the pointer rests
  in the gap longer than the slot stays warm (320ms).
- Focus that drops to nothing from inside a hover card under a resting pointer (an action that disabled itself) does not
  close it: the pointer decides.
- A hover menu (the kit Menu's `instant`) keeps its menu behavior from the kit Menu; its owner claims the same slot
  with `claimHover` and glides it in with `glideFrom`, as `useAccHoverMenu` does with the kit's slot today.
- One slot, not two: the kit's slot (`ui/shared/calm/hover.ts`) and the kit tooltips
  (`ui/tooltip/tooltipWarmth.ts`) call `claimHover`, `releaseHover` and `forgetHover`, so a kit hover card, a kit
  tooltip and an SDK popup take each other down. The kit keeps only its frames' exit marks and glide origin, and its
  quiet state after a scroll (`hoverQuiet.ts`) delegates here.

## Decision 1: tooltips follow the product canon, not WCAG 1.4.13 "hoverable"

The product chose its tooltip canon (Design spec: "Once I have started to hover away,
they should not be there anymore"). `tooltipPreset` does what the kit Tooltip does:

- **No pointer.** A plain tip carries `pointer-events: none` (the content part writes it), so the pointer never rests
  on it.
- **Instant leave.** The tip leaves in the same frame as the pointer leaves its trigger, in every direction, with no
  grace, no bridge and no fade. It never waits beside the trigger.
- **Dismissable and persistent.** Escape closes it without moving focus; no timer closes it while the pointer or focus
  stays on the trigger.

So the WCAG 2.2 SC 1.4.13 "hoverable" condition fails by design: `checkPattern(trigger, 'tooltip')` reports
`tooltip/hoverable` on `tooltipPreset`, and so does the conformance rule `tooltip.hoverable`.
That failure is the product's choice, not a defect. Check ACC tooltips with
`checkPattern(trigger, 'tooltip', { skip: ['tooltip/hoverable'] })`.

The WCAG behavior stays available as an option, off by default: `usePopup(tooltipPreset, { hoverable: true })` lets the
tip take the pointer and keeps it while the pointer crosses the bridge (the corridor from the trigger's facing edge to
the tip) onto it; it passes `tooltip/hoverable`. A sideways leave still closes it at once. The canon gives only a rich
tip (no product caller today) a 100ms bridge; build one when a rich tip has a caller.

## Decision 2: hover cards reach assistive technology

Today's hover cards are `aria-hidden`, so a screen reader never meets them and the keyboard has no way into their
actions. The ARIA Authoring Practices have no hover card pattern; `hoverCardPreset` follows its non-modal dialog
guidance:

- The card is a **non-modal `dialog`** named by its title (`aria-labelledby`), never `aria-hidden` while open.
- The trigger points at it with **`aria-details`** (ARIA 1.3: extended, structured details) while it is mounted, and
  with `aria-describedby` at the card's description while open, so the summary is read with the trigger.
- **Keyboard focus on the trigger opens it** without moving focus. **Tab from the trigger moves into the card's first
  control** (it is portaled, so the page order would skip it), Shift+Tab from there comes back, and Tab past its last
  control closes it and moves on to what follows the trigger. **Escape closes it** and returns focus to the trigger,
  which does not reopen it.
- The pointer can cross onto it (the bridge plus the 100ms grace) and rest there.
- Build its anatomy from the kit's one header, body and foot (`HoverHeader`, `HoverBody`, `HoverFoot`, `HoverAction` in
  `ui/shared/calm/hoverCard.tsx`): spread `props('title')` on the header and `props('description')` on
  the body, as `gallery/demos/hoverCard.demo.tsx` does. At most two actions; the primary goes first, on the gray pill.

What a caller must supply:

1. A focusable trigger: a `button` or an `a href`, never a `span` or a `div`. Give an icon-only trigger a name.
2. A `title` part: it names the card. Without it, pass `aria-label` on the content.
3. A `description` part for the one or two sentences a screen reader should hear with the trigger (optional when the
   title says it all).
4. Real buttons or links for the card's actions; nothing else in the card takes focus.
5. A card that is supplementary: everything it says is reachable elsewhere (its page), since touch has no hover. A
   press with a touch pointer toggles it.

`checkPattern(trigger, 'hovercard')` checks every point above.

## Modal dialogs (`modal.ts`)

`createModal({ trap, inert, scrollLock })` returns `{ hold(el), held() }`; `dialogPreset` holds it from the phase
`open` to `closing`. The pieces are exported too:

- `trapFocus(el)`: Tab past the last stop goes to the first, Shift+Tab before the first to the last; focus that lands
  behind is pulled back. Only the topmost modal traps. A layer the modal opened (a menu portaled after it) and a
  persistent layer keep their own focus. The trap acts only at its two edges and Tab between them is the browser's
  own: a radio group is one stop (entered on its checked radio), and a date or time field walks its month, day and
  year with Tab before Tab leaves it (`tabEdges.ts`: at an edge, a field with inner parts keeps the key; a stand-in
  just past it, there for that one key, tells when the browser left its last part). A non-modal popover with
  `tabIntoContent` (a header filter's form) follows the same edges. At a modal's edge an open float of the focused
  control takes Tab first; pass `anchor` to `bindLayer` for a float with no press trigger.
- `inertOutside(el)`: on each level from the modal up to the body, the siblings become `inert`. Persistent layers and
  elements added later (a menu the modal opens) stay live. A sibling that holds a persistent layer (a side panel inside
  the app root) is not kept whole: the walk goes down to the persistent element and makes the siblings along its branch
  inert, so only it stays live. A persistent layer added or removed while the modal holds applies the inert again. Holders are counted. An element whose `inert` is its own
  keeps it after the release. A surface that is inert only for its exit (`data-state="closing"`) is held inert by the
  modal, and if any held element loses its `inert` while the modal holds (it reopened, its exit ended), the modal puts
  it back.
- `lockScroll(el)`: `overflow: hidden` on the root, the scrollbar's room kept as padding, counted per document; and,
  given the modal's element, every other scroll box is stopped too. ACC scrolls an inner `overflow-y-auto` box, not
  `<html>`, so a lock on `<html>` alone let the wheel scroll the page behind a dialog. While the modal holds, a wheel or
  a touch drag scrolls only a scroll box inside the modal (or a layer it opened, or a persistent layer) that can still
  move that way; a box at its end does not chain the scroll out to the page. Ctrl with the wheel (zoom) is left alone,
  and a kit Dialog above keeps its own scrolling. `lockScroll(document)` locks only the root.
- `createModal().held()` is true while any of its holds is in place; each hold releases on its own.
- Inert holders form a stack, as the traps do: only the topmost modal applies inert, so two modals in sibling subtrees
  never mark each other inert. The modal under the top one goes inert with the page and comes back when the top one
  releases. Layers a modal opened stay live when it applies again.

The kit `Dialog` and `Sheet` (`ui/overlays/`) are the owners on `dialogPreset`: they hold the trap, the inert page and
the scroll lock. Each kit Dialog names itself with its own title id (`<panel id>-title`), so a dialog over a dialog
never takes the other's name; a caller that draws its own heading passes `titleId`. `FormDialog`
(`platform/shared/fields.tsx`) passes its heading's id that way and takes `role="alertdialog"` for a destructive
question. `dialogFooterFaults(panel)` (`ui/overlays/dialogFooter.ts`) checks a rendered footer, a destructive confirm
included; `ui/overlays/dialogs/__tests__/dialogActions.test.tsx` runs it on every exported product dialog.

## Open a dialog from an action: in place

Design spec: "When this modal shows up, the background page shouldn't
change; the modal should show up on the page where it was initiated."

- The action opens the dialog from the page's own state: `useState`, then the kit `Dialog` or `FormDialog` with `open`
  and `onClose`. Never `navigate()` to open it, never a route of its own, never a page that opens a dialog by itself on
  arrival. An address may name a modal on the page it belongs to (`?deploy=1` on Deployments), read by that page.
- The page behind keeps its address, scroll, tabs, panels and an open drawer. Escape and the scrim close the dialog
  alone; focus goes back to the action. Only a commit may move on (after Create, ACC goes to the new agent's page).
- The same modal from every entry point: one component (New agent is `NewAgentDialog`), opened in place by each.
- A full-page stage on an opaque ground (the mode onboarding) is a page, not a modal.

```tsx
// File: src/features/<feature>/NewAgentAction.tsx
import React, { useState } from 'react';
import { Button } from '../../ui/foundation/Button.tsx';
import { ADK_TONAL_ON_DIALOG, FormDialog } from '../../platform/shared/fields.tsx';
import {
  SDK_DEMO_MODAL_PLACE_CANCEL,
  SDK_DEMO_MODAL_PLACE_CREATE,
  SDK_DEMO_MODAL_PLACE_HEADING,
  SDK_DEMO_MODAL_PLACE_OPEN,
  SDK_DEMO_MODAL_PLACE_TEXT,
} from '../../copy/sdkStates.ts';

/** A page action that opens its dialog over the page: no navigation on open, the page stays as it is behind the scrim. */
export const NewAgentAction: React.FC<{ onCreate: () => void }> = ({ onCreate }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button id="acc-new-agent" variant="tonal-kit" size="ui-small" onClick={() => setOpen(true)}>
        {SDK_DEMO_MODAL_PLACE_OPEN}
      </Button>
      <FormDialog
        id="acc-new-agent-dialog"
        open={open}
        onClose={() => setOpen(false)}
        title={SDK_DEMO_MODAL_PLACE_HEADING}
        lead={SDK_DEMO_MODAL_PLACE_TEXT}
        actions={
          <>
            <Button variant="on-surface" size="ui-small" onClick={() => setOpen(false)}>
              {SDK_DEMO_MODAL_PLACE_CANCEL}
            </Button>
            <Button
              variant="tonal-kit"
              size="ui-small"
              className={ADK_TONAL_ON_DIALOG}
              onClick={() => {
                setOpen(false);
                onCreate(); // only a commit may move on
              }}
            >
              {SDK_DEMO_MODAL_PLACE_CREATE}
            </Button>
          </>
        }
      />
    </>
  );
};
```

Check it with `snapshotPage(page)` before the press and `modalInPlaceFaults(snapshot)` while open and after close
(`src/sdk/testing/modalInPlace.ts`: the address, the page element, its scroll boxes and its text stay), plus
`checkPattern(document.body, 'dialog', { trigger })`. Tests: `sdk/testing/__tests__/modalInPlace.test.tsx`; a source
guard (no route hosts a modal, nothing wraps New agent into a
navigation). The gallery shows a dialog over its page: `gallery/demos/modalInPlace.demo.tsx`.

## Persistent layers (`bindPersistentLayer(el)`)

Keeps an element live over every layer: a toast region, a non-modal side panel. Modals never make it inert (opened
before or after it), focus there is never pulled back into a modal, and presses or focus in it never dismiss a layer.
An Escape with focus inside it goes only to a layer whose tree holds that focus (the side panel itself, a menu opened
from it), never to the modal under it: one Escape closes one layer. The toast takes its own Escape.
`sidePanelPreset` binds its content as one.

## `bindLayer(el, options)`

Makes an element a layer in the one stack every SDK popup shares. Returns the cleanup.

```ts
const release = bindLayer(menuEl, {
  trigger: triggerEl,                                   // inside; nests the layer under the layer it sits in
  active: () => presence.phase() === 'open',            // a closing layer hears nothing
  onDismiss: (reason, event) => close(reason, event),   // 'escape-key' | 'outside-press' | 'focus-out' | 'window-blur'
  modal: false,                                          // true: swallow the outside press, shield layers beneath
  dismissible: () => !hasUnsavedWork,                    // false: onDismissAttempt(reason, event) instead
  closeOnOutsidePress: true,                             // false: a side panel
  closeOnEscape: true,                                   // 'inside': only with focus inside its tree
});
```

- `modal`, `closeOnFocusOut`, `closeOnBlur` and `closeOnOutsidePress` may be functions, read on every event.
  `trigger` may be a function, read on every press. The parent layer is decided at bind, and again when a closing layer
  reopens (still mounted, so nothing binds it again): it goes back to the top of the stack, under the layer its
  trigger sits in now, with its open children after it. A menu closed from the page and reopened from a dialog's
  button nests under the dialog.
- A float inside a modal (a tooltip, a hover card) bound as a non-modal layer with the modal's control as `trigger` is
  the top layer: the first Escape closes it and focus stays; the next Escape closes the modal.
- Escape goes to the topmost open layer that hears it. With focus inside a layer, on the page body, or under a modal
  layer, the stack takes Escape in the window's capture phase and marks it handled, so a kit Dialog under the layer
  (which skips a handled Escape) stays open. With focus in content outside every layer under a non-modal layer (a
  field, a grid cell editor), that content hears Escape first; the layer takes it in the bubble phase only if nobody
  handled it. Content that uses Escape itself can also set `data-sdk-own-escape`. While a drag runs (`isDragging()`),
  the stack leaves Escape to the drag, so the item goes back and the dialog around it stays open.
- A kit modal (`[aria-modal="true"]` or `dialog[open]`, outside every SDK layer) shown after the top layer keeps
  Escape and presses, wherever focus is.
- A press outside a layer's tree closes it, from the top down to the first modal one; a layer closed by an earlier
  dismissal in the same press is skipped. A touch decides on its click, so a scroll never dismisses, and only the
  layers open at the touch's `pointerdown` can be dismissed by it: a layer that the same tap opened (from a
  `pointerdown` handler or a focus) stays.
- An element that belongs to a layer but sits outside its element (a full-screen backdrop that closes it on click)
  must be in its `contains`, or a press on it reads as a press outside every layer beneath and closes them too.
- If `onDismiss` closes the owner, React re-renders between window listeners of the same event. An owner `keydown`
  listener registered after the layer stack's listener is removed before it runs (seen in `NavRailPopoutRow`).
  Handle that key in the layer's own callbacks, or register the owner listener first.
- `insideLayerTree(el, node)` tells whether a node is inside a bound layer's tree (its element, trigger and nested
  layers).

## `createPresence({ open, exit, timeout, feedback })`

Phases `open`, `closing`, `closed`. `set(open)`, `bind(el)`, `done()`, `subscribe(listener)`. With `exit: 'css'`
(default) it waits a frame, then for the element's finite animations (infinite and scroll-driven ones never hold it).
The safety timeout is the longest of the computed CSS durations (iteration counts and `::backdrop` included) and the
time the running animations still have (script and subtree animations included), plus 50ms. With `exit: 'external'`
it waits for `done()` (framer-motion's `onExitComplete`). Reduced motion closes at once. `exit`, `timeout` and
`feedback` are read when each exit starts. Write `presenceAttrs(phase)` on the element: `data-state`, plus `inert` and
`aria-hidden` while closing. Reopening during the exit keeps the element mounted: run open-time work on the phase
change, not only on mount.

## `createFocusReturn({ fallback })`

`capture(trigger, { exclude })` when opening (an element inside `exclude` is refused), `restore({ within })` when the
phase leaves `open`. `within` is the layer's element or a test such as `(node) => insideLayerTree(layerEl, node)`, so
focus in a nested layer portaled elsewhere still counts as inside. It skips when focus moved outside the layer on
purpose, and then the capture is spent, so the next open records its own opener. A trigger that left the page is
found again by its `id`, its `data-sdk-return` value, the trigger of the layer it sat in (a menu row that left with its
menu stands for the menu's trigger), `fallback()`, then its nearest focusable ancestor (an inert one does not count).
A trigger whose row left at close returns focus to the same control in the row now at its place, else the row before;
with no row left, the nearest region's first stop. `focusAfterRemoval` works inside `onConfirm` with no timer.
With nothing captured (it opened from the page body), `restore` uses `fallback()` alone. A `createPopup` popup that is
destroyed while open (a caller that renders `open ? <Dialog open /> : null`) returns focus too, a task later, unless
focus moved on by then; with no target left it falls back to the modal now on top. The kit Dialog and Sheet use this
one focus return; they have no second one.

## React

- `usePopup(preset, options)` returns `usePrimitive`'s result plus `open`, `phase`, `mounted`.
- `useLayer(options)` returns a ref; flags are read fresh, and a trigger element that changes binds the layer again.
  The ref tears the layer down on `null` and on a new element as well as on React's cleanup, so a ref forwarder that
  drops the cleanup (the kit Tooltip, `HeaderIconButton`) never leaves a layer in the stack.
- `usePresence(open, options)` returns `{ phase, mounted, ref, props, done }`; its options are read fresh; its ref
  tears down the same way.
- `useFocusReturn({ open, within, fallback, restore })` reads the focused element during the render that opens the
  layer, so a layer that focuses itself on mount (`autoFocus`) never records its own element. Without `within`, focus
  always goes back when `open` turns false. `restore()` decides at close time whether focus goes back (a menu that
  returns it only after a keyboard close).
- The exemplar primitive composing layer, presence and focus return with roving focus is `gallery/demos/menuButton.ts`.
  The kit menu on these pieces is documented in `src/ui/menu/README.md`.

## Mixed mode: adopting the SDK one component at a time

Popups move onto the SDK one at a time, so SDK layers meet kit Dialogs, kit Sheets, native `<dialog>` elements and
each other. `core/popups/__tests__/mixedMode.test.tsx` holds one test per pairing, and each checks four things: Escape
closes only the top layer, a press outside closes only what it is outside of, Tab stays in the top modal, and focus
returns to the right trigger.

| Pairing | What holds |
| :--- | :--- |
| An SDK modal under a kit Dialog | the kit Dialog keeps focus, Tab, Escape and its scrim press; the SDK trap yields; focus returns to the kit trigger inside the SDK dialog |
| A kit Dialog under an SDK modal | the kit Dialog goes inert; the SDK dialog traps Tab and takes Escape (marked handled, so the kit Dialog skips it) |
| A native `<dialog>` (`showModal()`) over an SDK layer | Escape and presses in it are left alone, wherever it sits in the page |
| A kit Menu in an SDK popover in an SDK dialog | each Escape closes one layer; focus walks back trigger by trigger |
| A touch open | a tap opens and the same tap never closes; a tap outside closes |
| A reopen while closing | the same element is modal again: the page inert, focus moved in, Tab trapped |
| A layer removed while it handles an event | no error, no layer left, the stack keeps working |
| Escape with focus on the page body | the top layer only |
| An SDK layer inside a kit Sheet (`aria-modal` drawer) | the popover takes Escape and presses outside it; the drawer stays until its own turn |

A press on the kit Menu's full-screen backdrop closes the menu only: the Menu puts its backdrop
panels in its layer's `contains`, so the SDK layers under it stay.

## The kit owners on these presets

- The kit `Dialog` and `Sheet` (`ui/overlays/`) run on `usePopup(dialogPreset)`; a destructive
  question passes `role="alertdialog"` (`DeleteConfirmDialog`). A lone or confirm footer action in a kit dialog is
  `Button variant="tonal-dialog"`, and `dialogFooterFaults(panel)` (`ui/overlays/dialogFooter.ts`) checks a rendered
  footer. The phone drawer, the command bar and the onboarding stage are on the same modal behavior.
- A form in a float is a popover, never a `Menu role="dialog"`: the eval runs table's range filters
  (`ui/shared/table/HeaderFilter.tsx`) are `popoverPreset` with an owner-placed anchor (`placement: null`, then
  `position(anchor, el, menuPlacement())`), in the kit Menu's frame.

## Edge cases covered

StrictMode's second ref pass (focus still returns, one `onOpenChangeComplete`), reopening during an exit, a controlled
`open`, Escape in a field outside a popover, a kit Dialog above an SDK layer, nested layers and focus return, a modal
over a modal, a menu opened from a modal, a side panel under a modal, a scroll during hover, a hover that hands off, a
press-focus that must not open a tooltip, touch pointers (ignored by hover, a press toggles a hover card).

## Checks

The kit Menu (rows, popouts, search, header filters) is documented in `ui/src/ui/menu/README.md`.

- `checkPattern(document.body, 'dialog', { trigger })` and `'alertdialog'`: name, `aria-modal`, references, focus
  inside, the page inert, Tab wrapping, Escape with focus back (alert dialog adds its description).
- `checkPattern(trigger, 'tooltip')`: start closed; keyboard focus opens, `aria-describedby`, exposed, no focusable
  content, persistent, Escape dismisses, hover opens, hoverable, leaving closes. ACC tooltips fail `hoverable` by
  design (decision 1): pass `skip: ['tooltip/hoverable']`.
- `checkPattern(trigger, 'hovercard')`: the points of decision 2, every id reference resolving, plus hover opens,
  hoverable, leaving closes.
- `checkPattern(menubarEl, 'menubar')`: name, items, one Tab stop, ArrowLeft and ArrowRight wrapping, Home and End,
  `aria-haspopup` and `aria-expanded`, ArrowDown opens the menu with focus inside, Escape back to the item. Check each
  menu with `'menu'` too.
- `checkPattern(root, 'menu')` reads a `closing` element as closed, so exit animations never fail Escape or Tab.
- Demos: `gallery/demos/dialog.demo.tsx`, `popover.demo.tsx` (popover, side panel, menubar), `tooltip.demo.tsx`,
  `hoverCard.demo.tsx`. Tests: `core/popups/__tests__/`, `testing/__tests__/popupPatterns.test.tsx`.

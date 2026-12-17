# Pattern: toast

One owner for the message that confirms an act just done: "Removed Invoice triage" with Undo, "Eval run finished"
with Open run, "JSON copied". ACC design rule: these words go in the product's toast, never in an inline line that pushes
the page. One store, one host: a new message replaces the one on screen.

## When to use it

- After an act the person just did, to say it happened, with at most one action (Undo, Open run, Try again).
- For a result that arrives later (a job that ends) when the person may be on another page.
- Not for a state that stays (a running job, a failed load): that is a line or a status on the page.
- Not for skip, next or other moves the person can see: they raise no toast.
- Not for an error that needs a decision: use a dialog.

## The one import

```ts
import { toast } from '../../sdk/patterns/toast/toastStore.ts';
```

Also exported from `src/sdk/index.ts`. Adjust the `../` to your file. Code that already calls
`useSnackbar().showSnackbar(message, { actionLabel, onActionClick })` from `src/contexts/SnackbarContext.tsx` reaches
the same owner: that hook is an adapter of `toast.show`. Do not mount a host: `SnackbarProvider` (in `main.tsx`)
mounts the one `ToastHost`.

## Example

A list with Remove on each row and Undo in the toast. Keyboard focus never falls to the page: after Remove it goes to
the row that took the removed row's place (else the empty state's action), after Undo to the row that came back. The
example is a file in `src/features/<feature>/` and compiles as written (`src/sdk/docs/__tests__/docsExamples.test.ts`).
Its words come from the gallery's demo copy so that it compiles: take yours from your own `src/copy/` file.

```tsx
import React, { useState } from 'react';
import { toast } from '../../sdk/patterns/toast/toastStore.ts';
import { focusAfterRemoval, removeForUndo } from '../../sdk/patterns/toast/removeForUndo.ts';
import { Button } from '../../ui/foundation/Button.tsx';
import {
  SDK_DEMO_TOAST_REMOVE,
  SDK_DEMO_TOAST_REMOVED, // 'Removed {name}'
  SDK_DEMO_TOAST_RESET,
  SDK_DEMO_TOAST_UNDO,
} from '../../copy/sdkToast.ts';

const removeId = (id: string) => `agents-remove-${id}`;

export const Agents: React.FC<{ initial: { id: string; name: string }[] }> = ({ initial }) => {
  const [rows, setRows] = useState(initial);
  const remove = (id: string) => {
    const removal = removeForUndo(rows, (row) => row.id, id);
    if (!removal) return;
    setRows(removal.items);
    focusAfterRemoval(() => document.getElementById(removal.neighbor ? removeId(removal.neighbor.id) : 'agents-empty-action'));
    toast.show(SDK_DEMO_TOAST_REMOVED.replace('{name}', removal.item.name), {
      action: {
        label: SDK_DEMO_TOAST_UNDO,
        onClick: () => {
          setRows((now) => removal.restore(now)); // back in its place
          focusAfterRemoval(() => document.getElementById(removeId(id)));
        },
      },
    });
  };
  if (!rows.length) {
    return (
      <Button id="agents-empty-action" variant="on-surface" size="ui-small" onClick={() => setRows(initial)}>
        {SDK_DEMO_TOAST_RESET}
      </Button>
    );
  }
  return (
    <ul>
      {rows.map((row) => (
        <li key={row.id}>
          {row.name}
          <Button id={removeId(row.id)} variant="on-surface" size="ui-small" onClick={() => remove(row.id)}>
            {SDK_DEMO_TOAST_REMOVE}
          </Button>
        </li>
      ))}
    </ul>
  );
};
```

Options: `action` (one text action: it runs, then the toast closes), `duration` (5000 ms by default, `Infinity` keeps
it until dismissed), `id` (the visible toast's id; the action gets `<id>-action`), `twoLine`, `position`
(`bottom-center` or `bottom-left`), `variant`, `wide`, `onClose(reason)`. `toast.dismiss(key)` closes it early.

## What you get

| Behavior | What the owner does |
| :--- | :--- |
| One at a time | A new `show` replaces the toast on screen. Any number of `ToastHost` mounts draw one toast: the first mounted host draws |
| Screen readers | Each message is read once through the SDK's polite live region, with "Undo: press F6" after it. The visible toast is no live region, so nothing is read twice. While it shows it is a region named "Notifications" |
| Keyboard | F6 moves focus to the action; Tab past it, or F6 again, goes back where focus was. Escape with focus inside dismisses the toast only: a dialog or sheet under it stays open, and focus goes back where it was before F6. The toast never takes focus by itself |
| Timer | 5 s. It waits while the pointer or focus is on the toast, or while the browser tab is hidden, and keeps the time it had left. A toast that replaces one under a resting pointer keeps waiting |
| Focus after close | When the toast leaves or is replaced with focus inside, focus goes back where it came from |
| Motion | The surface look rises 16 px and fades in over 300 ms, the inverse look rises 12 px over 240 ms. Reduced motion keeps the fade and drops the rise. A leaving toast is hidden from readers, inert and loses its ids |
| Modals | The toast stays live over a modal layer (`bindPersistentLayer`) and sits over the dialog layer. A modal that opens over a toast already on screen holds it: the toast steps aside (its exit look, `data-sdk-held`, inert) and its countdown waits until that modal closes, then it shows again for the time it had left, so it never covers the actions of a dialog opened after it. A toast shown while a modal is open stays live over it |
| Undo | `removeForUndo(items, keyOf, key)` returns the shorter list, the `neighbor` that now stands in the removed item's place, and `restore(current)`, which puts the item back after the row it followed, even when the list changed since |
| Focus after Remove and Undo | `focusAfterRemoval(find)` moves focus once the page drew the change: the neighbor's control after Remove, the restored row's after Undo (and keyboard section deletions move focus to the neighbor section title). For pointer-triggered section deletion, staged-preview discard, or pointer Undo of an added section, call `resetFocusAfterRemoval` (`src/platform/views/sectionDelete.tsx`) instead so focus resets cleanly to `document.body` and never falls into `AddSectionSlot`'s combobox input. Both leave focus alone when the person moved it intentionally |

## Two looks, until design picks one

| `variant` | Look | Used by |
| :--- | :--- | :--- |
| `surface` (default) | The surface snackbar: surface-bright, 16 px corners, level-1 shadow, 60 px tall (80 px `twoLine`), a Small tonal action, z 40000 | `showSnackbar`, the extension Undo toast (with `wide`: the full 512 px width) |
| `inverse` | The eval run's pill: inverse float, full corners, 48 px tall, an emphasized text action, z 35000 | The eval run result (`runEvalLauncher.tsx`) |

The design decision removes one variant and `wide`. Do not add a third look; pick `surface` for anything new.

## Do not hand-build

- No toast of your own: no `createPortal` to a bottom float, no `fixed bottom-6` box, no `role="status"` region, no
  timer that hides a message.
- No inline "Removed" or "Copied" line that pushes the page, and no second live region for the same message.
- No second `ToastHost` and no store of your own (`useSyncExternalStore` with a message): `toast.show` is the store.
- No Undo that appends the item at the end: use `removeForUndo`.
- No row Remove or keyboard Undo that drops focus unexpectedly: call `focusAfterRemoval` after list/table row removals
  and keyboard section deletions (moving focus to the neighbor item, restored row, or neighbor section title). For
  pointer-triggered section deletion, staged-preview discard, or pointer Undo of an added section, call
  `resetFocusAfterRemoval` (`src/platform/views/sectionDelete.tsx`) so focus resets cleanly to `document.body` instead
  of dropping into the `AddSectionSlot` combobox input or pinning a sibling section.
- No close X: Escape and the timer close it (the surface box's `showDismiss` stays off in the product).

## Checks

`checkTreatment(root, toastSurfaceTreatment)` and `toastInverseTreatment` from `patterns/toast/treatment.ts` (each
checks only roots with its `data-sdk-variant`). Tests: `patterns/toast/__tests__/` (`toast.test.tsx` drives replace,
Undo, the announcement, F6, Escape and the pauses; `wave4Toast.test.tsx` drives the recipe above by keyboard with `press`, `pointer`, `hover` and `leave`; `oneToastOwner.test.ts`
fails a second toast owner in product code).

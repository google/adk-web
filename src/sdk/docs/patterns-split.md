# Pattern: split

Two panes and the resizable edge between them: a list beside its details, a canvas beside a conversation, a log
under an editor. The edge is the WAI-ARIA window splitter on `useResize`, drawn as ACC's resize edge.

## When to use it

- Two panes of one subject that share a row or a column, where the person sets how much room each gets.
- Not for a floating side panel over the page: that is `SettingsPanelSlot` with `usePanelWidth` and
  `PanelResizeHandle` (`src/ui/shared/PanelResize.tsx`), which run on the same `useResize`.
- Not for a table column: `Table` and `ColumnResizeHandle` own column widths.
- Not for the nav rail (`NavRailResizeEdge`) or a Sheet (its own edge).

## The one import

```ts
import { Split } from '../../sdk/patterns/split/Split.tsx';
```

Also exported from `src/sdk/index.ts`. Adjust the `../` to your file.

## Example

A file in `src/features/<area>/`. Use your own copy file and its constants; the demo constants below exist so the
example compiles.

```tsx
import React, { useState } from 'react';
import { Split } from '../../sdk/patterns/split/Split.tsx';
import { createLocalStorage } from '../../sdk/core/preferences/storage.ts';
import { SDK_DEMO_SPLIT_DETAIL, SDK_DEMO_SPLIT_LIST, SDK_DEMO_SPLIT_LIST_EDGE } from '../../copy/sdkSplit.ts';

export const RunsSplit: React.FC = () => {
  const [storage] = useState(() => createLocalStorage('acc.runs.split'));
  return (
    <Split
      id="acc-runs-split"
      label={SDK_DEMO_SPLIT_LIST_EDGE} // the edge's name: "Resize the runs and run details"
      panes="cards"                    // the joined pair: card surface, outer card corners, small corners at the seam
      unit="percent"
      min={30}
      max={70}
      defaultSize={57}
      storage={storage}
      className="h-80"
      primary={<div className="p-4 body-medium text-ui-on-surface">{SDK_DEMO_SPLIT_LIST}</div>}
      secondary={<div className="p-4 body-medium text-ui-on-surface">{SDK_DEMO_SPLIT_DETAIL}</div>}
    />
  );
};
```

A side panel on the end side in px: `side="end" min={200} max={360} defaultSize={280} secondaryMin={120} collapsible`.
At a 390px window the panel then stops at the room the conversation leaves (210px of a 334px root), never past it.

## What you get

| Part | Treatment | Rule |
| :--- | :--- | :--- |
| Edge | `role="separator"`, one Tab stop, `aria-valuenow`, `aria-valuemin`, `aria-valuemax`, `aria-controls` naming the primary pane, the name you pass | APG window splitter |
| Look | The 4px seam between the panes (`ACC_GROUP_GAP_PX`), its target 4px past each side; nothing drawn at rest, on hover or while dragging; no tooltip; the resize cursor; a 2px on-surface mark on keyboard focus | |
| Keys | Arrows along the edge step (16px, or 2 for `percent`; flipped for `side="end"` and in right-to-left text); Shift steps four times; Home and End go to the limits; Enter collapses and restores with `collapsible`, else goes to `defaultSize` and back; focus stays on the edge | APG window splitter |
| Pointer | A drag follows the pointer at once, snaps within 8px of a `snap` point, stops at the limits; Escape, a lost window or a hidden tab put the size back; a double click resets | `createResize` |
| Saved size | `storage` is read at mount, written after each drop, key and reset, and removed at the default; another tab's change arrives | `ValueStorage` |
| Controlled | `value` with `onValueChange`; `onValueCommit` hears each drop, key and reset with the size it moved to | XG-08 |
| Panes | `panes="cards"`: each pane is a card with the group's corners by place, at every width (the panes never stack). `plain`: bare boxes for your own content. A collapsed pane leaves the layout, and the pane left alone takes the card corner all round | |
| Narrow roots | The root is measured. The edge's maximum is what the root leaves after the 4px seam and `secondaryMin`, and `aria-valuemax` says so; the primary pane never reaches past the root, so the root never overflows. The asked size comes back when the root widens | review P3-08 |

Props: `side` (`start`, the default, or `end` for a pane on the end side), `axis` (`x` side by side, `y` stacked),
`unit` (`px` or `percent` of the root), `secondaryMin` (the least room the other pane keeps, in `unit`; defaults to
`min` for `px`; pass it when the other pane needs less or more, such as `120` for a conversation beside a panel), `step`, `largeStep`, `snap`, `collapsible`, `valueText`, `disabled`, `id`
(the primary pane is `<id>-primary`, the edge `<id>-edge`), and class names for the root and each pane.

## Do not hand-build

- No `role="separator"` with its own `onPointerMove`, pointer capture or `document.body.style.cursor`. Use `Split`, or
  `useResize` from `src/sdk/react/useResize.ts` when the panes are not siblings. The guard
  `ui/shared/__tests__/resizeEdgesOnSdk.test.tsx` fails on that code in the five product edges.
- No grip, hover line, background or `title` on an edge, and no "Drag to resize" text. `splitTreatment` fails each
  one: a fill, border, shadow or ring class on the edge in any state, any child of the edge but the focus mark, text
  in the edge, and a mark that is not 2px or that shows on hover.
- No `max-sm:` corner classes on the panes, and no seam corners on a pane that stands alone.
- No 12px or 16px gap between the two panes of one subject: the edge is the 4px seam.

## Checks

`checkPattern(root, 'splitter')` from `testing/checkPattern.ts` and `checkTreatment(root, splitTreatment)` from
`patterns/split/treatment.ts`. Tests: `patterns/split/__tests__/split.test.tsx`. Gallery: `#/tune/sdk`, section
`split`.

## The product edges on `useResize`

The five resize edges that existed before this pattern run on `useResize` and keep what they did:

| Edge | File | Kept as before |
| :--- | :--- | :--- |
| Side panel | `src/ui/shared/PanelResize.tsx` | 16px keys, Shift no further, Enter and a double click to the default, the 4 by 32px grip, saved by `usePanelWidth` (the default is saved too) |
| Nav rail | `src/ui/navigation-rail/NavRailResizeEdge.tsx` | 16px keys, narrow resize down to 128px, drag past threshold (90px) or ← at 128 / Home collapses to 52px (dragging outward or →/End expands), Enter and double click reset to 240, saved by `navRailWidth.ts` after the gesture |
| Canvas gutter | `src/ui/shared/canvas/CanvasResizeHandle.tsx` | 24px keys, the 4 by 56px focus pill; with `defaultValue`, Enter and a double click go to it |
| Table column | `src/ui/shared/table/ColumnResizeHandle.tsx` | 16px keys, Enter and a double click fit the content, the 2 by 16px grip on header hover; the table decides the widths, so a drag past the column's least still shrinks the columns before it |
| Traces split | `src/features/traces/trajectory/useSplit.ts` | 0.02 per key, values in percent, the share under the pointer on a drag, three digits saved, none at the default |

Each one puts the size back on Escape mid drag (a table column puts back the columns before it too), and Enter there
goes to the default every time through `useResize`'s `enterRestores: false` (a lead default; the window splitter's
restore on a second Enter waits for design review). In right-to-left text the traces split follows the pointer from the
right edge, where the steps card sits.

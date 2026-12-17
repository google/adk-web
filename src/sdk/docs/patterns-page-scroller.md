# Pattern: page-scroller

The scroll container of a page. It hides the native classic scrollbar (`custom-scrollbar-content`, `scrollbar-width: none`)
and paints a floating overlay scrollbar along the inline-end edge (`PageScroller`). Because the native bar takes `0px` of
layout width, full-bleed sections such as `<WaveBand>` extend all the way to the edge with zero right-hand gap, and a
section that folds or filters to change overflow moves the centered column only vertically (Design spec: "a fold never
moves the page sideways"; Design spec: zero right-hand gap, overlay scrollbar fades away when not scrolling or hovering
the scrollbar area).

## When to use it

- A page in the 1200px column: use `PageFrame` (`src/platform/shared/PageFrame.tsx`). It draws its scroll through
  `PageScroller`, so you write nothing.
- A page of your own (a full-bleed page beside a side panel, a dev page such as the SDK gallery): put the page's column
  inside one `PageScroller`, as the only scroll container of the page. Its parent is a flex column with a fixed height
  (`flex h-full flex-col` or `h-screen`).
- Not for a scroll area inside a page (a table body, a panel, a list): those keep their own scroll.

## The one import

```ts
import { PageScroller } from '../../sdk/patterns/page-scroller/PageScroller.tsx';
```

Adjust the `../` to your file.

## Example

```tsx
import React from 'react';
import { PageScroller } from '../../sdk/patterns/page-scroller/PageScroller.tsx';

export const FullBleedPage: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex h-full flex-col bg-ui-surface">
    <PageScroller id="acc-full-bleed-scroller">
      <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-6 py-6">{children}</div>
    </PageScroller>
  </div>
);
```

## The contract

`pageScrollerTreatment` (`src/sdk/patterns/page-scroller/treatment.ts`): the root (`data-sdk-pattern="page-scroller"`)
anchors the floating overlay scrollbar (`relative`, `min-h-0`, `flex-1`, `overflow-hidden`). Its scrolling viewport
(`data-sdk-part="page-scroller-viewport"`, which receives the forwarded `ref` and HTML props) carries
`custom-scrollbar-content`, `overflow-y-auto`, `min-h-0` and the page mark
`data-acc-zoom-scroller` (scroll memory, the top bar, sticky headers and spotlights find the page by it). In a browser
it computes `scrollbar-width: none` and `overflow-y: auto`. The overlay track (`data-sdk-part="page-scroller-scrollbar"`,
`absolute`, `end-0`, `aria-hidden="true"`) rests hidden (`opacity-0`), appears while scrolling (fading out after 1s idle)
or while hovering/dragging on the scrollbar area, and hides completely when content fits. A page check with
`checkTreatment(container, pageScrollerTreatment)` also fails a hand-built element with `data-acc-zoom-scroller` beside
the owner. The props omit `className`, so no host can drop the scroller rules. The viewport classes are the kit's
`ACC_PAGE_SCROLLER` (`src/ui/shared/calm/calm.ts`), which a design guard test guards.

## Do not hand-build

- A page's `<div className="overflow-y-auto">` or `.scroll-thin` scroll container: a classic scrollbar leaves a
  right-hand gap that clips full-bleed bands or shifts centered columns sideways on fold.
- `data-acc-zoom-scroller` on an element of your own: that is a second page scroller beside the owner.
- A `className` that changes the scroller: the type refuses it; wrap the column inside instead.

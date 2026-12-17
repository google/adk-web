# Pattern: error-state

One owner for "this failed to load or draw". Two looks: the
empty-state lockup with one centered Refresh for a failed page, tab or section, and one compact card for a failed part
beside content that still shows.

## When to use it

- In `src/features` and `src/archetypes`, a read that can fail goes through `AsyncSurface`
  (`src/platform/asyncState/AsyncSurface.tsx`): it draws this state on an error. A render crash is caught by
  `SurfaceErrorBoundary`, which draws it too.
- Elsewhere, and where no async source decides, render `ErrorState` yourself. In `src/platform` and the product
  screens use the adapter `ErrorState` from `src/platform/shared/ErrorState.tsx` (also `PageFrame.tsx`): it puts the
  state on the page's entrance timeline. Pass `nested` inside a block that already enters.
- `scope="page"` (default): the page's or tab's whole body. `scope="section"`: one section among others, where the
  area's empty states are section scope. `scope="inline"`: one part failed and the rest of the page still shows (an
  extension the hub could not read, above the rows it did read).
- Not for "nothing here yet": that is `EmptyState` (`patterns-empty-state.md`).

## The one import

```ts
import { ErrorState } from '../../platform/shared/ErrorState.tsx';
```

The SDK pattern itself is `src/sdk/patterns/error-state/ErrorState.tsx` (also exported from `src/sdk/index.ts`); it
takes `enter` (a delay on the page timeline) where the adapter takes `nested`.

## Example

```tsx
import React from 'react';
import { ErrorState } from '../../platform/shared/ErrorState.tsx';
import { SDK_DEMO_ERROR_MESSAGE, SDK_DEMO_ERROR_PART } from '../../copy/sdkStates.ts';

export const RunsFailed: React.FC<{ onRetry: () => void; partFailed: boolean }> = ({ onRetry, partFailed }) =>
  partFailed ? (
    <ErrorState id="acc-runs-ext-error" scope="inline" message={SDK_DEMO_ERROR_PART} onRetry={onRetry} />
  ) : (
    <ErrorState id="acc-runs-error" message={SDK_DEMO_ERROR_MESSAGE} onRetry={onRetry} />
  );
```

A spent quota: pass `retryAfterMs` and `retryNote`. Refresh waits, the line carries the note, then the read runs once
by itself.

## What you get

| Part | Treatment | Rule |
| :--- | :--- | :--- |
| Lockup | The empty-state lockup on the ground: the `unreachable` scene, "Something went wrong", the message as one muted line, one centered tonal Refresh. No card, no error glyph, no button at the line's end | |
| Refresh | Re-runs the failed read (`onRetry`); with none it reloads the page; disabled while a spent quota waits | |
| Inline | One compact card: the error glyph, the message, Refresh at the end | |
| Body | The site's message, one line; never ends in "Try again" | |
| Hooks | The root keeps `role="alert"` and the site's id; Refresh is `<id>-retry` | |

## Do not hand-build

- No card with an error glyph and a title for a failed page or section, no "Try again" at the line's end.
- No second button beside Refresh, and no Refresh of your own (`ADK_PAGE_RETRY` outside the owner is a listed debt).
- No lockup among live content: a failed part is `scope="inline"`.

## Checks

`checkTreatment(root, errorStateTreatment)` for the lockup (with `emptyStateTreatment` for its parts) and
`errorInlineTreatment` for the card, from `patterns/error-state/treatment.ts`. The inline root carries
`data-sdk-variant="inline"` and the lockup none, so `auditTreatments` checks each look with its own contract only. Tests:
`patterns/error-state/__tests__/errorState.test.tsx` (the contracts, the keyboard path, and the source guard: only the
owner says "Something went wrong", and no file draws its own Refresh beyond its debt),
`platform/shared/__tests__/errorState.test.tsx`. The gallery demo is `#/tune/sdk` (`gallery/demos/errorState.demo.tsx`).

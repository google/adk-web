# UI React Rules

Hard invariants for React and TypeScript code under `src/`. Pair this with [AGENTS.md](./AGENTS.md).

## 1. Strict TypeScript

- `tsconfig.json` enables `"strict": true` across all source and test files.
- Never use `any`, `@ts-ignore`, or `@ts-expect-error` to silence type errors; model narrow discriminated unions and runtime guards instead.

## 2. One-Way Layer Imports

Enforced on non-test files by `acc/layer-boundaries`:

```text
ui/  <--  platform/  <--  features/<name>/  <--  app/
hub/ <--  platform/  <--  archetypes/<id>/  <--  app/
```

- `ui/` and `hub/` never import `platform/`, `features/`, `archetypes/`, or `app/`.
- `platform/` never imports `features/` or `app/`, and from `archetypes/` may import only `src/archetypes/contract.ts`.
- `features/<A>/` reaches `features/<B>/` only through `src/features/<B>/index.ts`.
- `archetypes/<id>/` imports only its own folder and `ARCHETYPE_KIT` (`acc/archetype-boundaries`).

## 3. Loading, Empty, and Error States

- Render async surfaces through `<AsyncSurface>` (rather than hand-rolling `loading && items.length === 0` or raw `<EmptyState>`/`<PageLoading>` ternaries).
- Never show an empty state before the query has settled at least once (`settledOnce`) or while a stream is still pending; this prevents the recurring "no agent here" flash on initial load.

## 4. Effects, Async Work, and Derived State

- Never leave uncancelled async work in `useEffect`: pass an `AbortSignal` or guard state updates with a cleanup `cancelled` flag.
- Prefer React Query hooks in `platform/` over ad-hoc `fetch` calls inside `useEffect`.
- Derive values from props and query data during render rather than syncing them into local state via `useEffect` (`react-hooks/set-state-in-effect` fails lint).

## 5. Error Boundaries

- Wrap independent product surfaces, extension panels, and routes in an error boundary (`<SurfaceErrorBoundary>`) with a `resetKey` (such as route/agent key) and a retry handler so one failing surface isolates its error and recovers cleanly without crashing the shell.

## 6. Stable List Keys

- Always key dynamic, filtered, or reorderable lists by a stable domain ID (`row.id`, `agent.name`, `entry.key`).
- Never use `key={index}` on dynamic or reorderable lists.

## 7. User-Facing Copy

- Keep every user-facing string in `src/copy.ts` (via `src/copy/*.ts` with globally unique export names) or `src/archetypes/<id>/copy.ts`.
- Inline JSX strings fail `acc/no-inline-user-copy` (in tests too).

## 8. Brand and Extension Neutrality

- Never introduce internal design-system brand names or legacy brand prefixes in `src/`. Use neutral role tokens (`ui-*`, `--sys-color-*`).
- Never hardcode specific extension names in core `app/`, `platform/`, `features/`, or `ui/` logic; branch on declarative contract capabilities and manifest fields instead.

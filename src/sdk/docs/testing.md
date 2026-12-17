# Testing Rules

Keep fast deterministic checks in Node, user-visible rendering in jsdom, and real layout and interactive CUJ verification in Playwright.

## Pick the right tier

- **Node (`*.test.ts`, Vitest `unit` and `design-guards`):** Pure logic, models, parsers, formatters, and schema or wire contracts.
- **jsdom (`*.test.tsx`, Vitest `dom`):** Component state, event handling, and accessibility contracts. Skip layout or geometry checks that jsdom cannot measure reliably.
- **Playwright (`scripts/browser-smoke.mjs`, `npm run test:browser`):** Real Chromium smoke checks and core interactive journeys against `dist/` (horizontal overflow, icon font ligatures, navigation, search, composer, and list detail flows).

## Determinism and motion

- `test/setup.ts` sets `MotionGlobalConfig.skipAnimations = true` globally so Framer Motion transitions settle synchronously across Vitest runs.
- Opt in via `useRealMotionInSuite()` from `test/motion.ts` only when a test explicitly asserts mid-flight animation frames or exit timing.

## Benchmarks over wall-clock budgets

- Put throughput and latency checks in `*.bench.ts` and run them on demand with `npm run bench` (`vitest bench --project unit --run`).
- Do not assert wall-clock `performance.now()` budgets or rely on raw `setTimeout` sleeps inside unit or component tests, where parallel CPU load causes flakes.

## User-visible assertions

- Query by accessible role, label, text, or ARIA state rather than internal CSS declarations (such as `font-variation-settings` or computed style implementation details) that churn during visual polish.

## Module state isolation

- Vitest `node` projects run with `isolate: false` for fast startup.
- `test/setup.ts` and `test/setup-node.ts` reset `QueryClient` (`gcTime: Infinity` in test mode), Web Storage, `createStoredState`, and hover/tooltip state in `afterEach`.
- Register any new module-level singleton or cache in the shared `afterEach` reset hook so non-isolated workers stay leak-free.

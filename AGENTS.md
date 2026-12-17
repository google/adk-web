# UI Agent Rules

Agent Command Center (ACC) frontend. Follow [REACT-RULES.md](./REACT-RULES.md) for React and boundary invariants.

## Build a screen

- Start at [src/sdk/docs/index.md](./src/sdk/docs/index.md): it names the owner for each screen part (tables, figure cards, sections, dialogs, pickers, toasts, hover cards, empty states). Build with that owner, never a copy beside it.
- An owner lacks a slot you need: add it to the owner (with its contract, test and docs page), or stop and report. Keep existing callers unchanged (new props optional and off by default), and name a product file in the docs example.
- A guard fails: fix the code, or stop and report it. Never weaken a guard, grow an exemption list, or loosen a test just to pass. Deliberate guard changes use `--update --reason` and go through review. A new, correct file needs no guard entry.
- Prove it from the repo root: `npx tsc --noEmit -p .`, `npx eslint <your files>`, your component's test, and every guard file: `npx vitest run $(node -p "Object.keys(require('./eslint-rules/guard-exemptions.snapshot.json').files).join(' ')")`; after a change to `src/sdk/docs/`, also `npx vitest run src/sdk/docs`.

## Layout (`src/`)

| Path | Role |
| :--- | :--- |
| `app/` | Shell, routes (`Routes.tsx`), settings menu, and providers |
| `features/` | Product surfaces (`home`, `fleet`, `agent`, `playground`, `traces`, `evals`, `deployments`, `monitoring`, `extensions`, `inspector`, `onboarding`, `activity`, `ask`, `action-tab`, `metrics`, `navigation`) |
| `archetypes/` | Agent-type modules behind `contract.ts` and `registry.ts` |
| `platform/` | Shared product modules: query provider (`PlatformQueryProvider`, `useHubClient`, `createTestQueryWrapper`), `core/`, `shared/`, `navigation/`, `extensions/`, `fleet/`, `evals/`, `metrics/`, `traces/`, `brand/` |
| `hub/` | `HubClient` interface and adapters (`HttpHubClient`, `OfflineHubClient`). No UI imports |
| `ui/` | Presentational kit primitives. No product or hub imports |
| `styles/` | Theme CSS, colors, elevation, motion, icons, and corner tokens |
| `copy.ts`, `copy/` | User-facing copy (`export *` from `copy/*.ts`; keep export names unique across lane files) |
| `tune/` | Dev-only design tuning routes (excluded from the hub bundle) |

## ESLint & Tailwind Invariants

- **Layer boundaries (`acc/layer-boundaries`):** Imports flow one way (`ui`, `hub` -> `platform` -> `archetypes` -> `features` -> `app`). Cross-feature imports go through `features/<name>/index.ts` only (ratchet in `eslint-rules/cross-feature-ratchet.json` may only shrink).
- **Neutral token names:** Use neutral role tokens (`ui-*`, `--sys-color-*`) rather than internal design-system brand names or prefixes anywhere in `src/`.
- **Archetype kit (`acc/archetype-boundaries`):** Modules under `src/archetypes/<id>/` import only their own folder and `ARCHETYPE_KIT` (`eslint.config.js`).
- **User-facing copy (`acc/no-inline-user-copy`):** Put every user-facing string in `src/copy.ts` / `src/copy/*.ts` (or `src/archetypes/<id>/copy.ts`).
- **Build-time Tailwind (`tailwind.config.cjs`, `postcss.config.cjs`, `index.css`):** Tailwind compiles at build time. Use complete static utility classes so Purge/content scanning finds them; never assemble dynamic `prefix-${var}` class strings.

## Dev & Verification Commands

Run checks from the repo root:

- `npm run lint`: supply-chain check, guard exemption check, asset register, wire-type drift check, strict `tsc --noEmit -p .`, `eslint .`, and `knip` (`check:unused`).
- `npm run test:run`: full Vitest suite (`npx vitest run <file>` for targeted tests). Testing rules: [src/sdk/docs/testing.md](./src/sdk/docs/testing.md).
- `npm run test:browser`: Playwright Chromium smoke and interactive journeys against `dist/`.
- `npm run bench`: opt-in Vitest microbenchmarks (`*.bench.ts`).
- `npm run build`: Vite production build.
- `ACC_OPTIONAL_MODULES=0 npm run build:hub && npm run check:bundle`: builds the hub bundle and verifies no scenario or internal markers leak into `dist/`.
- `npm run dev`: Vite dev server (`/` = live hub, `/sample/` = sample fleet). Start the hub backend on `:8090` if testing live requests. Use `localhost`, not `127.0.0.1`, and never stop a dev server you did not start.

## Build-Time Downloads

- Python packages in any Dockerfile or install script must install from hash-pinned lockfiles using `pip install --require-hashes -r requirements.txt`.
- Never pipe `curl` or `wget` output into a shell; verify sha256 checksums or vendor scripts.
- `npm run check:supply-chain` (step 1 of `npm run lint`) enforces both rules.

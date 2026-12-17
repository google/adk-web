# Local development guide

Run the Agent Command Center frontend from source, run checks, and build the hub bundle.

## Prerequisites

- [Node.js](https://nodejs.org/) 24 (see `.nvmrc`) and `npm`
- Python 3.11+ (needed only when running `agents-cli hub serve`)

## Run the frontend locally

Install dependencies:

```bash
npm ci
```

### Connect to a local Agents CLI hub

1. Start the hub backend on port `8090`:

   ```bash
   agents-cli hub serve
   ```

2. In a second terminal, start Vite:

   ```bash
   npm run dev
   ```

3. Open `http://localhost:3041/` (or pass `-- --port 3051` for port `3051`). Use `localhost`, not `127.0.0.1`.

Vite proxies `/api/v1` and `/brand` requests to `ACC_HUB` (`http://127.0.0.1:8090` by default).

### Run in offline fixture mode

Start Vite without a running hub backend:

```bash
VITE_HUB_TRANSPORT=fixture npm run dev
```

## Layout

| Path | What it holds |
| --- | --- |
| `src/app/` | Shell, routes, settings menu, and providers |
| `src/features/` | Product surfaces (`home`, `fleet`, `agent`, `playground`, `traces`, `evals`, `deployments`, `monitoring`, `extensions`, `inspector`, `onboarding`, `activity`) |
| `src/archetypes/` | Agent-type modules behind `contract.ts` and `registry.ts` |
| `src/platform/` | Shared query hooks, core helpers, navigation, evals, metrics, and traces plumbing |
| `src/hub/` | `HubClient` interface and adapters (`HttpHubClient`, `OfflineHubClient`) |
| `src/ui/` | Presentational UI primitives |
| `src/styles/` | Theme CSS, color tokens, elevation, motion, icons, and corner tokens |
| `src/copy.ts`, `src/copy/` | User-facing strings |
| `schemas/` | Vendored JSON Schemas and contract metadata (`npm run sync:schemas -- <path>`) |

## Before you open a pull request

- New source files must include the Apache License, Version 2.0 header.
- Any new static asset under `public/` or `src/` must carry an approved open-source license, be registered in `asset-register.json`, and pass `npm run check:assets` (`dist/THIRD_PARTY_NOTICES.txt` is emitted automatically during `vite build`).
- Run `npm run check` from the repository root.

## Run checks

From the repository root:

- **`npm run lint`**: Supply-chain check, guard-exemption check, asset register check, hub wire-type drift check, strict TypeScript (`tsc --noEmit -p .`), ESLint, and unused-export check (`knip`).
- **`npm run test:run`**: Vitest unit, DOM, ESLint-rule, and design-guard suites (run one file with `npx vitest run <path>`).
- **`npm run build`**: Vite production build.
- **`npm run build:hub:clean`**: Production hub bundle (`vite build --mode hub`) and clean-bundle verification.
- **`npm run bundle:hub`**: Package the hub bundle into a `.tar.gz` archive and `.sha256` checksum.

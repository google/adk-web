# Archetype modules

An **archetype module** is one agent type's support in ACC: LlmAgent (`llm-agent/`), Workflow
(`workflow/`), Harness (`harness/`), and the `generic` fallback. Each lives in its own folder,
behind one typed contract ([`contract.ts`](contract.ts)), owned by its team, and compiled into
ACC. Core never names a module: it asks the [registry](registry.ts) which modules an agent's nodes
and spans resolve to, and draws what they contribute.

## What's in a module folder

```text
archetypes/<id>/
├── index.ts      # exports the module's ArchetypeModule (the only file the registry imports)
├── copy.ts       # every user-facing string the module shows (the copy rule allows it here)
├── OWNERS        # the owning team
├── fixtures/     # sample runs and captures (operate.traceFixtures)
├── __tests__/    # the module's own tests
└── …             # graph/, playground/, traces/, operate/: whatever its slots need
```

## The contract slots

A module fills only the slots it needs. Facts come from agents-cli (`AgentFacts`: per-node `kind`
plus namespaced `blocks`); ids and kinds are open strings.

| Slot | Read by |
|---|---|
| `claims(node)` | the registry: per node, the most specific claim wins, registry order breaks ties, an unclaimed node goes to `generic` |
| `label`, `icon` | surfaces that list modules (the Playground debug override, the module contributions page) |
| `build.badge`, `build.nodeRenderer` | the Graph tab and Inspector: a claimed node's badge and box (card, step or marker) |
| `build.nodeDetails` | the Graph tab's node details panel |
| `build.canvasTabs` | (deprecated, removed) the Playground: a row in the side panel and a canvas tab |
| `build.panelSections` | (deprecated, removed) the Playground side panel (the section gets the nodes that resolved to the module) |
| `build.pages` | the Build group of the agent's nav and the ADK routes (Capabilities) |
| `inspector.views` | the Inspector page (`inspectorViewsFor`, `moduleInspectorView`): read-only tabs in the right panel (Capabilities, Composition) |
| `inspector.nodeSections` | the Inspector page (`inspectorNodeSectionsFor`): read-only sections in the node details panel when a graph node is selected |
| `playground.actions` | the Playground thread and Event tab: how a tool call, a code run or an event's actions draw |
| `playground.records` | the Playground thread and Events tab: structured runtime event records (`Paused`, `Compacted`, `ChildSpawned`, …) |
| `playground.backend` | `adkSessions.ts`: an alternate local runtime server for an archetype's sessions, graph and traces |
| `playground.samples` | the Playground session lists (`adkSessions.ts`): sessions the module serves with no backend |
| `ship.deployFields` | the Deploy dialog |
| `operate.traces` | Traces: the module's `TraceLens` (types owned by `traces/contract.ts`) |
| `operate.traceFixtures` | Traces: sample runs, until a real trace source lists runs |
| `operate.runViews` | the Traces run page (`runViewsFor`): read-only sections for a run (Workspace files, artifacts) |
| `operate.kpis` | Monitoring scorecards |
| `operate.monitoringSections` | Monitoring diagnostic sections (Harness efficiency) |
| `operate.logFilters` | Logs quick filters |
| `operate.pages` | the agent's nav and the ADK routes (Policy, Instances) |
| `overview.sections` | the Agent Overview page (`overviewSectionsFor`): archetype sections rendered before Powered by |
| `ingest` | Traces: driver captures to ATIF, by format |

## The module kit

What a module may import besides its own folder and packages. The list lives in
[`eslint.config.js`](../../eslint.config.js) (`ARCHETYPE_KIT`), where
`acc/archetype-boundaries` enforces it; keep the two in step.

| Kit | Files |
|---|---|
| The contract | `src/archetypes/contract.ts` |
| Types and formatting | `src/platform/core/adkTypes.ts`, `src/platform/core/format.ts` |
| Data | `src/platform/core/state.ts` (hooks), `src/platform/core/runtimeScope.ts`, `src/platform/core/agentFacts.ts` (agents-cli facts), `src/platform/core/agentSeeds.ts` (the sample agents' seeds), `src/platform/query/PlatformQueryProvider.tsx` (`useHubClient`), `src/hub/HubClient.ts`, `src/hub/fixtureTransport.ts` |
| Shared UI | `src/platform/shared/**` (`PageFrame`, `EmptyState`, `PageLoading`), `src/platform/asyncState/**` (`AsyncSurface`), `src/platform/extensions/index.ts`, and `src/ui/shared/**` |
| Traces | `src/platform/traces/contract.ts`, `src/platform/traces/atifModel.ts`, `src/features/traces/atif/analyze.ts`, `src/features/traces/lensKit.ts` |
| Copy, routes, icons | `src/copy.ts`, `src/copy/**`, `src/routes.ts`, `src/styles/**` |
| UI kit primitives | `src/ui/**` |
| ACC UI SDK | `src/sdk/**` (excluding `src/sdk/gallery/**` and `src/sdk/testing/**`) |

Never: another module, the registry, `adk/extensions/**`, or another surface's pages, views and
models (`adk/playground/`, `adk/eval/`, `adk/fleet/`, `adk/deployments/`, …). When a module
needs something outside the kit, move that thing to a shared kit location (as `AdkTableHead`,
`FLEET_SEEDS` and the Add to dataset store were moved) rather than widening the kit to a surface.

## Boundaries

1. **A module imports only its own folder and the kit.** Lint (`acc/archetype-boundaries`)
   reports it in the editor.
2. **Core imports only `registry.ts` and `contract.ts`** from `archetypes/`. Lint.
3. **Kit files never import the registry.** The registry loads every module and every module
   loads the kit, so that would be an import cycle. The data layer (`runtimeScope.ts`) therefore knows
   no module; the Playground and Eval read sessions through `adk/adkSessions.ts`, which adds the
   modules' sample sessions. Lint, plus [`boundaries.test.ts`](__tests__/boundaries.test.ts):
   `runtimeScope.ts` loads alone, no module's import closure reaches the registry, and no runtime
   import cycle passes through `archetypes/`.
4. **Core names no archetype.** No module id as a string literal and no `has<Id>`/`is<Id>`
   identifier in `adk/` outside `archetypes/<id>/`; ids come from the registry at test time, so a
   new module is covered automatically (`boundaries.test.ts`, zero allow-listed sites).
5. **Core names no tier-2 framework.** No framework, node kind, facts block or app from the tier-2
   samples' facts (`adk/dataAdapterSamples.ts`) as a string literal anywhere in `src/` outside tests
   and fixtures; read at test time, so a new sample is covered automatically (`boundaries.test.ts`).
6. **No extension-id literals** outside the extension fixtures (`boundaries.test.ts`, zero
   allow-listed sites).
7. **Modules conform.** [`conformance.test.tsx`](__tests__/conformance.test.tsx) runs every
   registered module against the fixture agents (pure LlmAgent, Workflow and Harness, the hybrid
   `incident_responder`, `voice_concierge` whose kind no module claims, and an agent with no
   nodes): claims, every slot rendering or computing without throwing, unique ids, and copy.

## Add an archetype in 5 steps

1. **Facts.** ADK exposes the node kind and agents-cli reports it (`kind: <kind>`, plus a
   `blocks.<kind>` block for its own facts): `src/hub/fixtures/agent-facts.json` for a sample agent.
2. **Folder.** Create `archetypes/<id>/` with `index.ts`, `copy.ts` and `OWNERS`, importing only
   the kit.
3. **Contract.** Export an `ArchetypeModule` from `index.ts`: `claims` for your kind, then only the
   slots you need. Every string comes from your `copy.ts`.
4. **Register.** Add the module to `BUILT_IN` in `registry.ts`, before `generic`. That is the only
   edit outside your folder.
5. **Verify.** `npx vitest run src/archetypes` (the
   conformance kit covers your module with no edit), `npm run lint`, and the surface-matrix test
   if a sample agent changes. [`fourthArchetype.test.tsx`](__tests__/fourthArchetype.test.tsx)
   shows a complete test-only module (`fakeModule.ts`) reaching every surface this way.

## The generic module

A node no module claims resolves to `generic` (`generic/`), never silently to another archetype.
Wherever such an agent renders, generic says "No dedicated support for {kind} yet" in its own
copy: a section in the Playground panel, and the Traces run's kind (its lens matches only what no
other resolved lens does). [`generic.test.tsx`](__tests__/generic.test.tsx) covers both.

## Tier 2: frameworks without a module

A framework doesn't need a module to show up in ACC. If agents-cli provides its three standard shapes
(facts, a graph, ATIF runs), every
node resolves to `generic` and core draws it: the Graph tab (`adk/agentGraph.ts` maps the generic graph onto the
Workflow layout), the generic note, the Traces list and the run page. The sample is `langgraph_triage`
(`src/hub/fixtures/data-adapters/langgraph_triage/`, read by `dataAdapterSamples.ts`), which
no list shows; open it with `?app=langgraph_triage`. [`dataAdapterSample.test.tsx`](__tests__/dataAdapterSample.test.tsx)
renders each surface for it, and `boundaries.test.ts` checks that core names no tier-2 framework, kind or app.

## Ownership

Each module folder has an `OWNERS` file in the Gerrit code-owners format (one email per line, `#`
comments; `per-file`, `set noparent` and `include` are available). The entries are placeholders
naming the intended team. They only gate reviews once the repository host
(`git.example.com/your-org/agent-command-center`) enables the code-owners plugin
and its submit requirement; until then they document ownership.

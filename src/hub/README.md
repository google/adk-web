# Hub transport (`src/hub/`)

The boundary between ACC views and the `agents-cli` hub backend. A view asks a
`HubClient` for data shaped by a vendored schema in `schemas/`, and never knows
whether the answer came from the hub's `/api/v1` or from the UI's sample data.

React views read the active `HubClient` from `useHubClient()` (provided by `PlatformQueryProvider` in
`src/platform/query/`); non-React helpers take `client: HubClient` as a parameter. Tests pass a fake client via
`<PlatformQueryProvider client={...}>` or `createTestQueryWrapper(client)` instead of mutating module globals.

## Interface

```ts
import { useHubClient } from '@/src/platform/query/index.ts';
import type { AgentsList } from '@/src/hub/index.ts';

const hub = useHubClient();
const list: AgentsList = await hub.listAgents(signal);
```

| Method | Route | Returns | Contract |
| --- | --- | --- | --- |
| `getInfo(signal?)` | `GET /api/v1/info` | `HubInfo` | [`hub-info-v1.schema.json`](../../schemas/hub-info-v1.schema.json) |
| `listAgents(signal?)` | `GET /api/v1/agents` | `AgentsList` | [`agents-list-v1.schema.json`](../../schemas/agents-list-v1.schema.json) |
| `getSession(signal?)` | `GET /api/v1/session` | `HubSession` | [`hub-session-v1.schema.json`](../../schemas/hub-session-v1.schema.json) |
| `listRevisions(agent, query?, signal?)` | `GET /api/v1/agents/{agent}/revisions` | `RevisionsDoc` | [`commands/deployments-revisions`](../../schemas/commands/deployments-revisions.schema.json) |
| `listTraces(agent, query?, signal?)` | `GET /api/v1/agents/{agent}/traces` | `TraceListDoc` | [`commands/deployments-traces`](../../schemas/commands/deployments-traces.schema.json) |
| `getTraceSeries(agent, query?, signal?)` | `GET /api/v1/agents/{agent}/traces/series` | `TraceSeriesDoc` | [`trace-series-v1`](../../schemas/trace-series-v1.schema.json) |
| `getTrace(agent, id, query?, signal?)` | `GET /api/v1/agents/{agent}/traces/{id}` | `TrajectoryDoc` (ATIF v1.x) | [`commands/deployments-trace`](../../schemas/commands/deployments-trace.schema.json) |
| `listLogs(agent, query?, signal?)` | `GET /api/v1/agents/{agent}/logs` | `LogsDoc` | [`commands/deployments-logs`](../../schemas/commands/deployments-logs.schema.json) |
| `getAgentMetrics(agent, query?, signal?)` | `GET /api/v1/agents/{agent}/metrics` | `DeploymentMetricsDoc` | [`deployment-metrics-v1`](../../schemas/deployment-metrics-v1.schema.json) |
| `listEvalDatasets(agent, signal?)`, `getEvalDataset(agent, id, signal?)` | `GET /api/v1/agents/{agent}/evals/datasets[/{id}]` | `EvalDatasetListDoc`, `EvalDatasetDoc` | [`commands/eval-dataset-list`](../../schemas/commands/eval-dataset-list.schema.json), [`show`](../../schemas/commands/eval-dataset-show.schema.json) |
| `listEvalRuns(agent, query?, signal?)`, `getEvalRun(agent, runId, query?, signal?)` | `GET /api/v1/agents/{agent}/evals/runs[/{id}][?refresh=1]` | `EvalRunListDoc`, `EvalRunDoc` | [`commands/eval-runs-list`](../../schemas/commands/eval-runs-list.schema.json), [`show`](../../schemas/commands/eval-runs-show.schema.json); `listEvalRuns` takes `refresh` to read past the hub's cache. The Eval runs page keeps the last list per person and agent in IndexedDB (`keptEvalRuns.ts`) |
| `getEvalTrajectory(agent, runId, trajectoryId, query?, signal?)` | `GET /api/v1/agents/{agent}/evals/runs/{id}/trajectories/{trajectory_id}` | `EvalTrajectoryDoc` | [`commands/eval-runs-trajectory`](../../schemas/commands/eval-runs-trajectory.schema.json) |
| `summarizeEvalRuns(agents, signal?)` | `GET /api/v1/evals/summary?agent=A&agent=B` | `EvalRunSummaryDoc` | [`commands/eval-runs-summary`](../../schemas/commands/eval-runs-summary.schema.json) |
| `listExtensions(signal?)` | `GET /api/v1/extensions` | `ExtensionListDoc` | [`extension-list-v1`](../../schemas/extension-list-v1.schema.json) |
| `listAgentTabs(agent, query?, signal?)` | `GET /api/v1/agents/{agent}/tabs` | `AgentTabsDoc` | [`agent-tabs-v1`](../../schemas/agent-tabs-v1.schema.json) |
| `startAgentTab(agent, extension, tab, query?, signal?)` | `POST /api/v1/agents/{agent}/tabs/{extension}/{tab}/start` | `TabStartDoc` | [`tab-start-v1`](../../schemas/tab-start-v1.schema.json); local only |
| `listAgentActions(agent, query?, signal?)` | `GET /api/v1/agents/{agent}/actions?fleet=` | `AgentActionsDoc` | [`agent-actions-v1`](../../schemas/agent-actions-v1.schema.json); what the extensions let this person do to the row now |
| `listAgentPanels(agent, query?, signal?)`, `getAgentPanel(agent, id, query?, signal?)` | `GET /api/v1/agents/{agent}/panels[/{id}]?target=&fleet=[&refresh=true]` | `AgentPanelsDoc` | [`agent-panels-v1`](../../schemas/agent-panels-v1.schema.json); the extension's own read pages as blocks ACC draws. `refresh` reads past the hub's 30 s cache |
| `getMetrics(window, options?, signal?)` | `GET /api/v1/metrics?window=24h\|7d[&refresh=1]` | `MetricsDoc` | [`metrics-v1`](../../schemas/metrics-v1.schema.json); every extension's metrics for the window, merged, as the signed-in person. `refresh` reads past the hub's 30 s cache |
| `runAgentAction(agent, action, params?, query?, signal?, options?)` | `POST /api/v1/agents/{agent}/actions/{action}?target=&fleet=` | `AgentActionResult` | [`agent-action-result-v1`](../../schemas/agent-action-result-v1.schema.json); the caller confirms a destructive action first and passes `{ confirmed: true }` (the body's `confirmed`, which the team instance requires); on `remote` only the extensions in `capabilities.extension_actions` run; a refusal is a `HubError` with the result in `details.result` |
| `runtime(agent)` | `/api/v1/agents/{agent}/runtime/<path>` | `RuntimeClient` | The agent's runtime API server's own |
| `listApps(agent, signal?)` | `<runtime>/list-apps` | `string[]` | The runtime's own |
| `listSessions(agent, app, signal?)` | `<runtime>/apps/{app}/users/user/sessions` | `AdkSession[]` | The runtime's own |
| `getRuntimeSession(agent, app, id, signal?)` | `<runtime>/apps/{app}/users/user/sessions/{id}` | `AdkSession` | The runtime's own |
| `runSse(agent, app, body, signal?)` | `POST <runtime>/run_sse` (SSE) | `AsyncIterable<AdkEvent>` | The runtime's own |
| `getDebugTrace(agent, eventId, signal?)` | `<runtime>/debug/trace/{eventId}` | span attributes | The runtime's own |
| `getAppInfo(agent, app, signal?)` | `<runtime>/apps/{app}/app-info` | `AdkAppInfo` | The runtime's LLM agent tree |
| `getAgentCard(agent, app, signal?)` | `<runtime>/a2a/{app}/.well-known/agent-card.json` | `A2aAgentCard \| null` | The runtime's A2A card; null on 404, when the runtime serves none |
| `startDeploy(agent, options?, signal?)` | `POST /api/v1/agents/{agent}/deploy` | `JobStarted` (`{"job_id"}`) | [`commands/deploy`](../../schemas/commands/deploy.schema.json); local only |
| `startEvalRun(agent, options?, signal?)` | `POST /api/v1/agents/{agent}/evals/run` (body `{dataset?, metrics?}`) | `JobStarted` (`{"job_id"}`) | `hub/routes/evals_run.py`; local only (403 `writes_refused` on the team instance), 404 with no local repo, 409 `job_running` with `job_id`. The job streams `eval-run-event/v1` lines as `stdout` text; the optional internal sample fleet adds the finished run to the agent's list (`_internal/scenario/sampleEvalJobs.ts`) |
| `listEvalMetrics(signal?)` | `GET /api/v1/eval/metrics` | `EvalMetricListDoc` | [`eval-metric-list-v1.schema.json`](../../schemas/eval-metric-list-v1.schema.json) |
| `streamJobEvents(id, offset?, signal?)` | `GET /api/v1/jobs/{id}/events?offset=` (SSE) | `AsyncIterable<JobEvent>` | [`job-event-v1.schema.json`](../../schemas/job-event-v1.schema.json) |
| `cancelJob(id, signal?)` | `POST /api/v1/jobs/{id}/cancel` | `JobCancelled` | `{"job_id", "state"}` |

Series reads run at most `TRACE_SERIES_MAX_IN_FLIGHT` (4) at once per client, and after a 429 none starts until its `Retry-After` (at most 60 s, else 5 s) has passed.

The read methods answer each agents-cli command's `--json` output unchanged (route table rows 6 to 11; rows 4 and 5, facts and graph, are gone). `ReadQuery`
holds the query keys the routes pass on as flags (`env`, `project`, `region`, `catalog_project`, `page_token`, ...); a
route ignores keys it does not list. The types name only the fields every view needs; read the rest against the
schema. `OfflineHubClient` answers them with valid documents, plus sample deployment metrics, graphs, extension/unlisted
rows, and one sample dataset, run and trajectory (`fixtureReads(agent, env)`), or a configured scale scenario seed.

### The runtime passthrough

ACC drives every ADK agent (LlmAgent, Workflow, Harness) through agents-cli. agents-cli picks and starts each agent's
runtime API server (`adk api_server`, the harness runtime, or an extension's runtime) and the hub forwards
`/api/v1/agents/{agent}/runtime/<path>` to it unchanged. `runtime(agent)` is the generic way in:

```ts
const rt = hub.runtime('support-bot');
const apps = await rt.request<string[]>('/list-apps');
const openapi = await rt.request('/openapi.json');
for await (const event of rt.sse<AdkEvent>('/run_sse', turn, signal)) render(event);
```

The named methods are thin helpers over it (`runtime.ts`), shared by both transports. Bodies are the runtime's own, so
they reuse the playground's `adkTypes.ts`. The runtime user is always `RUNTIME_USER_ID` (`user`): local ACC serves one
person. `getRuntimeSession` is named apart from `getSession`, which is the hub's own session.

- **No `/dev/*`.** `runtime(agent)` refuses any `/dev` path with `bad_path` before sending; the hub
  refuses them too.
- **Capability detection** reads the runtime's own `/openapi.json` through `runtime(target).request('/openapi.json')`;
  archetype modules parse their own route prefixes instead of adding archetype methods to `HubClient`.
- **Errors**: a runtime's FastAPI `{"detail"}` body becomes `HubError` code `runtime_error`; the hub's own errors
  (no runtime running, bad token) keep their `error.code`.
- **Deployed environments**: pass `{ agent, env }` instead of the agent name. The hub forwards
  `/api/v1/agents/{agent}/envs/{env}/runtime/<path>` with the same runtime paths underneath, and chat still yields ADK
  event JSON. Deployed runtimes have no live `/debug/trace`.
- **Offline**: `OfflineHubClient.runtime(target)` is a plain ADK runtime serving one app named after the agent, with
  one sample session. Core holds no archetype samples (`acc/archetype-boundaries`), so a module or test that has
  extra runtime routes passes them in via `createFixtureHubClient({ my_agent: { paths, sessions, responses } })`.

Streaming methods are async iterators: `for await (const event of hub.runSse(agent, app, turn, signal))`. Breaking out of the
loop or aborting `signal` closes the stream. A job's log replays from any line, so after a dropped connection call
`streamJobEvents(id, lastOffset + 1)`. Every job log ends with a `job_end` line carrying `state`.

All HTTP routes follow the `/api/v1` contract schemas vendored in [`schemas/`](../../schemas/).

Errors are `HubError` with `status` and `code`. `code` is the route's `error.code` (every `/api/v1` error body is
`{"error": {"code", "message"}}`), or one the client sets itself:

| `code` | Meaning |
| --- | --- |
| `network` | The request never got an answer (`status` 0) |
| `bad_response` | The answer was not JSON, or not the contract's shape |
| anything else | The hub's own code, such as `not_found`, `forbidden_origin`, `internal` |

An aborted call rejects with the abort error itself, so `signal` works as usual.

## Transports

| Class | Used by | Data |
| --- | --- | --- |
| `HttpHubClient` | The UI served by `agents-cli hub serve` | `fetch` to `/api/v1`, same origin, with no token |
| `OfflineHubClient` | `npm run dev`, Vitest, static preview, and `/sample/` scenarios | Configured via `OfflineHubSeed`: default fixture fleet or scale scenario fleet (optionally hybrid over `HttpHubClient`) |

`HubInfo.runtimes` reports what each runtime the hub proxies serves (local and deployed): its routes from its own
OpenAPI, ADK version, harness and debug-trace support. It is absent until the runtime proxy reports it.

`HubSession` reports `host` (`local` or `remote`), whether the hub can read as the person (`signed_in`,
`credential_source`, `email`) and `capabilities.cloud_writes`. Locally, the builder or manager mode is the UI's own
setting and is omitted (`remote` sends `mode: "manager"`, though the UI keys read-only on `host` and
`capabilities.cloud_writes`). When `signed_in` is false, show `notes` (they name the sign-in command) instead of
calling routes that read Google Cloud. On the team instance, `signed_in_until` says when the sign-in lapses;
`adk/cloud/quietSignIn.ts` renews it through `/auth/login?prompt=none` at a page load or navigation, and a GET
refused with 401 `not_signed_in` tells it (`signInEvents.ts`).

`OfflineHubClient` loads its samples on first call, so a build that only talks HTTP never fetches them. It maps
the UI's names onto wire values: `agent_engine` becomes `agent_runtime`, a ready Cloud Run environment is
`serving`, a failed one is `not ready` with `attention: true`, and an environment with nothing deployed has no row,
because it has no catalog record. Its session is a signed-in local hub as the mock's demo account, with the
samples' projects as `catalog_projects`.

## Swapping a few methods

To change some methods and keep the rest, wrap a client instead of listing every method:
`withHubOverrides(base, { runtime: (target) => http.runtime(target) })`. It delegates every method you do not
override to `base`, so a new `HubClient` method never breaks the wrapper. Tests use `createFakeHubClient(overrides)`.

## Choosing a transport

`createHubClient()` calls `resolveHubConfig()`. The first rule that gives an answer wins:

1. An explicit override: `createHubClient({ transport: 'http', baseUrl: '/api/v1' })`, mostly for tests.
2. Vite env: `VITE_HUB_TRANSPORT=fixture|http` and `VITE_HUB_BASE_URL`.
3. The `<meta name="agents-cli-hub" content="/api/v1">` tag that `agents-cli hub serve` adds to `index.html`.
4. Fixtures.

So one `npm run build` output uses the hub when the hub serves it and fixtures anywhere else. `OfflineHubClient` loads
through a dynamic import on its first call (`lazyHubClient.ts`).

The hub bundle is `npm run build:hub` (`vite build --mode hub`). It sets `__ACC_DEMO__` to false, so `createHubClient()` always returns `HttpHubClient` and the fixtures are not in the build. Research builds use `npm run build:research` (`vite build --mode research`), which keeps `__ACC_DEMO__` false while enabling `__ACC_SCENARIOS__` (defaulting to `'off'`) so reviewers can toggle sample fleets via Settings -> Sample fleet.

A local hub takes no token: the page carries none, `HttpHubClient` sends none (only `X-ACC-Client: 1`, below), and a live socket offers only
`acc.live`. The hub's check is its loopback bind, the strict `Host` rule and the `Origin` rule (an `Origin`, when
present, must be the hub's own). A browser `Sec-Fetch-Site` other than `same-origin` or `none` is refused on `/api/v1`. `HttpHubClient` sends
`X-ACC-Client: 1` on every request, which the hub requires on GETs that start a runtime or run extension hooks (a
cross-site `<img>` or link can't send it). `agents-cli ui` opens the plain deep link. The team instance sits behind IAP.

`npm run dev` proxies `/api/v1` to a running hub (`vite-plugins/liveHubDev.ts`, `ACC_HUB` sets its URL). Or build and run
the hub: `make hub`.

### Two URLs: live and sample

The app has two URLs (`vite-plugins/sampleEdition.ts`), so each audience gets a link that
opens the same data in any browser:

| URL | Data |
| --- | --- |
| `/` | The hub's own agents (a static build: its own data). A sample pick saved in the browser never applies here. |
| `/sample/` | A sample fleet, with no hub call: Small team (24 agents) for a Builder and Enterprise pilot (360) for a Manager, changed in place when the mode changes. `?scenario=` picks one size for both modes; `?owned=` and `?hybrid=1` still apply. |

Where they are:

- `npm run dev`: `http://localhost:3041/`, which proxies `/api/v1` to a local `agents-cli hub serve` (`ACC_HUB`, default :8090, `vite-plugins/liveHubDev.ts`) or reads the fixtures when no hub runs, and `http://localhost:3041/sample/`.
- A build that opens on live data (`npm run build:research` for the team instance)
  writes `sample/index.html` beside `index.html`: `agents-cli hub serve` serves it at `/sample/`
  (subdirectory builds serve both paths).
- The hub build (`--mode hub`) has no sample fleet, and a build with `ACC_DEFAULT_SCENARIO` set keeps one URL whose gear
  turns the sample fleet on and off.

Each page carries `<meta name="acc-edition" content="live|sample">`, which `scenarioChoice.ts` reads. An old
`?scenario=<size>` link on `/` opens `/sample/`, and the gear's Data row moves between the two URLs.

## Adding a method

One method per route, so lanes adding routes touch different lines:

1. Sync the updated schema into `schemas/` (`npm run sync:schemas -- <path>`) and run `npm run generate:hub-wire-types`.
2. Add the response type to `types.ts`, naming its schema in the comment. The schema wins when they disagree.
3. Add the method to `HubClient`, then implement it in `HttpHubClient` (one `json` or `sse` call) and
   `OfflineHubClient` (which `testing/createFakeHubClient.ts` wraps).
4. In `__tests__/hubClient.test.ts`, validate the fixture result against the schema with `validate()`, and cover
   the HTTP method's URL.
5. Add the route on the CLI side as one module under `cli/src/google/agents/cli/hub/routes/`, with a contract test.

Strings in responses are wire values from the hub (such as `state` and `notes`). Show them as they are; labels a
view adds around them still come from `src/copy.ts`.

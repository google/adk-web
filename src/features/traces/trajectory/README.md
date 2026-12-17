# The one trajectory view

`TrajectoryView` draws a run for Operate → Traces (core and extension run pages), the Eval case and the Playground's Trace
tab. ATIF is the only input (through `analyze()`); lenses and platform contributions add sections through slots. The design
rules and decisions are in `command-center/AGENTS.md`, Traces rule 8. This file lists what the view draws and where.

**Modes and band** (`Waterfall | Context`, simplified from Tree, Story and Graph). Under the header, after the facts
line: the run gate as a read-only fact when a lens declares one, then the KPI cards (`kpiCards`, lens KPIs included;
one sideways-scrolling row; none in the compact Playground). Then the run band for every run of two or more steps
(`TrajectoryBand`): the context chart with its peak and takeaway, a hover readout, turn boundaries, step ticks, the
lenses' marks with labels and washes, the optional cumulative tokens or cost line, a scrubber strip of step kinds,
failed steps and search matches, a strip per lens that declares segments (the harness's phases, a workflow's node runs,
an agent's hand-offs), Play with its speed (not at drill width, where a pick would open the detail over the band), the
stepper (by ATIF step) and an Options menu with the User, Agent and Thinking & tools filters and the cumulative line. The left card's modes are `Waterfall | Context`, one selection (`useTrajectory`): a pick in either selects it in both and opens the detail. `Waterfall` (`TrajectoryTree`) draws each turn, agent, workflow node, episode and step with its elapsed time and timeline bar; `Context` (`TrajectoryContext`) shows per-step context composition, and every agent, node, tool and model row links to the Inspector, while only the Playground offers "Replay from this step". Search (with Previous and Next match) and "All turns" stay on Waterfall. The mode is the URL's `?view=` (`modes.ts`; Waterfall leaves it out; legacy `tree`, `story`, `timeline` and `graph` links land on Waterfall) and, without a link, the last mode in `localStorage` (`adk.tracesMode`; not in the Playground). The split's divider drags, takes the arrow keys and keeps its width (`adk.tracesDetailSplit`; double-click resets). The page-wide keys (`TrajectoryView.tsx` on `useAccShortcuts`, `ACC_SHORTCUT_SKIP`): ← and → step, Space plays, E and Shift+E walk the problems; they leave fields, dialogs, menus, sliders,
the tree and tab lists to their own keys. The Eval case's section is titled "Trajectory" again, its criteria are rows
with a score bar and the grader's comment under them, and its mode switch sits in the page header (`?view=`).
**Card height.** The steps and detail cards share one row that sizes to the taller of their contents, between 280 px and the window-fill cap (never under 430 px as a cap); past the cap each scrolls inside. The Playground (`compact`) fills its canvas tab.
**Full screen.** The steps card's header ends with the Playground canvas's full-screen toggle (`CanvasFullscreenToggle`, `open_in_full` / `close_fullscreen`, "Full screen"), on every page but the Playground (its canvas has its own) and a phone (drill-in fills the screen already). It lifts both cards through `CanvasFullscreenFrame` onto the page surface, 12 px from the window edges, with the same selection, split and scroll; Escape or the toggle brings them back.
**What a step carries** (all in ATIF `extra`, written by the UI converters and read by `stepFacts.ts`; a document
with none shows nothing): `error` and `finish_reason` / `stop_reason` (a model call that failed or was blocked is an
error, `MAX_TOKENS` a warning, in the rows, the facts line's code, the overview's Problems and the detail), `state_delta`,
`transfer`, `escalate`, `confirmation`, `long_running` (row markers and the State tab), `request.config`, a tool
declaration's `parameters` in `request_shared`, a result's `extra.effects` and `metrics.extra.reasoning_tokens`. The
BigQuery fold in the CLI writes `error`, `stop_reason`, `transfer` and `reasoning_tokens` already; the plugin's rows
record no state, escalation, confirmation, long-running call, settings or parameter schema, so a BigQuery run shows
those only if the plugin starts logging them. The overview has Overview | Transcript | State | Raw tabs (the
transcript lists the conversation in order, a tool line opens in place, thinking is behind Show thinking); a turn row
shows its transcript under its facts. A time worked out from neighbouring steps reads with a "~" and a hatched
Waterfall bar. Download JSON writes the source as read (a session's events and spans) only where that is not the ATIF;
Copy JSON copies the document as read. An old `?node=<span id>` link opens the row of that span (`rowForSpanId`).
**The Playground's Trace tab** flattens the toolbar switch to `Waterfall | Context | OTel spans` on local runs (`Waterfall | Context` on deployed runs, via `modeSwitch="external"`): the OTel spans waterfall (rows by depth, the slowest model
or tool span in the accent with its share, an attribute panel, Inspect event to the Event tab) sits beside the compact
trajectory, with "Total · N spans" in the toolbar and the open span (`spanId`) kept in the canvas state.

**The format marker** (replacing the "older producer" / Preview banner and its Dismiss; `FormatMarker.tsx`).
The run page's header ends the title with one Label pill, the run's format (`formatLabel`): "ATIF 2.0" plain for a 2.0 run, a plain
"ATIF 1.8" for a 1.x run the UI converted itself (Playground, local sessions, samples), and for any run `previewOf` flags (a 1.x
document from GCS or a hook, any Cloud Trace document) "ATIF 1.8" or "Cloud Trace" with a 16 px info glyph, as a button with a hover
state and a 44 px hit area on a phone. It opens a `role="dialog"` popover (UI kit `Menu`; click, tap, Enter or Space; the link takes
focus; Escape or an outside tap closes), 16 px padding, Body S: "Supports ATIF 2.0+", "This run has less detail than ATIF 2.0, so some
content may be missing." and an "About ATIF 2.0" link (the RFC 0004 pull request). One text for every source, no framework or BigQuery
instructions (each framework's skill owns how it reaches ATIF). The Source pill is left out when it says what the marker says ("Cloud
Trace"). A BigQuery or local read that fell back to 1.8 keeps its quiet line (`readerNote`). The KPI row has no Duration or Cost card
when the run has no measured or estimated time or cost (missing means hidden); it is two columns on a phone, three up to 1,024 px, 12 px apart.
**The view shows what ATIF contains.** Every figure and text comes from an ATIF field (core, or namespaced under
`extensions` or a 1.x `extra`) or is a plain aggregate of them (sum, max, count, a timestamp difference). Nothing is read
from spans, session events or other APIs inside the view; converters (`sources/`) stay at the edge. A missing field hides
its element: no State tab without a `state_delta` (the BigQuery plugin drops it), no thoughts-token line without
`reasoning_tokens`, no empty Duration, gate or settings row. A value the UI works out because ATIF has no field says
"est." or reads with "~", with its basis in the tooltip: tokens from text length, durations from timestamp gaps, and the
Context mode's split by part ("Split estimated"; ATIF has input and cached tokens, not a split). Fields with no dedicated
place go under **Other fields** (`otherFields.ts`, `STEP_KNOWN`/`BUNDLE_KNOWN`) on the step's Usage tab and the run
overview instead of being dropped: `task_id`, a step's `stop_reason`, `cost_source`, cache-write tokens, time to first
token, `parent_reason`, unknown `extensions` namespaces. Add a field to a known list only when the view draws it.
`atifCoverage.test.tsx` renders the RFC documents and the 2.0 goldens and asserts each leaf is in the run's Raw tab or
Other fields. The Playground's OTel spans view (labelled "OTel spans") is OpenTelemetry, not ATIF: it stays its own
view beside Waterfall | Context and never feeds the ATIF views. A platform mark (Slack and the like) comes from an extension, not
ATIF, and names that extension on hover.
**One context, or none** (`hasRunContext(t)`, one rule for the band, the KPI cards and the Context mode). A workflow
(`lens.nodes`) has no single context: each LLM node is its own agent with its own prompt, a function node has none. Its
band is titled "Tokens per call" and plots each call's prompt plus completion as bars (no line, no peak dot or label, no
"in context"), the KPI row has no Peak context card, and Context shows "Model calls N" with calls grouped by node, bars
scaled per node, "Context in this call · <node>" and "No model call" on a function node. A bundle's child runs are their
own trajectories and are never summed into the parent's line. Agents that transfer share the session's history and keep
the run-level line; the Request tab's context bar stays (a call's own context is valid). **The band** reads: title left,
Play, speed, the stepper and an Options menu right (kind filters and the cumulative line, kept in `adk.tracesOptions`),
the chart, the strips, then one legend line of the pin kinds present. A turn shows its `T<n>` label and its dotted boundary only where the label fits on one row beside the last one shown (`layoutMarkLabels`), so many short turns on a narrow plot never overprint; the hover readout still names every turn. The hover readout is two lines ("Step 9 · Turn 2",
"2.7k tokens in context"); cost and cumulative figures appear only with the cumulative line on. Mark labels are cut to
about 24 characters with the full text in the tooltip and readout. It opens collapsed under 1,000 px of window height
(`adk.tracesBand` keeps the last choice). Step numbers are the ATIF `step_id` everywhere (the tree shows it once per step).
**Final-gate rules.** The band's axis, stepper and slider count ATIF steps (tick k sits on the row of step k, labelled with
its id; Next moves one step). The Options menu's toggles are one `menuitemcheckbox` button each (no nested switch, so the
arrow keys reach every row). The legend names only pin kinds; a strip button's `title` carries its full name. Workflow
bars fill about 60% of a slot. A figure the document does not measure (`!summary.measured`) reads "~", with "Estimated
from text length" on hover: the peak label, the readout, Context's call meta and the Peak context card. A 1.x run whose
spans nest a model call inside a tool span (an AgentTool's child agent) gets `extra.agent_tool` on those steps from
`spansToAtif.ts`, and `hasRunContext` is then false: the band plots tokens per call and Context groups calls by agent
(a 2.0 bundle's children are their own trajectories). Context draws 50 calls either side of the open call (Show earlier
and later calls grow it); a step with no model call opens at the next one, not the peak. Other fields fold a list of plain
values (token ids, logprobs) into one line. A mark-label row exists only when a label fits.

// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// Copy for Scenes & Empty States, Playground/Deploy/Traces/Monitoring polish, the Selection row and Tune pages.
// Re-exported from src/copy.ts: keep all export names unique across copy/*.ts.

// ── Builder Home Empty (B6) ───────────────────────────────────────────────────────────────────
export const ACC_HOME_EMPTY_TITLE = 'Build your first agent';
export const ACC_BUILD_HOME_EMPTY_BODY = 'Create your first agent with Agents CLI to get started.';

// ── Empty-state Scenes Registry (`#/tune/scenes`) ────────────────────────────────────
export const ACC_SCENE_STORY = {
  agents: 'No agents yet, the first run. The face peeks out of an open box: a new agent, not built yet. Next: build an agent.',
  search: 'Nothing matches. The face looks into an empty lens. Next: change or clear the search.',
  evals: 'No evaluation runs yet. The gauge’s needle rests at zero. Next: run an eval set.',
  datasets: 'No datasets yet. Shapes drop into an empty tray. Next: add a dataset.',
  deployments: 'Nothing deployed yet. The face waits at the foot; a path climbs to the target. Next: deploy the agent.',
  traces: 'No traces or sessions yet. A trace’s span places stand empty on a time grid. Next: run the agent once.',
  logs: 'No logs in this window. Entries stand on the timeline either side of the window, none inside. Next: widen the range.',
  learnings: 'No learnings yet. A sprout comes up beside the face. Next: let the agent run; learnings come from use.',
  clear: 'Nothing needs attention, the one good-news scene. The face smiles. Next: nothing to do.',
  extensions: 'No extensions installed. A puzzle piece waits beside the empty slot of its shape on the board. Next: add an extension.',
  unavailable: 'This agent can’t use this section; it serves other kinds of agent. A board of sockets in other outlines, and the face fits none of them. Next: pick an agent the section serves.',
  connect: 'The page reads from a service that isn’t connected yet. The plug stops short of the service’s socket; nothing failed. Next: connect.',
  unreachable: 'Something went wrong: a read failed or the view stopped. The line to the service is broken and the face squeezes its eyes. Next: refresh.',
  canvas: 'Nothing selected, or nothing to draw. An empty frame waits on a canvas. Next: select an item.',
  events: 'No events yet in this session. A list stands empty beside the face and its speech bubble. Next: send a message.',
  manifest: 'No manifest yet. An unwritten spec sheet with a folded corner waits beside the face. Next: copy the command for your coding agent.',
  monitoring: 'No metrics yet. A chart’s baseline rests flat at zero under its unrecorded curve while the face watches. Next: deploy the agent to collect metrics.',
  graph: 'No graph yet. A root node branches along curved edges to empty tool places while the face looks on. Next: run the agent locally.',
  event: 'No event selected. Curly braces hold an empty payload place open beside the face. Next: pick a message or tool call.',
  registry: 'Not in Agent Registry yet. Seated agent entries stand on the registry board above an open agent slot while the face waits beside it. Next: deploy once to register.',
  improve: 'Nothing to optimize yet. Ascending steps climb toward an unreached gem while the face looks up from the first step. Next: deploy the agent first.',
} as const;

export const ACC_SCENE_PLACES: Record<keyof typeof ACC_SCENE_STORY, { page?: string; section?: string }> = {
  agents: { page: 'The Builder Home with no agents; an All agents page with no agents' },
  search: { page: 'Fleet overview at a scope with no agents; a trace that no longer exists' },
  evals: { page: 'Evaluations with no runs yet' },
  datasets: { page: 'Datasets with none yet' },
  deployments: { page: 'Deployments with nothing deployed' },
  traces: { page: 'Traces with nothing deployed, nothing in its environment, none yet, or no messages', section: 'The Playground canvas’s Trace tab' },
  logs: { section: 'Deployment logs with no entries yet' },
  learnings: { page: 'Learnings with no source yet, or with nothing to learn yet' },
  clear: { page: 'Everything healthy with nothing to escalate' },
  extensions: { page: 'An extension tab with none installed; an extension not installed on this agent' },
  unavailable: { page: 'A section the agent can’t use; an extension that can’t run on this agent' },
  connect: { page: 'Connect to Google Cloud, on Deployments and the Operate pages' },
  unreachable: { page: 'Every error state: a page that failed to load or draw', section: 'A section that failed to load (Monitoring’s Turns charts)' },
  canvas: {},
  events: { section: 'The Playground canvas’s Events tab' },
  manifest: { section: 'Inspect’s Manifest section with no manifest file' },
  monitoring: { page: 'Monitoring with nothing deployed or nothing in the environment' },
  graph: { section: 'The Playground canvas’s Graph tab with no graph' },
  event: { section: 'The Playground canvas’s Event tab with no event picked' },
  registry: { page: 'Agent Overview for a local agent Agent Registry doesn’t list yet' },
  improve: {},
};

export const ACC_SCENES_TITLE = 'Scenes';
export const ACC_SCENES_LIGHT = 'Light';
export const ACC_SCENES_DARK = 'Dark';
export const ACC_SCENES_REPLAY = 'Replay entrances';
export const ACC_SCENES_PAGE = 'Page size';
export const ACC_SCENES_SECTION = 'Section size';
export const ACC_SCENES_NOWHERE = 'Nowhere yet';
export const ACC_DEPLOY_INSTANCE = 'Instance';
export const ACC_DEPLOY_INSTANCE_NEW = 'Creates a new instance';

// ── Tune Review Pages (`src/tune/*`) ────────────────────────────────────────────────────────────────────────────
export const ACC_TUNE_ICON_STORIES_TITLE = 'Icon stories';
export const ACC_TUNE_ICON_OUTLINED_REST = 'Outlined (rest)';
export const ACC_TUNE_ICON_SELECTED_FILLED = 'Selected (filled)';
export const ACC_TUNE_ICON_MARK_COL = 'Mark';
export const ACC_TUNE_ICON_UNLISTED_COL = 'No registry entry';
export const ACC_TUNE_ICON_AVATAR_GLYPH = 'avatar';
export const ACC_TUNE_ICON_AVATAR_ALT = 'Ada Lovelace';
export const ACC_TUNE_ICON_HOLDS_STILL = 'holds still (selected)';
export const ACC_TUNE_ICON_NO_STORY = 'no story yet';
export const ACC_TUNE_ICON_NOTE_ART = 'art';
export const ACC_TUNE_ICON_NOTE_FILL = 'fill';
export const ACC_TUNE_ICON_NOTE_STROKE = 'heavier stroke';
export const ACC_TUNE_ICON_NOTE_OUTLINED = 'outlined';
export const accTunePxHeading = (px: number): string => `${px}px`;
export const ACC_TUNE_SELECTED_TITLE = 'Selected icons';
export const ACC_TUNE_SELECTED_REST = 'Rest';
export const ACC_TUNE_SELECTED_RECOMMENDED = 'Selected: recommended';
export const ACC_TUNE_SELECTED_RUNNER_UP = 'Selected: runner-ups';
export const ACC_TUNE_SELECTED_FONT = 'Selected: font form (today)';
export const accTuneMeansSays = (means: string, says: string): string => `${means}: ${says}`;
export const accTuneEffectRowMeta = (storyLabel: string, note: string, size: number): string =>
  `${storyLabel}, ${note}${size !== 20 ? ` (${size}px)` : ''}`;
export const accScenesPlacePrefix = (label: string): string => `${label}: `;

// ── Playground Artifact Sizes (C7) ──────────────────────────────────────────────────────────────────────────────
export const accFileSize = (bytes: number): string =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
export const accArtifactFact = (mime: string, bytes: number): string => `${mime}, ${accFileSize(bytes)}`;

// ── Table Selection Row (B7 read-only Compare) ─────────────────────────────────────────
export const ADK_EVAL_SELECTED = '{count} selected';
export const ADK_EVAL_CLEAR_SELECTION = 'Clear selection';

// ── Traces Stage 2 Detail ───────────────────────────────────────────────────────────────────────────

// ── Streamlined Empty-state CTAs & Body Lines ─────────────────────────────────────────
export const ACC_EMPTY_BACK_HOME = 'Back to Home';
export const ACC_EMPTY_OPEN_OVERVIEW = 'Open Overview';
export const ACC_EMPTY_REFRESH = 'Refresh';
export const ACC_EMPTY_WRITE_PROMPT = 'Write a prompt';
export const ACC_DEPLOYMENTS_EMPTY_BODY = 'Deploy {agent} to serve traffic and track revisions, logs, and metrics.';
export const ACC_TRACES_EXT_EMPTY_BODY = 'Runs recorded by this extension show here once the agent runs.';

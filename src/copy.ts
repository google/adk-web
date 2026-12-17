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

/**
 * copy.ts — Centralized user-facing strings.
 *
 * WHY THIS FILE EXISTS
 * --------------------
 * User-facing copy that appears in 2+ places lives here so a copy change is a
 * one-line diff. This prevents the recurring problem of refactor commits and
 * stale long-lived branches silently overwriting recent text edits during
 * merge/rewrite operations (see `RULES.md` → "User-facing copy").
 *
 * WHEN TO ADD TO THIS FILE
 * ------------------------
 * - The string is a label, placeholder, tooltip, aria-label, heading, or
 *   button text that appears in more than one component.
 * - The string is part of a recognizable pattern (e.g. all "Search X"
 *   placeholders, all empty-state messages).
 *
 * WHEN NOT TO ADD
 * ---------------
 * - One-off strings used in a single component (keep inline).
 * - Mock/sample data (e.g. fake email subjects in `mocks/`).
 * - Developer-facing strings (console logs, error messages thrown to devs).
 * - Class names, route paths, identifiers, or any value used as a key.
 *
 * NAMING CONVENTION
 * -----------------
 * SCREAMING_SNAKE_CASE prefixed by category:
 *   BUTTON_*       — button text
 *   LABEL_*        — form field labels, list-item labels, generic labels
 *   PLACEHOLDER_*  — input placeholders
 *   HEADING_*      — section/page headings (h1..h4, panel titles)
 *   TOOLTIP_*      — tooltip / icon-button title text
 *   ARIA_*         — aria-label values (often invisible)
 *   NAV_*          — navigation labels (nav rail, breadcrumbs, back links)
 *   MENU_*         — menu items
 *   DESCRIPTION_*  — helper/supporting text under a label or heading
 *   EMPTY_*        — empty-state messages
 *   STATUS_*       — status pill / badge text
 *   DIALOG_*       — dialog headlines / bodies
 *   STEP_*         — sequential step instructions
 *
 * KEEP THIS FILE FLAT. Don't introduce nested objects — a flat namespace is
 * easier to grep, easier for AI tools to discover, and produces cleaner
 * import lists.
 */

// ─── Buttons ─────────────────────────────────────────────────────────────────

export const BUTTON_CANCEL = 'Cancel';
export const BUTTON_DELETE = 'Delete';
export const BUTTON_RENAME = 'Rename';
export const BUTTON_LEAVE = 'Leave';
export const BUTTON_DISCONNECT = 'Disconnect';
export const BUTTON_DISMISS = 'Dismiss';
export const BUTTON_ADD = 'Add';
export const BUTTON_SIGN_OUT = 'Sign out';

export const LABEL_DESCRIPTION = 'Description';
export const LABEL_AGENT = 'Agent';
export const LABEL_PROJECT = 'Project';
export const LABEL_LABEL = 'Label';
export const LABEL_NEEDS_REVIEW = 'Needs review';

// ─── Placeholders ────────────────────────────────────────────────────────────

// Search placeholders — standardized: no trailing "..." anywhere
export const PLACEHOLDER_SEARCH = 'Search';

// Prompt-input placeholders (the "Describe X" family — kept distinct
// because each fills a semantically different field; all use sentence case
// without trailing punctuation)
export const PLACEHOLDER_ASK_AGENT = 'Ask an agent';
// Composer demo shortcut. Typing the standalone word below into an opted-in
// composer replaces it outright with the canned prompt — a stage shortcut so a
// long prompt doesn't have to be typed live. The trigger is deliberately
// case-SENSITIVE and whole-word: lowercase "app" and longer words like
// "application" are left alone, so only the exact demo keystroke fires it.
// Not a placeholder — this text lands in the composer as real user input.

// ─── Composer shortcut: Agent ───
// Typing the whole word "Agent" in the composer expands to COMPOSER_SHORTCUT_AGENT_PROMPT, a canned demo prompt.
// The two knowledge-source PDFs seeded into the composer as attachment tiles
// alongside the Agent shortcut prompt. Their names also surface in the scripted
// run status below ("Reading 'Common IT guide'" / "Reading 'Frequent Q&As'").

// ─── Composer shortcut: Media ───
// Typing the whole word "Media" in the composer expands to COMPOSER_SHORTCUT_MEDIA_PROMPT.
// Drag edge on the expanded left nav rail.
export const ARIA_RESIZE_NAV_RAIL = 'Resize navigation';

// ─── Hero agent switcher (new-chat composer) ─────────────────────────────────
// The softly-floating agents below the hero composer. Names are playful; the
// tagline is the agent's specialty shown on hover / under the name.
// Menu item (composer "+" → Agents) that re-reveals the floating agents after
// they've been minimized.
// Menu item (composer "+" → Agents) that hides the floating agents while shown.
// Composer "+" menu → Project flyout: trigger label + clear-selection item.
// Additional agents revealed when the "more" bubble bursts.

// ── Memory & skill demo flows (prototype) ────────────────────────────────────
// A canonical set of six short, self-contained flows that show how an agent
// commits something to Memory or a Skill — add / update / remove — across both
// explicit (the user instructs) and proactive (the agent notices) triggers.
// Memory holds durable facts/preferences about you; Skills hold repeatable
// how-to procedures. Each flow lives in the "Demo flows" Prototype panel.

// Shared: a single Undo affordance used by every "removed" recognition card.
// The shared coworker agent this flow runs as.

// Q&A card placeholders — answer fields where the user can add their own response.

// ─── Tooltips (icon-button titles, hover hints) ──────────────────────────────

export const TOOLTIP_CLOSE = 'Close';
export const TOOLTIP_MORE = 'More';
export const TOOLTIP_MORE_OPTIONS = 'More options';
// Generic side-panel toggle in the shared session header (chat + task).
export const TOOLTIP_SHOW_PANEL = 'Show panel';
export const TOOLTIP_HIDE_PANEL = 'Hide panel';
export const TOOLTIP_COPY_CODE = 'Copy code';
/** A code block in agent text that names no language, as its header says. */
export const MARKDOWN_CODE_LABEL = 'Code';
export const TOOLTIP_COPY_RESPONSE = 'Copy response';
export const TOOLTIP_SETTINGS = 'Settings';
// Nav-rail settings icon tooltip — the rail's gear opens settings AND help.
export const TOOLTIP_SETTINGS_HELP = 'Settings & help';
export const TOOLTIP_NOTIFICATIONS = 'Notifications';
export const MENU_SHARED_CHATS = 'Shared chats';
export const TOOLTIP_SWITCH_MODE = 'Switch mode';
export const TOOLTIP_JUMP_TO_BOTTOM = 'Jump to bottom';
export const ARIA_AGENT_PROMPT_INPUT = 'Agent prompt input';
export const ARIA_USE_MICROPHONE = 'Use microphone';
export const ARIA_CLOSE = 'Close';
export const ARIA_COLLAPSE_SIDEBAR = 'Collapse sidebar';
/** Accessible label for the SearchBar's clear (×) button, which empties the typed query. */
export const ARIA_CLEAR_QUERY = 'Clear query';
// Alias retained for agent-builder panels merged from main (e.g. AddToAgent.tsx).
// Heading for the global "Pinned" section that sits above Recents in the nav
// rail. Aggregates everything the user has pinned across the app — chats,
// tasks, agents, projects, and dashboards.
export const ACC_GROUP_BUILD = 'Build';
export const LABEL_REGION = 'Region';
export const HEADING_SETTINGS = 'Settings';
export const ACC_BUTTON_JUMP_TO_LATEST = 'Jump to latest';
export const ACC_ARIA_TOGGLE_DETAILS = 'Toggle details';
// Subtext shown under the agent trigger node on the graph (type label).
// Empty-state strings for the "Add to agent" tool picker menu pages.
// Shown in the "add step / add node" creation panels so developers can find the
// loop node. Includes the "(Loop)" qualifier to disambiguate which primitive
// they're adding.
// Shown everywhere AFTER the node has been added (node title, properties panel,
// run timeline headers). No "(Loop)" qualifier — the node is already on the
// canvas, so the shorter name reads cleaner.

// ============================================================================
// Additional strings (audit follow-up)
// ============================================================================
//
// Brand/connector names (Google Drive, Gmail, etc.) are NOT in this file.
// They live in `data/connectors/*.json` and are loaded by `connectorLoader.tsx`.
// If you find brand names duplicated across components, point those components
// at the connector loader instead of adding the brand name here.
//
// Node-type labels (Loop, Code, Condition, Approval, Webhook, etc.) are NOT
// in this file either. They live in `components/agent-builder/triggerDefinitions.ts`
// and the icon registry in `components/agent-builder/icons/NodeIcons.tsx`.
// If you find node type labels duplicated, point components at those registries.
//
// Model names (Gemini 2.5 Pro, '3 Flash • Preview', model descriptions, etc.)
// are NOT in this file. They live in `data/models.ts` as a typed registry.
// Read them via `import { MODELS, REAL_MODELS, getModel } from '/data/models.ts'`.
// ============================================================================

// ─── Buttons ─────────────────────────────────────────────────────────────────

export const BUTTON_SAVE = 'Save';
export const BUTTON_SHOW_LESS = 'Show less';
export const BUTTON_SHOW_MORE = 'Show more';

// Q&A card actions — also reused as labels on the same buttons.

// ─── Labels ──────────────────────────────────────────────────────────────────

// Generic field labels
export const LABEL_NAME = 'Name';
export const LABEL_STATUS = 'Status';
export const LABEL_YESTERDAY = 'Yesterday';
// UX-friendly relative-time units used by `formatRelativeTimeVerbose`.
export const LABEL_TIME_JUST_NOW = 'Just now';
export const LABEL_SHARED = 'Shared'; // Distinct from node-type-label "Parallel"; UI parallel-branch label

// Type selector labels (Schema/Type pickers)

export const LABEL_PREVIEW = 'Preview';

// Status labels (status pills, version states)
export const STATUS_DRAFT = 'Draft';
export const LABEL_REJECTED_BRANCH = 'Rejected';

// Skill action types (sub-agent / skill template names)

// ─── Headings ────────────────────────────────────────────────────────────────

// ─── Slash-command skills (New task experience) ──────────────────────────────

// ─── Menu items ──────────────────────────────────────────────────────────────

export const MENU_RENAME = 'Rename';
// Dashboard Refresh combo-button — primary segment label + auto-refresh
// frequency presets (in the chevron dropdown). The primary segment always
// performs an immediate refresh; the presets only change the segment's label
// (no real timer runs in the prototype).
export const BUTTON_REFRESH = 'Refresh';
export const MENU_DELETE = 'Delete';
export const MENU_PIN_TO_NAVIGATION = 'Pin';
export const MENU_UNPIN = 'Unpin';
export const MENU_ADD_TO_PROJECT = 'Add to project';
// Filter chips for the Flows library modal (CatalogModal filterOptions).
export const FILTER_ALL = 'All';
// The 1P (Google) counterpart of the line above. For Google first-party apps
// there is NO account choice — the agent always acts as its own Google (Gaia)
// account (per PM: "1P connector — only log in with the agent's Gaia account,
// never a user's"). So the authorize dialog states that fixed fact instead.
// Tooltip/label prefix for who a shared (coworker) agent is shared with
// Link on the shared-agent hover card → opens the agent's customize page

// ─── Tooltips ────────────────────────────────────────────────────────────────

export const TOOLTIP_COLLAPSE = 'Collapse';
export const TOOLTIP_EXPAND = 'Expand';
// Shown when the user tries to enable a skill but the per-agent enabled-skill
// cap has already been reached.
export const DIALOG_DELETE_CHAT_TITLE = 'Delete chat?';
export const DIALOG_DELETE_CHAT_BODY = 'Shared links, images, videos, and files associated with this chat will also be deleted';
/** Confirm button label for the remove-access dialog. */
export const BUTTON_REMOVE = 'Remove';
export const DIALOG_RENAME_CHAT_TITLE = 'Rename this chat';
export const DIALOG_RENAME_CHAT_FIELD_LABEL = 'Chat name';

// ─── Share chat dialog (nav rail chat overflow → Share) ─────────────────────
// Creates a public, revocable link that grants read access to a chat session.
/** Button label in the error state that retries link creation. */
export const BUTTON_TRY_AGAIN = 'Try again';

/** Footer button that dismisses the Share chat dialog. */
export const BUTTON_CLOSE = 'Close';

// Notifications popover — empty (zero) state, per filter tab. "All" is the
// default zero state; "Mentions" and "Unread" get their own tab-specific copy.

// Notifications popover — header title + filter tabs.
/**
 * Dashboard canvas pan/zoom toolbar tooltips. The canvas is an
 * infinite-style world the user pans around; these tooltips drive
 * the +/- and "fit" buttons in the top-right of the dashboard header.
 */
export const TOOLTIP_ZOOM_IN = 'Zoom in';
export const TOOLTIP_ZOOM_OUT = 'Zoom out';
// Home composer's project picker chip (below the input, both Chat and Work modes).

/**
 * Dashboard view/edit mode toggle (centered in the dashboard header).
 * View mode hides every authoring affordance (right rail, dotted canvas,
 * widget-edit menu items); edit mode is the default while building.
 */
export const LABEL_VIEW = 'View';
export const LABEL_COPIED = 'Copied';
// Shown on an attachment card when its media preview fails to load.
export const STATUS_NO_MEDIA = 'No media';
export const BUTTON_BACK = 'Back';

// Agent config panel header (CustomizeView) — dynamically generated summary
// shown under the agent title. Intentionally does not repeat the agent's
// title, which is already shown directly above this summary. Regenerated
// (and re-persisted on the agent record) any time the instructions change,
// so it always reflects the agent's *current* overall purpose rather than a
// generic label. Deliberately just the purpose — it does NOT append a
// "using <skills/apps>, with memory" clause, since that config is already
// fully visible in the Apps/Skills/Memory chip rows directly below and
// repeating it here is redundant.
//
// This must read as an actual *summary* of the agent's configuration, not a
// restatement of the Instructions field shown further down the same panel —
// the two should never be character-for-character identical. When a
// hand-authored `summary` is available on the agent record (already the
// convention used for automation cards elsewhere), prefer it outright since
// it's already a true paraphrase. Otherwise, fall back to condensing the
// instructions into a shorter line rather than echoing them verbatim.

// Fallback used only when the agent has no hand-authored `summary` (e.g. a
// newly-created agent with freeform instructions typed by the user).
// Condenses a — likely multi-clause — instructions string down to a single,
// easy-to-read line: the leading clause (the agent's core purpose) plus a
// light gesture at the rest of the workflow, rather than reprinting every
// step verbatim.

export const BRAND_DEFAULT_NAME = 'Agent Command Center';
export const TOOLTIP_CLOSE_SIDEBAR = 'Close sidebar';
export const TOOLTIP_OPEN_SIDEBAR = 'Open sidebar';

// ─── Add menu & nested submenus ──────────────────────────────────────────────
// Section headers within the Agents submenu of the @mention / "+" menu.

// ─── Canvas ───
export const ACC_ARIA_RESIZE_CANVAS = 'Resize canvas';

// ─── Prototype options (lane: captain) ───
/** Accessible name of the area-wide options section in the settings menu (above the page's own options). */
export const ACC_OPTIONS_ARIA = 'Prototype options';
/** The settings menu's Theme row and its choices. */
export const ACC_MODULE_RAIL_THEME = 'Theme';
export const ACC_MODULE_RAIL_THEME_SYSTEM = 'System';
export const ACC_MODULE_RAIL_THEME_LIGHT = 'Light';
export const ACC_MODULE_RAIL_THEME_DARK = 'Dark';
export const ACC_OPTION_LAYOUT = 'Layout';
// ─── Builder experience: App canvas header + preview (lane: canvas) ───
/** Canvas header control: the app canvas grows to fill the window, and shrinks back. */
export const ACC_CANVAS_ENTER_FULL_SCREEN = 'Full screen';
export const ACC_CANVAS_EXIT_FULL_SCREEN = 'Exit full screen';
export const ACC_CANVAS_COLLAPSE = 'Close canvas';
/** The ✕ in the floating settings panel's header. */
export const ACC_SETTINGS_PANEL_CLOSE = 'Close settings';
/** The side panel card: the drag edge on its left side. */
export const ACC_PANEL_ARIA_RESIZE = 'Resize side panel';
/** Entry rows: "Open plan", "Open app", "Open versions". */
export const ACC_PANEL_OPEN_ENTRY = 'Open {name}';
// The expanded canvas: tabs and their toolbars (shared/canvas).
export const ACC_CANVAS_TABS_ARIA = 'Open views';
/** A tab's ✕: {tab} is the tab's label. */
export const ACC_CANVAS_TAB_CLOSE = 'Close {tab}';

// ─── ADK prototype (views/command-center/adk) ──────────────────────────────────
// The `adk web` dev UI with its cloud command center, in the UI kit.
export const ADK_GROUP_BUILD = ACC_GROUP_BUILD;
export const ADK_GROUP_EVALUATE = 'Evaluate';
export const ADK_GROUP_SHIP = 'Ship';
export const ADK_GROUP_OPERATE = 'Operate';
export const ADK_NAV_PLAYGROUND = 'Playground';
export const ADK_NAV_EVAL_RUNS = 'Evaluations';
export const ADK_NAV_DATASETS = 'Datasets';
export const ADK_NAV_DEPLOYMENTS = 'Deployments';
export const ADK_NAV_SESSIONS = 'Sessions';
export const ADK_NAV_LOGS = 'Logs';
export const ADK_NAV_MONITORING = 'Monitoring';
export const ADK_CLOUD_PROVIDER = 'Google Cloud';
export const ADK_CLOUD_NOT_CONNECTED = 'Not connected';
export const ADK_CLOUD_CONNECT = 'Connect to Google Cloud';
export const ADK_CLOUD_SIGNED_IN_AS = 'Signed in as {account}';
/** The footer on the team instance when the person's sign-in has lapsed (IAP still lets them in). */
export const ADK_CLOUD_SIGNED_OUT = 'Signed out';
export const ADK_CLOUD_SIGN_IN_AGAIN = 'Sign in again';
export const ADK_CLOUD_PROJECT = LABEL_PROJECT;
/** A typed project id the search didn't return (no access to list it, or not found yet): pick it as typed. */
export const ADK_CLOUD_PROJECT_USE = 'Use {project}';
/** Under that option. */
export const ADK_CLOUD_PROJECT_USE_HINT = 'Not in your project list';
export const ADK_CLOUD_REGION = LABEL_REGION;
/** Under a region field whose value `agents-cli deploy` refuses. */
export const ADK_REGION_INVALID = 'Use one region, such as us-east1 or europe-west4.';
export const ADK_CLOUD_ADC_LABEL = 'Application Default Credentials';
/** Re-authentication command for local Application Default Credentials. */
export const ADK_CLOUD_ADC_LOGIN_COMMAND = 'gcloud auth application-default login';
/** Fallback explanations when the local hub reports missing/expired/non-user ADC without a note. */
export const ADK_CLOUD_ADC_MISSING = 'No local Google Cloud credentials found. Run gcloud auth application-default login.';
export const ADK_CLOUD_ADC_EXPIRED = 'Your local Google Cloud credentials expired or couldn’t be refreshed. Run gcloud auth application-default login.';
export const ADK_CLOUD_ADC_NOT_USER = 'Local Application Default Credentials aren’t a user account. Run gcloud auth application-default login.';
/** Summarizes repeated per-region 403 permission notes for the same project and role on Builder Home. */
export const adkCloudAccessRegionSummary = (prefix: string, project: string, regionCount: number, suffix: string) =>
  `${prefix} in ${project} across ${regionCount} regions ${suffix}`;
/** Summarizes repeated permission notes across two or more projects sharing the same missing roles. */
export const adkCloudAccessProjectsSummary = (projects: readonly string[], roles: readonly string[]) => {
  const projectList =
    projects.length <= 2
      ? projects.join(' and ')
      : `${projects[0]}, ${projects[1]}, and ${projects.length - 2} other${projects.length - 2 === 1 ? '' : 's'}`;
  const roleList =
    roles.length <= 2
      ? roles.join(' and ')
      : `${roles.slice(0, -1).join(', ')}, and ${roles[roles.length - 1]}`;
  return `Cannot access ${projects.length} projects (${projectList}): grant ${roleList}, or remove inaccessible projects in Manage projects.`;
};
/** Top-bar account labels when local ADC expired or is not a user account. */
export const ADK_CLOUD_SIGN_IN_EXPIRED = 'Google Cloud sign-in expired';
export const ADK_CLOUD_SIGN_IN_REQUIRED = 'Google Cloud sign-in required';
/** Confirm button in Google Cloud setup to re-check local credentials after signing in. */
export const ADK_CLOUD_CHECK_AGAIN = 'Check again';
/** A failed Connect or Save in the Google Cloud dialog. */
export const ADK_CLOUD_SAVE_ERROR = "Couldn't save: {message}";
export const ADK_AUTH_IAP_USER = 'Google Account';

// Times and amounts.
export const ADK_TIME_JUST_NOW = LABEL_TIME_JUST_NOW;
export const adkTimeAgo = (n: number, unit: 'minute' | 'hour' | 'day') =>
  `${n} ${unit}${n === 1 ? '' : 's'} ago`;

// Deploy targets.
export const ADK_TARGET_AGENT_RUNTIME = 'Agent Runtime';
export const ADK_TARGET_CLOUD_RUN = 'Cloud Run';
export const ADK_TARGET_GKE = 'GKE';

// Playground: header, landing and chat box.
export const ADK_PLAYGROUND_CURRENT_SESSION = 'Current session';
export const ADK_PLAYGROUND_NEW_SESSION = 'New session';
export const ADK_PLAYGROUND_DEPLOY = 'Deploy';
export const ADK_PLAYGROUND_COMPOSER = 'Message {agent}';
export const ADK_PLAYGROUND_MENU_COPY_SESSION_ID = 'Copy session ID';
export const ADK_PLAYGROUND_MENU_EXPORT = 'Export session';
export const ADK_PLAYGROUND_MENU_RENAME = 'Rename session';
export const ADK_PLAYGROUND_RENAME_TITLE = 'Rename this session';
export const ADK_PLAYGROUND_RENAME_FIELD = 'Session name';
export const ADK_PLAYGROUND_RENAME_FAILED = 'Couldn’t rename this session: {message}';
export const ADK_PLAYGROUND_MENU_DELETE = 'Delete session';
export const ADK_PLAYGROUND_DELETE_TITLE = 'Delete this session?';
export const ADK_PLAYGROUND_DELETE_BODY = 'Its events, state, and traces go with it. The agent itself stays as it is.';
export const ADK_PLAYGROUND_RUN_FAILED = 'The agent didn’t finish: {message}';
export const ADK_PLAYGROUND_SESSION_LOAD_FAILED = 'Couldn’t open this session: {message}';
export const ADK_PLAYGROUND_SEND_FAILED = 'Couldn’t send your message: {message}';
export const ADK_PLAYGROUND_SEND_AGAIN = 'Send again';
export const ADK_REPLAY_RERUN_TITLE = 'Re-run earlier prompts?';
export const ADK_REPLAY_RERUN_BODY = 'This agent keeps its own sessions, so earlier turns can’t be copied. Replay sends the earlier prompts again in a new chat, and tools may run again.';
export const ADK_REPLAY_RERUN_CONFIRM = 'Re-run prompts';
export const ADK_REPLAY_FAILED = 'Couldn’t start the replay: {message}';
export const ADK_REPLAY_UNSENT = 'Replay stopped. Not sent: {prompts}';
export const ADK_REPLAY_APPROVAL_ANSWER = '(an approval answer)';
export const ADK_PLAYGROUND_SEND_STOPPED = 'Stopped before it was sent';
export const ADK_PLAYGROUND_WAIT_FOR_REPLY = 'Wait for the reply to finish';

// Playground header: the agent and session pickers (the dev UI's two header pills, as menus).
export const adkHeaderSessionAria = (session: string) => `Session: ${session}. Choose another session`;
export const ADK_HEADER_SESSIONS_MENU = 'Sessions';
export const ADK_HEADER_NO_SESSIONS = 'No past sessions with this agent';
export const ADK_HEADER_SESSIONS_LOADING = 'Loading sessions';
/** A session with no messages yet: it has nothing to be named after. */
export const ADK_SESSION_EMPTY = 'Empty session';

// What each page is for (`adk/adkModules.ts`).
export const ADK_RAIL_DESC_PLAYGROUND = 'Talk to your agents and inspect every run';
/** An extension agent's Playground row when its serving extension links it elsewhere. */
export const adkRailPlaygroundLink = (title: string) => `Opens ${title} in a new browser tab`;
export const ADK_RAIL_DESC_DEPLOYMENTS = 'Ship agents to Agent Runtime, Cloud Run, or GKE';
export const ADK_RAIL_DESC_MONITORING = 'Requests, latency, and resources over time';

// Compact times for dense lists ("4m", "2h", "3d").
export const adkTimeShort = (n: number, unit: 'm' | 'h' | 'd') => `${n}${unit}`;
export const ADK_TIME_YESTERDAY = LABEL_YESTERDAY;

// ADK v3 — Ship and Operate pages: add new strings below this line.

// Playground thread: markers and the action row under a reply.
export const ADK_THREAD_ARIA = 'Conversation';
export const ADK_SESSION_LOADING = 'Loading session';
export const ADK_THREAD_CALLED = 'Called';
export const ADK_THREAD_CALLING = 'Calling';
export const ADK_THREAD_TOOL_FAILED = '{tool} failed';
export const ADK_THREAD_TRANSFERRED = 'Transferred to';
export const ADK_THREAD_UPDATED_STATE = 'Updated state';
export const ADK_THREAD_SAVED_ARTIFACT = 'Saved artifact';
export const ADK_THREAD_THOUGHT = 'Thought';
export const ADK_THREAD_THINKING = 'Generating response';
export const ADK_THREAD_INSPECT = 'Inspect event';
export const ADK_THREAD_VIEW_GRAPH = 'View graph';
export const ADK_THREAD_VIEW_TRACE = 'View trace';
export const ADK_THREAD_RESPONSE_ACTIONS = 'Response actions';
export const adkThreadTokens = (n: string) => `${n} tokens`;
export const ADK_THREAD_ANSWERED_BY = 'Answered by {agent}';
export const adkThreadShowEarlier = (count: number) =>
  `Show earlier turns (${count} hidden)`;

// Playground side panel.
export const ADK_PANEL_CLOSE = 'Close panel';
export const ADK_PANEL_TRACE = 'Trace';
export const ADK_PANEL_GRAPH = 'Graph';
export const ADK_PANEL_EVENTS = 'Events';
export const adkPanelTraceStatus = (runs: number, last: string) => `${runs} ${runs === 1 ? 'run' : 'runs'}, last ${last}`;
export const adkPanelGraphStatus = (agents: number, tools: number) =>
  `${agents} ${agents === 1 ? 'agent' : 'agents'}, ${tools} ${tools === 1 ? 'tool' : 'tools'}`;
export const adkPanelEventsStatus = (n: number) => (n ? `${n} ${n === 1 ? 'event' : 'events'}` : 'No events yet');
export const ADK_PANEL_SETTINGS_STREAMING = 'Stream responses';
export const ADK_PANEL_STATE = 'State';
export const ADK_PANEL_ARTIFACTS = 'Artifacts';
export const adkPanelOpenArtifact = (name: string) => `Open ${name}`;
/** An artifact row or dialog title for one version of a name saved more than once. */
export const adkArtifactVersionLabel = (name: string, version: number) => `${name} (v${version})`;
export const ADK_ARTIFACT_DOWNLOAD = 'Download';
export const ADK_ARTIFACT_CLOSE = 'Close';
export const ADK_ARTIFACT_LOADING = 'Loading';
export const ADK_ARTIFACT_NO_PREVIEW = 'No preview for this file type. Download it to open it.';
export const ADK_ARTIFACT_FAILED = 'Couldn’t load this artifact: {message}';
export const ADK_PANEL_COPY_ID = 'Copy session ID';
export const ADK_PANEL_COPIED = 'Copied';
export const ADK_CANVAS_TAB_TRACE = ADK_PANEL_TRACE;
export const ADK_CANVAS_TAB_EVENT = 'Event';
export const ADK_CANVAS_TAB_GRAPH = ADK_PANEL_GRAPH;
export const ADK_CANVAS_TAB_EVENTS = ADK_PANEL_EVENTS;
export const ADK_CANVAS_CLOSE = ACC_CANVAS_COLLAPSE;
export const ADK_TRACE_INVOCATION = 'Run';
export const ADK_TRACE_EMPTY_TITLE = 'No trace yet';
export const ADK_TRACE_EMPTY_BODY = 'Each message you send records a trace of the agent’s model calls and tool calls.';
export const ADK_TRACE_UNAVAILABLE_TITLE = 'Traces unavailable';
export const ADK_TRACE_UNAVAILABLE_BODY = 'This local runtime does not serve trace spans.';
export const ADK_TRACE_CLOUD_TITLE = 'Traces are in Cloud Trace';
export const ADK_TRACE_CLOUD_BODY = 'Open Operate → Traces to inspect runs recorded for this agent.';
export const ADK_TRACE_DEPLOYED_PROCESSING = 'Trace processing: times come from the chat until telemetry arrives';
export const ADK_TRACE_DEPLOYED_DELAYED = 'No telemetry yet: traces may be delayed or not exported';
export const ADK_TRACE_OPEN_FULL_PAGE = 'Open full page';
/** The deployed trace's source as the hub names it (`extra.source`). */
export const adkTraceDeployedFrom = (source: string | null) =>
  source === 'bigquery' ? 'From BigQuery telemetry' : source === 'cloud_trace' ? 'From Cloud Trace' : 'From telemetry';
export const ADK_TRACE_LOADING = 'Loading trace';
export const ADK_EVENT_PREV = 'Previous event';
export const ADK_EVENT_NEXT = 'Next event';
/** Beside Previous/Next event, under the Event tab: the word "Event" would repeat it and truncate at the canvas' 384px. */
export const adkEventPosition = (n: number, total: number) => `${n} of ${total}`;
export const ADK_EVENT_VIEW_EVENT = ADK_CANVAS_TAB_EVENT;
export const ADK_EVENT_VIEW_REQUEST = 'Request';
export const ADK_EVENT_VIEW_RESPONSE = 'Response';
export const ADK_EVENT_VIEW_LABEL = 'Event view';
export const ADK_EVENT_EMPTY_TITLE = 'Pick an event';
export const ADK_EVENT_EMPTY_BODY = 'Select a message or tool call in the conversation to see what the agent sent and received.';
export const ADK_EVENT_NO_LLM = 'This event has no model call behind it.';
export const ADK_EVENT_TRACE_UNAVAILABLE = 'Model-call traces are unavailable for this runtime.';
export const ADK_EVENT_TRACE_CLOUD = 'Model-call traces for deployed agents are recorded in Cloud Trace.';
export const ADK_EVENTS_COL_INDEX = '#';
export const ADK_EVENTS_COL_AUTHOR = 'Author';
export const ADK_EVENTS_COL_CONTENT = 'Content';
export const ADK_EVENTS_COL_TIME = 'Time';
export const ADK_EVENTS_EMPTY = 'Events show up here as the agent runs.';
export const ADK_GRAPH_TOOLS = 'Tools';
export const ADK_GRAPH_FIT = 'Fit to view';
export const ADK_GRAPH_MODEL = 'Model';
export const ADK_GRAPH_INSTRUCTION = 'System prompt';
export const ADK_GRAPH_LOADING = 'Loading graph';
export const ADK_GRAPH_LOAD_FAILED = 'Couldn’t load the agent graph';

// Operate and Ship pages: shared chrome.
export const ADK_PAGE_REFRESH = BUTTON_REFRESH;
export const ADK_PAGE_DEPLOYMENT = 'Deployment';
export const ADK_PAGE_NO_DEPLOYMENTS_TITLE = 'Nothing deployed yet';
export const ADK_PAGE_NO_DEPLOYMENTS_BODY = 'Deploy {agent} to read its sessions, logs, and metrics here';
export const ADK_PAGE_GO_DEPLOY = 'Go to Deployments';
export const ADK_PAGE_DISCONNECTED_TITLE = 'Connect to Google Cloud';
export const ADK_PAGE_DISCONNECTED_BODY = 'Deployments, sessions, logs, and metrics come from a Cloud project';
export const ADK_PAGE_LOAD_FAILED = 'Couldn’t load this: {message}';
// The error state's one action: it reads the data again, or reloads the page when nothing is wired.
export const ADK_PAGE_RETRY = 'Refresh';
export const ADK_PAGE_OPEN_CONSOLE = 'Open in Cloud console';
export const ADK_PAGE_SEARCH_CLEAR = ARIA_CLEAR_QUERY;
// A page's facts: About menu item and Done button label.
export const ACC_PAGE_ABOUT_ITEM = 'About';
export const ACC_PAGE_ABOUT_DONE = 'Done';
// About's facts are one column, each naming itself ("Dataset: smoke"): the name, this, the value.
export const ACC_PAGE_ABOUT_FACT_JOIN = ': ';
// About rows that replace the old meta line under a page title.
export const ACC_PAGE_ABOUT_DATASET = 'Dataset';
export const ACC_PAGE_ABOUT_STARTED = 'Started';
export const ACC_PAGE_ABOUT_RUN = 'Run';
export const ACC_PAGE_ABOUT_SOURCE = 'Source';
export const ACC_PAGE_ABOUT_ID = 'ID';
export const ACC_PAGE_ABOUT_ENVIRONMENT = 'Environment';
export const ACC_PAGE_ABOUT_FORMAT = 'Format';
// The header's environment picker and time range.
export const ADK_PAGE_ENVIRONMENT = 'Environment';
export const ADK_PAGE_RANGE = 'Time range';
export const adkPageRangeButton = (range: string) => `${ADK_PAGE_RANGE}: ${range}`;
export const ADK_PAGE_RANGE_7D = 'Last 7 days';

// Deployments.
export const ADK_DEPLOY_STATE_LIVE = 'Live';
export const ADK_DEPLOY_STATE_UPDATING = 'Updating';
export const ADK_DEPLOY_STATE_FAILED = 'Unhealthy';
export const ADK_DEPLOY_STATE_MISSING = 'Deployment missing';
export const ADK_DEPLOY_STATE_UNKNOWN = 'Unknown';
export const ADK_DEPLOY_STATUS_SUCCEEDED = 'Succeeded';
export const ADK_DEPLOY_STATUS_FAILED = 'Failed';
export const ADK_DEPLOY_COL_TARGET = 'Target';
export const ADK_DEPLOY_TRY = 'Try it';
export const ADK_DEPLOY_REVISION = 'Revision';

// New deploy dialog.
export const ADK_DEPLOY_DIALOG_TITLE = 'Deploy to Google Cloud';
export const ADK_DEPLOY_DIALOG_BODY = 'The deployment will keep running when you exit.';
export const ADK_DEPLOY_DIALOG_SOURCE = 'Source';
export const ADK_DEPLOY_DIALOG_SOURCE_LOCAL = 'Files on this machine';
export const ADK_DEPLOY_DIALOG_SOURCE_COMMIT = 'Last commit: {commit}';
export const ADK_DEPLOY_DIALOG_SOURCE_AT = '{commit} on {branch}: {subject}';
export const ADK_DEPLOY_DIALOG_SOURCE_DIRTY_ONE = '{file} isn’t committed, so no commit matches this deploy.';
export const ADK_DEPLOY_DIALOG_SOURCE_DIRTY = '{count} files aren’t committed, so no commit matches this deploy.';
export const ADK_DEPLOY_DIALOG_IDENTITY = 'Agent identity';
export const ADK_DEPLOY_DIALOG_GATEWAY = 'Gateway policy';
export const ADK_DEPLOY_SOURCE_UNCOMMITTED_ONE = '+ 1 uncommitted file';
export const ADK_DEPLOY_SOURCE_UNCOMMITTED = '+ {count} uncommitted files';
export const ADK_DEPLOY_DIALOG_TARGET = 'Where it runs';
export const ADK_DEPLOY_DIALOG_DISPLAY_NAME = 'Display name';
export const ADK_DEPLOY_DIALOG_SERVICE = 'Service name';
export const ADK_DEPLOY_DIALOG_CLUSTER = 'Cluster';
export const ADK_DEPLOY_DIALOG_UPDATE_NEW = 'Create a new instance';
export const ADK_DEPLOY_DIALOG_START = 'Deploy';
export const ADK_DEPLOY_DIALOG_RUNNING = 'Deploying';
export const ADK_DEPLOY_DIALOG_SUCCEEDED = 'Deployed';
export const ADK_DEPLOY_DIALOG_FAILED = 'Deployment failed';
export const ADK_DEPLOY_DIALOG_OUTPUT = 'Output';
export const ADK_DEPLOY_DIALOG_DONE = 'Done';
export const ADK_DEPLOY_DIALOG_HIDE = 'Hide';

// Try it (talk to a deployed agent).
export const ADK_TRY_TITLE = 'Talk to a deployed agent';
export const ADK_TRY_WARNING_TITLE = 'This is production traffic';
/** The note's title for a deployment whose env is not prod (dev, staging). */
export const ADK_TRY_NOTE_TITLE = 'This is the {env} environment, not production';
export const ADK_TRY_NOTE_TITLE_NO_ENV = 'This deployment isn’t marked as production';
export const ADK_TRY_WARNING_CODE = 'It runs the code last deployed to {agent}. Changes on this machine aren’t included.';
export const ADK_TRY_WARNING_QUOTA = 'Model calls use the deployment’s quota and are billed to {project}.';
export const ADK_TRY_WARNING_TOOLS = 'Tools run with the deployment’s identity and can change real data.';
export const ADK_TRY_WARNING_SESSIONS = 'The conversation is stored in the deployment’s sessions under the user ID below, and shows up in Sessions, Logs and Monitoring.';
export const ADK_TRY_USER = 'Talk as user ID';
export const ADK_TRY_USER_HELP = 'Pick one you’ll recognize in Sessions.';
/** On the team instance the hub only accepts the signed-in person's chat user ID. */
export const ADK_TRY_USER_REMOTE_HELP = 'Chat runs as you on the team instance, so this can’t be changed.';
/** On the team instance with no signed-in person, so no chat user ID. */
export const ADK_TRY_USER_SIGN_IN_HELP = 'Sign in to chat. On the team instance, chat runs as the signed-in person.';
export const ADK_TRY_START = 'Talk to deployed agent';
export const ADK_SUBAGENT_PILL = 'Subagent';

// Sessions.
export const ADK_SESSIONS_COL_EVENTS = 'Events';
export const ADK_SESSIONS_COL_LAST = 'Last activity';

// Logs.
export const ADK_LOGS_RANGE_15M = 'Last 15 minutes';
export const ADK_LOGS_COL_TIME = 'Time';
export const ADK_LOGS_COL_SEVERITY = 'Severity';
export const ADK_LOGS_COL_LOG = 'Log';
export const ADK_LOGS_COL_MESSAGE = 'Message';
export const ADK_LOGS_LOAD_MORE = 'Load older entries';

// Monitoring.
export const ADK_METRICS_RANGE_1H = '1 hour';
export const ADK_METRICS_RANGE_6H = '6 hours';
export const ADK_METRICS_RANGE_1D = '1 day';
export const ADK_METRICS_RANGE_7D = '7 days';
export const ADK_METRICS_RANGE_30D = '30 days';
export const ADK_METRICS_NO_DATA = 'No data in this range';
export const ADK_METRICS_ERROR_RATE = 'Error rate';
export const ADK_METRICS_ALERT_LINE = 'Alert {threshold}';
export const ADK_METRICS_OVER_ALERT_SINCE = 'Over the {threshold} alert since {time}';
export const ADK_METRICS_UNDER_ALERT = 'Under the {threshold} alert; peak {peak} at {time}';
export const ADK_METRICS_ERROR_PEAK = 'Peak {peak} at {time}';
export const ADK_METRICS_LATENCY_TAKEAWAY = 'p95 is {now} now, against {typical} typical';
export const ADK_METRICS_VS_BEFORE = 'vs the period before';
export const ADK_METRICS_PTS = '{delta} pts';
export const ADK_METRICS_SPARK_ARIA = '{label} over the range, latest {value}';
export const ADK_PAGE_LOADING = 'Loading';
export const ADK_PANEL_TRACE_STATUS_CLOUD = 'In Cloud Trace';
export const ADK_PANEL_TRACE_STATUS_UNAVAILABLE = 'Not available';
export const ADK_PANEL_TRACE_STATUS_PROCESSING = 'Processing';
export const ADK_PANEL_TRACE_STATUS_DELAYED = 'Delayed';
export const ADK_EVENT_FILE_EVENT = 'event.json';
export const ADK_EVENT_FILE_REQUEST = 'llm_request.json';
export const ADK_EVENT_FILE_RESPONSE = 'llm_response.json';
export const ADK_EVENT_FILE_TOOL_ARGS = 'tool_call_args.json';
export const ADK_EVENT_FILE_TOOL_RESPONSE = 'tool_response.json';
// The user's message has no model call of its own: its Request and Response come from the turn's first call.
export const ADK_EVENT_FROM_FIRST_CALL = 'This message went out in the turn’s first model call.';
export const ADK_ADD_UPLOAD = 'Upload files';
export const ADK_ADD_UPLOAD_DETAIL = 'Images, PDFs, audio and text, sent with your message';

// ── ADK Evaluate pages (Eval runs, Datasets): shared ─────────────────────────
export const ADK_RAIL_DESC_EVAL_RUNS = 'Score the agent against a dataset and compare runs';
export const ADK_RAIL_DESC_DATASETS = 'Eval datasets and test cases for this agent';
export const ADK_EVAL_CASES = 'Cases';
export const ADK_EVAL_SELECT_ROW = 'Select {title}';
export const ADK_EVAL_CLOSE_PANEL = 'Close';

export const ADK_EVAL_RUNS_NO_CHANGE = 'No change';

export const ADK_DATASETS_COL_UPDATED = 'Updated';
export const ADK_DATASETS_FORMAT = 'Format';
export const ADK_DATASETS_LOAD_FAILED = 'Couldn’t read this agent’s datasets: {message}';
export const ADK_DATASETS_EMPTY_TITLE = 'No datasets yet';

// ─── Information architecture strings ───
// Each area adds its strings directly under its own heading below, so parallel edits merge cleanly.

// Nav labels
export const ADK_NAV_HOME = 'Home';

// Navigation and shell
export const ADK_RAIL_DESC_HOME = 'Everything at a glance';

// Fleet: Home's agent tiles, attention list and agent scope
export const ADK_FLEET_ATTENTION_DEPLOY_FAILED = '{deployment} failed its last deploy';

// Agent status, agent cards and Home

// Playground: pinned tabs, interactive graph, icons
export const ADK_GRAPH_PLAY = 'Play path';
/** The Graph tab's caption over a tree read from the runtime's app-info. */
export const ADK_GRAPH_APP_INFO_TREE = 'Agent tree (from app-info)';
export const ADK_GRAPH_APP_INFO_NON_LLM_ROOT =
  'The root is a workflow or custom agent. ADK app-info describes LLM agents only, so its children are not shown.';
export const ADK_GRAPH_APP_INFO_PARTIAL_WORKFLOW =
  'Showing LLM agents from runtime app-info; non-LLM workflow nodes and conditional edges require local code or a runtime graph endpoint.';
export const ADK_GRAPH_APP_INFO_UNAVAILABLE = 'This runtime does not serve app-info, so only the root is shown.';
export const ADK_GRAPH_APP_INFO_IAP = 'Behind Identity-Aware Proxy (IAP). Open locally.';
export const ADK_GRAPH_APP_INFO_LEGACY_ENGINE =
  'Legacy :streamQuery engine does not serve app-info, so only the root is shown.';
export const ADK_GRAPH_APP_INFO_NOT_ADK_SERVER =
  'Not an ADK API-server engine, so only the root is shown.';
export const ADK_GRAPH_APP_INFO_NOT_ADK_RUNTIME =
  'Not an ADK runtime, so only the root is shown.';
export const ADK_GRAPH_APP_INFO_TEAM_CLOUD_RUN =
  'Cloud Run agents on the team instance cannot serve app-info. Open locally.';
export const ADK_GRAPH_APP_INFO_SERVER_ERROR =
  'Runtime returned an error when building app-info. Only the root is shown.';
export const ADK_GRAPH_APP_INFO_UNREACHABLE =
  'Runtime is starting or unreachable. Only the root is shown.';
export const ADK_GRAPH_APP_INFO_NOT_SIGNED_IN =
  'Session expired or not signed in. Reload or sign in again to read runtime app-info.';
export const ADK_GRAPH_APP_INFO_INSTANCE_NOT_AUTHORIZED =
  "The team instance's account may not call this agent yet. Ask an admin to grant it. Only the root is shown.";
export const ADK_GRAPH_APP_INFO_PERMISSION_DENIED =
  'Permission denied reading runtime app-info. Only the root is shown.';
export const ADK_GRAPH_APP_INFO_NO_DEPLOYMENT =
  'No deployed environment or local runtime is running for this agent.';

export const adkGraphNote = (cause: string): string => {
  switch (cause) {
    case 'non-llm-root':
      return ADK_GRAPH_APP_INFO_NON_LLM_ROOT;
    case 'partial-workflow-tree':
      return ADK_GRAPH_APP_INFO_PARTIAL_WORKFLOW;
    case 'iap':
      return ADK_GRAPH_APP_INFO_IAP;
    case 'legacy-engine':
      return ADK_GRAPH_APP_INFO_LEGACY_ENGINE;
    case 'not-adk-server':
      return ADK_GRAPH_APP_INFO_NOT_ADK_SERVER;
    case 'not-adk-runtime':
      return ADK_GRAPH_APP_INFO_NOT_ADK_RUNTIME;
    case 'team-cloud-run':
      return ADK_GRAPH_APP_INFO_TEAM_CLOUD_RUN;
    case 'server-error':
      return ADK_GRAPH_APP_INFO_SERVER_ERROR;
    case 'runtime-unreachable':
      return ADK_GRAPH_APP_INFO_UNREACHABLE;
    case 'not-signed-in':
      return ADK_GRAPH_APP_INFO_NOT_SIGNED_IN;
    case 'instance-not-authorized':
      return ADK_GRAPH_APP_INFO_INSTANCE_NOT_AUTHORIZED;
    case 'permission-denied':
      return ADK_GRAPH_APP_INFO_PERMISSION_DENIED;
    case 'no-deployment':
      return ADK_GRAPH_APP_INFO_NO_DEPLOYMENT;
    case 'unavailable':
    default:
      return ADK_GRAPH_APP_INFO_UNAVAILABLE;
  }
};
export const adkGraphSteps = (count: number) => (count === 1 ? '1 step' : `${count} steps`);
export const adkGraphStep = (step: number) => `Step ${step}`;
export const ADK_GRAPH_TOOL = 'Tool';
export const ADK_GRAPH_AGENT = 'Agent';
export const ADK_GRAPH_IN_RUN = 'In this run';
export const ADK_GRAPH_NOT_REACHED = 'Not reached';
export const ADK_GRAPH_NOT_CALLED = 'Not called in this run';
export const ADK_GRAPH_ARGUMENTS = 'Arguments';
export const ADK_GRAPH_RESULT = 'Result';
export const ADK_GRAPH_CALL_OK = 'Succeeded';
export const ADK_GRAPH_CALL_FAILED = 'Failed';
export const adkGraphNodeAria = (name: string, kind: string, steps: number[]) =>
  steps.length ? `${kind} ${name}, ${steps.map(adkGraphStep).join(', ')}` : `${kind} ${name}`;

export const ADK_EVAL_SBS_A = 'A';
export const ADK_EVAL_SBS_B = 'B';
export const ADK_EVAL_SBS_BETTER = 'Better';

// Visual: depth, contrast, brand
/** The product's name ("ACC", not "ADK Web" or "Agent Command Center"; the ADK logo stays). Never "Gemini" or "Google Command Center". */
export const ACC_PRODUCT_NAME = 'Command Center';

// ============================================================================
// Redesign strings, grouped by area.
// ============================================================================

// Navigation: two-level nav, Home, agents
export const ACC_NAV_AGENTS_GROUP = 'Agents';
export const ACC_NAV_BACK_HOME = 'Back to Home';
export const accNavAgentRowTooltip = (agent: string, failing: boolean) => (failing ? `${agent}. Every deployment failed` : agent);
export const ARIA_EXPAND_SIDEBAR = 'Expand sidebar';

// An extension's Builder and Manager entries in the mode nav, and its agent tab.

// The Settings page (the gear's Settings row): Appearance, then the Extensions hub, which left the nav.
export const ACC_SETTINGS_TITLE = 'Settings';
export const ACC_SETTINGS_APPEARANCE = 'Appearance';

// Visual: surfaces, content canvas, brand

// Playground: right panel and canvas
/** The Playground panel's title: the nav names the agent, so the panel names what it inspects. */
export const ADK_PANEL_TITLE = 'Session';

// Ship and Operate pages: Deployments, Sessions, Logs, Monitoring
export const ADK_OPERATE_DEPLOY = 'Deploy';
export const ADK_OPERATE_SESSIONS_LATEST = 'Latest {count}';

// Home: overview strings and surface fallback
export const ADK_HOME_LOADING = 'Loading your agents';
/** Shown while the extensions' agents and fleets are still on their way, after the others are listed. */
export const ADK_HOME_LOADING_MORE = 'Loading more agents';
/** Shown when those agents failed to load; the others stay listed. */
export const ADK_HOME_LOADING_MORE_FAILED = "Some agents didn't load";
export const ADK_HOME_STAGE_BUILD = 'Build';
export const ADK_HOME_STAGE_EVALUATE = 'Evaluate';
export const ADK_HOME_STAGE_SHIP = 'Ship';
export const ADK_HOME_STAGE_OPERATE = 'Operate';
export const ADK_HOME_LOCAL = 'Local';
export const ADK_HOME_CLOUD = 'Cloud';
export const ADK_HOME_ACT_SESSION = 'Session';
export const ADK_HOME_ACT_EVAL = 'Eval run';
export const ADK_HOME_ACT_PRODUCTION = 'Production';
export const ADK_HOME_N_SESSION = '{n} session';
export const ADK_HOME_N_SESSIONS = '{n} sessions';
export const ADK_HOME_N_LIVE = '{n} live';
export const ADK_HOME_EVAL_NONE = 'No eval';
export const ADK_HOME_EVAL_CI = 'in CI';
export const ADK_HOME_PTS = '{delta} pts';
export const ADK_HOME_PTS_UP = 'up {delta} pts';
export const ADK_HOME_PTS_DOWN = 'down {delta} pts';
export const ADK_HOME_PROD = '{rate} errors, p95 {p95}';
export const ADK_HOME_NOT_DEPLOYED = 'Not deployed';
/** The Agents table's Production cell (Ship and Operate in one phrase). */
export const ADK_HOME_PROD_LIVE = 'Live ({numbers})';
export const ADK_HOME_PROD_FAILED = 'Deployment failed {time} ago';
export const ADK_HOME_PROD_FAILED_UNDATED = 'Deployment failed';
/** The Agents table's Sessions cell says what it counts: a local agent's Playground sessions, a cloud agent's production runs. */
export const ADK_HOME_N_PLAYGROUND_SESSION = '{n} Playground session';
export const ADK_HOME_N_PLAYGROUND_SESSIONS = '{n} Playground sessions';
export const ADK_HOME_N_PRODUCTION_RUNS = '{n} production runs, 7d';
// Gates: what stands between an agent and its next stage
export const ADK_HOME_G_CASE_REGRESSED = '{count} case broke';
export const ADK_HOME_G_CASES_REGRESSED = '{count} cases broke';
export const ADK_HOME_G_REVISION_AHEAD = '{revision} not live';
export const ADK_HOME_G_ROLLING_OUT = 'Rolling out';
export const ADK_HOME_G_ERROR_ALERT = 'Alert firing';
// Work queue
export const ADK_HOME_W_UP_FROM = 'up from {previous}';
export const ADK_HOME_W_DOWN_FROM = 'down from {previous}';
// Actions: each opens the agent page that owns the fact
export const ADK_HOME_A_EVAL_RUNS = 'Open Eval runs';
export const ADK_HOME_A_DEPLOYMENTS = 'Open Deployments';
export const ADK_HOME_A_MONITORING = 'Open Monitoring';
export const ADK_HOME_A_COMPARE = 'Compare runs';
// First eval
export const ADK_HOME_RUN_ON = '“{run}” on {dataset}';
export const ADK_HOME_EVAL_UNIT = 'passed on {dataset}';
export const ADK_HOME_EVAL_UNIT_CI = 'passed on {dataset} in CI';
export const ADK_HOME_ROW_EVAL = 'Latest eval';
export const ADK_HOME_ROW_NEXT = 'Next step';
export const ADK_HOME_ROW_SESSIONS = 'Sessions';
export const ADK_HOME_ROW_DEPLOYMENTS = 'Deployments';
export const ADK_HOME_ROW_PRODUCTION = 'Production';
// Metric labels

// Data: one story per agent
export const ADK_DATA_UNMEASURED = '–';
export const ADK_DATA_G_SERVING = 'Serving';

// Cold-load footer, canary words, composed Home counts
/** The nav footer while the Cloud status loads: no claim either way. */
export const ADK_CLOUD_CHECKING = 'Checking connection';
/** Home's Production cell for a live agent with a canary updating: the Deployments page's two state words. */
export const ADK_HOME_PROD_LIVE_CANARY_UPDATING = 'Live (canary updating)';

// Refinement strings, grouped by area. Never rewrite this file wholesale.

// Home canvas header

// The feed grammar (catalog, planner)
// By stage's gates: short, and never a Needs attention card's or the Agents table's words (say a thing once).
export const ADK_HOME_GATE_NO_EVAL = 'Needs a first eval';
export const ADK_HOME_GATE_REGRESSED = 'Below baseline';
export const ADK_HOME_GATE_NOT_DEPLOYED = 'Ready to deploy';
export const ADK_HOME_GATE_DEPLOY_FAILED = 'Failed deploy';

// Evaluate pages

// Ship and Operate pages
/** Deployments' meta line while a deploy runs; the nav already names the agent. */
export const ADK_OPERATE_DEPLOY_RUNNING = 'A deploy is running';

// Playground and shared panels

// Extensions hub, Agent Channels, and Enterprise Private Extensions

// Extensions Hub & Marketplace
export const ADK_EXT_HUB_SEARCH_PLACEHOLDER = PLACEHOLDER_SEARCH;
export const ADK_EXT_TIER_1P = 'Google';
export const ADK_EXT_TIER_PARTNER = 'Partner';
export const ADK_EXT_TIER_ENTERPRISE = 'Enterprise';
/** A source no allowlist rule trusts (adk/extensions/trust.ts). */
export const ADK_EXT_TIER_UNVERIFIED = 'Unverified';
export const ADK_EXT_CLOSE = 'Close';

// Tab 2 Fleet Policy & Filter Bar Preview
export const ADK_EXT_FLEET_FILTER_ALL = 'All agents';

// Deploy dialog: an extension's `commands.override.deploy` and its declared flags (copy-only for now)
export const ADK_DEPLOY_EXT_HEADING = 'Extension deploy flags';
export const ADK_DEPLOY_EXT_PROVIDED_BY = 'Provided by {extension}';
export const ADK_DEPLOY_EXT_COPY_ONLY_NOTE =
  'The Deploy button does not send extension flags. Copy and run this command from the agent directory in your terminal.';
export const ADK_DEPLOY_EXT_INPUT_LABEL = '{title} ({flag})';
export const ADK_DEPLOY_EXT_COMMAND_LABEL = '{extension} command';
export const ADK_DEPLOY_EXT_SHADOWED = '{extension} also overrides deploy. agents-cli runs one override per command, so it ignores this one: {reason}.';
export const ADK_DEPLOY_EXT_SHADOWED_SCOPE = "{winner}'s is project-scoped, and project scope wins over user scope";
export const ADK_DEPLOY_EXT_SHADOWED_ORDER = '{winner} was installed first at the same scope';
export const ADK_DEPLOY_EXT_LOG_OVERRIDE = '[ext:{extension}] agents-cli deploy runs the {extension} override: {command}';
export const ADK_DEPLOY_EXT_LOG_SHADOWED = '[ext:{extension}] Deploy override ignored: {reason}';

// Core ACC: Fleet matrix, Multi-Environment topology, Monitoring Tokens & Spend, Sessions & ATIF Export
export const ADK_FLEET_SPEND_TITLE = 'Spend, 7 days';
export const ADK_FLEET_SPEND_DETAIL = '{tokens} tokens';
export const ADK_FLEET_REQUESTS_TITLE = 'Requests, 7 days';
export const ADK_FLEET_REQUESTS_DETAIL = '{live} of {total} agents serving';
export const ADK_FLEET_SLO_TITLE = 'Fleet error SLO';
export const ADK_FLEET_SLO_HEALTHY = 'All within threshold';
export const ADK_FLEET_SLO_ALERTING = '{count} alert firing';
export const ADK_FLEET_SLO_DETAIL = '24h server error threshold ({app})';
export const ADK_FLEET_SLO_DETAIL_OK = '24h server error threshold';
export const ADK_FLEET_ENVS_TITLE = 'Project environments';
export const accFleetEnvsDetail = (projects: number, envs: number) =>
  `${projects === 1 ? 'GCP project' : 'GCP projects'}, ${envs.toLocaleString('en-US')} ${envs === 1 ? 'active target' : 'active targets'}`;
export const ADK_FLEET_FILTER_ENV_ALL = 'All environments';
export const ADK_FLEET_FILTER_ENV_LABEL = 'Environment';
export const ADK_FLEET_FILTER_HEALTH_ALL = 'All agents';
export const ADK_FLEET_FILTER_HEALTH_ATTENTION = 'With issues';
export const ADK_FLEET_FILTER_HEALTH_HEALTHY = 'Healthy';
export const ADK_FLEET_FILTER_HEALTH_LABEL = 'Health';
export const ADK_FLEET_COL_AGENT = 'Agent';
export const ADK_FLEET_COL_ENVIRONMENTS = 'Environments (GCP projects)';
export const ADK_FLEET_COL_EVAL = 'Latest eval';
export const ADK_FLEET_COL_PROD = 'Production, 24 hours';
export const ADK_FLEET_COL_SPEND = 'Tokens & spend, 7 days';
export const ADK_FLEET_COL_STAGE = 'Lifecycle gate';
export const ADK_FLEET_ENV_NOT_DEPLOYED = 'Not deployed';
export const ADK_FLEET_NO_EVAL = 'No eval';
export const ADK_FLEET_EMPTY_FILTER = 'No agents match this filter.';

export const ADK_MONITORING_UNMEASURED_TITLE = 'No production metrics yet';
export const ADK_MONITORING_UNMEASURED_BODY =
  'The hub does not serve metrics yet. Requests, errors, latency, tokens and spend show here once it does.';
export const ADK_METRICS_TOKENS_LABEL = 'Tokens';
export const ADK_METRICS_TOKENS_DETAIL = '{rate} per request (sample data)';
// A summary tile's rest line, from typed values only: the
// error rate beside the count, tokens per request beside the total. The window, method, price and "sample data" sit in
// the tile's hover card.
export const ADK_METRICS_ERRORS_OF_REQUESTS = '{rate}% of requests';
export const ADK_METRICS_TOKENS_PER_REQUEST = '{rate} per request';
export const ADK_METRICS_SPEND_LABEL = 'Estimated spend';
export const ADK_METRICS_SPEND_DETAIL = '${price}/1M tokens (sample data)';
export const ADK_METRICS_TOKEN_VOLUME = 'Token volume';
export const ADK_METRICS_TOKEN_TAKEAWAY = '{total} tokens over range';
// How a demo figure was measured: a hover card's bullet only, never a rest line (read only by
// `sampleDataHoverOf` in `platform/metrics/readout/provenanceHover.ts`, `provenanceInHover.test.tsx`).
export const ADK_METRICS_SAMPLE_DATA = 'Sample data';
export const ADK_METRICS_PROMPT_TOKENS = 'Prompt';
export const ADK_METRICS_OUTPUT_TOKENS = 'Output';

// Monitoring: the agent's own turns, from `trace-series/v1`. No source or caveat notes under the charts; a hub
// note or a failed read opens under Details.
export const ADK_TURNS_CHART_TURNS = 'Turns';
export const ADK_TURNS_CHART_TOKENS = 'Tokens';
export const ADK_TURNS_SERIES_TURNS = 'turns';
export const ADK_TURNS_SERIES_ERRORS = 'errors';
export const ADK_TURNS_SERIES_P50 = 'p50';
export const ADK_TURNS_SERIES_P95 = 'p95';
export const ADK_TURNS_SERIES_INPUT = 'input';
export const ADK_TURNS_SERIES_OUTPUT = 'output';
export const ADK_TURNS_TOTAL = '{total} turns in this range';
export const ADK_TURNS_LATENCY_PEAK = 'p95 peaked at {peak} at {time}';
export const ADK_TURNS_TOKENS_TOTAL = '{input} input and {output} output tokens';
export const ADK_TURNS_NOT_DEPLOYED_TITLE = 'Not deployed';
export const ADK_TURNS_NOT_DEPLOYED_BODY = 'Turn charts read a deployed environment’s traces. This one has none to read.';
export const ADK_TURNS_NOT_READ_TITLE = 'Not read yet';
export const ADK_TURNS_NOT_READ_BODY = 'Cloud Trace’s read limit for the project was reached before any turns were counted. Try again in a minute.';
export const ADK_TURNS_EMPTY_TITLE = 'No turns in this range';
export const ADK_TURNS_EMPTY_BODY = 'Nothing called this agent in the range. Pick a longer range or check back later.';

export const ADK_TRACE_EXPORT_ATIF = 'Export ATIF';
export const ADK_TRACE_EXPORTED_ATIF = 'ATIF copied';

// Sessions vs traces: sessions live in the Playground for local dev; deployed traffic is Operate → Traces.
export const ADK_NAV_TRACES = 'Traces';
export const ADK_RAIL_DESC_TRACES = 'Deployed traffic per environment, read from telemetry';
export const ADK_LOCAL_PILL = 'Local';
export const ADK_SESSIONS_SOURCE_LOCAL = 'Local (from the agent server on this machine)';
export const ADK_TRACES_ENV_LABEL = 'Environment';
export const ADK_TRACES_SOURCE_CLOUD_TRACE = 'Cloud Trace';
export const ADK_TRACES_SOURCE_BIGQUERY = 'BigQuery telemetry';
export const ADK_TRACES_SOURCE_LINE = 'Source: {source}, {retention}, {content} (sample data)';
export const ADK_TRACES_RETENTION_TRACE = '30 days';
export const ADK_TRACES_RETENTION_BQ = '90 days';
export const ADK_TRACES_CONTENT_OFF = 'message content not captured';
export const ADK_TRACES_CONTENT_ON = 'message content captured';
export const ADK_TRACES_UPGRADE_BODY = 'Traces read from Cloud Trace today, which Agent Runtime deploys write to with no setup. BigQuery adds 90-day history, search, and ATIF export. It creates a dataset and log sink in {project}, billed to that project.';
export const ADK_TRACES_UPGRADE_CMD = 'agents-cli hub add --catalog-project {project} --telemetry-dataset <dataset> <resource>';
export const ADK_TRACES_REDACTED = 'Content not captured ({tool})';
export const ADK_TRACES_DENIED_TITLE = 'No read access to {project}';
export const ADK_TRACES_DENIED_BODY = 'Grant yourself Cloud Trace User on the project to read this environment:';
export const ADK_FLEET_RECONCILE_OK = 'in sync';
export const ADK_FLEET_RECONCILE_DRIFTED = 'drifted';
export const ADK_FLEET_RECONCILE_UNVERIFIED = 'unverified';
export const ADK_FLEET_RECONCILE_DENIED = 'denied';
export const ADK_FLEET_RECONCILE_NOT_FOUND = 'not found';
export const ADK_FLEET_RECONCILE_HINT_DRIFTED = 'Live version differs from the last recorded promotion (deployed outside agents-cli)';
export const ADK_FLEET_RECONCILE_HINT_DENIED = 'Your credentials cannot read {project}';

// Workflow tab

// Trace tab parity

// Event tab state delta
export const ADK_EVENT_STATE_DELTA = 'State delta';
export const adkEventStateDeltaCount = (count: number) => `${ADK_EVENT_STATE_DELTA} (${count})`;

export const ADK_NAV_POLICY = 'Policy';

// Traces: one file per area under src/copy/, so they never edit this file.
export * from './copy/tracesCore.ts';
export * from './copy/tracesList.ts';
export * from './copy/tracesWorkflowLlm.ts';
export * from './copy/tracesAtif.ts';
export * from './copy/trajectory.ts';
export * from './copy/fleet.ts';
export * from './copy/metrics.ts';
export * from './copy/eval.ts';
export * from './copy/playground.ts';
export * from './copy/extensions.ts';
export * from './copy/extensionCatalog.ts';
export * from './copy/home.ts';
export * from './copy/activity.ts';
export * from './copy/fleetMap.ts';
export * from './copy/agentOverview.ts';
export * from './copy/lifecycleRing.ts';
export * from './copy/agentPanels.ts';

// Shared nav, Playground compaction & deployment release evidence copy
export const ADK_NAV_CAPABILITIES = 'Capabilities';
export const ADK_NAV_INSTANCES = 'Instances';
export const ADK_PLAYGROUND_MENU_COMPACT = 'Compact context now';
export const ADK_DEPLOY_CHANNEL_RELEASE = 'Release';
export const ADK_DEPLOY_CHANNEL_DAILY = 'Daily';
export const adkDeployEvidenceSummary = (
  datasetName: string,
  passRateDelta?: string,
  ci95?: string,
  costDelta?: string,
) => {
  const details = [passRateDelta, ci95 ? `95% CI ${ci95}` : undefined, costDelta].filter(Boolean).join(', ');
  return details ? `Verified on ${datasetName}: ${details}` : `Verified on ${datasetName}`;
};
export * from './copy/responsive.ts';
// One file per feature slice. copy.ts is frozen after foundations:
// a new or changed string goes in its slice's file.
export * from './copy/foundations.ts';
export * from './copy/modes.ts';
export * from './copy/scale.ts';
export * from './copy/keyMetrics.ts';
export * from './copy/topbar.ts';
export * from './copy/manager.ts';
export * from './copy/stageNotForAgent.ts';
export * from './copy/workbench.ts';
export * from './copy/picks.ts';
export * from './copy/ask.ts';
export * from './copy/deployments.ts';
export * from './copy/traces.ts';
export * from './copy/monitoring.ts';
export * from './copy/playgroundPolish.ts';
export * from './copy/fleetPolish.ts';
export * from './copy/w0b.ts';
export * from './copy/w1.ts';
export * from './copy/w2.ts';
export * from './copy/w3.ts';
export * from './copy/w4.ts';
export * from './copy/w5.ts';
export * from './copy/managerHome.ts';
// One file per extensions UI stream so parallel streams never edit copy.ts.
export * from './copy/extSettings.ts';
export * from './copy/extBindings.ts';
export * from './copy/extensionJobs.ts';
export * from './copy/sdk.ts';
export * from './copy/sdkFocus.ts';
export * from './copy/sdkText.ts';
export * from './copy/sdkSelection.ts';
export * from './copy/sdkDrag.ts';
export * from './copy/sdkLists.ts';
export * from './copy/sdkTrees.ts';
export * from './copy/sdkMotion.ts';
export * from './copy/sdkPositioning.ts';
export * from './copy/sdkPlatform.ts';
export * from './copy/sdkCharts.ts';
export * from './copy/sdkSound.ts';
export * from './copy/sdkGroups.ts';
export * from './copy/sdkCards.ts';
export * from './copy/sdkConnectedBoard.ts';
export * from './copy/sdkTiles.ts';
export * from './copy/sdkFrames.ts';
export * from './copy/sdkTable.ts';
export * from './copy/sdkManipulation.ts';
export * from './copy/sdkPopups.ts';
export * from './copy/sdkHover.ts';
export * from './copy/sdkObjectCard.ts';
export * from './copy/sdkSelect.ts';
export * from './copy/sdkSplit.ts';
export * from './copy/sdkToast.ts';
export * from './copy/sdkHistory.ts';

// ─── Hub contract version compatibility banner ───────────────────────────────
export const ACC_CONTRACT_BANNER_ARIA = 'Hub compatibility notice';
export const accContractUpdateCli = (hubVersion: string, uiVersion: string) =>
  `Update agents-cli to match this UI (hub contract ${hubVersion}, UI expects ${uiVersion}).`;
export const accContractUpdateUi = (hubVersion: string, minHubVersion: string, uiVersion: string) =>
  `Reload or update Agent Command Center (hub contract ${hubVersion}, minimum ${minHubVersion}, UI is ${uiVersion}).`;
export * from './copy/extensionDrawer.ts';
export * from './copy/extensionDetails.ts';
export * from './copy/extensionNav.ts';
export * from './copy/sdkS2Frame.ts';
export * from './copy/sdkStates.ts';
export * from './copy/sources.ts';
export * from './copy/views.ts';
export * from './copy/homeSearch.ts';
export * from './copy/viewTabs.ts';
export * from './copy/addSection.ts';
export * from './copy/customModule.ts';
export * from './copy/pinnedTabs.ts';
export * from './copy/sectionDelete.ts';
export * from './copy/sectionEdit.ts';
export * from './copy/customSection.ts';
export * from './copy/inlineSectionEdit.ts';

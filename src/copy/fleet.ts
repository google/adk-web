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

// Copy for the Fleet pages (the fleet overview with extension rows).
// Re-exported from src/copy.ts: import it from there like any other string.

// ── Native rows: stage and next step ──

/** The furthest place an agent reached (`stage` on agents-list/v1 rows): Build, Dev, Staging or Prod. */
export const ADK_FLEET_COL_STAGE_REACHED = 'Stage';
/** Tokens and cost have no source yet, so the column says so in its header. */
export const ADK_FLEET_COL_SPEND_SAMPLE = 'Tokens & spend (7d, sample data)';
/** A native row whose agent the hub has no row for yet. */
export const ADK_FLEET_STAGE_UNKNOWN = '\u2013';
/**
 * A row's accessible name, its parts joined by `ADK_FLEET_ROW_LABEL_JOIN`: the agent, the stage reached when known, then
 * a native row's gate in words, or an extension agent's extension, state when known and its own attention.
 */
export const ADK_FLEET_ROW_LABEL_JOIN = ', ';
export const ADK_FLEET_ROW_LABEL_STAGE = 'stage {stage}';
export const ADK_FLEET_ROW_LABEL_GATE = 'next step: {gate}';
export const ADK_FLEET_EXT_ROW_LABEL_KIND = '{extension} agent';
export const ADK_FLEET_EXT_ROW_LABEL_FLAGGED = 'warning';
export const ADK_FLEET_EXT_ROW_LABEL_REASON = 'warning: {reason}';

// ── Extension rows ──

export const ADK_FLEET_EXT_SECTION = 'Extension rows';
export const ADK_FLEET_EXT_COL_AGENT = 'Agent';
export const ADK_FLEET_EXT_COL_WHERE = 'Where';
export const ADK_FLEET_EXT_COL_STATE = 'State';
export const ADK_FLEET_EXT_COL_YOU_CAN = 'You can';
export const ADK_FLEET_EXT_COL_STAGE = 'Stage';
export const ADK_FLEET_EXT_COL_ATTENTION = 'Attention';
/** The fleet row's lead: the row's target as the hub sends it, then the fleet's name. */
export const ADK_FLEET_EXT_FLEET_LABEL = '{target} fleet';
/** The extension set `attention: true` without a reason: the agents table's word for a bare warning. */
export const ADK_FLEET_EXT_ATTENTION_FLAG = 'Warning';
/** The fleet row rolls up its agents' extension-reported attention (a count, never a new check). */
export const ADK_FLEET_EXT_ACTORS_ATTENTION = '{count} agents with issues';
export const ADK_FLEET_EXT_ACTOR_ATTENTION = '1 agent with issues';
/**
 * A count of agents with issues in one wording: the fleet table's Attention cell,
 * the Extensions drawer's fleet card and the navigation's Extensions tooltip all say it with this, from one count
 * (`agentsWithIssues` in `platform/core/extensionRowsModel.ts`).
 */
export const adkFleetAgentsWithIssues = (count: number): string =>
  count === 1 ? ADK_FLEET_EXT_ACTOR_ATTENTION : ADK_FLEET_EXT_ACTORS_ATTENTION.replace('{count}', String(count));
export const ADK_FLEET_EXT_NO_ACTIONS = 'none';
export const ADK_FLEET_EXT_EMPTY_FILTER = 'No extension rows match these filters.';
export const ADK_FLEET_EXT_OPEN_FLEET = 'Open the {fleet} fleet';
export const ADK_FLEET_EXT_OPEN_ACTOR = 'Open {agent}';
export const ADK_FLEET_EXT_ROLE_HINT = 'Ask for {role}';
/** A `kind: "team"` row's tag: an agent the whole fleet shares, not one person's. */
export const ADK_FLEET_EXT_TEAM_TAG = 'Team agent';
/** A row's secondary line joins its first details' values; its tooltip lists each as a line. */
export const ADK_FLEET_EXT_DETAILS_JOIN = ', ';
export const ADK_FLEET_EXT_DETAIL_LINE = '{label}: {value}';

// ── Extension tabs: link-outs to an extension's own pages ──

export const ADK_FLEET_VIEW_LOADING = 'Loading the fleet…';
export const ADK_FLEET_VIEW_OPEN = 'Open {title}';
/** A tab whose server `agents-cli hub tabs start` starts on the person's machine: ACC has no start control yet. */
export const ADK_EXT_TAB_START_LOCAL = '{title} runs a server on your machine. Start it with `agents-cli hub tabs start {extension}/{tab} --agent {agent}`.';
export const ADK_EXT_TAB_START_REMOTE = '{title} runs a server on your machine, so the team instance can’t open it. Run `agents-cli hub serve` and open this agent there.';

// ── Discovered rows (hub `unlisted`): live, local only, never attention ──

export const ADK_FLEET_UNLISTED_SECTION = 'Discovered';
export const ADK_FLEET_UNLISTED_COL_HINT = 'Add it';
/** The `hub add` hint (agents-cli 2.0 section 4.3.1). `{env}` stays a placeholder in previews when the row names none. */
export const ADK_FLEET_UNLISTED_HUB_ADD = 'agents-cli hub add {resource} --agent {agent} --environment {env} --catalog-project {project}';
/** Copied `hub add` command when the row names no environment: omits `--environment` so `hub add` uses its default (`dev`). */
export const ADK_FLEET_UNLISTED_HUB_ADD_DEFAULT_ENV = 'agents-cli hub add {resource} --agent {agent} --catalog-project {project}';
export const ADK_FLEET_UNLISTED_ENV_PLACEHOLDER = '<env>';
export const ADK_FLEET_UNLISTED_HUB_ADD_SCAN = 'agents-cli hub add --scan --catalog-project {project} --dry-run';
export const ADK_FLEET_UNLISTED_HUB_ADD_SCAN_DEFAULT = 'agents-cli hub add --scan --dry-run';
/** Inline row action on discovered agents copying the `agents-cli hub add` command. */
export const ACC_REGISTER_ROW_ACTION = 'Add';
export const accRegisterRowAria = (agent: string): string => `Add ${agent}: copy CLI command`;
export const accRegisterCommandCopied = (agent: string, cliAgent?: string | null): string =>
  cliAgent && cliAgent !== agent
    ? `Copied add command for ${agent} (--agent ${cliAgent})`
    : `Copied add command for ${agent}`;
export const ACC_DISCOVERED_BANNER_ACTION = 'Add agents';
export const ACC_DISCOVERED_BANNER_DISMISS = 'Dismiss discovered agents notice';
export const accDiscoveredBannerText = (count: number, projects: readonly string[]): string => {
  const subject = count === 1 ? '1 deployment' : `${count} deployments`;
  if (projects.length === 1) {
    return `${subject} discovered in ${projects[0]}. Inspect or chat now, or add to Command Center to group environments, view fleet metrics, and run evals.`;
  }
  if (projects.length > 1) {
    return `${subject} discovered across ${projects.length} projects. Inspect or chat now, or add to Command Center to group environments, view fleet metrics, and run evals.`;
  }
  return `${subject} discovered. Inspect or chat now, or add to Command Center to group environments, view fleet metrics, and run evals.`;
};

// ── Other services toggle ──

// ── Agent labels from agents-list rows ──

/** A deployed record labels the agent, with its stage (`Deployed (Dev)`). */
export const ADK_FLEET_STATE_DEPLOYED = 'Deployed ({stage})';
/** The badge beside a deployed agent that also has a local repo. */
export const ADK_FLEET_LOCAL_REPO = 'Local repo';

// ── Hub notes and errors ──

export const ADK_FLEET_HUB_NOTES = 'Notes from the hub';
export const ADK_FLEET_HUB_ERROR = 'The hub didn’t answer, so extension rows aren’t shown: {message}';

// ── Agent actions on extension rows (route 17 and 18: open, suspend, resume, end, approve) ──

export const ADK_FLEET_ACTIONS_COL = 'Actions';
export const ADK_FLEET_ACTIONS_LOADING = 'Loading actions';
export const ADK_FLEET_ACTIONS_RETRY = 'Try again';
export const ADK_FLEET_ACTIONS_UNAVAILABLE = 'Actions unavailable';
/**
 * On the team instance, when the session does not name this row's extension in `capabilities.extension_actions`, or
 * the hub dropped every action because the extension runs none of them there.
 */
export const ADK_FLEET_ACTIONS_REMOTE = 'Open locally to run actions';
export const ADK_FLEET_ACTIONS_REMOTE_HINT =
  'The team instance runs none of this extension\'s actions on this agent. Run `agents-cli hub serve` on your machine and open this agent there.';
/** A button's accessible name: the action and the agent it acts on. */
export const ADK_FLEET_ACTION_ARIA = '{action} {agent}';
export const ADK_FLEET_ACTION_DIALOG_TITLE = '{action} {agent}';
/** The dialog of an action on a fleet's own row: it acts in the fleet, not on an agent named after it. */
export const ADK_FLEET_ACTION_DIALOG_TITLE_GROUP = '{action} in {agent}';
/** The question for a destructive action that sends none. */
export const ADK_FLEET_ACTION_CONFIRM_DEFAULT = '{action} {agent}? This can’t be undone.';
export const ADK_FLEET_ACTION_PICK_PLACEHOLDER = 'Choose one';
/** The empty choice of an optional parameter: the extension picks its own default. */
export const ADK_FLEET_ACTION_PICK_DEFAULT = 'Default';
export const ADK_FLEET_ACTION_DONE = '{action}: done.';
/** An approval action's `decision` choices, in words: the picker on the row and Home's Needs you buttons. */
export const ADK_FLEET_APPROVAL_ALLOW = 'Approve';
export const ADK_FLEET_APPROVAL_DENY = 'Deny';
/** An approval picker entry: what waits, and since when (a time of day, so it stays right). */
export const ADK_FLEET_APPROVAL_CHOICE = '{title} (waiting since {when})';
/** Under what an approval would do, when the extension cut it. */
export const ADK_FLEET_APPROVAL_TRUNCATED = 'This is the start of the input. Allow approves all of it.';
export const ADK_FLEET_APPROVAL_STARTED_BY = 'Started by {person}';
export const ADK_FLEET_APPROVAL_DETAIL_LABEL = 'What it would do';
/** A text value the dialog holds back, said under its field: too long, or not what the hook's hint describes. */
export const ADK_FLEET_ACTION_TEXT_TOO_LONG = 'Must be at most {max} characters.';
export const ADK_FLEET_ACTION_TEXT_HINT = 'Must be {hint}.';
/** For a hook that gives a pattern but no hint: core says the same. */
export const ADK_FLEET_ACTION_TEXT_PATTERN = 'Must match {pattern}.';
export const ADK_FLEET_ACTION_URL_REFUSED = 'The link the action returned isn’t an https address, so it wasn’t opened';
export const ADK_FLEET_ACTION_ERR_REMOTE =
  'The team instance runs no actions for this extension. Run `agents-cli hub serve` on your machine and open this agent there.';
export const ADK_FLEET_ACTION_ERR_FORBIDDEN = 'You can’t {action} {agent}. {reason}';
export const ADK_FLEET_ACTION_ERR_UNKNOWN = '{agent} no longer offers {action}. The actions are refreshed.';
export const ADK_FLEET_ACTION_ERR_PARAM = '{action} needs a valid value. {reason}';
export const ADK_FLEET_ACTION_ERR_CONFLICT = '{agent} changed before {action} could run. {reason}';
/** `needs_update`: the agent is on an older build and must move to the latest one first (the reason says how). */
export const ADK_FLEET_ACTION_ERR_NEEDS_UPDATE = 'Update {agent} before {action}. {reason}';
export const ADK_FLEET_ACTION_ERR_NOT_FOUND = 'The fleet has no agent {agent} any more. {reason}';
export const ADK_FLEET_ACTION_ERR_FAILED = '{action} failed. {reason}';
export const ADK_FLEET_ACTION_ERR_TIMEOUT = '{action} timed out. Check {agent}, then try again.';
export const ADK_FLEET_ACTION_ERR_OTHER = '{action} didn’t finish. {reason}';

// ── The tab an action with a one-time link opens: it runs the action and goes on to the link ──

export const accActionTabTitle = (agent: string) => `Opening ${agent}`;
export const ACC_ACTION_TAB_LEAD = 'This tab moves on by itself as soon as the link is ready.';
/** After a while with no link: an asleep agent wakes first. */
export const ACC_ACTION_TAB_SLOW = 'Still working. An agent that was asleep can take a minute to wake.';
/** A new agent that was still waking when the hook stopped waiting: the tab retries Open until it is ready. */
export const accActionTabStarting = (agent: string) => `Starting ${agent}`;
export const ACC_ACTION_TAB_STARTING_LEAD = 'This tab opens it as soon as it is awake, usually within a minute.';
export const accActionTabGiveUp = (agent: string) => `${agent} is still starting. Open it from its row in Agent Command Center once it is awake.`;
export const ACC_ACTION_TAB_OPEN_TITLE = 'Open';
/** When the tab handed a Google consent link to the first tab and could not close itself. */
export const ACC_ACTION_TAB_HANDOFF_TITLE = 'Continue in Agent Command Center';
export const ACC_ACTION_TAB_HANDOFF_BODY = 'Your other tab is taking you to Google to finish setting up access. You can close this tab.';
export const accActionTabFailedTitle = (agent: string) => `Couldn’t open ${agent}`;
/** For an action on a fleet's own row, such as New agent. */
export const accActionTabGroupFailedTitle = (action: string, fleet: string) => `Couldn’t run ${action} in ${fleet}`;
export const ACC_ACTION_TAB_RETRY = 'Try again';
export const ACC_ACTION_TAB_NOTHING_TITLE = 'Nothing to open here';
export const ACC_ACTION_TAB_NOTHING_BODY = 'This tab’s link was used already or is over a minute old. Go back to Agent Command Center and open the agent again.';
/** When the browser blocked the new tab, said under the action's buttons. */
export const ACC_ACTION_TAB_BLOCKED = 'Your browser blocked the new tab. Allow pop-ups for this site, then try again.';
/** Said under the buttons once the tab is open: the agent, or "New agent in <fleet>". */
export const accActionTabOpened = (what: string) => `Opened a new tab for ${what}.`;

// ── A fleet's own page: the Fleet page filtered to one fleet, with its extension's pages as tabs ──

/** The first tab: the fleet's agents, as the Fleet list shows them. */
export const ACC_FLEET_GROUP_TAB_AGENTS = 'Agents';
export const accFleetGroupTabsAria = (fleet: string) => `${fleet} pages`;
export const ACC_FLEET_GROUP_NOT_FOUND_TITLE = 'Fleet not found';
export const accFleetGroupNotFoundBody = (fleet: string) => `No fleet ${fleet} is listed for you. It may have been removed, or you may not have access to it.`;

// ── Several agents at once (an action marked `entry: manager` with `bulk`, run once per agent) ──

/** Why the marks reach only your own agents: another person's agent is stopped with Pause, on the extension's page. */
export const ACC_BULK_OTHERS = 'You can select your own agents. To stop other people’s agents, use the extension’s page.';
export const ACC_BULK_BAR_LABEL = 'Selected agents';
export const accBulkSelected = (count: number) => `${count.toLocaleString('en-US')} selected`;
export const accBulkHidden = (count: number) => `${count.toLocaleString('en-US')} hidden by filters`;
export const ACC_BULK_CLEAR = 'Clear selection';
export const ACC_BULK_CHECKING = 'Checking what each allows…';
export const accBulkRowLabel = (agent: string) => `Select ${agent}`;
export const accBulkAllLabel = (count: number) => `Select the ${count.toLocaleString('en-US')} ${count === 1 ? 'agent' : 'agents'} shown that you can change`;
/** The bar while it runs: the action as it runs, and how many are done of how many. */
export const accBulkProgress = (doing: string, done: number, total: number) => `${doing} ${done} of ${total}`;
const agentCount = (count: number) => `${count.toLocaleString('en-US')} ${count === 1 ? 'agent' : 'agents'}`;
export const accBulkTitle = (action: string, count: number) => `${action} ${agentCount(count)}?`;
export const accBulkConfirm = (action: string, count: number) => `${action} ${count.toLocaleString('en-US')}`;
export const accBulkSkipped = (action: string, count: number) =>
  count === 1
    ? `${action} isn’t offered for 1 selected agent right now, so it is skipped.`
    : `${action} isn’t offered for ${count.toLocaleString('en-US')} selected agents right now, so they are skipped.`;
export const accBulkSpend = (spent: string, budget: string) => `Together they have spent ${spent} of ${budget} in budgets.`;
export const accBulkSpendNoBudget = (spent: string) => `Together they have spent ${spent}. None of them has a budget.`;
export const accBulkNames = (names: string, more: number) => (more > 0 ? `${names} and ${more.toLocaleString('en-US')} more` : names);
export const accBulkDone = (action: string, count: number) => `${action}: done for ${agentCount(count)}.`;
export const accBulkPartial = (action: string, done: number, total: number) => `${action} ran for ${done} of ${agentCount(total)}. These didn’t:`;
export const accBulkFailure = (agent: string, reason: string) => `${agent}: ${reason}`;
export const ACC_BULK_DISMISS = 'Dismiss';

// ── Agent identity and the New agent modal ──

export const ACC_NEW_AGENT_TITLE = 'New agent';
export const ACC_NEW_AGENT_LOADING = 'Loading fleet settings…';
export const ACC_NEW_AGENT_LOAD_FAILED = 'Couldn’t load fleet settings for a new agent.';
export const ACC_NEW_AGENT_NO_TEMPLATES = 'No template is ready for you in this fleet yet.';
export const ACC_NEW_AGENT_SECTION_IDENTITY = 'Google Cloud identity';
export const ACC_NEW_AGENT_NAME_LABEL = 'Name';
export const ACC_NEW_AGENT_NAME_PLACEHOLDER = 'agent-name';
export const ACC_NEW_AGENT_NAME_HINT = 'Lowercase letters, digits, and hyphens';
export const ACC_NEW_AGENT_NAME_BAD = 'Use lowercase letters, digits, and hyphens, up to 31 characters, starting with a letter or digit';
export const ACC_NEW_AGENT_NAME_TASK = 'Names starting with task- are reserved for runs.';
export const ACC_NEW_AGENT_NAME_DEFAULT = 'Names ending in a dash and four hex digits are reserved.';
export const ACC_NEW_AGENT_NAME_FLEET = 'Pick a different name from the fleet name.';
export const ACC_NEW_AGENT_NAME_TAKEN = 'That name is already taken in this fleet.';
export const ACC_NEW_AGENT_TEMPLATE_LABEL = 'Template';
export const ACC_NEW_AGENT_RUNTIME_LABEL = 'Runtime';
export const ACC_NEW_AGENT_RUNTIME_DEFAULT = 'Deployment default';
export const ACC_NEW_AGENT_WORKSPACE_LABEL = 'Workspace storage';
export const ACC_NEW_AGENT_WORKSPACE_SNAPSHOT = 'Snapshot';
export const ACC_NEW_AGENT_WORKSPACE_SNAPSHOT_DESC = 'Default, fast start and supports fork.';
export const accNewAgentWorkspaceVolume = (size: string | null) =>
  size ? `Persistent volume (${size})` : 'Persistent volume';
export const accNewAgentWorkspaceVolumeDesc = (size: string | null) =>
  size ? `${size} persistent Filestore volume on gVisor.` : 'Persistent Filestore volume on gVisor.';
export const ACC_NEW_AGENT_WORKSPACE_VOLUME_HELP = 'Runs on gVisor; first start takes ~12 s and fork is unavailable.';
export const accNewAgentBudget = (usd: number) => `Budget $${usd.toFixed(2)} a day`;
export const accNewAgentOverLimit = (owned: number, max: number) =>
  `You own ${owned} of ${max} agents, the most this fleet allows. End one, or ask an admin to raise the limit.`;
export const ACC_NEW_AGENT_CREATE = 'Create agent';
/** Under the form while the new tab runs the create; the modal moves on to the agent once it is created. */
export const accNewAgentOpening = (agent: string) => `Opening ${agent} in a new tab.`;
/** The new tab closed before it said what happened: the create may have run. */
export const accNewAgentTabClosed = (agent: string) => `The new tab closed before ${agent} finished. Check the agent list: it may have been created.`;
export const ACC_NEW_AGENT_CREATING = 'Creating agent…';
export const ACC_NEW_AGENT_COPY_PROMPT = 'Copy prompt';
export const ACC_NEW_AGENT_COPIED_PROMPT = 'Copied prompt';

export const ACC_IDENTITY_GROUP_ARIA = 'Runs as';
export const ACC_IDENTITY_NONE_TITLE = 'None';
export const ACC_IDENTITY_NONE_DESC = 'No Google Cloud access.';
export const ACC_IDENTITY_YOU_TITLE = 'You';
export const accIdentityYouDesc = (email: string | null) =>
  email
    ? `Runs as ${email}, with the access you pick.`
    : 'Runs as your Google account, with the access you pick.';
export const ACC_IDENTITY_TEAM_TITLE = 'Team agent';
export const ACC_IDENTITY_TEAM_TAG = 'In code';
export const ACC_IDENTITY_TEAM_DESC = 'Runs as its own service account. Anyone in the fleet can run it.';

export const ACC_NEW_AGENT_TEAM_NEED_NAME = 'Enter a valid agent name';
export const ACC_NEW_AGENT_FALLBACK_AGENT_NAME = 'agent-name';
export const ACC_NEW_AGENT_FALLBACK_TEMPLATE = 'adk';
export const ACC_IDENTITY_YOUR_GOOGLE_ACCOUNT = 'Your Google account';
export const ACC_IDENTITY_UNREADABLE = "Couldn't read Google access; try again.";

export const ACC_IDENTITY_TEAM_LEAD = 'Paste this into a coding agent in the fleet’s repo:';
export const ACC_IDENTITY_TEAM_PROMPT_LABEL = 'Prompt';
export const ACC_IDENTITY_LOCAL_LEAD = 'Run this in the fleet’s project folder after you create the agent:';
export const ACC_IDENTITY_LOCAL_CMD_LABEL = 'Command';

export const ACC_GA_ACCESS_ARIA = 'Google Cloud access';
export const ACC_GA_STORAGE_TITLE = 'Cloud Storage';
export const ACC_GA_STORAGE_DESC = 'Buckets and objects';
export const ACC_GA_BQ_TITLE = 'BigQuery';
export const ACC_GA_BQ_DESC = 'Datasets, tables, and queries';
export const ACC_GA_OTHER_TITLE = 'All of Google Cloud';
export const ACC_GA_OTHER_DESC = 'gcloud and every other API';
export const ACC_GA_OPT_OFF = 'Off';
export const ACC_GA_OPT_READ = 'Read';
export const ACC_GA_OPT_WRITE = 'Read and write';
export const ACC_GA_OPT_ON = 'On';
export const ACC_GA_GATEWAY_WARNING =
  'All of Google Cloud acts with your full Google Cloud permissions and opens egress to *.googleapis.com.';

export const ACC_GA_BUCKETS_LABEL = 'Only these buckets (optional, max 10)';
export const ACC_GA_BUCKETS_PLACEHOLDER = 'Add a bucket name';
export const ACC_GA_BUCKETS_ADD = 'Add';
export const accGaBucketsRemoveAria = (bucket: string) => `Remove bucket ${bucket}`;
export const ACC_GA_BUCKETS_INVALID = 'Give a Cloud Storage bucket name without gs:// (lowercase letters, digits, dots, underscores, and hyphens)';
export const ACC_GA_BUCKETS_LIMIT = 'At most 10 buckets are allowed.';

export const ACC_GA_SUMMARY_TITLE = 'What this agent can do';
export const ACC_GA_SUM_RUNS_AS = 'Runs as';
export const ACC_GA_SUM_CAN = 'Can';
export const ACC_GA_SUM_CANT = 'Can’t';
export const ACC_GA_SUM_REACHES = 'Reaches';
export const ACC_GA_SUM_WHO = 'Who';
export const ACC_GA_SUM_NONE = 'No Google identity';
export const ACC_GA_SUM_GATEWAY_ONLY = 'Model calls through the gateway only';
export const ACC_GA_SUM_WHO_PERSONAL = 'Only you. Off when someone else drives it. Never in tasks.';
export const ACC_GA_SUM_WHO_NONE = 'Only you. Model calls through the gateway only.';
export const ACC_GA_SUM_CAN_STORAGE_READ = 'Read Cloud Storage objects';
export const ACC_GA_SUM_CAN_STORAGE_WRITE = 'Read and write Cloud Storage objects';
export const accGaSumCanStorageBuckets = (action: string, buckets: readonly string[]) => `${action} in ${buckets.join(', ')}`;
export const ACC_GA_SUM_CAN_BQ_READ = 'Read BigQuery datasets and run queries';
export const ACC_GA_SUM_CAN_BQ_WRITE = 'Read and write BigQuery datasets and run queries';
export const ACC_GA_SUM_CAN_ALL = 'Run gcloud and call any Google Cloud API';
export const ACC_GA_SUM_CANT_STORAGE_ACCESS = 'access Cloud Storage';
export const ACC_GA_SUM_CANT_STORAGE_WRITE = 'write Cloud Storage objects';
export const ACC_GA_SUM_CANT_BQ_ACCESS = 'access BigQuery';
export const ACC_GA_SUM_CANT_BQ_WRITE = 'write BigQuery tables';
export const ACC_GA_SUM_CANT_OTHER = 'call other Google APIs';
export const ACC_GA_SUM_CANT_VERTEX = 'call Vertex AI directly';
export const ACC_GA_SUM_CANT_IAM_ONLY = 'Nothing beyond your own Google Cloud IAM permissions';

export const accGaGrantBroken = (reason: string) =>
  `Your Google grant expired or stopped working (${reason}). Saving will take you to Google to grant access again.`;
export const ACC_GA_GRANT_NEEDS_OAUTH = 'You’ll sign in with Google to grant this access when you save.';
export const ACC_GA_NOT_CONFIGURED =
  'Google access isn’t configured on this fleet. Contact an administrator to set up OAuth credentials and redeploy.';
export const ACC_GA_NOT_CONFIGURED_CREATE = 'You can still create an agent with None selected.';

export const ACC_IDENTITY_RUNS_AS_CARD = 'Identity';
export const ACC_IDENTITY_ACCESS_CARD = 'Google Cloud access';
export const ACC_IDENTITY_SAVE = 'Save access';
export const ACC_IDENTITY_SAVING = 'Saving…';
export const ACC_IDENTITY_GRANT_AND_SAVE = 'Grant with Google';
export const ACC_IDENTITY_GRANT_CARD = 'Your Google grant';
export const ACC_IDENTITY_CONNECTED_AS = 'Connected as';
export const ACC_IDENTITY_NOT_CONNECTED = 'Not connected';
export const ACC_IDENTITY_GRANTED_WHEN = 'Granted';
export const ACC_IDENTITY_GRANTED_SCOPES = 'Granted access';
export const ACC_IDENTITY_REVOKE = 'Revoke Google access';
export const ACC_IDENTITY_REVOKING = 'Revoking…';
export const ACC_IDENTITY_REVOKE_TITLE = 'Revoke Google access?';
export const accIdentityRevokeBody = (email: string | null) =>
  `Revoke ${email ? `${email}’s` : 'your'} Google access? This revokes your refresh token at Google, deletes the stored secret, clears Google access settings for all your agents in this fleet, and also signs you out of Agent Command Center while the fleet shares Agent Command Center’s OAuth client.`;
export const ACC_IDENTITY_TOKEN_CARD = 'Recent token activity';
export const ACC_IDENTITY_TOKEN_EMPTY = 'No token activity recorded for this agent yet.';
export const ACC_IDENTITY_LOCAL_SECTION_LEAD = 'Manage personal Google access for this agent from a terminal in the fleet’s project folder:';
export const ACC_IDENTITY_LOCAL_GRANT = 'Grant and enable';
export const ACC_IDENTITY_LOCAL_STATUS = 'Check status';
export const ACC_IDENTITY_LOCAL_REVOKE = 'Revoke';
export const ACC_IDENTITY_TEAM_HOSTS = 'Hosts reached';
export const ACC_IDENTITY_TEAM_WHO = 'Who can use it';


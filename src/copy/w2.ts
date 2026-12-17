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

// Copy for AgentAvatar, Fleet Map, Shared & Fleet Tables and ContactDialog.
// Re-exported from src/copy.ts: keep all export names unique across copy/*.ts.

export const accStatVs = (period: string): string => `vs ${period}`;
export const accAgentOpenPage = (page: string): string => `Open ${page}`;

// ── Avatar ──────────────────────────────────────────────────────────
export const ACC_O24_AVATAR_MOVING = 'Moving to the next stage';
export const ACC_O24_AVATAR_STAGE: Record<'prototype' | 'evaluated' | 'production' | 'flywheel', string> = {
  prototype: 'Prototype',
  evaluated: 'Evaluated',
  production: 'In production',
  flywheel: 'Flywheel',
};
export const ACC_O24_AVATAR_STATE: Record<'ready' | 'thinking' | 'tool' | 'needs' | 'warning' | 'done' | 'error' | 'stopped', string> = {
  ready: 'Ready',
  thinking: 'Processing',
  tool: 'Using a tool',
  needs: 'Needs you',
  warning: 'Warning',
  done: 'Done',
  error: 'Error',
  stopped: 'Stopped',
};
export const accO24AvatarLabel = (name: string, state: string, stage: string): string => `${name}: ${state}, ${stage}`;
export const ACC_FACE_STATUS: Record<
  'error' | 'needs' | 'warning' | 'updating' | 'stopped' | 'undeployed' | 'building' | 'done' | 'ready',
  string
> = {
  error: 'Error',
  needs: 'Needs you',
  warning: 'Warning',
  updating: 'Updating',
  stopped: 'Stopped',
  undeployed: 'Not deployed',
  building: 'Building',
  done: 'Done',
  ready: 'Ready',
};
export const ACC_ACT_ALL_DONE = 'Every stage finished';
export const ACC_ACT_PROD_NO_EVALS = 'Serves production with no passing evals';
export const ACC_ACT_SERVING = 'Serving production';
export const ACC_O24_ACT_ALERT = 'An alert is firing';
export const ACC_O24_ACT_CANARY_APPROVAL = 'Canary waits for your approval';
export const ACC_O24_ACT_DEPLOY_FAILED = 'Last deployment failed';
export const ACC_O24_ACT_LOCAL = 'Running on Local';
export const ACC_O24_ACT_NO_IDENTITY = 'Serves production without an identity';
export const ACC_O24_ACT_PROD_STOPPED = 'Stopped in production';
export const accActLastRun = (span: string): string => `Last local run ${span} ago`;
export const accActRollingOut = (env: string): string => `Rolling out to ${env}`;
export const accActStoppedIn = (env: string): string => `Stopped in ${env}`;
export const accO24ActErrorRate = (pct: string): string => `${pct} of requests fail`;
export const accO24ActEvalsBelow = (pct: string): string => `Evals at ${pct}, below the bar`;
export const accO24ActIdle = (span: string): string => `Idle for ${span}`;
export const accO24ActTesting = (env: string): string => `Testing in ${env}`;
export const accO24Span = (n: number, unit: 'minute' | 'hour' | 'day'): string => `${n} ${unit}${n === 1 ? '' : 's'}`;

// ── Fleet Map ───────────────────
export const ACC_O24_FLEET_MAP_LABEL = 'Agent fleet map';
export const ACC_MAP_EMPTY = 'No agents yet';
export const ACC_MAP_TONE_CRITICAL = 'Critical';
export const ACC_MAP_TONE_WARNING = 'Warning';
/** The Fleet map face's five statuses, in order. */
export const ACC_MAP_FACE_STATUS: Record<'needs-eval' | 'going-well' | 'warning' | 'critical' | 'shadow', string> = {
  'needs-eval': 'Going okay, needs evals',
  'going-well': 'Going well',
  warning: ACC_MAP_TONE_WARNING,
  critical: ACC_MAP_TONE_CRITICAL,
  shadow: 'Shadow agent',
};
export const ACC_O28S_KEY = 'Shadow agent';
export const ACC_O28S_UNREGISTERED = 'Not in Agent Registry';
export const ACC_O24_MAP_BREACH_IDENTITY = 'No agent identity';
export const ACC_MAP_FIX = 'Fix';
export const accMapFixName = (page: string): string => `${ACC_MAP_FIX}: ${accAgentOpenPage(page)}`;
export const ACC_MAP_OPEN = 'Open';
export const ACC_MAP_OPEN_NAME = 'Open agent';
export const ACC_MAP_ALSO = 'Also:';
export const accMapAlso = (causes: readonly string[]): string => `${ACC_MAP_ALSO} ${causes.join(', ')}`;
export const ACC_MAP_JOIN = ', ';
export const ACC_MAP_ENTER_ERROR = 'Press Enter to go to the error';
export const ACC_MAP_ENTER_AGENT = 'Press Enter to open the agent';
export const ACC_MAP_HELP = 'Arrow keys move between agents. Enter opens an agent, or its error when it has one. Tab moves into its card.';
export const accMapIssue = (tone: string, reason?: string): string => (reason ? `${tone}: ${reason}` : tone);
/** A square's lifecycle line, in the Overview ring's words: "Evaluate: 1 of 4 finished". */
export const accMapLifecycle = (stage: string, finished: number, total: number, skipped: readonly string[] = []): string =>
  `${stage}: ${finished} of ${total} finished${skipped.length ? `, ${skipped.join(' and ')} skipped` : ''}`;
/** A square serving healthily in production with passing evals: its stage and the return loop, "Operate: Continuous improvement". */
export const accMapLoop = (stage: string, loop: string): string => `${stage}: ${loop}`;

// ── Header Filters ─────────────────────────────────────────────────────────────────────
export const ACC_O24_HOME_F_CLEAR = 'Clear';
export const accO28hFilterBy = (column: string): string => `Filter by ${column}`;
export const accO28hFilterName = (column: string, picks: readonly string[]): string =>
  picks.length ? `Filter by ${column}: ${picks.join(', ')}` : `Filter by ${column}`;
export const accO28hFilterTitle = (column: string): string => `${column} filter`;
export const ACC_FLEET_CLEAR_LABEL = 'Clear filters';
export const ACC_O28X_EMPTY = 'No agents match these filters';

// ── Fleet & Pick Tables + StatusCell + HoverCards + RowPin ─────────────────────────────────────────────────────────
export const ACC_O24_LIST_SHOW_MORE = 'Show more';
export const ACC_O24_LIST_COL_AGENT = 'Agent';
/**
 * The agents tables' lifecycle column: each cell names the agent's stage beside a mini flywheel,
 * so the header says Stage. "Lifecycle stage" widened the column enough to cut 21 of 50 agent names in Manager at 1512px.
 */
export const ACC_O24_LIST_COL_LIFECYCLE = 'Stage';
export const ACC_O24_LIST_COL_OWNER = 'Owner';
export const ACC_O28T_COL_COST = 'Spend';
export const ACC_O28T_COL_LATENCY = 'Latency';
export const ACC_O28T_COL_LATENCY_HINT = 'p95 latency, last 7 days';
export const ACC_O28_STATUS_NONE = 'Not deployed';
export const ACC_HEALTH_LABEL: Record<'healthy' | 'warning' | 'error', string> = {
  healthy: 'Healthy',
  warning: 'Warning',
  error: 'Error',
};
export const accO28tHealthName = (health: string, causes: readonly string[]): string => (causes.length ? `${health}: ${causes.join(', ')}` : health);
export const accStatusCard = (agent: string): string => `${agent}, status`;
export const accO28xMore = (n: number): string => `+${n}`;

export const ACC_O28X_FLEET_MEDIAN = 'Fleet median';
export const ACC_O28X_LAST_WEEK = 'last 7 days';
export const ACC_O28X_THIS_MONTH = 'this month';
export const ACC_STAT_NO_CHANGE = 'No change';
export const ACC_STAT_VS_PRIOR_WEEK = accStatVs('prior 7 days');
export const accFleetChangePct = (pct: string): string => `${pct}%`;
/** A table figure's hover card: its window as the subtitle ("Last 7 days"), and a fact that names itself ("Model: gemini-2.5-flash"). */
export const accO28xCardPeriod = (window: string): string => `${window.charAt(0).toUpperCase()}${window.slice(1)}`;
export const accO28xCardFact = (label: string, value: string): string => `${label}: ${value}`;
export const accO28xPts = (pts: string): string => `${pts} pts`;
export const accO28xTrendSr = (direction: 'up' | 'down', amount: string, basis: string): string => `, ${direction} ${amount} ${basis}`;
/** Plain-text trend line for table metric hover cards: "Up 12.0% vs prior 7 days". */
export const accO28xTrendLine = (direction: 'up' | 'down' | 'none', amount: string, basis?: string): string => {
  const lead = direction === 'up' ? `Up ${amount}` : direction === 'down' ? `Down ${amount}` : amount;
  return basis ? `${lead} ${basis}` : lead;
};

export const accO28pMailSubject = (agent: string): string => `About ${agent}`;
export const accO28pOwnerCard = (name: string): string => `${name}, owner`;
export const accO28tProduct = (unit: string, team: string): string => `${unit} (${team})`;

export const ACC_PIN_TIP = 'Pin to top';
export const ACC_UNPIN_TIP = 'Unpin';
export const accPinAgent = (name: string): string => `Pin ${name} to top`;
export const accUnpinAgent = (name: string): string => `Unpin ${name}`;

export const ACC_AGENT_STAT_P95 = 'p95 latency';
export const ACC_IA_NAV_INSPECTOR = 'Inspect';
export const ACC_PICK_AGENTS = 'Agents';

// ── ContactDialog ───────────────────────────────────────────────────────────────────────
export const ACC_DRILL_CONTACT_CHAT = 'Open Chat';
export const ACC_DRILL_CONTACT_COPY = 'Copy message';
export const ACC_DRILL_CONTACT_EMAIL = 'Email';
export const ACC_DRILL_CONTACT_MESSAGE = 'Message';
export const ACC_DRILL_CONTACT_TO = 'To';
export const accDrillContactTitle = (owner: string, agent: string): string => `Message ${owner} about ${agent}`;

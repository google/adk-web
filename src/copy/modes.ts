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

// Copy strings for Builder / Manager modes.
// Re-exported from src/copy.ts: import it from there like any other string.

// ── The two modes: who the person is, and what their Home shows ─────────────────────────────────────────────────

// ── The mode navs ────────────────────────────────────────────────────────────────────────────────────────────────
export const ACC_MODE_NAV_ARIA = 'Pages';
export const ACC_NAV_GROUP_QUALITY = 'Quality';
export const ACC_NAV_GROUP_OPERATE = 'Operate';
/** NN4 (D-I): the Builder panel's second row; it opens the scope picker and never navigates. */
export const ACC_NAV_SEARCH = 'Search';
/** NN7 (D-J): the text-only row in the panel's foot, over the Cloud row; it opens Settings, where the catalog lives. */
export const ACC_NAV_EXTENSIONS_FOOT = 'Extensions';

// Builder Govern: retired route title kept for NotForAgent fallback.
export const ACC_GATES_TITLE = 'Gates';

// Manager pages. The `manager` slice fills each page; until then each is a get-started stub.
export const ACC_NAV_ALERTS = 'Alerts';
export const ACC_NAV_PRODUCTION_HEALTH = 'Production health';
export const ACC_NAV_COST = 'Cost & budgets';
export const ACC_BROWSE_EXTENSIONS_CTA = 'Browse extensions';
export const ACC_NAV_EVAL_TRENDS = 'Eval trends';
export const ACC_NAV_EVAL_COVERAGE = 'Eval coverage';

export const ACC_RAIL_DESC_FLEET = 'Every agent on a map and in one table';

// ── Onboarding ──────────────────────────────────────────────────────────────────────────────
export const ACC_ONB_PRODUCT = 'Agent Command Center';
export const ACC_ONB_WELCOME_LINE = 'One place to build, evaluate, ship, and run your agents.';
export const ACC_ONB_START = 'Get started';
export const ACC_ONB_CONTINUE = 'Continue';
export const ACC_ONB_PREV_STEP = 'Previous step';
export const ACC_ONB_NEXT_STEP = 'Next step';
export const ACC_ONB_STEPPER_ARIA = 'Onboarding steps';
export const accOnboardStepLabel = (step: number, total: number) => `Step ${step} of ${total}`;
export const ACC_ONB_STAGE_BUILD = 'Build';
export const ACC_ONB_STAGE_BUILD_DESC = 'Draft prompts, tools, and instructions.';
export const ACC_ONB_STAGE_EVALUATE = 'Evaluate';
export const ACC_ONB_STAGE_EVALUATE_DESC = 'Test quality against datasets.';
export const ACC_ONB_STAGE_SHIP = 'Ship';
export const ACC_ONB_STAGE_SHIP_DESC = 'Deploy revisions to production.';
export const ACC_ONB_STAGE_OPERATE_DESC = 'Monitor live traces and health.';
export const ACC_ONB_METRICS_TITLE = 'Pick your key metrics';
export const ACC_ONB_METRICS_LINE = 'Choose and order the metrics shown on Home. You can edit them anytime.';
export const ACC_ONB_METRICS_ARIA = 'Home key metrics';
export const ACC_ONB_METRICS_MIN_ONE = 'Select at least one metric to continue.';
export const ACC_ONB_METRIC_ACTIVE_DESC = 'Serving deployments across your environments.';
export const ACC_ONB_METRIC_REQUESTS_DESC = 'Traffic volume or local turns over the last 7 days.';
export const ACC_ONB_METRIC_ERRORS_DESC = 'Share of requests or turns ending in errors.';
export const ACC_ONB_METRIC_LATENCY_DESC = '95th-percentile response latency across agents.';
export const ACC_ONB_METRIC_TOKENS_DESC = 'Input and output tokens consumed over 7 days.';
export const ACC_ONB_METRIC_SPEND_DESC = 'Estimated LLM spend over the last 7 days.';
export const ACC_ONB_METRIC_EVAL_COVERAGE_TITLE = 'Eval coverage';
export const ACC_ONB_METRIC_EVAL_COVERAGE_DESC = 'Share of agents covered by evaluation runs.';
export const ACC_ONB_NO_AGENTS_LINE = 'No agents yet? Scaffold one locally, then refresh Home:';

// ── Quiet chrome hover tooltips ────────────────────────────────────────────────────────────────────────────
export const ACC_NAV_SEARCH_TOOLTIP = 'Search agents and pages (⌘K)';
export const ACC_NAV_EXTENSIONS_TOOLTIP = 'Extensions';
export const accNavExtensionsAttentionTooltip = (
  waitingCount: number,
  sources: readonly string[],
  reason: string | null,
): string => {
  const who = sources.join(', ');
  if (waitingCount > 0) {
    const what = `${waitingCount} waiting`;
    return who ? `Extensions: ${what} on ${who}` : `Extensions: ${what}`;
  }
  // A flag with no reason reads Warning, the agents table's word (no status says
  // "Needs attention"); a count of agents reads "N agents with issues" (`adkFleetAgentsWithIssues`).
  const what = reason ?? 'Warning';
  return who ? `Extensions: ${who} (${what})` : `Extensions: ${what}`;
};
export const accModeNavCollapsedTooltip = (label: string, desc: string) => (desc ? `${label}: ${desc}` : label);

// ── Gear rows ─────────────────────────────────────────────────────────────────────────────────────────────────────
export const ACC_GEAR_SHOW_ONBOARDING = 'Show onboarding again';

// ── Read-only posture for ACC's own writes: an extension's actions say why they are off ──────────────────────────
export const ACC_ACTIONS_MANAGER_OFF = 'Read-only mode';
export const ACC_ACTIONS_MANAGER_VISIT = 'Read-only mode is on.';
export const ACC_ACTIONS_SWITCH_TO_BUILDER = 'Turn off read-only';
export const ACC_ACTIONS_MANAGER_OFF_HINT = 'Read-only mode runs only read-only-safe extension actions. Turn off read-only to run the rest.';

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

// [managerMetrics] User-facing copy for Manager Home groups backed by hub facts
// (`fleet-metrics/v1`, `signals/v1`, `source-status/v1`, `agents-list/v1` governance fields).

export const ACC_MM_COST_SPEND_TITLE = 'Spend';
export const ACC_MM_COST_MTD_TITLE = 'Month to date';
export const ACC_MM_COST_COL_MTD = 'Month to date';
export const ACC_MM_COST_NO_SPEND = 'No spend measured';
export const ACC_MM_COST_NO_MTD = 'No month-to-date spend measured';
export const ACC_MM_COST_NO_BREACHES = 'No limit breaches';
export const ACC_MM_COST_NO_SPIKES = 'No usage spikes';
export const ACC_MM_COST_F_MTD = 'Month-to-date spend by agent';
export const ACC_MM_COST_F_SPEND_TREND = 'Daily spend over window';
export const ACC_MM_COST_SPIKE_COL_SIGNAL = 'Spike';
export const ACC_MM_COST_COL_TOKENS = 'Tokens';
export const ACC_MM_COST_COL_CACHE_HIT = 'Cache hit';
export const ACC_MM_COST_LIMITS_SETUP =
  'No agent budgets configured yet. Add monthly budgets in your budget config or connect Cloud Billing export to track limit breaches.';
export const ACC_MM_COST_SPIKES_SETUP =
  'Daily spend spike detection needs at least 7 days of spend baseline across deployed agents.';
export const ACC_MM_BILLING_RECONCILE_TITLE = 'Cloud Billing reconciliation';
export const ACC_MM_BILLING_ESTIMATED_LABEL = 'Estimated fleet spend';
export const ACC_MM_BILLING_PROJECT_LABEL = 'Project Vertex AI billed';
export const ACC_MM_BILLING_AGENT_LABEL = 'Agent billed spend';
export const ACC_MM_COST_MODELS_FILTER_HINT = 'Select a model to filter agent spend';

export const accMmPlural = (n: number, one: string, many = `${one}s`): string =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export const accMmCostModelsCount = (models: number): string => accMmPlural(models, 'model');

export const accMmBasisCoverage = (basisText: string, coverageText: string): string =>
  `${basisText} (${coverageText})`;

/** A spend chart's counts (Spend, Month to date): its agents and the top agent's share. The basis is in the hover card. */
export const accMmCostFooter = (agents: number, topSharePct: number): string =>
  `${accMmPlural(agents, 'agent')}, top agent ${topSharePct}%`;

export const accMmCostFooterPartial = (agents: number, total: number, topSharePct: number): string =>
  `${agents.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} ${total === 1 ? 'agent' : 'agents'}, top agent ${topSharePct}%`;

export const accMmCostMtdFooter = (dailyAvg: string, agents: number, total?: number): string =>
  total !== undefined && total > 0 && agents < total
    ? `${dailyAvg}/day avg, ${agents.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} ${total === 1 ? 'agent' : 'agents'}`
    : `${dailyAvg}/day avg, ${accMmPlural(agents, 'agent')}`;

export const accMmTokensCacheCaption = (hitPct: number): string => `${hitPct}% cached input`;

export const accMmFoldedCost = (spend: string, mtd: string | null, breaches: number): string => {
  const parts = [`${ACC_MM_COST_SPEND_TITLE} ${spend}`];
  if (mtd) parts.push(`${ACC_MM_COST_MTD_TITLE} ${mtd}`);
  if (breaches > 0) parts.push(accMmPlural(breaches, 'limit breach', 'limit breaches'));
  return parts.join(', ');
};

export const ACC_MM_EVAL_COVERAGE_WINDOW = 'Serving revision (30 days)';
export const accMmEvalCovered = (covered: number, total: number): string =>
  `${covered.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} ${total === 1 ? 'agent' : 'agents'} covered`;

export const ACC_MM_ISSUES_NO_HEALTH = 'No errors or latency measured';
export const ACC_MM_SECURITY_SETUP_CAPTION = 'Set up security sources to scan agents';
/** Errors & latency's second figure, on the error rate's line; its basis and coverage are in the hover card. */
export const accMmP95 = (p95Text: string): string => `p95 ${p95Text}`;

export const ACC_MM_GOV_NO_POLICY = 'No model policy reported';
export const ACC_MM_GOV_POLICY_SETUP_CAPTION = 'No model allowlist configured';
export const ACC_MM_COL_FINDING = 'Finding';
export const ACC_MM_COL_SOURCE = 'Source';
/** The Security incidents table's empty line while its sources are not set up. */
export const accMmSecurityNotSetUp = (sources: readonly string[]): string => `Not set up: ${sources.join(', ')}`;

export const ACC_MM_SEC_FACT_TARGET = 'Target';
export const ACC_MM_SEC_FACT_LAST_SEEN = 'Last seen';
export const ACC_MM_SEC_OPEN_AGENT = 'Open agent';
export const ACC_MM_SEC_OPEN_ARTIFACT_REGISTRY = 'Open Artifact Registry';
export const ACC_MM_SEC_OPEN_OSV = 'Open OSV database';
export const ACC_MM_SEC_OPEN_CONSOLE = 'Open source console';
export const ACC_MM_SEC_LOADING_VULNS = 'Loading vulnerability breakdown...';
export const ACC_MM_SEC_SOURCE_SCC = 'Security Command Center';
export const ACC_MM_SEC_SOURCE_ARTIFACT_ANALYSIS = 'Artifact Analysis';
export const ACC_MM_SEC_SOURCE_OSV = 'OSV';
export const ACC_MM_SEC_SOURCE_AGENT_ANOMALY = 'Agent Anomaly Detection';
export const ACC_MM_SEC_SOURCE_MODEL_ARMOR = 'Model Armor';
export const ACC_MM_SEC_SOURCE_SDP = 'Sensitive Data Protection';

export const accMmSecExpandAria = (agent: string, finding: string): string =>
  `Vulnerability details for ${agent}: ${finding}`;

export const accMmSecSeverityLabel = (severity: string): string =>
  severity.charAt(0).toUpperCase() + severity.slice(1).toLowerCase();

export const accMmSecCvss = (score: number): string => `CVSS ${score.toFixed(1)}`;

export const accMmSecVersionRange = (installed: string | null, fixed: string | null): string => {
  if (installed && fixed) return `${installed} -> ${fixed}`;
  if (installed) return `${installed} (no fix listed)`;
  if (fixed) return `fix ${fixed}`;
  return '';
};

export const ACC_MM_SEC_PROMPT_LABEL = 'Fix with coding agent';
export const ACC_MM_SEC_CLI_LABEL = 'Inspect from the CLI';

function quoteShellArg(value: string): string {
  return `'${value.replace(/'/g, "'\"'\"'")}'`;
}

export const accMmSecFixPrompt = (args: {
  agent: string;
  env: string;
  sourceLabel: string;
  finding: string;
  signalId: string;
  project?: string | null;
  vulnerabilities?: readonly {
    id: string;
    package: string;
    installed_version?: string | null;
    fixed_version?: string | null;
  }[];
}): string => {
  const scope = args.project ? `${args.env}, project ${args.project}` : args.env;
  const vulns = args.vulnerabilities ?? [];
  let pkgSummary = '';
  if (vulns.length > 0) {
    const shown = vulns.slice(0, 8).map((v) => {
      const range = accMmSecVersionRange(v.installed_version ?? null, v.fixed_version ?? null);
      return range ? `${v.package} (${range}, ${v.id})` : `${v.package} (${v.id})`;
    });
    const extra = vulns.length > 8 ? ` (+${vulns.length - 8} more)` : '';
    pkgSummary = ` Affected packages: ${shown.join('; ')}${extra}.`;
  }
  return `Inspect and fix ${args.sourceLabel} finding "${args.finding}" for agent ${args.agent} (${scope}).${pkgSummary} Run \`${accMmSecShowCommand(args.signalId, args.agent, args.project)}\` to inspect the full vulnerability details, update the affected dependencies, verify tests, and confirm the image or lockfile builds cleanly.`;
};

export const accMmSecShowCommand = (signalId: string, agent: string, project?: string | null): string => {
  const projectFlag = project ? ` --project ${quoteShellArg(project)}` : '';
  return `agents-cli hub signals show ${quoteShellArg(signalId)} --agent ${quoteShellArg(agent)}${projectFlag}`;
};

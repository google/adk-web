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
 * Seeds for the sample agents: what no backend serves (language, team, the deployed revision, and the
 * production samples: tokens per request and list price, an alert policy, the top error). Core data,
 * read by the fleet (`fleet/fleetModel.ts`), Monitoring and the archetype modules' KPIs, so it's in
 * the module kit (`archetypes/README.md`). It imports nothing.
 */

export type FleetLanguage = 'Python' | 'Go' | 'Java';

export interface FleetSeed {
  language: FleetLanguage;
  description: string;
  team: string;
  remoteEvalPassRate: number | null;
  remoteEval: { dataset: string; cases: number } | null;
  /** Sample: the code revision the live deployment serves (the cloud mock doesn't report one). */
  deployedRevision: string | null;
  /** Samples for what no backend serves: tokens per request and list price, an alert policy, the top error's share of server errors. */
  production: {
    tokensPerRequest: number | null;
    usdPerMTokens: number | null;
    alert: { threshold: number; window: string } | null;
    topError: { text: string; share: number } | null;
  };
}

import { INTERNAL_SAMPLE_FLEET_SEEDS } from './internalSamplesLoader.ts';

/** Seeds for the sample agents. */
export const FLEET_SEEDS: Record<string, FleetSeed> = !__ACC_DEMO__ ? {} : {
  ...INTERNAL_SAMPLE_FLEET_SEEDS,
  llm_assistant: {
    language: 'Python',
    description: 'Answers billing questions: invoices, charges and refunds.',
    team: 'billing',
    remoteEvalPassRate: null,
    remoteEval: null,
    deployedRevision: '2f4b6c8',
    production: { tokensPerRequest: 3_100, usdPerMTokens: 0.6, alert: null, topError: null },
  },
  pr_reviewer: {
    language: 'Python',
    description: 'Reviews pull requests with Claude Code inside stateful microVMs.',
    team: 'security',
    remoteEvalPassRate: null,
    remoteEval: null,
    deployedRevision: '36742c7',
    production: { tokensPerRequest: 6_400, usdPerMTokens: 0.6, alert: null, topError: null },
  },
  incident_hybrid: {
    language: 'Python',
    description: 'Hybrid multi-agent workflow combining SLO telemetry, triage analyst, coding harness, and canary verification.',
    team: 'sre',
    remoteEvalPassRate: null,
    remoteEval: null,
    deployedRevision: '9a3d4f1',
    production: { tokensPerRequest: 5_200, usdPerMTokens: 0.6, alert: null, topError: null },
  },
  billing_assistant: {
    language: 'Python',
    description: 'Answers billing questions: invoices, charges and refunds.',
    team: 'billing',
    remoteEvalPassRate: null,
    remoteEval: null,
    deployedRevision: '2f4b6c8',
    production: { tokensPerRequest: 3_100, usdPerMTokens: 0.6, alert: null, topError: null },
  },
  support_agent: {
    language: 'Python',
    description: 'Customer support for Trailhead Outfitters, an outdoor store.',
    team: 'support',
    remoteEvalPassRate: null,
    remoteEval: null,
    deployedRevision: '6a1f9e3',
    production: { tokensPerRequest: 3_800, usdPerMTokens: 0.6, alert: null, topError: null },
  },
  gear_advisor: {
    language: 'Python',
    description: 'Recommends gear for a trip within a budget, from packs to tents.',
    team: 'retail',
    remoteEvalPassRate: null,
    remoteEval: null,
    deployedRevision: null,
    production: { tokensPerRequest: 4_200, usdPerMTokens: 0.6, alert: null, topError: null },
  },
  coding_assistant: {
    language: 'Python',
    description: 'Coding assistant with workspace file editing, bash execution, skills, and interactive approvals.',
    team: 'developer',
    remoteEvalPassRate: null,
    remoteEval: null,
    deployedRevision: null,
    production: { tokensPerRequest: 1_250, usdPerMTokens: 0.6, alert: null, topError: null },
  },
  order_workflow: {
    language: 'Python',
    description: 'Autonomous refund orchestration workflow with parallel order lookup, fraud verification, and policy review.',
    team: 'ecommerce',
    remoteEvalPassRate: null,
    remoteEval: null,
    deployedRevision: '4c8e102',
    production: { tokensPerRequest: 2_800, usdPerMTokens: 0.6, alert: null, topError: null },
  },
  incident_responder: {
    language: 'Python',
    description: 'Hybrid multi-agent workflow combining SLO telemetry, triage analyst, coding harness, and canary verification.',
    team: 'sre',
    remoteEvalPassRate: null,
    remoteEval: null,
    deployedRevision: '9a3d4f1',
    production: { tokensPerRequest: 5_200, usdPerMTokens: 0.6, alert: null, topError: null },
  },
  docs_qa_bot: {
    language: 'Python',
    description: 'Answers questions from the product docs.',
    team: 'docs',
    remoteEvalPassRate: 0.91,
    remoteEval: { dataset: 'docs_regression', cases: 120 },
    deployedRevision: null,
    production: { tokensPerRequest: 3_300, usdPerMTokens: 0.6, alert: { threshold: 0.05, window: '24 hours' }, topError: null },
  },
  inventory_agent: {
    language: 'Python',
    description: 'Tracks stock across warehouses and flags shortages.',
    team: 'supply-chain',
    remoteEvalPassRate: 0.86,
    remoteEval: { dataset: 'inv_tools', cases: 55 },
    deployedRevision: null,
    production: { tokensPerRequest: 2_900, usdPerMTokens: 0.6, alert: { threshold: 0.05, window: '24 hours' }, topError: { text: 'get_stock_level timeout', share: 0.9 } },
  },
};

/** Default sample token/price rate when an app has no entry in `FLEET_SEEDS` (demo mode only). */
const DEFAULT_DEMO_TOKEN_SEED = { tokensPerRequest: 3_000, usdPerMTokens: 0.6 } as const;

/** Sample token/price rate for an app, falling back to `DEFAULT_DEMO_TOKEN_SEED` (callers gate on `isFixtureTransport`). */
export function demoTokenSeedFor(app?: string): { tokensPerRequest: number; usdPerMTokens: number } {
  const prod = app ? FLEET_SEEDS[app]?.production : undefined;
  return {
    tokensPerRequest: prod?.tokensPerRequest ?? DEFAULT_DEMO_TOKEN_SEED.tokensPerRequest,
    usdPerMTokens: prod?.usdPerMTokens ?? DEFAULT_DEMO_TOKEN_SEED.usdPerMTokens,
  };
}

/** Demo agents that exist only in cloud environments (no local workspace). */
export const FLEET_CLOUD_ONLY: readonly string[] = !__ACC_DEMO__ ? [] : ['docs_qa_bot', 'inventory_agent'];

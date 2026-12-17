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

// Starter prompts for sample agents, pinned above the chat box before the first message. Sample data, not copy.
import { archetypesFor } from '../../archetypes/registry.ts';

export const ADK_STARTER_PROMPTS: Record<string, string[]> = !__ACC_DEMO__ ? {} : {
  llm_assistant: [
    'What’s the status of invoice INV-2042?',
    'Show my charges from the last month',
    'Which card did I pay order A1001 with?',
  ],
  incident_hybrid: [
    'Investigate checkout-api p99 latency spike',
    'Triaged breach on payment-gw: apply rollback canary',
    'Verify SLO compliance after hotfix deployment',
  ],
  support_agent: [
    'Where is my order A1001?',
    'I want to return the hydration vest from order A1003',
    'Can you change the shipping address on order A1002?',
  ],
  billing_assistant: [
    'What’s the status of invoice INV-2042?',
    'Show my charges from the last month',
    'Which card did I pay order A1001 with?',
  ],
  gear_advisor: [
    'I need a tent for a two-night trip under $300',
    'Which size Cascade 55L pack fits a 48 cm torso?',
    'Is the Stormline rain jacket in stock in Denver?',
  ],
  coding_assistant: [
    'Run pytest on the test suite and report results',
    'Inspect invoice.py and apply the rounding fix',
    'Load the GitHub skill and list open issues',
  ],
  order_workflow: [
    'Process refund request for order A1003',
    'Run refund verification on disputed order A1002',
    'Review return eligibility and issue store credit',
  ],
  incident_responder: [
    'Investigate checkout-api p99 latency spike',
    'Triaged breach on payment-gw: apply rollback canary',
    'Verify SLO compliance after hotfix deployment',
  ],
};

export const starterPromptsFor = (app: string): string[] => {
  if (ADK_STARTER_PROMPTS[app]) return ADK_STARTER_PROMPTS[app];
  for (const m of archetypesFor(app).modules) {
    const prompts = m.playground?.starterPrompts?.(app);
    if (prompts?.length) return prompts;
  }
  return [];
};

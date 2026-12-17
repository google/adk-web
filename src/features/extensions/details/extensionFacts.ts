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
 * What an extension's details page says about it: the overview and the facts rendered by
 * `ExtensionOverview` as the unified About / listing surface before install and via `More -> About` (`?view=about`).
 */
import { STAGE_LABEL, TIER_LABEL, plainCommandList, stageOf, type MarketEntry } from '../../../platform/extensions/marketplace.ts';
import {
  ACC_EXT_CAP_ACTIONS,
  ACC_EXT_CAP_AGENTS,
  ACC_EXT_CAP_BINDINGS,
  ACC_EXT_CAP_EVALS,
  ACC_EXT_CAP_METRICS,
  ACC_EXT_CAP_PANELS,
  ACC_EXT_CAP_SETTINGS,
  ACC_EXT_CAP_SIGNALS,
  ACC_EXT_CAP_STATUS,
  ACC_EXT_CAP_TABS,
  ACC_EXT_CAP_TRACES,
  ACC_EXT_DETAILS_ADDS,
  ACC_EXT_DETAILS_CATEGORY,
  ACC_EXT_DETAILS_CLI,
  ACC_EXT_DETAILS_COMMANDS,
  ACC_EXT_DETAILS_DEVELOPER,
  ACC_EXT_DETAILS_INSTALL,
  ACC_EXT_DETAILS_SKILLS,
  ADK_EXT_DETAIL_NOTHING,
  ADK_EXT_DETAIL_PERMISSIONS,
  ADK_EXT_DETAIL_READS,
  ADK_EXT_DETAIL_RUNS,
  ADK_EXT_DIALOG_INFO,
  ADK_EXT_DIALOG_STAGE,
  ADK_EXT_DIALOG_VERSION,
  ADK_EXT_MARKET_CATEGORY,
  accExtDetailVersion,
} from '../../../copy.ts';

export interface ExtensionFact {
  label: string;
  value: string;
  /** Multiple lines rendered vertically under the fact label when more than one item applies. */
  items?: readonly string[];
  /** Render values in monospace (CLI install/commands and skill ids). */
  mono?: boolean;
}

export interface ExtensionFactSection {
  id: 'adds' | 'cli' | 'permissions' | 'information';
  title: string;
  facts: readonly ExtensionFact[];
}

/** The overview: the developer's three sentences (what, how in ACC, the value), else the one-line description. */
export const overviewOf = (entry: Pick<MarketEntry, 'listing' | 'description'>): readonly string[] =>
  entry.listing?.overview.length ? entry.listing.overview : [entry.description];

const HOOK_CAPABILITY_LABEL: Record<string, string> = {
  bindings: ACC_EXT_CAP_BINDINGS,
  panels: ACC_EXT_CAP_PANELS,
  signals: ACC_EXT_CAP_SIGNALS,
  actions: ACC_EXT_CAP_ACTIONS,
  status: ACC_EXT_CAP_STATUS,
  settings: ACC_EXT_CAP_SETTINGS,
  list: ACC_EXT_CAP_AGENTS,
  tabs: ACC_EXT_CAP_TABS,
  traces: ACC_EXT_CAP_TRACES,
  evals: ACC_EXT_CAP_EVALS,
  metrics: ACC_EXT_CAP_METRICS,
};

const capabilityItems = (commands: readonly string[]): string[] => {
  const seen = new Set<string>();
  const labels: string[] = [];
  const rest: string[] = [];
  for (const raw of commands) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const parts = trimmed.split('.');
    const suffix = parts[parts.length - 1]?.trim().toLowerCase() ?? '';
    // Ignore bare `hub.<ext>` router entries that carry no capability suffix.
    if (parts[0]?.toLowerCase() === 'hub' && parts.length === 2 && !HOOK_CAPABILITY_LABEL[suffix]) continue;
    const mapped = HOOK_CAPABILITY_LABEL[suffix];
    if (mapped) {
      if (!seen.has(mapped)) {
        seen.add(mapped);
        labels.push(mapped);
      }
    } else {
      rest.push(trimmed);
    }
  }
  for (const plain of plainCommandList(rest)) {
    if (!seen.has(plain)) {
      seen.add(plain);
      labels.push(plain);
    }
  }
  return labels;
};

const factFromList = (label: string, items: readonly string[], mono = false): ExtensionFact =>
  items.length > 0
    ? { label, value: items.join('; '), ...(items.length > 1 ? { items } : {}), ...(mono ? { mono } : {}) }
    : { label, value: ADK_EXT_DETAIL_NOTHING };

/** What it adds in ACC, CLI & skills, Permissions, then Information: the sections shown under the overview. */
export function factSectionsOf(entry: MarketEntry): ExtensionFactSection[] {
  const publisher = entry.publisher || TIER_LABEL[entry.tier];
  const sections: ExtensionFactSection[] = [];
  if (entry.slots.length > 0) {
    sections.push({
      id: 'adds',
      title: ACC_EXT_DETAILS_ADDS,
      facts: entry.slots.map((slot) => ({ label: slot.where, value: slot.label })),
    });
  }
  const cliFacts: ExtensionFact[] = [];
  if (entry.command) {
    cliFacts.push({ label: ACC_EXT_DETAILS_INSTALL, value: entry.command, mono: true });
  }
  if (entry.cliCommands && entry.cliCommands.length > 0) {
    cliFacts.push(factFromList(ACC_EXT_DETAILS_COMMANDS, entry.cliCommands, true));
  }
  if (entry.skills && entry.skills.length > 0) {
    cliFacts.push(factFromList(ACC_EXT_DETAILS_SKILLS, entry.skills, true));
  }
  if (cliFacts.length > 0) {
    sections.push({
      id: 'cli',
      title: ACC_EXT_DETAILS_CLI,
      facts: cliFacts,
    });
  }
  sections.push({
    id: 'permissions',
    title: ADK_EXT_DETAIL_PERMISSIONS,
    facts: [
      factFromList(ADK_EXT_DETAIL_READS, capabilityItems(entry.reads)),
      factFromList(ADK_EXT_DETAIL_RUNS, capabilityItems(entry.runs)),
    ],
  });
  const infoFacts: ExtensionFact[] = [
    { label: ACC_EXT_DETAILS_DEVELOPER, value: publisher },
    { label: ACC_EXT_DETAILS_CATEGORY, value: ADK_EXT_MARKET_CATEGORY[entry.category] ?? entry.category },
    { label: ADK_EXT_DIALOG_STAGE, value: STAGE_LABEL[stageOf(entry)] },
  ];
  if (entry.version) {
    infoFacts.push({ label: ADK_EXT_DIALOG_VERSION, value: accExtDetailVersion(entry.version) });
  }
  sections.push({
    id: 'information',
    title: ADK_EXT_DIALOG_INFO,
    facts: infoFacts,
  });
  return sections;
}

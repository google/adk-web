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

import type { SignalRecord, SignalsDoc, SourceStatusDoc, SourceStatusEntry } from '../../hub/index.ts';

const SECURITY_INCIDENTS_FEED = 'security_incidents';
const VULNERABILITY_FEEDS = new Set(['vulnerable_agents', 'lockfile_cves', 'image_cves']);
const FALLBACK_INCIDENT_SOURCES = new Set(['scc', 'security_command_center', 'agent_anomaly_detection']);
const FALLBACK_INCIDENT_LABELS: Readonly<Record<string, string>> = {
  scc: 'Security Command Center',
  security_command_center: 'Security Command Center',
  agent_anomaly_detection: 'Agent Anomaly Detection',
};

const isActiveSignal = (s: SignalRecord): boolean => s.state === 'open' || s.state === 'acknowledged';

/** Matches a `/api/v1/sources` entry id to its signal `source` ids (handling `security_command_center` / `scc`). */
function signalIdsOfSource(entry: SourceStatusEntry): string[] {
  if (entry.id === 'security_command_center') return ['security_command_center', 'scc'];
  if (entry.id === 'scc') return ['scc', 'security_command_center'];
  return [entry.id];
}

/** Number of security findings one signal represents: CVE rollups carry their count in `evidence.value`, others count as 1. */
function securitySignalCount(signal: SignalRecord): number {
  const metric = signal.evidence?.metric;
  const val = signal.evidence?.value;
  if (
    (metric === 'fixable_cves' || metric === 'cves') &&
    typeof val === 'number' &&
    Number.isFinite(val) &&
    val > 0
  ) {
    return Math.round(val);
  }
  return 1;
}

export interface SecuritySignalsSummary {
  /** True when at least one matching source from `/api/v1/sources` is ready or emits an active matching signal. */
  configured: boolean;
  /** Open/acknowledged finding counts per agent (only agents with count > 0). */
  byAgent: Map<string, number>;
  /** Total findings across agents in scope. */
  total: number;
  /** Human-readable names of ready sources backing this reading. */
  readySources: string[];
  /** Leading signal titles in scope, for hover context. */
  topTitles: string[];
  /** Matching active signals in scope, highest severity first. */
  signals: readonly SignalRecord[];
}

export function hasVulnerabilitySources(sourcesDoc?: SourceStatusDoc | null): boolean {
  return Boolean(sourcesDoc?.sources.some((s) => s.feeds.some((f) => VULNERABILITY_FEEDS.has(f))));
}

const EMPTY_SUMMARY = (): SecuritySignalsSummary => ({
  configured: false,
  byAgent: new Map(),
  total: 0,
  readySources: [],
  topTitles: [],
  signals: [],
});

function summarizeActiveSignals(
  active: readonly SignalRecord[],
  readySources: readonly string[],
): SecuritySignalsSummary {
  const byAgent = new Map<string, number>();
  let total = 0;
  for (const sig of active) {
    const n = securitySignalCount(sig);
    byAgent.set(sig.agent, (byAgent.get(sig.agent) ?? 0) + n);
    total += n;
  }
  return {
    configured: true,
    byAgent,
    total,
    readySources: [...new Set(readySources)],
    topTitles: active.slice(0, 3).map((s) => s.title).filter(Boolean),
    signals: active,
  };
}

/**
 * Counts active security incidents from `signals/v1`, restricted strictly to sources whose `/api/v1/sources`
 * declaration lists `security_incidents` in `feeds` (never guessing from `category: 'security'`, so vulnerability
 * scanners like OSV or Artifact Analysis are never counted as incidents).
 */
export function securityIncidentsFromSignals(
  doc: SignalsDoc | null | undefined,
  sourcesDoc?: SourceStatusDoc | null,
  scopeAgents?: ReadonlySet<string>,
  sourcesErrored = false,
): SecuritySignalsSummary {
  if (!doc) return EMPTY_SUMMARY();
  if (!sourcesDoc?.sources.length) {
    if (!sourcesErrored) return EMPTY_SUMMARY();
    const readyFallbackIds = (doc.sources ?? [])
      .filter((s) => FALLBACK_INCIDENT_SOURCES.has(s.source) && s.status === 'ready')
      .map((s) => s.source);
    const active = doc.signals.filter(
      (s) =>
        isActiveSignal(s) &&
        FALLBACK_INCIDENT_SOURCES.has(s.source) &&
        s.class !== 'vulnerability' &&
        (!scopeAgents || scopeAgents.has(s.agent)),
    );
    if (readyFallbackIds.length === 0 && active.length === 0) return EMPTY_SUMMARY();
    const labelIds = readyFallbackIds.length > 0 ? readyFallbackIds : active.map((s) => s.source);
    return summarizeActiveSignals(
      active,
      labelIds.map((id) => FALLBACK_INCIDENT_LABELS[id] ?? id),
    );
  }
  const incidentSources = sourcesDoc.sources.filter((s) => s.feeds.includes(SECURITY_INCIDENTS_FEED));
  if (incidentSources.length === 0) return EMPTY_SUMMARY();

  const incidentSourceIds = new Set(incidentSources.flatMap(signalIdsOfSource));
  const readyEntries = incidentSources.filter((s) => s.status === 'ready');
  const active = doc.signals.filter(
    (s) =>
      isActiveSignal(s) &&
      incidentSourceIds.has(s.source) &&
      s.class !== 'vulnerability' &&
      (!scopeAgents || scopeAgents.has(s.agent)),
  );
  if (readyEntries.length === 0 && active.length === 0) return EMPTY_SUMMARY();

  const readyLabels = readyEntries.map((s) => s.label);
  const fallbackLabels =
    readyLabels.length > 0
      ? readyLabels
      : incidentSources.filter((s) => signalIdsOfSource(s).some((id) => active.some((a) => a.source === id))).map((s) => s.label);
  return summarizeActiveSignals(active, fallbackLabels);
}

/**
 * Counts active vulnerabilities (lockfile CVEs, container image CVEs, vulnerability findings) from `signals/v1`,
 * restricted strictly to sources whose `/api/v1/sources` declaration feeds vulnerabilities (`vulnerable_agents`,
 * `lockfile_cves`, or `image_cves`).
 */
export function vulnerabilitiesFromSignals(
  doc: SignalsDoc | null | undefined,
  sourcesDoc?: SourceStatusDoc | null,
  scopeAgents?: ReadonlySet<string>,
): SecuritySignalsSummary {
  if (!doc || !sourcesDoc?.sources.length) return EMPTY_SUMMARY();
  const vulnSources = sourcesDoc.sources.filter((s) => s.feeds.some((f) => VULNERABILITY_FEEDS.has(f)));
  if (vulnSources.length === 0) return EMPTY_SUMMARY();

  const vulnSourceIds = new Set(vulnSources.flatMap(signalIdsOfSource));
  const vulnOnlySourceIds = new Set(
    vulnSources.filter((s) => !s.feeds.includes(SECURITY_INCIDENTS_FEED)).flatMap(signalIdsOfSource),
  );
  const readyEntries = vulnSources.filter((s) => s.status === 'ready');
  const active = doc.signals.filter(
    (s) =>
      isActiveSignal(s) &&
      vulnSourceIds.has(s.source) &&
      (s.class === 'vulnerability' || vulnOnlySourceIds.has(s.source)) &&
      (!scopeAgents || scopeAgents.has(s.agent)),
  );
  if (readyEntries.length === 0 && active.length === 0) return EMPTY_SUMMARY();

  const readyLabels = readyEntries.map((s) => s.label);
  const fallbackLabels =
    readyLabels.length > 0
      ? readyLabels
      : vulnSources.filter((s) => signalIdsOfSource(s).some((id) => active.some((a) => a.source === id))).map((s) => s.label);
  return summarizeActiveSignals(active, fallbackLabels);
}

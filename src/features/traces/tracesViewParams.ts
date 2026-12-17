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
 * Shared constants, URL search-param helpers, and pure utilities for `TracesView`
 * and its Stage 1 / Stage 2 sub-modules.
 */
import type { AgentRow, ObservabilityStatus, TelemetryStatus } from '../../hub/index.ts';
import { isExtensionRow, isGroupRow, isUnlisted } from '../../platform/core/extensionRowsModel.ts';
import {
  ACC_ASK_PARAM,
  askChipsFor,
  askNormalizeChips,
  decodeAskChips,
  encodeAskChips,
} from '../../platform/ask/askChips.ts';
import type { TracesTimeWindow } from './tracesWaterfallModel.ts';
import {
  ACC_TRACES_SWIM_WIN_24H,
  ACC_TRACES_SWIM_WIN_30D,
  ACC_TRACES_SWIM_WIN_7D,
  ACC_TRACES_SWIM_WIN_90D,
  ACC_TRACES_SWIM_WIN_CUSTOM,
} from '../../copy.ts';

export const TRACES_ID = 'adk-traces';

export const SESSION_PARAM = 'session';
export const TRACE_PARAM = 'trace';
export const NODE_PARAM = 'node';
/** A child of a 2.0 bundle (an AgentTool run), opened from its parent call. */
export const TRAJECTORY_PARAM = 'trajectory';
export const LEGACY_TRACE_PARAM = 'run';
export const ATIF_PARAM = 'atif';
export const QUERY_PARAM = 'q';
export const FAILED_PARAM = 'failed';
export const TROUBLE_PARAM = 'trouble';
export const TOOL_PARAM = 'tool';
/** The Agent column's header filter. */
export const AGENT_PARAM = 'agent';
export const LEGACY_FAILURE_PARAM = 'failure';
export const VIEW_PARAM = 'view';
export const WINDOW_PARAM = 'window';
export const FROM_PARAM = 'from';
export const TO_PARAM = 'to';

export const VALID_WINDOWS: ReadonlySet<TracesTimeWindow> = new Set(['24h', '7d', '30d', '90d']);

/** The page's time range (`AdkPage controls`), with "Custom window" while a histogram brush narrows it. */
export type TracesRange = TracesTimeWindow | 'custom';
export const WINDOW_OPTIONS: readonly { value: TracesRange; label: string }[] = [
  { value: '24h', label: ACC_TRACES_SWIM_WIN_24H },
  { value: '7d', label: ACC_TRACES_SWIM_WIN_7D },
  { value: '30d', label: ACC_TRACES_SWIM_WIN_30D },
  { value: '90d', label: ACC_TRACES_SWIM_WIN_90D },
];
export const CUSTOM_WINDOW = { value: 'custom', label: ACC_TRACES_SWIM_WIN_CUSTOM } as const;

export interface HubListMeta {
  source: string;
  contentCaptured: boolean;
  bigQueryProvisioned: boolean;
  telemetry?: TelemetryStatus;
  observability?: ObservabilityStatus;
  notes: string[];
}

export interface TraceEnvOption {
  value: string;
  label: string;
  supporting?: string;
  icon?: string;
}

interface ViewLogsLinkParams {
  deployment: string;
  trace: string | null;
  startSec?: number;
  durationMs?: number;
}

export type BuildViewLogsLink = (args: ViewLogsLinkParams) => Record<string, string | null>;

/** The reserved environment name of route 7 and 8 that reads `<repo>/artifacts/agent_events/`. */
export const LOCAL_TIER_ENV = 'local';
const LOCAL_TIER_POLL_MS = 10_000;
/** A row dated after this (a skewed clock) does not move the time window's end. */
const FUTURE_SLACK_MS = 60_000;
/** The latest start a row may move the window's end to: the wall clock plus the slack, read when the rows change. */
export const latestRowStartMs = () => Date.now() + FUTURE_SLACK_MS;

/** Only a tier that answered as `local` is polled, and not behind an open run: a refusal or another tier asks once. */
export const localTierPollMs = (source: string | undefined, detailOpen: boolean): number | false =>
  source === LOCAL_TIER_ENV && !detailOpen ? LOCAL_TIER_POLL_MS : false;

/** Drops the given fields (or the free text) from an `?ask=` the person refines by hand. */
export const stripAskFields = (p: URLSearchParams, ...fields: string[]) => {
  const raw = p.get(ACC_ASK_PARAM);
  if (!raw) return;
  const next = askNormalizeChips(askChipsFor('sessions', decodeAskChips(raw))).filter((c) =>
    c.kind === 'text' ? !fields.includes('text') : !fields.includes(c.field),
  );
  const encoded = encodeAskChips(next);
  if (encoded) p.set(ACC_ASK_PARAM, encoded);
  else p.delete(ACC_ASK_PARAM);
};

export const fill = (template: string, values: Record<string, string>) =>
  Object.entries(values).reduce((s, [k, v]) => s.split(`{${k}}`).join(v), template);

export const epochParam = (v: string | null): number | null => {
  const n = Number(v);
  return v && Number.isFinite(n) && n > 0 ? n : null;
};

export function parseAtifParam(raw: string | null): { runId: string; trajectoryId: string } | null {
  if (!raw) return null;
  const idx = raw.indexOf(':');
  if (idx <= 0 || idx >= raw.length - 1) return null;
  return { runId: raw.slice(0, idx), trajectoryId: raw.slice(idx + 1) };
}

/** The extension's row of an agent no catalog or local row claims: a catalog or local row wins over an extension row of the same name. */
export const ownExtensionRow = (mine: readonly AgentRow[]): AgentRow | undefined =>
  mine.some((r) => !isExtensionRow(r) && !isUnlisted(r))
    ? undefined
    : mine.find((r) => isExtensionRow(r) && !isGroupRow(r));

export const downloadJsonFile = (doc: unknown, name: string) => {
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
};

export const copyJsonToClipboard = (doc: unknown) =>
  navigator.clipboard.writeText(JSON.stringify(doc, null, 2));

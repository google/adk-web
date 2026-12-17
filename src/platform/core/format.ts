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

// Display formatting for the ADK pages: times, durations, targets, ids and graph counts.
import type { AdkGraphAgent, CloudProject, Deployment, DeployTarget } from './adkTypes.ts';
import {
  ADK_DEPLOY_SOURCE_UNCOMMITTED,
  ADK_DEPLOY_SOURCE_UNCOMMITTED_ONE,
  ADK_TARGET_AGENT_RUNTIME,
  ADK_TARGET_CLOUD_RUN,
  ADK_TARGET_GKE,
  ADK_TIME_JUST_NOW,
  ADK_TIME_YESTERDAY,
  adkTimeAgo,
  adkTimeShort,
} from '../../copy.ts';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "Just now", "4 minutes ago", "Yesterday", "3 days ago", then the date. */
export function relativeTime(input: string | number | null | undefined, now = Date.now()): string {
  if (input == null || input === '') return '';
  const ms = typeof input === 'number' ? (input < 1e12 ? input * 1000 : input) : Date.parse(input);
  if (Number.isNaN(ms)) return '';
  const seconds = Math.max(0, Math.round((now - ms) / 1000));
  if (seconds < 45) return ADK_TIME_JUST_NOW;
  if (seconds < HOUR) return adkTimeAgo(Math.max(1, Math.round(seconds / MINUTE)), 'minute');
  if (seconds < DAY) return adkTimeAgo(Math.round(seconds / HOUR), 'hour');
  if (seconds < 30 * DAY) return adkTimeAgo(Math.round(seconds / DAY), 'day');
  return shortDate(ms);
}

/** Dense lists' recency (the projects panel's chats, menus): "Just now", "4m", "2h", "Yesterday", "3d", then the date. */
export function compactTime(input: string | number | null | undefined, now = Date.now()): string {
  if (input == null || input === '') return '';
  const ms = typeof input === 'number' ? (input < 1e12 ? input * 1000 : input) : Date.parse(input);
  if (Number.isNaN(ms)) return '';
  const seconds = Math.max(0, Math.round((now - ms) / 1000));
  if (seconds < 45) return ADK_TIME_JUST_NOW;
  if (seconds < HOUR) return adkTimeShort(Math.max(1, Math.round(seconds / MINUTE)), 'm');
  if (seconds < DAY) return adkTimeShort(Math.round(seconds / HOUR), 'h');
  if (seconds < 2 * DAY) return ADK_TIME_YESTERDAY;
  if (seconds < 7 * DAY) return adkTimeShort(Math.round(seconds / DAY), 'd');
  return shortDate(ms);
}

/** "Oct 9" this year, "Oct 9, 2025" otherwise. */
export function shortDate(input: string | number | null | undefined): string {
  if (input == null || input === '') return '';
  const ms = typeof input === 'number' ? (input < 1e12 ? input * 1000 : input) : Date.parse(input);
  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** Since when something waits, as a time that stays right: "9:05 AM" today, "Nov 4, 9:05 AM" before. */
export function sinceTime(seconds: number, now = Date.now()): string {
  const date = new Date(seconds * 1000);
  const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return date.toDateString() === new Date(now).toDateString() ? time : `${shortDate(seconds)}, ${time}`;
}

/** "10:42:01.062" for log rows. */
export function clockTime(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

/** "Dec 12, 10:42:01.062" for log rows spanning multiple days. */
export function clockDateTime(iso: string): string {
  return `${shortDate(iso)}, ${clockTime(iso)}`;
}

/** A span or turn length: "364 µs", "1.68 ms", "366 ms", "1.48 s". */
export function duration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1) return `${Math.round(ms * 1000)} µs`;
  if (ms < 10) return `${ms.toFixed(2)} ms`;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
  const minutes = Math.floor(ms / 60_000);
  // The Eval pages' format past an hour ("2 h 36 min"), so one length reads one way everywhere.
  if (minutes >= 60) {
    const total = Math.round(ms / 60_000);
    return `${Math.floor(total / 60)} h ${total % 60} min`;
  }
  return `${minutes} min ${Math.round((ms % 60_000) / 1000)} s`;
}

export const TARGET_LABEL: Record<DeployTarget, string> = {
  agent_runtime: ADK_TARGET_AGENT_RUNTIME,
  cloud_run: ADK_TARGET_CLOUD_RUN,
  gke: ADK_TARGET_GKE,
};

/** The glyph each target wears in rows and pickers. */
export const TARGET_GLYPH: Record<DeployTarget, string> = {
  agent_runtime: 'hub',
  cloud_run: 'deployed_code',
  gke: 'lan',
};

const GCP_RESOURCE_TAIL = /^projects\/[^/]+\/locations\/[^/]+\/(?:services|reasoningEngines)\/([^/]+)$/;

export const deploymentName = (d: Pick<Deployment, 'displayName' | 'resourceName' | 'target'>) => {
  if (d.displayName) return d.displayName;
  const match = GCP_RESOURCE_TAIL.exec(d.resourceName);
  if (match) return match[1];
  return d.target === 'agent_runtime' ? d.resourceName.split('/').pop() ?? d.resourceName : d.resourceName;
};

/** What tells two deployments apart: the runtime's id or the service's URL. */
export const deploymentLocator = (d: Deployment) =>
  d.target === 'agent_runtime' ? `reasoningEngines/${d.resourceName.split('/').pop()}` : d.serviceUrl ?? d.resourceName;

/** "Name (id)", or the id alone when the name is missing or only repeats the id. */
export const projectLabel = (p: CloudProject) => {
  const name = p.name?.trim() ?? '';
  return name && name.toLowerCase() !== p.projectId.trim().toLowerCase() ? `${name} (${p.projectId})` : p.projectId;
};

/** "…042677": the end of a long id, which is where they differ. */
export const shortId = (id: string, keep = 6) => (id.length > keep + 1 ? `…${id.slice(-keep)}` : id);

/** What a deploy carried beyond its commit: "+ 1 uncommitted file", "+ 2 uncommitted files", or '' when clean. */
export const uncommittedLabel = (count: number) =>
  count <= 0 ? '' : count === 1 ? ADK_DEPLOY_SOURCE_UNCOMMITTED_ONE : ADK_DEPLOY_SOURCE_UNCOMMITTED.replace('{count}', String(count));

const COMPACT_NUMBER_FMT = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const STANDARD_NUMBER_FMT = new Intl.NumberFormat('en-US', { notation: 'standard', maximumFractionDigits: 1 });

export const compactNumber = (n: number) => (n >= 10_000 ? COMPACT_NUMBER_FMT : STANDARD_NUMBER_FMT).format(n);

const MONEY_SCALE: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  million: 1e6,
  b: 1e9,
  billion: 1e9,
};

/** "$1,234.50", "-$5", "$2.8k", "$12.4K", "$3 million", "1.2M USD": the number, or null. */
export function parseMoney(v: string | null | undefined): number | null {
  if (!v) return null;
  const m = /(-\$|\$-|-|\$)?([\d,]*\.?\d+)(?:\s*(thousand|million|billion|[kmb])\b)?/i.exec(v);
  if (!m) return null;
  const sign = m[1]?.includes('-') ? -1 : 1;
  const n = Number(m[2].replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  const scale = MONEY_SCALE[(m[3] ?? '').toLowerCase()] ?? 1;
  const value = sign * n * scale;
  return value === 0 ? 0 : value;
}

/** An agent tree's size for "2 agents · 4 tools": every agent, and its tools other than the transfer tool ADK adds. */
export const countGraph = (agent: AdkGraphAgent): { agents: number; tools: number } =>
  (agent.sub_agents ?? []).reduce(
    (sum, sub) => {
      const c = countGraph(sub);
      return { agents: sum.agents + c.agents, tools: sum.tools + c.tools };
    },
    { agents: 1, tools: (agent.tools ?? []).filter((t) => t.name !== 'transfer_to_agent').length },
  );

/** Terminal colours and cursor moves, removed: CSI (`ESC [ … m`), OSC (`ESC ] … BEL`) and lone escapes. */
const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;
export const stripAnsi = (text: string) => text.replace(ANSI, '').replace(/\r\n?/g, '\n');

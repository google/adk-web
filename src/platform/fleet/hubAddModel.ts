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
 * Shared icon and CLI command builder for registering an existing service into the ACC catalog.
 */
import type { AgentRow } from '../../hub/index.ts';
import { fill } from '../shared/evalFormat.ts';
import { projectOf } from '../core/extensionRowsModel.ts';
import {
  ADK_FLEET_UNLISTED_ENV_PLACEHOLDER,
  ADK_FLEET_UNLISTED_HUB_ADD,
  ADK_FLEET_UNLISTED_HUB_ADD_DEFAULT_ENV,
  ADK_FLEET_UNLISTED_HUB_ADD_SCAN,
  ADK_FLEET_UNLISTED_HUB_ADD_SCAN_DEFAULT,
} from '../../copy.ts';

/** Shared UI kit glyph for registering an existing agent into the catalog (`agents-cli hub add`). */
export const ACC_REGISTER_AGENT_ICON = 'playlist_add';

/** Matches `NAME` in `cli/src/google/agents/cli/hub/record_check.py`. */
export const CLI_AGENT_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

/** Matches `_FULL_RESOURCE` in `cli/src/google/agents/cli/hub/records.py` (Cloud Run service or Agent Runtime engine). */
const FULL_RESOURCE_RE = /^projects\/([^/\s]+)\/locations\/([^/\s]+)\/(?:services|reasoningEngines)\/[^/\s]+$/;

/** Matches `record_check.py` / `membership.py`: remote URL catalog records require `https://`. */
const isHttpsUrl = (value: string): boolean => {
  if (!/^https:\/\/\S+$/.test(value)) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
};

const shellQuote = (value: string): string =>
  /^[a-zA-Z0-9._/:=-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;

/**
 * Valid CLI `--agent` / `--environment` name: returns `raw` unchanged when already valid,
 * else derives a lowercase slug matching `CLI_AGENT_NAME_RE`, or `null` when unsalvageable.
 */
export function toCliAgentName(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (CLI_AGENT_NAME_RE.test(trimmed)) return trimmed;
  const slug = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .replace(/[-_.]+$/, '')
    .slice(0, 128);
  return CLI_AGENT_NAME_RE.test(slug) ? slug : null;
}

function catalogProjectOf(row: AgentRow, resourceMatch: RegExpMatchArray | null): string | null {
  const direct = row.project?.trim();
  if (direct) return direct;
  const where = row.where?.trim() ?? '';
  if (where && !where.startsWith('projects/')) {
    const fromWhere = projectOf(where);
    if (fromWhere) return fromWhere;
  }
  // Matches `resource_project_and_region` in records.py: a numeric project number is not a catalog project id.
  const fromResource = resourceMatch?.[1];
  if (fromResource && !/^\d+$/.test(fromResource)) return fromResource;
  return null;
}

/** Resolve the valid GCP catalog project id for a row from `project`, non-resource `where`, or `url`. */
export function catalogProjectOfRow(row: AgentRow): string | null {
  const resource = row.url?.trim() ?? '';
  const resourceMatch = resource ? FULL_RESOURCE_RE.exec(resource) : null;
  return catalogProjectOf(row, resourceMatch);
}

function buildHubAddCommand(row: AgentRow, includeEnvPlaceholder: boolean): string | null {
  const agent = toCliAgentName(row.agent ?? '');
  const resource = row.url?.trim() ?? '';
  if (!agent || !resource) return null;
  const resourceMatch = FULL_RESOURCE_RE.exec(resource);
  if (!resourceMatch && !isHttpsUrl(resource)) return null;
  const project = catalogProjectOf(row, resourceMatch);
  if (!project) return null;
  const rawEnv = row.env?.trim();
  const env = rawEnv ? toCliAgentName(rawEnv) : null;
  if (!env && !includeEnvPlaceholder) {
    return fill(ADK_FLEET_UNLISTED_HUB_ADD_DEFAULT_ENV, {
      resource: shellQuote(resource),
      agent: shellQuote(agent),
      project: shellQuote(project),
    });
  }
  return fill(ADK_FLEET_UNLISTED_HUB_ADD, {
    resource: shellQuote(resource),
    agent: shellQuote(agent),
    env: env ? shellQuote(env) : ADK_FLEET_UNLISTED_ENV_PLACEHOLDER,
    project: shellQuote(project),
  });
}

/**
 * The runnable `agents-cli hub add` command for copying to the clipboard: omits `--environment` when
 * the row names none (so `hub add` uses its default `dev` instead of rejecting a `<env>` placeholder),
 * or returns `null` when the row lacks a registrable resource, agent name, or catalog project.
 */
export function hubAddCommandOrNull(row: AgentRow): string | null {
  return buildHubAddCommand(row, false);
}

/**
 * The UI preview `agents-cli hub add` command: shows `--environment <env>` when the row names no
 * environment so the user sees where to pick one, while copy actions use `hubAddCommandOrNull`.
 */
export function hubAddPreviewCommandOrNull(row: AgentRow): string | null {
  return buildHubAddCommand(row, true);
}

/** Alias for `hubAddCommandOrNull`: never falls back to unvalidated or unquoted arguments. */
export const hubAddCommand = hubAddCommandOrNull;

/** Bulk `agents-cli hub add --scan` preview/copy command for discovered deployments. */
export function hubAddScanCommand(projects: readonly string[]): string {
  if (projects.length === 1 && projects[0]?.trim()) {
    return fill(ADK_FLEET_UNLISTED_HUB_ADD_SCAN, { project: shellQuote(projects[0].trim()) });
  }
  return ADK_FLEET_UNLISTED_HUB_ADD_SCAN_DEFAULT;
}

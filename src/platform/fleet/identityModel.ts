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
 * Pure model for agent identity (None, You, Team agent) and personal Google access controls
 * shared by the New agent page and the agent Identity section.
 */
import type { AgentRow, IdentityGrantSummary, PresetSpec } from '../../hub/index.ts';
import { cliHintFor } from '../extensions/index.ts';
import {
  ACC_GA_SUM_CAN_ALL,
  ACC_GA_SUM_CAN_BQ_READ,
  ACC_GA_SUM_CAN_BQ_WRITE,
  ACC_GA_SUM_CAN_STORAGE_READ,
  ACC_GA_SUM_CAN_STORAGE_WRITE,
  ACC_GA_SUM_CANT_BQ_ACCESS,
  ACC_GA_SUM_CANT_BQ_WRITE,
  ACC_GA_SUM_CANT_IAM_ONLY,
  ACC_GA_SUM_CANT_OTHER,
  ACC_GA_SUM_CANT_STORAGE_ACCESS,
  ACC_GA_SUM_CANT_STORAGE_WRITE,
  ACC_GA_SUM_CANT_VERTEX,
  ACC_GA_SUM_GATEWAY_ONLY,
  ACC_GA_SUM_NONE,
  ACC_GA_SUM_WHO_NONE,
  ACC_GA_SUM_WHO_PERSONAL,
  ACC_IDENTITY_YOUR_GOOGLE_ACCOUNT,
  ACC_NEW_AGENT_NAME_BAD,
  ACC_NEW_AGENT_NAME_DEFAULT,
  ACC_NEW_AGENT_NAME_FLEET,
  ACC_NEW_AGENT_NAME_TAKEN,
  ACC_NEW_AGENT_NAME_TASK,
  accGaSumCanStorageBuckets,
} from '../../copy.ts';

export type StorageLevel = 'off' | 'read' | 'write';
export type BigQueryLevel = 'off' | 'read' | 'write';
export type OtherLevel = 'off' | 'on';
export type IdentityChoice = 'none' | 'you' | 'team';

export interface GoogleAccessSelection {
  storage: StorageLevel;
  bigquery: BigQueryLevel;
  other: OtherLevel;
}

export const EMPTY_ACCESS: GoogleAccessSelection = {
  storage: 'off',
  bigquery: 'off',
  other: 'off',
};

export const MAX_BUCKETS = 10;

export const AGENT_NAME_RE = /^[a-z0-9][a-z0-9-]{0,30}$/;
const DEFAULT_LOOKING_RE = /-[0-9a-f]{4}$/;
const BUCKET_RE = /^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/;

export function accessFromPresets(presets: readonly string[]): GoogleAccessSelection {
  const set = new Set(presets);
  const storage: StorageLevel = set.has('storage-write') ? 'write' : set.has('storage-read') ? 'read' : 'off';
  const bigquery: BigQueryLevel = set.has('bigquery-write') ? 'write' : set.has('bigquery-read') ? 'read' : 'off';
  const other: OtherLevel = set.has('everything') ? 'on' : 'off';
  return { storage, bigquery, other };
}

export function presetsFromAccess(access: GoogleAccessSelection): string[] {
  const presets: string[] = [];
  if (access.storage !== 'off') presets.push(`storage-${access.storage}`);
  if (access.bigquery !== 'off') presets.push(`bigquery-${access.bigquery}`);
  if (access.other === 'on') presets.push('everything');
  return presets;
}

export function bucketsEnabled(access: GoogleAccessSelection): boolean {
  return access.storage !== 'off' && access.bigquery === 'off' && access.other === 'off';
}

export function normalizeBucketInput(raw: string): string {
  return raw.trim().replace(/^gs:\/\//i, '').replace(/\/+$/, '');
}

export function isValidBucketName(name: string): boolean {
  if (!BUCKET_RE.test(name) || name.includes('..')) return false;
  if (name.length > 63 && !name.includes('.')) return false;
  return name.split('.').every((part) => part.length <= 63);
}

export function hostsForPresets(
  presets: readonly string[],
  presetMap?: Readonly<Record<string, PresetSpec>>,
): string[] {
  const hosts: string[] = [];
  for (const p of presets) {
    for (const h of presetMap?.[p]?.hosts ?? []) {
      if (!hosts.includes(h)) hosts.push(h);
    }
  }
  return hosts;
}

export function grantCoversPresets(
  grant: IdentityGrantSummary | null | undefined,
  presets: readonly string[],
  presetMap?: Readonly<Record<string, PresetSpec>>,
): boolean {
  if (presets.length === 0) return true;
  if (!grant || !grant.configured || !grant.granted || grant.broken_reason) return false;
  const grantedScopes = new Set(grant.scopes);
  const grantedPresets = new Set(grant.presets);
  return presets.every((p) => {
    const scope = presetMap?.[p]?.scope;
    return scope ? grantedScopes.has(scope) : grantedPresets.has(p);
  });
}

export interface IdentitySummary {
  runsAs: string;
  can: string[];
  cant: string[];
  reaches: string[];
  who: string;
  hasAccess: boolean;
}

export function summarizeIdentity({
  email,
  access,
  buckets,
  presetMap,
}: {
  email: string | null;
  access: GoogleAccessSelection;
  buckets: readonly string[];
  presetMap?: Readonly<Record<string, PresetSpec>>;
}): IdentitySummary {
  const presets = presetsFromAccess(access);
  const hasAccess = presets.length > 0;
  const effectiveBuckets = bucketsEnabled(access) ? buckets : [];
  const runsAs = hasAccess ? email || ACC_IDENTITY_YOUR_GOOGLE_ACCOUNT : ACC_GA_SUM_NONE;
  const can: string[] = [];
  if (access.storage === 'read') {
    can.push(effectiveBuckets.length ? accGaSumCanStorageBuckets(ACC_GA_SUM_CAN_STORAGE_READ, effectiveBuckets) : ACC_GA_SUM_CAN_STORAGE_READ);
  } else if (access.storage === 'write') {
    can.push(effectiveBuckets.length ? accGaSumCanStorageBuckets(ACC_GA_SUM_CAN_STORAGE_WRITE, effectiveBuckets) : ACC_GA_SUM_CAN_STORAGE_WRITE);
  }
  if (access.bigquery === 'read') can.push(ACC_GA_SUM_CAN_BQ_READ);
  else if (access.bigquery === 'write') can.push(ACC_GA_SUM_CAN_BQ_WRITE);
  if (access.other === 'on') can.push(ACC_GA_SUM_CAN_ALL);
  if (can.length === 0) can.push(ACC_GA_SUM_GATEWAY_ONLY);

  const cant: string[] = [];
  if (access.other === 'on') {
    cant.push(ACC_GA_SUM_CANT_IAM_ONLY);
  } else {
    if (access.storage === 'off') cant.push(ACC_GA_SUM_CANT_STORAGE_ACCESS);
    else if (access.storage === 'read') cant.push(ACC_GA_SUM_CANT_STORAGE_WRITE);
    if (access.bigquery === 'off') cant.push(ACC_GA_SUM_CANT_BQ_ACCESS);
    else if (access.bigquery === 'read') cant.push(ACC_GA_SUM_CANT_BQ_WRITE);
    cant.push(ACC_GA_SUM_CANT_OTHER);
    cant.push(ACC_GA_SUM_CANT_VERTEX);
  }

  const reaches = hasAccess ? hostsForPresets(presets, presetMap) : [ACC_GA_SUM_GATEWAY_ONLY];
  const who = hasAccess ? ACC_GA_SUM_WHO_PERSONAL : ACC_GA_SUM_WHO_NONE;
  return { runsAs, can, cant, reaches, who, hasAccess };
}

export function accessActionParams(access: GoogleAccessSelection, buckets: readonly string[]): Record<string, string> {
  const params: Record<string, string> = {
    google_storage: access.storage,
    google_bigquery: access.bigquery,
    google_other: access.other,
  };
  if (bucketsEnabled(access) && buckets.length > 0) {
    params.google_buckets = buckets.join(', ');
  }
  return params;
}

export function teamAgentPrompt(
  name: string,
  template: string,
  row?: Pick<AgentRow, 'cli_hints'> | null,
): string {
  const cleanName = name.trim();
  const cleanTemplate = template.trim();
  if (!AGENT_NAME_RE.test(cleanName)) {
    throw new Error(`Invalid agent name for team prompt: ${cleanName}`);
  }
  if (!AGENT_NAME_RE.test(cleanTemplate)) {
    throw new Error(`Invalid template name for team prompt: ${cleanTemplate}`);
  }
  return (
    cliHintFor(row, 'create_prompt', { agent: cleanName, template: cleanTemplate }) ??
    `Create a team agent named ${cleanName} (template ${cleanTemplate}).`
  );
}

export function validateNewAgentName(
  name: string,
  opts: { defaultName?: string | null; fleet?: string; takenNames?: readonly string[] },
): string | null {
  if (!name) return null;
  if (!AGENT_NAME_RE.test(name)) return ACC_NEW_AGENT_NAME_BAD;
  const isDefault = !!opts.defaultName && name === opts.defaultName;
  if (!isDefault && name.startsWith('task-')) return ACC_NEW_AGENT_NAME_TASK;
  if (!isDefault && DEFAULT_LOOKING_RE.test(name)) return ACC_NEW_AGENT_NAME_DEFAULT;
  if (opts.fleet && name === opts.fleet) return ACC_NEW_AGENT_NAME_FLEET;
  if (opts.takenNames?.includes(name)) return ACC_NEW_AGENT_NAME_TAKEN;
  return null;
}

export function isGoogleAuthOrigin(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.origin === 'https://accounts.google.com' && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

export function openGoogleAuthSameTab(url: string): boolean {
  if (!isGoogleAuthOrigin(url)) return false;
  const meta = document.createElement('meta');
  meta.name = 'referrer';
  meta.content = 'no-referrer';
  document.head.appendChild(meta);
  try {
    window.location.assign(url);
    return true;
  } catch {
    meta.remove();
    return false;
  }
}

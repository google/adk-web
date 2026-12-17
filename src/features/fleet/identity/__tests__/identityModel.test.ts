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

import { describe, expect, it } from 'vitest';
import {
  EMPTY_ACCESS,
  accessActionParams,
  accessFromPresets,
  bucketsEnabled,
  grantCoversPresets,
  hostsForPresets,
  isValidBucketName,
  normalizeBucketInput,
  presetsFromAccess,
  summarizeIdentity,
  teamAgentPrompt,
  validateNewAgentName,
} from '../../../../platform/fleet/identityModel.ts';

const PRESET_MAP = {
  'storage-read': {
    scope: 'https://www.googleapis.com/auth/devstorage.read_only',
    hosts: ['storage.googleapis.com'],
    label: 'Cloud Storage: Read',
  },
  'storage-write': {
    scope: 'https://www.googleapis.com/auth/devstorage.read_write',
    hosts: ['storage.googleapis.com'],
    label: 'Cloud Storage: Read and write',
  },
  'bigquery-read': {
    scope: 'https://www.googleapis.com/auth/cloud-platform.read-only',
    hosts: ['bigquery.googleapis.com'],
    label: 'BigQuery: Read',
  },
  'bigquery-write': {
    scope: 'https://www.googleapis.com/auth/bigquery',
    hosts: ['bigquery.googleapis.com'],
    label: 'BigQuery: Read and write',
  },
  everything: {
    scope: 'https://www.googleapis.com/auth/cloud-platform',
    hosts: ['oauth2.googleapis.com', '*.googleapis.com'],
    label: 'All of Google Cloud',
  },
};

describe('identityModel', () => {
  it('converts presets <-> access selection and enables buckets only when Cloud Storage is the only one on', () => {
    expect(presetsFromAccess(EMPTY_ACCESS)).toEqual([]);
    expect(presetsFromAccess({ storage: 'read', bigquery: 'write', other: 'on' })).toEqual([
      'storage-read',
      'bigquery-write',
      'everything',
    ]);
    expect(accessFromPresets(['storage-write', 'bigquery-read'])).toEqual({
      storage: 'write',
      bigquery: 'read',
      other: 'off',
    });

    expect(bucketsEnabled({ storage: 'off', bigquery: 'off', other: 'off' })).toBe(false);
    expect(bucketsEnabled({ storage: 'read', bigquery: 'off', other: 'off' })).toBe(true);
    expect(bucketsEnabled({ storage: 'write', bigquery: 'off', other: 'off' })).toBe(true);
    expect(bucketsEnabled({ storage: 'read', bigquery: 'read', other: 'off' })).toBe(false);
    expect(bucketsEnabled({ storage: 'read', bigquery: 'off', other: 'on' })).toBe(false);
  });

  it('validates and normalizes Cloud Storage bucket names', () => {
    expect(normalizeBucketInput('  gs://my-bucket/  ')).toBe('my-bucket');
    expect(isValidBucketName('my-bucket')).toBe(true);
    expect(isValidBucketName('a.b_c-1')).toBe(true);
    expect(isValidBucketName('a..b')).toBe(false);
    expect(isValidBucketName('MyBucket')).toBe(false);
    expect(isValidBucketName('a')).toBe(false);
  });

  it('computes hosts reached, summary including "call Vertex AI directly", and grant coverage from preset_map', () => {
    expect(hostsForPresets(['storage-read', 'bigquery-read'], PRESET_MAP)).toEqual([
      'storage.googleapis.com',
      'bigquery.googleapis.com',
    ]);
    expect(hostsForPresets(['everything'], PRESET_MAP)).toEqual(['oauth2.googleapis.com', '*.googleapis.com']);

    const summary = summarizeIdentity({
      email: 'ann@example.com',
      access: { storage: 'read', bigquery: 'off', other: 'off' },
      buckets: ['b1'],
      presetMap: PRESET_MAP,
    });
    expect(summary.runsAs).toBe('ann@example.com');
    expect(summary.can).toEqual(['Read Cloud Storage objects in b1']);
    expect(summary.cant).toContain('call Vertex AI directly');
    expect(summary.reaches).toEqual(['storage.googleapis.com']);
    expect(summary.who).toContain('Only you.');

    const offSummary = summarizeIdentity({
      email: 'ann@example.com',
      access: EMPTY_ACCESS,
      buckets: [],
      presetMap: PRESET_MAP,
    });
    expect(offSummary.runsAs).toBe('No Google identity');
    expect(offSummary.cant).toContain('call Vertex AI directly');

    expect(
      accessActionParams({ storage: 'read', bigquery: 'read', other: 'off' }, ['b1']),
    ).toEqual({
      google_storage: 'read',
      google_bigquery: 'read',
      google_other: 'off',
    });
    expect(
      accessActionParams({ storage: 'read', bigquery: 'off', other: 'off' }, ['b1', 'b2']),
    ).toEqual({
      google_storage: 'read',
      google_bigquery: 'off',
      google_other: 'off',
      google_buckets: 'b1, b2',
    });

    const grant = {
      configured: true,
      granted: true,
      email: 'ann@example.com',
      granted_at: 1_700_000_000,
      presets: ['storage-read'],
      scopes: ['https://www.googleapis.com/auth/devstorage.read_only'],
      broken_reason: null,
      broken_at: null,
    };
    expect(grantCoversPresets(grant, ['storage-read'], PRESET_MAP)).toBe(true);
    expect(grantCoversPresets(grant, ['storage-write'], PRESET_MAP)).toBe(false);
    expect(grantCoversPresets({ ...grant, broken_reason: 'invalid_rapt' }, ['storage-read'], PRESET_MAP)).toBe(false);
  });

  it('builds exact team agent prompt, rejects invalid names/templates, and validates new agent names', () => {
    expect(
      teamAgentPrompt('data-check', 'adk', {
        cli_hints: {
          create_prompt: 'Use the agents-cli-substrate skill to create a team agent named {agent} (template {template}).',
        },
      }),
    ).toBe('Use the agents-cli-substrate skill to create a team agent named data-check (template adk).');
    expect(teamAgentPrompt('data-check', 'adk')).toBe(
      'Create a team agent named data-check (template adk).',
    );
    expect(() => teamAgentPrompt('', 'adk')).toThrow();
    expect(() => teamAgentPrompt('Bad_Name', 'adk')).toThrow();
    expect(() => teamAgentPrompt('data-check', 'bad template')).toThrow();
    expect(
      validateNewAgentName('task-123', { fleet: 'ns', takenNames: ['ann'] }),
    ).toContain('task-');
    expect(
      validateNewAgentName('ann-a1b2', { fleet: 'ns', takenNames: ['ann'] }),
    ).toContain('hex digits');
    expect(
      validateNewAgentName('ns', { fleet: 'ns', takenNames: ['ann'] }),
    ).toContain('fleet name');
    expect(
      validateNewAgentName('ann', { fleet: 'ns', takenNames: ['ann'] }),
    ).toContain('already taken');
    expect(
      validateNewAgentName('data-check', { fleet: 'ns', takenNames: ['ann'] }),
    ).toBeNull();
  });
});

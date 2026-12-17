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
  UI_CONTRACT_VERSION,
  checkHubContractCompatibility,
  requiresCliUpdate,
} from '../contractVersion.ts';

describe('checkHubContractCompatibility', () => {
  it('matches the current hub CONTRACT_VERSION', () => {
    expect(UI_CONTRACT_VERSION).toBe('1.0');
  });

  it('treats exact match as compatible', () => {
    expect(
      checkHubContractCompatibility(
        { contract_version: '1.0', min_contract_version: '1.0' },
        '1.0',
      ),
    ).toEqual({ compatible: true });
  });

  it('treats minor-newer hub with compatible min_contract_version as compatible', () => {
    expect(
      checkHubContractCompatibility(
        { contract_version: '1.2', min_contract_version: '1.0' },
        '1.0',
      ),
    ).toEqual({ compatible: true });

    expect(
      checkHubContractCompatibility(
        { contract_version: '1.12', min_contract_version: '1.2' },
        '1.10',
      ),
    ).toEqual({ compatible: true });
  });

  it('reports ui-too-old when min_contract_version exceeds uiVersion', () => {
    const result = checkHubContractCompatibility(
      { contract_version: '1.3', min_contract_version: '1.2' },
      '1.0',
    );
    expect(result).toEqual({
      compatible: false,
      reason: 'ui-too-old',
      hubVersion: '1.3',
      minHubVersion: '1.2',
      uiVersion: '1.0',
    });
    if (!result.compatible) {
      expect(requiresCliUpdate(result)).toBe(false);
    }
  });

  it('reports hub-too-old when hub minor is older than uiVersion within same major', () => {
    const result = checkHubContractCompatibility(
      { contract_version: '1.0', min_contract_version: '1.0' },
      '1.2',
    );
    expect(result).toEqual({
      compatible: false,
      reason: 'hub-too-old',
      hubVersion: '1.0',
      minHubVersion: '1.0',
      uiVersion: '1.2',
    });
    if (!result.compatible) {
      expect(requiresCliUpdate(result)).toBe(true);
    }
  });

  it('reports major-mismatch when major versions differ', () => {
    const newerHub = checkHubContractCompatibility(
      { contract_version: '2.0', min_contract_version: '2.0' },
      '1.0',
    );
    expect(newerHub).toEqual({
      compatible: false,
      reason: 'major-mismatch',
      hubVersion: '2.0',
      minHubVersion: '2.0',
      uiVersion: '1.0',
    });
    if (!newerHub.compatible) {
      expect(requiresCliUpdate(newerHub)).toBe(false);
    }

    const olderHub = checkHubContractCompatibility(
      { contract_version: '1.5', min_contract_version: '1.0' },
      '2.0',
    );
    expect(olderHub).toEqual({
      compatible: false,
      reason: 'major-mismatch',
      hubVersion: '1.5',
      minHubVersion: '1.0',
      uiVersion: '2.0',
    });
    if (!olderHub.compatible) {
      expect(requiresCliUpdate(olderHub)).toBe(true);
    }
  });

  it('compares multi-digit minor versions numerically', () => {
    expect(
      checkHubContractCompatibility(
        { contract_version: '1.10', min_contract_version: '1.9' },
        '1.2',
      ),
    ).toEqual({
      compatible: false,
      reason: 'ui-too-old',
      hubVersion: '1.10',
      minHubVersion: '1.9',
      uiVersion: '1.2',
    });
  });

  it('treats missing or empty contract_version as compatible for legacy fixtures', () => {
    expect(checkHubContractCompatibility(undefined)).toEqual({ compatible: true });
    expect(checkHubContractCompatibility(null)).toEqual({ compatible: true });
    expect(checkHubContractCompatibility({})).toEqual({ compatible: true });
    expect(checkHubContractCompatibility({ contract_version: '', min_contract_version: '' })).toEqual({
      compatible: true,
    });
  });
});

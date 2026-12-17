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

// Hub contract compatibility check against `GET /api/v1/info` (`hub-info/v1`).
import type { HubInfo } from './types.ts';

/**
 * The `MAJOR.MINOR` hub contract version this UI was built against.
 * Mirrors `CONTRACT_VERSION` in `cli/src/google/agents/cli/hub/api.py`.
 */
export const UI_CONTRACT_VERSION = '1.0';

type HubContractIncompatibilityReason = 'hub-too-old' | 'ui-too-old' | 'major-mismatch';

export type HubContractCompatibility =
  | { compatible: true }
  | {
      compatible: false;
      reason: HubContractIncompatibilityReason;
      hubVersion: string;
      minHubVersion: string;
      uiVersion: string;
    };

export type HubContractInfo = Partial<Pick<HubInfo, 'contract_version' | 'min_contract_version'>>;

interface ParsedVersion {
  major: number;
  minor: number;
}

const MAJOR_MINOR_RE = /^(\d+)\.(\d+)$/;

function parseMajorMinor(raw: string | undefined): ParsedVersion | null {
  if (!raw) return null;
  const match = MAJOR_MINOR_RE.exec(raw.trim());
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]) };
}

function compareMajorMinor(a: ParsedVersion, b: ParsedVersion): number {
  if (a.major !== b.major) return a.major - b.major;
  return a.minor - b.minor;
}

/**
 * Checks whether the hub's reported `contract_version` and `min_contract_version` are compatible with `uiVersion`.
 *
 * Compatible when `major(hub) === major(ui)`, `uiVersion >= min_contract_version`, and `hub >= uiVersion`.
 * Missing or empty `contract_version` (legacy fixture or incomplete mock) is treated as compatible.
 */
export function checkHubContractCompatibility(
  info: HubContractInfo | null | undefined,
  uiVersion: string = UI_CONTRACT_VERSION,
): HubContractCompatibility {
  const rawHub = info?.contract_version?.trim();
  if (!rawHub) return { compatible: true };

  const hub = parseMajorMinor(rawHub);
  const ui = parseMajorMinor(uiVersion);
  if (!hub || !ui) return { compatible: true };

  const rawMinHub = info?.min_contract_version?.trim();
  const minHub = parseMajorMinor(rawMinHub);
  const minHubVersion = rawMinHub || rawHub;

  if (hub.major !== ui.major) {
    return {
      compatible: false,
      reason: 'major-mismatch',
      hubVersion: rawHub,
      minHubVersion,
      uiVersion,
    };
  }

  if (minHub && compareMajorMinor(ui, minHub) < 0) {
    return {
      compatible: false,
      reason: 'ui-too-old',
      hubVersion: rawHub,
      minHubVersion,
      uiVersion,
    };
  }

  if (compareMajorMinor(hub, ui) < 0) {
    return {
      compatible: false,
      reason: 'hub-too-old',
      hubVersion: rawHub,
      minHubVersion,
      uiVersion,
    };
  }

  return { compatible: true };
}

/**
 * Returns true when an incompatible hub contract requires updating `agents-cli` (as opposed to reloading/updating ACC UI).
 */
export function requiresCliUpdate(result: Extract<HubContractCompatibility, { compatible: false }>): boolean {
  if (result.reason === 'hub-too-old') return true;
  if (result.reason === 'ui-too-old') return false;
  const hub = parseMajorMinor(result.hubVersion);
  const ui = parseMajorMinor(result.uiVersion);
  return hub !== null && ui !== null && compareMajorMinor(hub, ui) < 0;
}

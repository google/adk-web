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

import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { UI_CONTRACT_VERSION } from '../src/hub/contractVersion.ts';

export const BUNDLE_MANIFEST_FILE = 'bundle-manifest.json';

const MAJOR_MINOR_RE = /^(\d+)\.(\d+)$/;

export interface BundleManifest {
  ui_contract_version: string;
  requires_hub_contract: string;
}

/** Matches `checkHubContractCompatibility` in `src/hub/contractVersion.ts`. */
export function requiresHubContractRange(uiContractVersion: string = UI_CONTRACT_VERSION): string {
  const match = MAJOR_MINOR_RE.exec(uiContractVersion.trim());
  if (!match) {
    throw new Error(`Invalid UI_CONTRACT_VERSION ${JSON.stringify(uiContractVersion)}; expected MAJOR.MINOR.`);
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return `>=${major}.${minor},<${major + 1}.0`;
}

export function buildBundleManifest(uiContractVersion: string = UI_CONTRACT_VERSION): BundleManifest {
  const normalized = uiContractVersion.trim();
  return {
    ui_contract_version: normalized,
    requires_hub_contract: requiresHubContractRange(normalized),
  };
}

export function bundleManifestPlugin(): Plugin {
  let outDir = '';
  return {
    name: 'acc-bundle-manifest',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle(error?: Error) {
      if (error) return;
      const manifest = buildBundleManifest();
      fs.writeFileSync(path.join(outDir, BUNDLE_MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    },
  };
}

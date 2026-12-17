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
 * Trust from where an extension comes from, never from what it says about itself: the Hub's tier ("1P Google",
 * "Partner", "Enterprise") is derived from the install source against the CLI-owned trust policy served on
 * `GET /api/v1/info` (`trust_policy.rules`), as VS Code derives verified publishers. Sample patterns (`git.example.com`,
 * `acme-prod`, `local@./extensions/*`, `pypi:acc-ext-*`) are gated strictly to `__ACC_DEMO__`.
 */
import { hubTrustPolicyRules, type HubTrustRule, type HubTrustTier } from '../../hub/index.ts';

export type ExtensionTier = HubTrustTier;
export type TrustRule = HubTrustRule;

/** Production baseline mirroring `cli/src/google/agents/cli/extension/_trust.py:DEFAULT_TRUST_RULES`. */
export const DEFAULT_SOURCE_ALLOWLIST: readonly TrustRule[] = [
  { match: 'github.com/google/*', tier: '1p' },
];

/** Demo-only sample rules for studio/internal fixtures. */
const DEMO_SOURCE_ALLOWLIST: readonly TrustRule[] = __ACC_DEMO__
  ? [
      { match: 'git.example.com/*', tier: '1p' },
      { match: 'pypi://us-central1-python.pkg.dev/acme-prod/*', tier: 'enterprise' },
      { match: 'local@./extensions/*', tier: 'enterprise' },
      { match: 'pypi:acc-ext-*', tier: 'partner' },
    ]
  : [];

/** Sources ACC trusts in order when the hub has not yet served a custom policy; first match wins. */
export const SOURCE_ALLOWLIST: readonly TrustRule[] = [
  ...DEFAULT_SOURCE_ALLOWLIST,
  ...DEMO_SOURCE_ALLOWLIST,
];

/** Effective allowlist: hub-served CLI policy rules when present, else `DEFAULT_SOURCE_ALLOWLIST` (+ demo rules only in demo builds). */
export function activeTrustAllowlist(servedRules?: readonly TrustRule[] | null): readonly TrustRule[] {
  const base = servedRules && servedRules.length > 0 ? servedRules : DEFAULT_SOURCE_ALLOWLIST;
  return __ACC_DEMO__ ? [...base, ...DEMO_SOURCE_ALLOWLIST] : base;
}

const GITHUB_SHORTHAND = /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+(?:$|#)/;

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const hasTraversalOrSpoof = (normalized: string): boolean => {
  if (normalized.includes('\\')) return true;
  const head = normalized.split('#', 1)[0].split('?', 1)[0];
  const decoded = safeDecode(head);
  if (decoded.includes('\\')) return true;
  const isLocal = decoded.startsWith('local@');
  if (!isLocal) {
    const hostPart = decoded.split('/', 1)[0];
    if (hostPart.includes('@')) return true;
  }
  const pathPart = isLocal ? decoded.slice('local@'.length) : decoded;
  const segments = pathPart.split('/').filter(Boolean);
  return segments.some((seg, idx) => seg === '..' || (seg === '.' && !(isLocal && idx === 0)));
};

const normalize = (source: string) => {
  let s = source.trim().replace(/^git\+/, '').replace(/^https:\/\//, '');
  if (GITHUB_SHORTHAND.test(s)) s = `github.com/${s}`;
  return hasTraversalOrSpoof(s) ? '' : s;
};
const globToRegExp = (glob: string) =>
  new RegExp(`^${glob.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);

/** The tier a source earns: the first allowlist rule it matches, else `unverified`. */
export function tierForSource(source: string, allowlist?: readonly TrustRule[]): ExtensionTier {
  if (!source || !source.trim()) return 'unverified';
  const s = normalize(source);
  if (!s) return 'unverified';
  const rules = allowlist ?? activeTrustAllowlist(hubTrustPolicyRules());
  return rules.find((rule) => globToRegExp(rule.match).test(s))?.tier ?? 'unverified';
}

/** Extracts the source argument from `agents-cli extension add <source> ...`, or null when absent. */
export function sourceFromCommand(command: string | undefined): string | null {
  if (!command) return null;
  const match = command.match(/\bagents-cli\s+extension\s+add\s+([^\s&;]+)/);
  if (!match) return null;
  const token = match[1];
  return token.startsWith('-') ? null : token;
}

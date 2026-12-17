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
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_ROOT = path.resolve(__dirname, '../..');
const SRC_DIR = path.join(UI_ROOT, 'src');
const TEST_DIR = path.join(UI_ROOT, 'test');

interface InternalRefRule {
  readonly id: string;
  readonly pattern: RegExp;
  readonly exemptInApacheHeader?: boolean;
}

// Build internal patterns dynamically so this guard file does not carry raw
// internal hostnames or identifiers outside its test assertions.
const INTERNAL_REF_RULES: readonly InternalRefRule[] = [
  { id: 'corp-goog', pattern: new RegExp(['corp', '\\.goog'].join(''), 'i') },
  { id: 'googleplex-com', pattern: new RegExp(['googleplex', '\\.com'].join(''), 'i') },
  { id: 'uplink-goog', pattern: new RegExp(['uplink2?', '\\.goog'].join(''), 'i') },
  { id: 'goto-google-com', pattern: new RegExp(['goto', '\\.google', '\\.com'].join(''), 'i') },
  { id: 'sso-scheme', pattern: new RegExp(['sso', '://'].join(''), 'i') },
  {
    id: 'internal-gcp-project',
    pattern: new RegExp(['agents-cli', '-test-dev-', 'qi5zi1'].join(''), 'i'),
  },
  { id: 'internal-gcp-project-number', pattern: new RegExp(['947720', '812226'].join('')) },
  {
    id: 'google-email',
    pattern: new RegExp(['@google', '\\.com'].join(''), 'i'),
    exemptInApacheHeader: true,
  },
];

// Additional public-hygiene patterns banned from kept guard files and test helpers:
// person names, private workspace/repo paths, and internal lane/wave/drift IDs.
const GUARD_HYGIENE_RULES: readonly InternalRefRule[] = [
  { id: 'person-name', pattern: new RegExp(`\\b(?:${['Ph', 'il'].join('')}|${['Yi', 'fan'].join('')}|${['El', 'ia'].join('')}|${['Dre', 'mel'].join('')})\\b`) },
  { id: 'private-repo-name', pattern: new RegExp(['agent-command', '-center-proto'].join(''), 'i') },
  { id: 'private-workspace-path', pattern: new RegExp(['research/', 'acc-ui-sdk'].join(''), 'i') },
  { id: 'private-checkout-ref', pattern: new RegExp(`\\b${['acc', '-oct22'].join('')}\\b`, 'i') },
  { id: 'internal-drift-id', pattern: new RegExp(`\\b(?:${['dl', '\\d+-[a-z0-9]+'].join('')}|${['V4', '[A-Z]-\\d+'].join('')}|${['canon', '-[A-Z]'].join('')})\\b`) },
  { id: 'internal-wave-lane', pattern: new RegExp(`\\b(?:${['wave', '\\d+-[a-z]+'].join('')}|${['lane', '\\s+[A-Z]\\d\\w*'].join('')})\\b`, 'i') },
];

const TEXT_FILE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|css|html|json|jsonl|md|yaml|yml)$/;
const TEXT_FILENAMES = new Set(['OWNERS']);
const DESIGN_RULES_DOC_RE = /^src\/design-rules\/(?:AGENTS\.md|rules\/.+\.md)$/;

interface RefHit {
  readonly ruleId: string;
  readonly line: number;
}

function leadingApacheHeaderEndLine(lines: readonly string[]): number {
  let end = 0;
  let inBlockComment = false;
  let sawApache = false;

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (i === 0 && trimmed.startsWith('#!')) {
      end = i + 1;
      continue;
    }
    if (inBlockComment) {
      if (trimmed.includes('Apache License, Version 2.0')) sawApache = true;
      end = i + 1;
      if (trimmed.includes('*/')) {
        inBlockComment = false;
        if (!sawApache) return 0;
      }
      continue;
    }
    if (trimmed === '') {
      if (sawApache) return end;
      end = i + 1;
      continue;
    }
    if (trimmed.startsWith('/*')) {
      if (trimmed.includes('Apache License, Version 2.0')) sawApache = true;
      inBlockComment = !trimmed.includes('*/');
      end = i + 1;
      if (!inBlockComment && !sawApache) return 0;
      continue;
    }
    if (trimmed.startsWith('//') || trimmed.startsWith('#')) {
      if (trimmed.includes('Apache License, Version 2.0')) sawApache = true;
      end = i + 1;
      continue;
    }
    break;
  }

  return sawApache ? end : 0;
}

function findInternalRefHits(text: string, rules: readonly InternalRefRule[] = INTERNAL_REF_RULES): RefHit[] {
  const lines = text.split(/\r?\n/);
  const apacheHeaderEnd = leadingApacheHeaderEndLine(lines);
  const hits: RefHit[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const inApacheHeader = i < apacheHeaderEnd;
    for (const rule of rules) {
      if (rule.exemptInApacheHeader && inApacheHeader) continue;
      if (rule.pattern.test(line)) {
        hits.push({ ruleId: rule.id, line: i + 1 });
      }
    }
  }

  return hits;
}

function collectTargetFiles(): string[] {
  const out: string[] = [];

  function walk(dir: string): void {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!TEXT_FILE_EXT.test(entry.name) && !TEXT_FILENAMES.has(entry.name)) {
        continue;
      }
      const rel = path.relative(UI_ROOT, full).split(path.sep).join('/');
      if (DESIGN_RULES_DOC_RE.test(rel)) {
        continue;
      }
      out.push(full);
    }
  }

  walk(SRC_DIR);
  if (fs.existsSync(TEST_DIR)) walk(TEST_DIR);
  const eslintRulesDir = path.join(UI_ROOT, 'eslint-rules');
  if (fs.existsSync(eslintRulesDir)) {
    for (const entry of fs.readdirSync(eslintRulesDir)) {
      if (entry.endsWith('.json')) out.push(path.join(eslintRulesDir, entry));
    }
  }
  out.push(path.join(UI_ROOT, 'index.html'));
  out.push(path.join(UI_ROOT, 'index.css'));
  return out.sort();
}

function collectGuardAndHelperFiles(): string[] {
  const snapshotPath = path.join(UI_ROOT, 'eslint-rules/guard-exemptions.snapshot.json');
  const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8')) as { files?: Record<string, unknown> };
  const rels = new Set<string>(Object.keys(snapshot.files ?? {}));
  for (const helper of [
    'src/design-rules/__tests__/cardGridSites.ts',
    'src/features/fleet/__tests__/fleetFixture.tsx',
    'src/features/traces/__tests__/lensTestUtil.ts',
    'src/ui/shared/calm/__tests__/hoverAnatomy.ts',
  ]) {
    if (fs.existsSync(path.join(UI_ROOT, helper))) rels.add(helper);
  }
  if (fs.existsSync(TEST_DIR)) {
    for (const entry of fs.readdirSync(TEST_DIR)) {
      if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry)) rels.add(`test/${entry}`);
    }
  }
  return [...rels]
    .map((rel) => path.join(UI_ROOT, rel))
    .filter((abs) => fs.existsSync(abs))
    .sort();
}

describe('noInternalRefs', () => {
  it('flags each Google-internal reference pattern', () => {
    const corpHost = ['depot.code', 'corp', 'goog'].join('.');
    const corpGoogleHost = ['ucs-widget', 'corp', 'google.com'].join('.');
    const plexHost = ['foo', 'googleplex', 'com'].join('.');
    const uplinkHost = ['box', 'uplink', 'goog'].join('.');
    const uplink2Host = ['box', 'uplink2', 'goog'].join('.');
    const gotoHost = ['goto', 'google.com/acc'].join('.');
    const ssoUrl = ['sso', '://team/repo'].join('');
    const projectId = ['agents-cli', 'test-dev', 'qi5zi1'].join('-');
    const projectNumber = ['947720', '812226'].join('');
    const googleEmail = ['dev', 'google.com'].join('@');

    const sample = [
      `const a = '${corpHost}';`,
      `const b = '${corpGoogleHost}';`,
      `const c = '${plexHost}';`,
      `const d = '${uplinkHost}';`,
      `const e = '${uplink2Host}';`,
      `const f = 'https://${gotoHost}';`,
      `const g = '${ssoUrl}';`,
      `const h = '${projectId}';`,
      `const i = '${projectNumber}';`,
      `const j = '${googleEmail}';`,
    ].join('\n');

    expect(findInternalRefHits(sample)).toEqual([
      { ruleId: 'corp-goog', line: 1 },
      { ruleId: 'corp-goog', line: 2 },
      { ruleId: 'googleplex-com', line: 3 },
      { ruleId: 'uplink-goog', line: 4 },
      { ruleId: 'uplink-goog', line: 5 },
      { ruleId: 'goto-google-com', line: 6 },
      { ruleId: 'sso-scheme', line: 7 },
      { ruleId: 'internal-gcp-project', line: 8 },
      { ruleId: 'internal-gcp-project-number', line: 9 },
      { ruleId: 'google-email', line: 10 },
    ]);
  });

  it('allows neutral placeholders, public GitHub Google org URLs, and emails in Apache 2.0 headers', () => {
    const headerEmail = ['copyright-holder', 'google.com'].join('@');
    const sample = [
      '/**',
      ' * Copyright 2026 Google LLC',
      ` * Contact: ${headerEmail}`,
      ' * Licensed under the Apache License, Version 2.0',
      ' */',
      "export const host = 'git.example.com/your-org/agent-command-center';",
      "export const email = 'dev@example.com';",
      "export const github = 'https://github.com/google/adk-python';",
      "export const project = 'your-gcp-project';",
    ].join('\n');

    expect(findInternalRefHits(sample)).toEqual([]);
  });

  it('has zero internal reference hits in ui/src/ (including tests), ui/test/, ui/index.html, and ui/index.css', () => {
    const violations: string[] = [];
    for (const absPath of collectTargetFiles()) {
      const rel = path.relative(UI_ROOT, absPath).split(path.sep).join('/');
      const text = fs.readFileSync(absPath, 'utf8');
      for (const hit of findInternalRefHits(text)) {
        violations.push(`${rel}:${hit.line} (${hit.ruleId})`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('flags person names, private paths, and internal drift/lane/wave IDs in guard comments', () => {
    const sample = [
      `// Ask ${['Ph', 'il'].join('')} before changing`,
      `// Ported from ${['agent-command', '-center-proto'].join('')}`,
      `// See ${['research/', 'acc-ui-sdk/reports/'].join('')}`,
      `// From ${['acc', '-oct22'].join('')}`,
      `// Guards ${['dl', '5-07'].join('')} and ${['V4', 'G-17'].join('')} (${['canon', '-B'].join('')})`,
      `// Fixed in ${['wave', '3-patterns'].join('')} ${['lane', ' S4'].join('')}`,
      '// Guards rules/empty-states.md and rules/icons-states-hover.md',
    ].join('\n');

    expect(findInternalRefHits(sample, GUARD_HYGIENE_RULES)).toEqual([
      { ruleId: 'person-name', line: 1 },
      { ruleId: 'private-repo-name', line: 2 },
      { ruleId: 'private-workspace-path', line: 3 },
      { ruleId: 'private-checkout-ref', line: 4 },
      { ruleId: 'internal-drift-id', line: 5 },
      { ruleId: 'internal-wave-lane', line: 6 },
    ]);
  });

  it('has zero internal hygiene violations across all kept guard files and test helpers', () => {
    const files = collectGuardAndHelperFiles();
    const hasDesignRules = fs.existsSync(path.join(UI_ROOT, 'src/design-rules'));
    expect(files.length).toBeGreaterThanOrEqual(hasDesignRules ? 50 : 20);
    const violations: string[] = [];
    for (const absPath of files) {
      const rel = path.relative(UI_ROOT, absPath).split(path.sep).join('/');
      const text = fs.readFileSync(absPath, 'utf8');
      for (const hit of findInternalRefHits(text, GUARD_HYGIENE_RULES)) {
        violations.push(`${rel}:${hit.line} (${hit.ruleId})`);
      }
    }
    expect(violations).toEqual([]);
  });
});

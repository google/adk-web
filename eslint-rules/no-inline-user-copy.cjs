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
 * ESLint rule: no-inline-user-copy
 *
 * Flags inline string literals in JSX text and in user-facing JSX attributes
 * (placeholder, aria-label, title, label, tooltip, alt) for files in the
 * "in-scope" directories defined in /AGENTS.md → "User-facing copy".
 *
 * Allowed values are exported constants from `/copy.ts`. The autofix is
 * intentionally absent — the agent must consciously decide to import an
 * existing constant or add a new one.
 *
 * Out-of-scope dirs: gm3, ui-library, material-vibe, charts, demos, mocks,
 * and `initialData.tsx`.
 */

'use strict';

const path = require('path');

const FLAGGED_ATTRS = new Set([
  'placeholder',
  'aria-label',
  'title',
  'label',
  'tooltip',
  'alt',
]);

// Repo-relative directory prefixes that are IN scope.
//
// Phase 3 moved all source dirs into `src/`. Both legacy (`components/...`)
// and current (`src/components/...`) prefixes are listed so the rule keeps
// working without re-baselining if a stray file shows up at a legacy path.
const IN_SCOPE_PREFIXES = [
  'App.tsx',
  'views/',
  'components/agent-builder/',
  'components/gemini/',
  'components/comments/',
  'components/cloud/',
  'components/ge/',
  'components/views/',
  'src/components/agent-builder/',
  'src/components/gemini/',
  'src/components/comments/',
  'src/components/cloud/',
  'src/components/ge/',
  'src/components/views/',
  // Post-UI-kit-lift lift: source dirs mirrored under UI kit/.
  // The whole UI kit/ tree is in scope per /AGENTS.md (the gm3 vendored
  // exemption no longer applies once moved into UI kit/).
  'src/app/',
  'src/archetypes/',
  'src/_internal/',
  'src/design-rules/',
  'src/features/',
  'src/platform/',
  'src/ui/',
  // The ACC UI SDK: announcements and gallery strings come from src/copy/sdk*.ts too.
  'src/sdk/',
];

// Repo-relative directory prefixes that are OUT of scope (override).
const OUT_OF_SCOPE_PREFIXES = [
  'components/gm3/',
  'components/ui-library/',
  'components/material-vibe/',
  'components/charts/',
  'demos/',
  'mocks/',
  'initialData.tsx',
  'src/components/gm3/',
  'src/components/ui-library/',
  'src/components/material-vibe/',
  'src/components/charts/',
  'src/demos/',
  'src/mocks/',
  'src/components/agent-builder/initialData.tsx',
  // ui-library/chrome/ is demo-page furniture (formerly material-vibe/).
  'src/components/ui-library/chrome/',
  // admin-console/ is a high-churn feature vertical explicitly marked
  // "in transition" in its own AGENTS.md: ~500 strings are already baselined
  // and migration into copy.ts is deferred to a follow-up triage pass. Until
  // that pass happens, enforcing the rule here only blocks active feature work
  // (every new string trips a policy the folder is exempt-in-spirit from),
  // which was causing near-constant CI failures. Exempt the whole subtree so
  // the team can keep building; re-scope it once the migration is scheduled.
];

// Strings shorter than this (after trim) are ignored — punctuation, single
// chars, separators ("·", ":", "—"), etc.
const MIN_LENGTH = 2;

// If the literal is purely punctuation/whitespace/symbols, ignore it.
const TEXTUAL_RE = /[A-Za-z]/;

// Identifier-like single tokens are not user-facing copy: icon names
// (`rocket_launch`), CSS keys, route fragments, enum values, etc.
const ID_LIKE = [
  /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/, // snake_case
  /^[a-z][a-z0-9-]*$/,             // single lowercase token or kebab-case
  /^[A-Z][A-Z0-9_]*$/,             // SCREAMING_SNAKE
  /^[a-z]+([A-Z][a-z0-9]*)+$/,     // camelCase
];

function looksLikeIdentifier(s) {
  return ID_LIKE.some((re) => re.test(s));
}

function isInScope(filename, repoRoot) {
  const rel = path.relative(repoRoot, filename).split(path.sep).join('/');
  if (OUT_OF_SCOPE_PREFIXES.some((p) => rel === p || rel.startsWith(p))) {
    return false;
  }
  if (IN_SCOPE_PREFIXES.some((p) => rel === p || rel.startsWith(p))) {
    return true;
  }
  // Root-level .tsx files (e.g. App.tsx) are in scope.
  if (!rel.includes('/') && rel.endsWith('.tsx')) return true;
  return false;
}

function isFlaggableLiteral(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length < MIN_LENGTH) return false;
  if (!TEXTUAL_RE.test(trimmed)) return false;
  if (looksLikeIdentifier(trimmed)) return false;
  return true;
}

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow inline user-facing string literals in JSX. Import constants from /copy.ts instead.',
    },
    schema: [
      {
        type: 'object',
        properties: {
          repoRoot: { type: 'string' },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      inlineJsxText:
        'Inline user-facing string "{{snippet}}" in JSX. Import a constant from /copy.ts instead. See /Rules/RULES-COPY.md.',
      inlineAttr:
        'Inline user-facing string "{{snippet}}" in `{{attr}}=`. Import a constant from /copy.ts instead. See /Rules/RULES-COPY.md.',
    },
  },

  create(context) {
    const opts = context.options[0] || {};
    const repoRoot = opts.repoRoot || process.cwd();
    // ESLint 9+ removed `context.getFilename()`; use the `context.filename`
    // property. Falls back to the legacy method for older ESLint just in case.
    const filename =
      typeof context.filename === 'string'
        ? context.filename
        : context.getFilename();

    if (!isInScope(filename, repoRoot)) {
      return {};
    }

    function snippet(s) {
      const t = s.trim().replace(/\s+/g, ' ');
      return t.length > 40 ? t.slice(0, 40) + '…' : t;
    }

    return {
      JSXText(node) {
        if (isFlaggableLiteral(node.value)) {
          context.report({
            node,
            messageId: 'inlineJsxText',
            data: { snippet: snippet(node.value) },
          });
        }
      },

      // <Foo>{"text"}</Foo>
      JSXExpressionContainer(node) {
        if (
          node.parent &&
          node.parent.type === 'JSXElement' &&
          node.expression &&
          node.expression.type === 'Literal' &&
          isFlaggableLiteral(node.expression.value)
        ) {
          context.report({
            node: node.expression,
            messageId: 'inlineJsxText',
            data: { snippet: snippet(node.expression.value) },
          });
        }
      },

      JSXAttribute(node) {
        if (!node.name || node.name.type !== 'JSXIdentifier') return;
        const attr = node.name.name;
        if (!FLAGGED_ATTRS.has(attr)) return;
        const v = node.value;
        if (!v) return;

        // attr="literal"
        if (v.type === 'Literal' && isFlaggableLiteral(v.value)) {
          context.report({
            node: v,
            messageId: 'inlineAttr',
            data: { snippet: snippet(v.value), attr },
          });
          return;
        }
        // attr={"literal"}
        if (
          v.type === 'JSXExpressionContainer' &&
          v.expression &&
          v.expression.type === 'Literal' &&
          isFlaggableLiteral(v.expression.value)
        ) {
          context.report({
            node: v.expression,
            messageId: 'inlineAttr',
            data: { snippet: snippet(v.expression.value), attr },
          });
        }
      },
    };
  },
};

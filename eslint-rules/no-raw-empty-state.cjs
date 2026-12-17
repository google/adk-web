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

'use strict';

const path = require('path');

const FORBIDDEN_COMPONENTS = new Set(['EmptyState', 'PageLoading']);

const isTestFile = (relPath) =>
  /(^|\/)__tests__\//.test(relPath) || /\.(test|spec)\.[jt]sx?$/.test(relPath);

const isTargetFile = (relPath) =>
  (relPath.startsWith('src/features/') ||
    relPath.startsWith('src/archetypes/') ||
    relPath.startsWith('src/_internal/')) &&
  /\.tsx$/.test(relPath) &&
  !isTestFile(relPath);

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow raw <EmptyState> and <PageLoading> JSX in features, archetypes, and _internal; use <AsyncSurface> instead.',
    },
    schema: [
      {
        type: 'object',
        properties: {
          repoRoot: { type: 'string' },
        },
        required: ['repoRoot'],
        additionalProperties: false,
      },
    ],
    messages: {
      rawAsyncElement:
        'Do not render <{{name}}> directly in {{file}}. Route loading/empty/error/unread states through <AsyncSurface> from src/platform/asyncState/.',
    },
  },

  create(context) {
    const opts = context.options[0] || {};
    const repoRoot = opts.repoRoot;
    const filename = context.filename || context.getFilename();
    const file = path.relative(repoRoot, filename).split(path.sep).join('/');

    if (file.startsWith('..') || !isTargetFile(file)) return {};

    return {
      JSXOpeningElement(node) {
        if (node.name && node.name.type === 'JSXIdentifier' && FORBIDDEN_COMPONENTS.has(node.name.name)) {
          context.report({
            node,
            messageId: 'rawAsyncElement',
            data: { name: node.name.name, file },
          });
        }
      },
    };
  },
};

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

/**
 * no-extension-names-in-core
 *
 * Forbids hardcoded extension names
 * (`harbor`, `substrate`, `ax-substrate`, `agent-channels`, `aqua`) in
 * non-test core `ui/src/` files. Core UI must branch on declarative contract
 * fields via `src/platform/extensions/` selectors instead.
 */

const EXTENSION_NAME_RE = /\b(harbor|substrate|ax-substrate|agent-channels|aqua)\b/i;

const MESSAGE =
  'Do not hardcode extension name "{{name}}" in core UI. Use declarative contract fields via src/platform/extensions/ selectors instead.';

module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow hardcoded extension names in non-test core ui/src/ files.',
    },
    schema: [],
    messages: {
      forbiddenExtensionName: MESSAGE,
    },
  },

  create(context) {
    function checkText(node, text) {
      if (typeof text !== 'string') return;
      const match = EXTENSION_NAME_RE.exec(text);
      if (match) {
        context.report({
          node,
          messageId: 'forbiddenExtensionName',
          data: { name: match[1] },
        });
      }
    }

    return {
      Literal(node) {
        if (typeof node.value === 'string') {
          checkText(node, node.value);
        } else if (node.regex && typeof node.regex.pattern === 'string') {
          checkText(node, node.regex.pattern);
        }
      },

      TemplateElement(node) {
        if (node.value) {
          checkText(node, node.value.raw);
        }
      },
    };
  },
};

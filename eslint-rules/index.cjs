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

const fs = require('node:fs');
const path = require('node:path');

const optionalRulesPath = path.join(__dirname, '_internal', 'rules.cjs');
const optionalRules = fs.existsSync(optionalRulesPath) ? require(optionalRulesPath).rules || {} : {};

module.exports = {
  rules: {
    'no-inline-user-copy': require('./no-inline-user-copy.cjs'),
    'archetype-boundaries': require('./archetype-boundaries.cjs'),
    'layer-boundaries': require('./layer-boundaries.cjs'),
    'no-raw-empty-state': require('./no-raw-empty-state.cjs'),
    'no-extension-names-in-core': require('./no-extension-names-in-core.cjs'),
    'no-hand-rolled-behavior': require('./no-hand-rolled-behavior.cjs'),
    ...optionalRules,
  },
};

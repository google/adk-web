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

// The ACC UI SDK facade: behaviors (core), React bindings (react) and styled patterns. It sits above the kit and
// below src/platform (src/sdk/README.md, Tiers). Kit code under src/ui/ imports core or react directly, never this
// file. The testing kit is not here: tests import src/sdk/testing/index.ts.
export * from './core/index.ts';
export * from './sound/index.ts';
export * from './react/index.ts';
export * from './patterns/index.ts';

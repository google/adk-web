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

// Framework-free behaviors. Every family adds one `export *` line for its own `index.ts`.
export * from './kernel/index.ts';
export * from './focus/index.ts';
export * from './popups/index.ts';
export * from './text/index.ts';
export * from './selection/index.ts';
export * from './drag/index.ts';
export * from './lists/index.ts';
export * from './trees/index.ts';
export * from './motion/index.ts';
export * from './positioning/index.ts';
export * from './platform/index.ts';
export * from './preferences/index.ts';
export * from './groups/index.ts';
export * from './manipulation/index.ts';
export * from './canvas/index.ts';
export * from './observe/index.ts';
export * from './history/index.ts';
export * from './agent/index.ts';

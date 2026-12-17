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

// User-facing copy for the SDK `split` pattern (`src/sdk/patterns/split/`) and its gallery demo. The edge's name
// comes from the caller's own copy file; these strings are the demo's. SDK code imports this file directly, never
// the src/copy.ts barrel. Keep every export name unique across copy/*.ts.

export const SDK_DEMO_SPLIT_TITLE = 'Split';
/** The share split: a list beside its details. */
export const SDK_DEMO_SPLIT_LIST_EDGE = 'Resize the runs and run details';
export const SDK_DEMO_SPLIT_LIST = 'Runs';
export const SDK_DEMO_SPLIT_DETAIL = 'Run details';
/** The pixel split: a conversation with a side panel on the end side that collapses. */
export const SDK_DEMO_SPLIT_PANEL_EDGE = 'Resize the side panel';
export const SDK_DEMO_SPLIT_CONVERSATION = 'Conversation';
export const SDK_DEMO_SPLIT_PANEL = 'Side panel';
/** The stacked split: a log under the editor. */
export const SDK_DEMO_SPLIT_STACK_EDGE = 'Resize the editor and the log';
export const SDK_DEMO_SPLIT_EDITOR = 'Editor';
export const SDK_DEMO_SPLIT_LOG = 'Log';
/** What screen readers hear as a share's value. */
export const sdkSplitPercent = (size: number) => `${Math.round(size)}%`;

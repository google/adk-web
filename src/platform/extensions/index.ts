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

export {
  CORE_AGENT_TARGETS,
  CORE_LOCAL_EVAL_ENGINES,
  cliHintFor,
  evalRunJobId,
  firstExtensionTarget,
  hasCapability,
  hasExtensionTarget,
  isControlEvalRun,
  isGradedEvalRun,
  isLocallyRunnableEvalRun,
  resolveActionPresentation,
  resolveExtensionRoute,
  type EvalRunLike,
  type ResolvedActionPresentation,
} from './selectors.ts';
export {
  ExtensionSlot,
  type ExtensionSlotAsyncProps,
  type ExtensionSlotBoundaryProps,
  type ExtensionSlotProps,
} from './ExtensionSlot.tsx';
export {
  ACC_EXTENSIONS_STATE_KEY,
  ExtensionHostProvider,
  createExtensionHost,
  createTestExtensionHostWrapper,
  defaultExtensionSpecs,
  policySummaryFor,
  useExtensionActions,
  useExtensionHost,
  useExtensionHostState,
  useExtensions,
  type ExtensionHost,
  type ExtensionHostActions,
  type ExtensionHostOptions,
  type ExtensionHostProviderProps,
  type ExtensionsState,
  type InstallScope,
  type RemovedExtensionSnapshot,
} from './ExtensionHostProvider.tsx';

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

// Checks that prove a control or a pattern is built properly. Browser-safe: no Node imports, no test framework.
export { checkPattern, supportedPatterns } from './checkPattern.ts';
export {
  formatReport,
  runPattern,
  type CheckPatternOptions,
  type PatternDefinition,
  type PatternReport,
  type PatternRule,
  type RuleContext,
  type RuleResult,
  type RuleStatus,
} from './engine.ts';
export {
  checkTreatment,
  type AttrFact,
  type CheckTreatmentOptions,
  type ClassFact,
  type CssFact,
  type TreatmentContract,
  type TreatmentExpectation,
  type TreatmentFact,
  type TreatmentReport,
  type TreatmentResult,
  auditTreatments,
  findCopies,
  treatmentApplies,
  type TreatmentAudit,
  type TreatmentPageReport,
} from './treatment.ts';
// `hookOptions.ts` (checkOptionsApply, renderHookWith) renders React roots: import it by module path, so this index stays
// free of React and the Layer C page bundle (harness/score/layer-c) that re-exports it stays small.
export { activated, tabStopAfter } from './probes.ts';
export {
  drag,
  hover,
  leave,
  pointer,
  pointerCancel,
  press,
  settle,
  runDirect,
  type DragInit,
  type PointerInit,
  type PointerKind,
  type StepRunner,
} from './input.ts';
export { checkDirection, type CheckDirectionOptions, type DirectionMount, type DirectionReport } from './checkDirection.ts';
export { accessibleName, danglingReferences, describe, isDisabled, isShown, roleOf } from './aria.ts';
export {
  CENSUS_VERSION,
  census,
  censusCounts,
  contractsFrom,
  diffCensus,
  formatCensus,
  interactiveRoleOf,
  nativeRoleOf,
  type Census,
  type CensusCheck,
  type CensusContracts,
  type CensusDelta,
  type CensusDiff,
  type CensusOptions,
  type CensusPattern,
  type CensusProblem,
  type CensusRef,
  type CensusRole,
  type CensusTargets,
  type CensusTotals,
  type CensusTreatment,
} from './census.ts';

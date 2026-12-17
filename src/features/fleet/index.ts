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
  HOME_GROUPS,
  HOME_GROUP_EAGER,
  HOME_GROUP_FOOT,
  HOME_GROUP_STACK_GAP,
  HomeGroup,
  homeGroupId,
  homeGroupTitleId,
  type HomeGroupSpec,
} from './HomeGroups.tsx';
export { HomeGroupStack, stackJoinPlace } from './home/HomeGroupStack.tsx';
export { SECTION_ROOM_ANIMATION_ID } from './home/sectionRoom.ts';
export { HomeTickRail, HomeTickRailHost, markHomeRailJump, type HomeRailStop } from './home/HomeTickRail.tsx';
export { homeFocusTarget } from './home/homeFocus.ts';
export { FleetMapSkeleton } from './map/FleetMap.tsx';
export { AllAgentsTable, useAgentsTableSkeleton } from './tables/AllAgentsTable.tsx';
export { ManagerBars, type ManagerBarItem } from './manager/ManagerParts.tsx';
export { useAgentEvalRead } from './tables/useAgentEvalFacts.ts';
export {
  ManagerHomeProvider,
  ManagerHomeSlot,
  useBuildManagerHomeData,
  useManagerHomeData,
  type ManagerHomeData,
} from './home/managerHomeContext.tsx';
export { FleetMapGroupBody } from './home/groups/FleetMapGroup.tsx';
export { InventoryGroupBody } from './home/groups/InventoryGroup.tsx';
export { CostGroupBody } from './home/groups/CostGroup.tsx';
export { GovernanceGroupBody } from './home/groups/GovernanceGroup.tsx';
export { KeyMetricsGroupBody } from './home/groups/KeyMetricsGroup.tsx';
export {
  statusSummaryOf,
  STATUS_TONE_INK,
} from './tables/statusCauses.ts';

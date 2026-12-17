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
 * Group 1 (`Inventory & quality`) body on Manager Home:
 * 3 default chart-footer cards (`Agents`, `Eval coverage`, `Projects`) with pencil Edit customization and deep links,
 * connected directly above the `Agents by environment & eval coverage` chart (`InventoryDeploymentsChart`).
 */
import React, { useMemo } from 'react';
import { ACC_GROUP_INVENTORY, ACC_INV_CHART_TITLE } from '../../../../copy.ts';
import { useManagerHomeData } from '../managerHomeContext.tsx';
import { InventoryDeploymentsChart } from './InventoryDeploymentsChart.tsx';
import { ManagerDomainCardsSection } from './ManagerDomainCardsSection.tsx';
import {
  INVENTORY_DEFAULT_KEYS,
  INVENTORY_KPI_STORE_KEY,
  buildInventoryCardItems,
} from './inventoryModel.ts';

export const InventoryGroupBody: React.FC = () => {
  const data = useManagerHomeData();
  const items = useMemo(() => buildInventoryCardItems(data), [data]);

  return (
    <ManagerDomainCardsSection
      id="acc-manager-home-inventory"
      sectionTitle={ACC_GROUP_INVENTORY}
      storeKey={INVENTORY_KPI_STORE_KEY}
      items={items}
      defaults={INVENTORY_DEFAULT_KEYS}
      tail={<InventoryDeploymentsChart />}
      tailLabel={ACC_INV_CHART_TITLE}
    />
  );
};

export { inventoryGroupSummary } from './inventoryModel.ts';

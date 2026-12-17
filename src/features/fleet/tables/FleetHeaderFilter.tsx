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
 * The fleet tables' header filter, a thin adapter over the one header filter owner (`ui/shared/table/HeaderFilter.tsx`):
 * the fleet props (groups of `value` options, a `selected` list, `onToggle` and `onClear`) become a
 * `HeaderFilterSpec`, so the fleet tables draw the same funnel, the same 240px menu of 36px rows (count, then the check),
 * the same applied-filter hover card (100ms grace, width from its words) and the same keys as every other table.
 * Keep the props: `AllAgentsTable` and its tests use them as they are.
 */
import React, { useMemo } from 'react';
import { FilterHead, type FilterGroup, type HeaderFilterSpec } from '../../../ui/shared/table/HeaderFilter.tsx';

interface FleetFilterOption {
  value: string;
  label: string;
  count?: number;
}

export interface FleetFilterGroup {
  id: string;
  label?: string;
  options: readonly FleetFilterOption[];
}

interface FleetHeaderFilterProps {
  id: string;
  label: string;
  groups: readonly FleetFilterGroup[];
  selected: readonly string[];
  onToggle: (value: string) => void;
  onClear: () => void;
  anchor?: HTMLElement | null;
}

/** The fleet props as the shared owner's spec. A pick toggles one value; Clear (an empty set) clears them all. */
function useFleetSpec({ id, label, groups, selected, onToggle, onClear }: FleetHeaderFilterProps): HeaderFilterSpec {
  return useMemo(() => {
    const shared: FilterGroup[] = groups.map((g) => ({
      id: g.id,
      label: g.label,
      options: g.options.map((o) => ({ id: o.value, label: o.label, count: o.count })),
    }));
    const picked = new Set(selected);
    return {
      id,
      label,
      options: shared.flatMap((g) => g.options),
      groups: shared,
      picked,
      onChange: (next) => {
        if (next.size === 0) {
          onClear();
          return;
        }
        for (const value of new Set([...picked, ...next])) if (picked.has(value) !== next.has(value)) onToggle(value);
      },
    };
  }, [id, label, groups, selected, onToggle, onClear]);
}

export interface FleetFilterHeadProps extends FleetHeaderFilterProps {
  children: React.ReactNode;
}

/** Pairs a column's sort control (or plain heading) with its funnel in one measured box (the shared `FilterHead`). */
export const FleetFilterHead: React.FC<FleetFilterHeadProps> = ({ children, ...filterProps }) => {
  const spec = useFleetSpec(filterProps);
  return (
    <FilterHead id={filterProps.id} filter={spec}>
      {children}
    </FilterHead>
  );
};

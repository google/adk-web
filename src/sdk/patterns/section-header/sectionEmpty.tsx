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
 * Coordinates an empty-state lockup (`EmptyState`) with its nearest enclosing section frame
 * (`SectionHeader`, `HomeGroup`, `Section`, `TableSectionFrame`) so an empty section shows no header
 * (Design spec: "in this empty state, no need to display the section headers").
 *
 * When a section's body mounts an illustrated `EmptyState` lockup (at `section` or `page` scope), that lockup
 * already names what is empty, so the enclosing section hides its visible title line, count, actions, and top
 * section gap while keeping its heading `sr-only` for `aria-labelledby`. `EmptyLine` (filtered-zero tables and
 * in-card lines) does not register, and `ErrorState` wraps its internal lockup in `SectionEmptySuppress` so
 * a failed section keeps its visible title.
 */
import React, { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react';

type RegisterEmpty = () => () => void;

const SectionEmptyContext = createContext<RegisterEmpty | null>(null);

/**
 * State owned by a section frame: pass `register` to `<SectionEmptyScope value={register}>` around the body,
 * and read `hasEmpty` to hide the visible section header while an `EmptyState` lockup is mounted inside.
 */
export function useSectionEmptyHost(): { hasEmpty: boolean; register: RegisterEmpty } {
  const [count, setCount] = useState(0);
  const register = useCallback<RegisterEmpty>(() => {
    setCount((n) => n + 1);
    return () => setCount((n) => Math.max(0, n - 1));
  }, []);
  return { hasEmpty: count > 0, register };
}

/** Provides an empty-state registration scope for one section so nested child sections stay independent. */
export const SectionEmptyScope: React.FC<{ value: RegisterEmpty; children: React.ReactNode }> = ({ value, children }) => (
  <SectionEmptyContext.Provider value={value}>{children}</SectionEmptyContext.Provider>
);

/** Prevents a descendant `EmptyState` (such as inside `ErrorState`) from hiding an enclosing section header. */
export const SectionEmptySuppress: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <SectionEmptyContext.Provider value={null}>{children}</SectionEmptyContext.Provider>
);

/** Registers a mounted `EmptyState` lockup synchronously before paint with its nearest enclosing section. */
export function useRegisterEmptyState(): void {
  const register = useContext(SectionEmptyContext);
  useLayoutEffect(() => {
    if (!register) return undefined;
    return register();
  }, [register]);
}

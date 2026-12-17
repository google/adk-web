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
 * Row counts inside a section frame: the table a section's body draws reports how many rows it lists now (its
 * column filters and search applied, every Show more page), and the frame (`HomeGroup`) draws that figure after its
 * title in place of the section's total while the table is mounted. A folded section, whose table is gone, draws its
 * total again (`HomeGroupSpec.count`).
 */
import { createContext, useContext } from 'react';

export const SectionRowCountContext = createContext<((count: number | null) => void) | null>(null);

/** The frame's row count report, or null outside a section frame that draws a total. */
export const useSectionRowCount = (): ((count: number | null) => void) | null => useContext(SectionRowCountContext);

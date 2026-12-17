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
 * A custom module's chart inside a section's Key metrics card, where the card has no part
 * of its own for it: the Donut, from the board widget (`widgets/DonutShareWidget.tsx`), without its card and without the
 * total in its ring, which the card's figure already states. A Line, a Bar and a Table take the card's own parts
 * (`customModuleStatus`, `platform/views/customModules.ts`); a board draws every module with its widget.
 */
import React from 'react';
import type { CustomModuleFaceProps } from '../../platform/views/index.ts';
import { DonutShareChart } from './widgets/DonutShareWidget.tsx';

export const CustomModuleFace: React.FC<CustomModuleFaceProps> = ({ card, title, reading }) =>
  card.kind === 'donut_share' ? (
    <div data-custom-module-face={card.kind} className="pt-4">
      <DonutShareChart title={title} reading={reading} total={false} />
    </div>
  ) : null;

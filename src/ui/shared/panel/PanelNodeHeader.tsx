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
 * The header of a graph node's details in a right panel (the Inspector's node details, the harness graph's details):
 * the node's name, its badges, an optional description, then whatever facts the host adds under it. One owner, so the
 * Inspector and the archetype views that draw into its panel never fork the header.
 */
import React from 'react';
import { StatusBadge } from '../../foundation/StatusBadge.tsx';

/** A node's kind (`Harness`, `Tool`) or a secondary mark (`Workflow step`), as the product Label pill. */
export interface PanelNodeBadge {
  id?: string;
  label: string;
}

export const PanelNodeHeader: React.FC<{
  id: string;
  nameId: string;
  title: string;
  badges?: readonly PanelNodeBadge[];
  description?: string;
  descriptionId?: string;
  /** Facts under the description (the Inspector's model line). */
  children?: React.ReactNode;
}> = ({ id, nameId, title, badges = [], description, descriptionId, children }) => (
  <div id={id} className="flex flex-col gap-1.5 px-2">
    <div className="flex flex-wrap items-center gap-2">
      <span id={nameId} className="break-words body-medium-emphasized text-ui-on-surface">
        {title}
      </span>
      {badges.map((b) => (
        <StatusBadge key={b.label} id={b.id} variant="label" label={b.label} />
      ))}
    </div>
    {description && (
      <p id={descriptionId} className="pt-0.5 body-small text-ui-on-surface">
        {description}
      </p>
    )}
    {children}
  </div>
);

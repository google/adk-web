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
 * Muted card line shown when the Hub does not report a fact family.
 */
import React from 'react';
import { ACC_CARD_MUTED } from '../../../../ui/shared/card.ts';
import { SectionCard } from '../../../../ui/shared/calm/SectionCard.tsx';
import { ACC_HUB_FOOTER_NONE } from '../../../../copy.ts';

export const HubUnreportedCard: React.FC<{ id: string; message?: string }> = ({ id, message }) => (
  <SectionCard id={`${id}-card`}>
    <p id={id} data-hub-unreported="" className={ACC_CARD_MUTED}>
      {message ?? ACC_HUB_FOOTER_NONE}
    </p>
  </SectionCard>
);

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

import React from 'react';
import { useInRouterContext, useNavigate } from 'react-router-dom';
import { ROUTES } from '../../routes.ts';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { HeaderControl } from '../../platform/shared/HeaderControl.tsx';
import { accSourcesNeedSetup } from '../../copy/sources.ts';

export interface SourcesSetupActionProps {
  id: string;
  count: number;
}

const OpenSources: React.FC<SourcesSetupActionProps> = ({ id, count }) => {
  const navigate = useNavigate();
  const label = accSourcesNeedSetup(count);
  return <HeaderIconButton id={id} icon="database" label={label} onClick={() => navigate(ROUTES.DEV_TOOLS_ADK_SOURCES)} />;
};

/**
 * A section's way to Data sources when 1+ sources it reads need setup (in the header's
 * top right corner): one icon-only action on the section title's trailing run,
 * resting hidden like every section header action, never a footer line under the cards.
 */
export const SourcesSetupAction: React.FC<SourcesSetupActionProps> = ({ id, count }) => {
  const inRouter = useInRouterContext();
  if (count <= 0 || !inRouter) return null;
  return (
    <HeaderControl>
      <OpenSources id={id} count={count} />
    </HeaderControl>
  );
};

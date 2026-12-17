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
import {
  SDK_DEMO_EMPTY_ACTION,
  SDK_DEMO_EMPTY_BANNER,
  SDK_DEMO_EMPTY_BODY,
  SDK_DEMO_EMPTY_CLEAR,
  SDK_DEMO_EMPTY_FILTERED,
  SDK_DEMO_EMPTY_HEADING,
  SDK_DEMO_EMPTY_LINE,
  SDK_DEMO_EMPTY_SECTION,
  SDK_DEMO_EMPTY_TITLE,
} from '../../../copy/sdkFrames.ts';
import { EmptyLine, EmptyState } from '../../patterns/empty-state/EmptyState.tsx';
import { HeaderIconButton } from '../../../ui/shared/HeaderIconButton.tsx';
import { ACC_CARD } from '../../../ui/shared/card.ts';
import type { SdkDemo } from '../registry.ts';

/** The lockup at section scope, the compact banner variant, and the one-line look inside a card. */
const EmptyStateDemo: React.FC = () => (
  <div className="flex flex-col gap-6">
    <div className="flex flex-col gap-2">
      <p className="body-small text-ui-on-surface-variant">{SDK_DEMO_EMPTY_BANNER}</p>
      <EmptyState
        id="sdk-demo-empty-banner"
        scope="section"
        variant="banner"
        scene="traces"
        title={SDK_DEMO_EMPTY_HEADING}
        body={SDK_DEMO_EMPTY_BODY}
        action={{ label: SDK_DEMO_EMPTY_ACTION, onClick: () => {} }}
      />
    </div>
    <div className="grid gap-6 md:grid-cols-2">
      <div className="flex flex-col gap-2">
        <p className="body-small text-ui-on-surface-variant">{SDK_DEMO_EMPTY_SECTION}</p>
        <EmptyState
          id="sdk-demo-empty"
          scope="section"
          scene="traces"
          title={SDK_DEMO_EMPTY_HEADING}
          body={SDK_DEMO_EMPTY_BODY}
          action={{ label: SDK_DEMO_EMPTY_ACTION, onClick: () => {} }}
        />
      </div>
      <div className="flex flex-col gap-2">
        <p className="body-small text-ui-on-surface-variant">{SDK_DEMO_EMPTY_FILTERED}</p>
        <div className={ACC_CARD}>
          <EmptyLine
            id="sdk-demo-empty-line"
            text={SDK_DEMO_EMPTY_LINE}
            actions={<HeaderIconButton id="sdk-demo-empty-clear" icon="close" label={SDK_DEMO_EMPTY_CLEAR} />}
          />
        </div>
      </div>
    </div>
  </div>
);

export const demo: SdkDemo = {
  id: 'empty-state',
  kind: 'pattern',
  family: 'empty-state',
  title: SDK_DEMO_EMPTY_TITLE,
  helpers: ['EmptyState', 'EmptyLine', 'emptyStateTreatment', 'emptyBannerTreatment', 'emptyLineTreatment'],
  Component: EmptyStateDemo,
};

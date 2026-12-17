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
  SDK_DEMO_TRUNCATED_CUT,
  SDK_DEMO_TRUNCATED_FITS,
  SDK_DEMO_TRUNCATED_IMAGE,
  SDK_DEMO_TRUNCATED_SHORT,
  SDK_DEMO_TRUNCATED_TITLE,
} from '../../../copy/sdkStates.ts';
import { TruncatedText } from '../../patterns/truncated-text/TruncatedText.tsx';
import { ACC_CARD } from '../../../ui/shared/card.ts';
import type { SdkDemo } from '../registry.ts';

/** A long image reference cut in a narrow cell (hover or Tab: the whole value wraps inside the tip), and a short one. */
const TruncatedTextDemo: React.FC = () => (
  <div className="grid gap-6 md:grid-cols-2">
    <div className="flex min-w-0 flex-col gap-2">
      <p className="body-small text-ui-on-surface-variant">{SDK_DEMO_TRUNCATED_CUT}</p>
      <div className={ACC_CARD}>
        <div className="w-[240px] max-w-full body-medium text-ui-on-surface">
          <TruncatedText id="sdk-demo-truncated-cut" text={SDK_DEMO_TRUNCATED_IMAGE} />
        </div>
      </div>
    </div>
    <div className="flex min-w-0 flex-col gap-2">
      <p className="body-small text-ui-on-surface-variant">{SDK_DEMO_TRUNCATED_FITS}</p>
      <div className={ACC_CARD}>
        <div className="w-[240px] max-w-full body-medium text-ui-on-surface">
          <TruncatedText id="sdk-demo-truncated-fits" text={SDK_DEMO_TRUNCATED_SHORT} />
        </div>
      </div>
    </div>
  </div>
);

export const demo: SdkDemo = {
  id: 'truncated-text',
  kind: 'pattern',
  family: 'truncated-text',
  title: SDK_DEMO_TRUNCATED_TITLE,
  helpers: ['TruncatedText', 'truncatedTextTreatment', 'truncatedTextFaults'],
  Component: TruncatedTextDemo,
};

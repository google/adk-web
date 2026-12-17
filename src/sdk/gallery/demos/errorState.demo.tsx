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
  SDK_DEMO_ERROR_INLINE,
  SDK_DEMO_ERROR_MESSAGE,
  SDK_DEMO_ERROR_PART,
  SDK_DEMO_ERROR_SECTION,
  SDK_DEMO_ERROR_TITLE,
} from '../../../copy/sdkStates.ts';
import { ErrorState } from '../../patterns/error-state/ErrorState.tsx';
import type { SdkDemo } from '../registry.ts';

const retry = () => {};

/** The lockup at section scope (one centered Refresh), and the inline card for a failed part. */
const ErrorStateDemo: React.FC = () => (
  <div className="grid gap-6 md:grid-cols-2">
    <div className="flex flex-col gap-2">
      <p className="body-small text-ui-on-surface-variant">{SDK_DEMO_ERROR_SECTION}</p>
      <ErrorState id="sdk-demo-error" scope="section" message={SDK_DEMO_ERROR_MESSAGE} onRetry={retry} />
    </div>
    <div className="flex flex-col gap-2">
      <p className="body-small text-ui-on-surface-variant">{SDK_DEMO_ERROR_INLINE}</p>
      <ErrorState id="sdk-demo-error-inline" scope="inline" message={SDK_DEMO_ERROR_PART} onRetry={retry} />
    </div>
  </div>
);

export const demo: SdkDemo = {
  id: 'error-state',
  kind: 'pattern',
  family: 'error-state',
  title: SDK_DEMO_ERROR_TITLE,
  helpers: ['ErrorState', 'errorStateTreatment', 'errorInlineTreatment'],
  Component: ErrorStateDemo,
};

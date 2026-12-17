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
import { useNestedInBlock } from '../../ui/shared/motion.ts';
import { ErrorState as ErrorStatePattern, type ErrorScope } from '../../sdk/patterns/error-state/ErrorState.tsx';
import { ADK_CONTENT_DELAY } from './pageTiming.ts';

export type { ErrorScope };

/**
 * A page, tab or section that failed to load or draw, or one failed part beside live content
 * (`scope="inline"`). The adapter of the SDK's `error-state` pattern (`src/sdk/patterns/error-state/`): it puts the
 * state on the page timeline (the first content step, or no motion of its own inside a block that
 * already enters, `nested` else `useNestedInBlock`). Public props unchanged.
 */
export const ErrorState: React.FC<{
  id: string;
  message: string;
  onRetry?: () => void;
  nested?: boolean;
  scope?: ErrorScope;
  retryAfterMs?: number;
  retryNote?: string;
}> = ({ nested, ...props }) => {
  const enter = useNestedInBlock(nested) ? undefined : ADK_CONTENT_DELAY;
  return <ErrorStatePattern {...props} enter={enter} />;
};

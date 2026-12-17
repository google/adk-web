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

import { MotionGlobalConfig } from 'framer-motion';
import { afterEach, beforeEach } from 'vitest';

/**
 * Enables real Framer Motion animation ticks inside a test suite that explicitly verifies
 * mid-flight animation state, restoring global `skipAnimations = true` after each test.
 */
export function useRealMotionInSuite(): void {
  beforeEach(() => {
    MotionGlobalConfig.skipAnimations = false;
  });
  afterEach(() => {
    MotionGlobalConfig.skipAnimations = true;
  });
}

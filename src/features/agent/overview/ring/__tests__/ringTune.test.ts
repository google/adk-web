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

// The lifecycle ring's parameters (`ringTune.ts`): the agent Overview draws the saved values, and the baseline
// numbers stay spelled out for the geometry's regression tests.
import { describe, expect, it } from 'vitest';
import { RING_TUNE_BASELINE, RING_TUNE_DEFAULTS, RING_TUNE_SPECS } from '../../../../../platform/shared/ringTune.ts';

/** Saved Overview ring values (icon stepped to 20px to balance the 48px band thickness). */
const PHIL_SAVED = { corner: 4, icon: 20, lift: 0, size: 352 };

describe('ringTune: the lifecycle ring’s parameters', () => {
  it('draws Phil’s saved values; the Nov 10 numbers spelled out', () => {
    const rest = { band: 48, gap: 4, arrow: 10, pad: 0 };
    expect(RING_TUNE_DEFAULTS).toEqual({ ...rest, ...PHIL_SAVED });
    expect(RING_TUNE_BASELINE).toMatchObject({ size: 320, band: 48, gap: 5, arrow: 16, corner: 3, icon: 16, lift: 5 });
    expect(Object.keys(RING_TUNE_SPECS)).toEqual(['size', 'band', 'gap', 'arrow', 'corner', 'pad', 'icon', 'lift']);
  });
});

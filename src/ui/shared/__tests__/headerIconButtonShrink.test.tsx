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

// Guards that an icon-only action is a 36px button in any flex row. The root never
// shrinks, so a narrow chip (the experiment base pick, max-w-[320px]) cannot squeeze it to 24px wide.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { HeaderIconButton } from '../HeaderIconButton.tsx';

afterEach(cleanup);

const LABEL = 'Tune';

describe('HeaderIconButton', () => {
  it.each(['action', 'panel', 'toolbar'] as const)('keeps its width in a flex row (size %s)', (size) => {
    render(<HeaderIconButton id={`b-${size}`} icon="tune" label={LABEL} size={size} />);
    expect(screen.getByRole('button', { name: LABEL }).className.split(' ')).toContain('shrink-0');
  });
});

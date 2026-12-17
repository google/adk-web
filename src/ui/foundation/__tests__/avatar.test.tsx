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
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Avatar } from '../Avatar.tsx';

const TEST_ACCOUNT = 'stephen@example.com';
const TEST_PHOTO_NAME = 'Alex';

describe('Avatar', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders 24px monogram with body-small-emphasized, sapphire tonal tokens, and no hairline outline', () => {
    const { container } = render(<Avatar alt={TEST_ACCOUNT} size={24} />);
    const initial = screen.getByText('S');
    expect(initial).toHaveClass('body-small-emphasized');
    expect(initial.style.color).toBe('var(--color-ge-agents-on-blue)');
    expect(initial.style.lineHeight).toBe('1');
    expect(container.querySelector('[style*="background-color: var(--color-ge-agents-blue)"]')).toBeTruthy();
    expect(container.querySelector('svg')).toBeNull();
  });

  it('renders 32px monogram with body-medium-emphasized', () => {
    render(<Avatar alt={TEST_ACCOUNT} size={32} />);
    expect(screen.getByText('S')).toHaveClass('body-medium-emphasized');
  });

  it('renders the 1px on-surface-low outline only on photo avatars', () => {
    const { container } = render(<Avatar src="https://example.com/a.png" alt={TEST_PHOTO_NAME} size={24} />);
    expect(container.querySelector('circle[stroke="var(--sys-color-on-surface-low)"]')).toBeTruthy();
  });

  it('renders neutral bg-ui-surface-dim and fallback glyph for anonymous avatars', () => {
    const { container } = render(<Avatar size={24} />);
    expect(container.querySelector('.bg-ui-surface-dim')).toBeTruthy();
    expect(container.querySelector('svg')).toBeTruthy();
  });
});

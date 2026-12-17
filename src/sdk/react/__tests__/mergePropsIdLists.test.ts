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

// An author's `aria-describedby` on a part joins the part's own description (a tooltip
// trigger keeps the tip's id) instead of replacing it. `aria-labelledby` still lets the author win.
import { describe, expect, it } from 'vitest';
import { mergeProps } from '../mergeProps.ts';

describe('mergeProps id lists', () => {
  it('joins aria-describedby, author ids first, each id once', () => {
    const merged = mergeProps({ 'aria-describedby': 'tip-1' }, { 'aria-describedby': 'hint tip-1' });
    expect(merged['aria-describedby']).toBe('hint tip-1');
    expect(mergeProps({ 'aria-describedby': 'tip-1' }, { 'aria-describedby': 'hint' })['aria-describedby']).toBe('hint tip-1');
  });

  it('keeps the part description when the author gives none, and the author one when the part has none', () => {
    expect(mergeProps({ 'aria-describedby': 'tip-1' }, {})['aria-describedby']).toBe('tip-1');
    expect(mergeProps({}, { 'aria-describedby': 'hint' })['aria-describedby']).toBe('hint');
  });

  it('lets an author aria-labelledby replace the part name', () => {
    expect(mergeProps({ 'aria-labelledby': 'part-title' }, { 'aria-labelledby': 'mine' })['aria-labelledby']).toBe('mine');
  });
});

/**
 * @license
 * Copyright 2026 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// 1p-ONLY-IMPORTS: import {beforeEach, describe, expect, it}
import {InlineEditComponent} from './inline-edit.component';

describe('InlineEditComponent', () => {
  let component: InlineEditComponent;
  let saved: string[];

  beforeEach(() => {
    component = new InlineEditComponent();
    saved = [];
    component.save.subscribe((value: string) => saved.push(value));
    component.isEditing = true;
    component.draftValue = 'セッ';
  });

  it('keeps editing when Enter confirms an IME composition', () => {
    component.handleKeydown(
        new KeyboardEvent('keydown', {key: 'Enter', isComposing: true}));

    expect(saved).toEqual([]);
    expect(component.isEditing).toBeTrue();
  });

  it('keeps the draft when Escape cancels an IME composition', () => {
    component.handleKeydown(
        new KeyboardEvent('keydown', {key: 'Escape', isComposing: true}));

    expect(component.isEditing).toBeTrue();
    expect(component.draftValue).toBe('セッ');
  });

  it('saves on Enter and cancels on Escape otherwise', () => {
    component.handleKeydown(new KeyboardEvent('keydown', {key: 'Enter'}));
    expect(saved).toEqual(['セッ']);
    expect(component.isEditing).toBeFalse();

    component.isEditing = true;
    component.handleKeydown(new KeyboardEvent('keydown', {key: 'Escape'}));
    expect(component.isEditing).toBeFalse();
  });
});

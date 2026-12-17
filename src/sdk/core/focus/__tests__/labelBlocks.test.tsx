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

// An item's text reads with a space between its blocks, as it reads on the page ("Starter $12",
// not "Starter$12"), so typeahead and the names an announcement uses match what a person sees.
import { afterEach, describe, expect, it } from 'vitest';
import { nameOf } from '../../observe/registry.ts';
import { labelOf } from '../typeahead.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

const item = (html: string) => {
  const el = document.body.appendChild(document.createElement('div'));
  el.setAttribute('role', 'option');
  el.innerHTML = html;
  return el;
};

describe('an item label with blocks (UI SDK #1111)', () => {
  it('labelOf puts a space between blocks and none inside inline text', () => {
    expect(labelOf(item('<div>Starter</div><div>$12</div>'))).toBe('Starter $12');
    expect(labelOf(item('<span>Team</span><div><b>$2</b>4</div><span>per seat</span>'))).toBe('Team $24 per seat');
    expect(labelOf(item('<span>Busi</span><span>ness</span>'))).toBe('Business');
  });

  it('nameOf reads a named-by-content item the same way', () => {
    expect(nameOf(item('<div>Starter</div><div>$12</div>'))).toBe('Starter $12');
    expect(nameOf(item('<span>Busi</span><span>ness</span>'))).toBe('Business');
  });
});

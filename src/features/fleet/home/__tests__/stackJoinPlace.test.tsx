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

// `stackJoinPlace`: where a section appended to the stack will stand, read before it mounts, so
// the add control's in-place glide ends where the mount puts the section. The stack's gap and the foot the last open
// body takes once another follows it; the page is left as it was.
import { afterEach, describe, expect, it } from 'vitest';
import { stackJoinPlace } from '../HomeGroupStack.tsx';

/** A stack as `HomeGroupStack` draws it: sections, the last one's body marked with the foot it would take. */
function stackOf(sections: { bottom: number; folded?: boolean }[], gap = '24px'): HTMLElement {
  const stack = document.createElement('div');
  stack.setAttribute('data-home-group-stack', '');
  stack.style.rowGap = gap;
  sections.forEach(({ bottom, folded }, i) => {
    const section = document.createElement('section');
    section.setAttribute('data-home-group', `s${i}`);
    if (folded) section.setAttribute('data-home-group-folded', '');
    section.getBoundingClientRect = () => new DOMRect(0, bottom - 200, 1152, 200);
    const body = document.createElement('div');
    if (i === sections.length - 1) body.setAttribute('data-home-group-body-foot', 'pb-10');
    // As laid out: 300px, 40px more with the foot class on.
    Object.defineProperty(body, 'offsetHeight', { get: () => (body.classList.contains('pb-10') ? 340 : 300) });
    section.append(body);
    stack.append(section);
  });
  document.body.append(stack);
  return stack;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('stackJoinPlace', () => {
  it('puts an appended section one stack gap and the last body’s foot under the last section', () => {
    const stack = stackOf([{ bottom: 400 }, { bottom: 900 }]);
    expect(stackJoinPlace(stack)).toEqual({ top: 900 + 40 + 24, extra: 64 });
  });

  it('leaves the page as it was: the foot is on for one read only', () => {
    const stack = stackOf([{ bottom: 900 }]);
    const body = stack.querySelector<HTMLElement>('[data-home-group-body-foot]')!;
    stackJoinPlace(stack);
    expect(body.className).toBe('');
  });

  it('a folded last section takes no foot', () => {
    const stack = stackOf([{ bottom: 400 }, { bottom: 460, folded: true }]);
    expect(stackJoinPlace(stack)).toEqual({ top: 460 + 24, extra: 24 });
  });

  it('says nothing for a stack with no section', () => {
    expect(stackJoinPlace(stackOf([]))).toBeNull();
  });
});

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

// usePrimitive: a prop getter called twice for one part in one
// render, once without an author id and once with it (a `merge` render prop does this), settles after one more render
// instead of looping, and every reference names the author id. The tests marked "failed before" failed before the fix
// with "Maximum update depth exceeded".
import { useEffect, useLayoutEffect, useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { definePrimitive } from '../../core/kernel/primitive.ts';
import { usePrimitive } from '../usePrimitive.ts';

afterEach(cleanup);

const card = definePrimitive({
  name: 'id-card',
  state: () => ({}),
  api: () => ({}),
  parts: (part) => ({
    trigger: part({ attrs: (_s, { id, partId }) => ({ id, 'aria-controls': partId('popup') }) }),
    popup: part({ attrs: (_s, { id, partId }) => ({ id, 'aria-labelledby': partId('trigger') }) }),
  }),
});

const AUTHOR_ID = 'owner-trigger';
const NEXT_ID = 'next-trigger';
// Commits per test, counted in an effect: a loop shows as a count that never stops.
const stats = { commits: 0 };
const host: { setId: (id: string) => void; bump: () => void } = { setId: () => {}, bump: () => {} };

function Card({ order, id = AUTHOR_ID }: { order: 'plain-first' | 'author-first'; id?: string }) {
  const { props } = usePrimitive(card, {});
  useLayoutEffect(() => {
    stats.commits += 1;
  });
  // The plain call's result is thrown away, as a render prop's unused first argument is.
  const plain = () => props('trigger');
  const authored = () => props('trigger', {}, { id });
  let trigger: ReturnType<typeof authored>;
  if (order === 'plain-first') {
    plain();
    trigger = authored();
  } else {
    trigger = authored();
    plain();
  }
  return (
    <>
      <button type="button" {...trigger} />
      <div data-testid="popup" {...props('popup')} />
    </>
  );
}

function Host() {
  const [id, setId] = useState(AUTHOR_ID);
  const [, setTick] = useState(0);
  useEffect(() => {
    host.setId = setId;
    host.bump = () => setTick((n) => n + 1);
  }, []);
  return <Card order="plain-first" id={id} />;
}

describe('XJ-01: a part asked for twice in one render, with and without an id, settles', () => {
  it('without the id first, then with it (failed before: Maximum update depth exceeded)', () => {
    stats.commits = 0;
    const { getByRole, getByTestId } = render(<Card order="plain-first" />);
    expect(getByRole('button').id).toBe(AUTHOR_ID);
    expect(getByTestId('popup').getAttribute('aria-labelledby')).toBe(AUTHOR_ID);
    expect(stats.commits).toBeLessThanOrEqual(2);
  });

  it('with the id first, then without it: the id stays on every reference (failed before: the same loop)', () => {
    stats.commits = 0;
    const { getByRole, getByTestId } = render(<Card order="author-first" />);
    expect(getByRole('button').id).toBe(AUTHOR_ID);
    expect(getByTestId('popup').getAttribute('aria-labelledby')).toBe(AUTHOR_ID);
    expect(stats.commits).toBeLessThanOrEqual(2);
  });

  it('a parent re-render commits once, and a new author id reaches every reference (failed before: the same loop)', () => {
    const { getByRole, getByTestId } = render(<Host />);
    stats.commits = 0;
    act(() => host.bump());
    expect(stats.commits).toBe(1);
    act(() => host.setId(NEXT_ID));
    expect(getByRole('button').id).toBe(NEXT_ID);
    expect(getByTestId('popup').getAttribute('aria-labelledby')).toBe(NEXT_ID);
  });
});

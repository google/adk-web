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

// The agent pages enter once: the frame and its placeholder rows on the shared timeline, then data that arrives
// later takes the placeholder's place at rest, with no second entrance (review r1).
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { PresenceContext, motion } from 'framer-motion';

const motionPrefs = vi.hoisted(() => ({ reduce: false }));
vi.mock('framer-motion', async (importOriginal) => {
  const m = await importOriginal<typeof import('framer-motion')>();
  return { ...m, useReducedMotion: () => motionPrefs.reduce };
});

const { PageFrame, PageLoading, ADK_CONTENT_DELAY } = await import('../PageFrame.tsx');
const { ACC_ENTRANCE_MS, cardClass } = await import('../../../ui/shared/motion.ts');
const { ADK_NAV_DEPLOYMENTS, ADK_PAGE_LOADING, LABEL_NAME } = await import('../../../copy.ts');

const Page: React.FC<{ loaded: boolean; delay?: number }> = ({ loaded, delay = ADK_CONTENT_DELAY }) => (
  <PageFrame id="page" title={ADK_NAV_DEPLOYMENTS}>
    {loaded ? (
      <motion.div id="data" variants={cardClass} custom={delay}>
        rows
      </motion.div>
    ) : (
      <PageLoading id="page-loading" shape="table" table={{ columns: [{ key: 'name', label: LABEL_NAME }] }} label={ADK_PAGE_LOADING} />
    )}
  </PageFrame>
);

const titleBlock = () => document.getElementById('page')!.querySelector('h1')!.closest('div.flex-col') as HTMLElement;
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

afterEach(() => {
  cleanup();
  motionPrefs.reduce = false;
});

describe('AdkPage entrance', () => {
  it('shows placeholder rows in the frame while data loads', () => {
    render(<Page loaded={false} />);
    const loading = document.getElementById('page-loading')!;
    expect(loading.getAttribute('role')).toBe('status');
    expect(loading.getAttribute('aria-label')).toBe(ADK_PAGE_LOADING);
    // No words on screen: the table it will be, its header, then rows of bones; the label is the
    // status's name and its screen-reader-only text.
    expect(loading.querySelector('p')).toBeNull();
    expect(loading.querySelector('.sr-only')!.textContent).toBe(ADK_PAGE_LOADING);
    expect(loading.querySelector('thead')!.textContent).toBe(LABEL_NAME);
    expect(loading.querySelector('[data-table-skeleton-rows]')!.children).toHaveLength(3);
    // On the timeline: it starts hidden with the rest of the page.
    expect(loading.style.opacity).toBe('0');
  });

  it('starts the title on step 0 with the section look: fade, 8px rise, 2px blur', () => {
    render(<Page loaded />);
    const title = titleBlock();
    expect(title.style.opacity).toBe('0');
    expect(title.style.transform).toBe('translateY(8px)');
    expect(title.style.filter).toBe('blur(2px)');
  });

  it('fades a block that mounts after the entrance in where it stands, with no wait, to full opacity', async () => {
    const early = render(<Page loaded />);
    expect(document.getElementById('data')!.style.opacity).toBe('0');
    expect(document.getElementById('data')!.style.transform).toBe('translateY(8px)');
    early.unmount();

    const late = render(<Page loaded={false} delay={1} />);
    await wait(ACC_ENTRANCE_MS + 40);
    late.rerender(<Page loaded delay={1} />);
    const data = document.getElementById('data')!;
    expect(data.style.opacity).toBe('0');
    expect(data.style.transform).toBe('translateY(0px)');
    await waitFor(() => expect(data.style.opacity).toBe('1'), { timeout: 700 });
    expect(data.style.transform).toMatch(/translateY\(0px\)|none/);
  });

  it('renders in place under reduced motion, late blocks included', async () => {
    motionPrefs.reduce = true;
    const page = render(<Page loaded={false} />);
    expect(titleBlock().style.opacity).not.toBe('0');
    expect(document.getElementById('page-loading')!.style.opacity).not.toBe('0');
    await wait(ACC_ENTRANCE_MS + 40);
    page.rerender(<Page loaded />);
    expect(document.getElementById('data')!.style.opacity).not.toBe('0');
  });

  const Settled: React.FC<{ first?: boolean; children: React.ReactNode }> = ({ first = true, children }) => (
    <PresenceContext.Provider
      value={{ id: 'page', isPresent: true, initial: first ? false : undefined, custom: undefined, register: () => () => {}, onExitComplete: () => {} }}
    >
      {children}
    </PresenceContext.Provider>
  );

  it('arrives settled at rest, and a block that mounts right after fades in place with no rise', () => {
    const page = render(
      <Settled>
        <Page loaded={false} />
      </Settled>,
    );
    expect(titleBlock().style.opacity).not.toBe('0');
    expect(document.getElementById('page-loading')!.style.opacity).not.toBe('0');
    page.rerender(
      <Settled first={false}>
        <Page loaded />
      </Settled>,
    );
    expect(document.getElementById('data')!.style.opacity).toBe('0');
    expect(document.getElementById('data')!.style.transform).toBe('translateY(0px)');
  });
});

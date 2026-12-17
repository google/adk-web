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

// Guards the custom logo (`accLogo.ts`): the session's `brand.logo` replaces the ADK mark in the sidebar header,
// the top bar's lockup and Home's large mark together, and the ADK mark stays when there is none or the image fails.
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, cleanup, fireEvent, render, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { motion } from 'framer-motion';
import { ACC_BRAND_MARK_SIZE, BrandMark, useBrand } from '../brand.tsx';
import { HomeHero } from '../HomeHero.tsx';
import { markAccLogoFailed, resetAccLogoForTests } from '../logo.ts';
import { ADK_LOGO_SRC } from '../../core/glyphs.ts';
import { createTestQueryWrapper, PlatformQueryProvider } from '../../query/index.ts';
import { BarLockup } from '../../../app/shell/BarStart.tsx';
import { NavRailHeader } from '../../../ui/navigation-rail/NavRailHeader.tsx';
import { ACC_ONB_PRODUCT } from '../../../copy.ts';
import { withHubOverrides, type HubClient, type HubSession } from '../../../hub/index.ts';
import { createFakeHubClient } from '../../../hub/testing/index.ts';

const LOGO = '/brand/logo?v=0123456789abcdef';
const KEPT = 'acc.brand.logo';

let currentHub: HubClient = createFakeHubClient();

const serveSession = (brand?: unknown) => {
  currentHub = withHubOverrides(createFakeHubClient(), {
    getSession: async (): Promise<HubSession> => ({
      schema: 'hub-session/v1',
      host: 'local',
      signed_in: false,
      credential_source: 'adc_missing',
      catalog_projects: [],
      capabilities: { cloud_writes: true },
      ...(brand === undefined ? {} : { brand: brand as HubSession['brand'] }),
    }),
  });
  return currentHub;
};

beforeEach(() => {
  currentHub = createFakeHubClient();
  window.localStorage.clear();
  resetAccLogoForTests();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  resetAccLogoForTests();
});

/** The three places, drawn together: the sidebar header, the top bar's lockup and Home's hero. */
const drawAll = () => {
  const hub = currentHub;
  const brand = renderHook(() => useBrand(), { wrapper: createTestQueryWrapper(hub) }).result.current;
  const header = render(
    <PlatformQueryProvider client={hub}>
      <NavRailHeader isExpanded onToggleExpand={() => {}} brand={brand} />
    </PlatformQueryProvider>,
  );
  const bar = render(
    <PlatformQueryProvider client={hub}>
      <MemoryRouter>
        <BarLockup home={false} cornerStyle={{}} />
      </MemoryRouter>
    </PlatformQueryProvider>,
  );
  const hero = render(
    <PlatformQueryProvider client={hub}>
      <motion.h1 initial={false} animate="visible">
        <HomeHero name={ACC_ONB_PRODUCT} />
      </motion.h1>
    </PlatformQueryProvider>,
  );
  return {
    header: () => header.container.querySelector('img'),
    bar: () => bar.container.querySelector('img'),
    barMascot: () => bar.container.querySelector('svg[data-acc-brand-mascot]'),
    hero: () => hero.container.querySelector('[data-acc-hero-mark]'),
  };
};

describe('custom logo', () => {
  it('draws the session’s logo in the header, the top bar and Home, and nowhere else the ADK mark', async () => {
    serveSession({ logo: LOGO });
    const places = drawAll();

    await waitFor(() => expect(places.header()?.getAttribute('src')).toBe(LOGO));
    expect(places.bar()?.getAttribute('src')).toBe(LOGO);
    const hero = places.hero()!;
    expect(hero.tagName).toBe('IMG');
    expect(hero.getAttribute('src')).toBe(LOGO);
    expect(hero.getAttribute('width')).toBe('112');
    // No mascot beside it: its draw-in and hover are the ADK mark's own.
    expect(document.querySelector('svg[data-acc-brand-mascot]')).toBeNull();
  });

  it('keeps the ADK mark when the session names no logo', async () => {
    serveSession();
    const places = drawAll();

    await act(async () => {});
    expect(places.header()?.getAttribute('src')).toBe(ADK_LOGO_SRC);
    expect(places.barMascot()).not.toBeNull();
    expect(places.hero()?.tagName.toLowerCase()).toBe('span');
    expect(document.querySelector('svg[data-acc-brand-mascot]')).not.toBeNull();
  });

  it('falls back to the ADK mark everywhere when the image fails to load', async () => {
    serveSession({ logo: LOGO });
    const places = drawAll();
    await waitFor(() => expect(places.header()?.getAttribute('src')).toBe(LOGO));

    fireEvent.error(places.header()!);

    await waitFor(() => expect(places.header()?.getAttribute('src')).toBe(ADK_LOGO_SRC));
    expect(places.barMascot()).not.toBeNull();
    expect(document.querySelector('svg[data-acc-brand-mascot]')).not.toBeNull();
  });

  it('does not fall back for an ADK mark that fails: only a logo clears itself', () => {
    serveSession();
    const { container } = render(<BrandMark size={24} />);
    const img = container.querySelector('img')!;

    fireEvent.error(img);

    expect(img.getAttribute('src')).toBe(ADK_LOGO_SRC);
  });

  it('lets a wide logo be wider than tall up to a limit, and leaves the ADK mark square', async () => {
    const hub = serveSession({ logo: LOGO });
    const { container } = render(
      <PlatformQueryProvider client={hub}>
        <BrandMark size={ACC_BRAND_MARK_SIZE} wide />
      </PlatformQueryProvider>,
    );

    const adk = container.querySelector('img')!;
    expect(adk.getAttribute('width')).toBe(String(ACC_BRAND_MARK_SIZE));
    await waitFor(() => expect(container.querySelector('img')?.getAttribute('src')).toBe(LOGO));
    const img = container.querySelector('img')!;
    expect(img.getAttribute('width')).toBeNull();
    expect(img.getAttribute('height')).toBe(String(ACC_BRAND_MARK_SIZE));
    expect(img.style.height).toBe(`${ACC_BRAND_MARK_SIZE}px`);
    expect(img.className).toContain('w-auto');
    expect(img.className).toContain('max-w-[96px]');
    expect(img.className).toContain('object-contain');
  });

  it('draws the logo inside its box without stretching a wide one', async () => {
    const hub = serveSession({ logo: LOGO });
    const { container } = render(
      <PlatformQueryProvider client={hub}>
        <BrandMark size={ACC_BRAND_MARK_SIZE} className="max-w-none shrink-0" />
      </PlatformQueryProvider>,
    );

    await waitFor(() => expect(container.querySelector('img')?.getAttribute('src')).toBe(LOGO));
    const img = container.querySelector('img')!;
    expect(img.className).toContain('object-contain');
    expect(img.getAttribute('width')).toBe(String(ACC_BRAND_MARK_SIZE));
    expect(img.getAttribute('height')).toBe(String(ACC_BRAND_MARK_SIZE));
    // Decorative: the name beside it, or the button's label, says what it is.
    expect(img.getAttribute('alt')).toBe('');
  });

  // The store reads what was kept when its module loads, so these load it fresh.
  const freshStore = async (kept: string) => {
    window.localStorage.setItem(KEPT, kept);
    vi.resetModules();
    const [{ useLogo }, { createTestQueryWrapper: makeWrapper }] = await Promise.all([
      import('../logo.ts'),
      import('../../query/index.ts'),
    ]);
    return { useLogo, makeWrapper };
  };

  it('draws the kept logo on first paint, before the session answers', async () => {
    const { useLogo, makeWrapper } = await freshStore(LOGO);
    const hub = withHubOverrides(createFakeHubClient(), { getSession: () => new Promise(() => {}) });

    const { result } = renderHook(() => useLogo(), { wrapper: makeWrapper(hub) });

    expect(result.current).toBe(LOGO);
  });

  it.each(['/\\evil.example/x.png', '/\t/evil.example/x.png', '//evil'])('ignores a kept value that is not the logo route: %s', async (kept) => {
    const { useLogo, makeWrapper } = await freshStore(kept);
    const hub = withHubOverrides(createFakeHubClient(), { getSession: () => new Promise(() => {}) });

    const { result } = renderHook(() => useLogo(), { wrapper: makeWrapper(hub) });

    expect(result.current).toBeNull();
  });

  it('forgets the kept logo when the hub no longer has one', async () => {
    const { useLogo, makeWrapper } = await freshStore(LOGO);
    const hub = createFakeHubClient();

    const { result } = renderHook(() => useLogo(), { wrapper: makeWrapper(hub) });

    expect(result.current).toBe(LOGO);
    await waitFor(() => expect(result.current).toBeNull());
    expect(window.localStorage.getItem(KEPT)).toBeNull();
  });

  it.each([
    'https://elsewhere.example.com/logo.png',
    '//elsewhere.example.com/logo.png',
    '//evil',
    '/\\evil.example/x.png',
    '/\t/evil.example/x.png',
    '/other/path.png',
    '/brand/logo?v=xyz',
    'javascript:alert(1)',
    42,
  ])(
    'ignores a logo that is not the hub’s own path: %s',
    async (logo) => {
      const hub = serveSession({ logo });
      const { container } = render(
        <PlatformQueryProvider client={hub}>
          <BrandMark size={24} />
        </PlatformQueryProvider>,
      );

      await act(async () => {});
      expect(container.querySelector('img')?.getAttribute('src')).toBe(ADK_LOGO_SRC);
    },
  );

  it('keeps the ADK mark when the session cannot be read', async () => {
    const hub = withHubOverrides(createFakeHubClient(), { getSession: () => Promise.reject(new Error('offline')) });
    const { container } = render(
      <PlatformQueryProvider client={hub}>
        <BrandMark size={24} />
      </PlatformQueryProvider>,
    );

    await act(async () => {});
    expect(container.querySelector('img')?.getAttribute('src')).toBe(ADK_LOGO_SRC);
  });

  it('lets a failed logo be marked even before anything is drawn', () => {
    expect(() => markAccLogoFailed()).not.toThrow();
  });
});

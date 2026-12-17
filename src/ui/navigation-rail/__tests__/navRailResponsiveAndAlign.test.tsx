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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';
import { UiStateProvider } from '../../../contexts/UiStateContext.tsx';
import { ModeNav } from '../../../app/ModeNav.tsx';
import { NavRail } from '../NavRail.tsx';
import { NavRailListItem } from '../NavRailListItem.tsx';
import {
  getNavRailWidth,
  NAV_RAIL_MIN_WIDTH,
  navRailMaxForViewport,
  resetNavRailWidth,
  setNavRailWidth,
} from '../navRailWidth.ts';
import { createFakeHubClient } from '../../../hub/testing/createFakeHubClient.ts';
import { PlatformQueryProvider } from '../../../platform/query/index.ts';
import { resetAccModeForTests, setAccMode } from '../../../platform/shared/mode.ts';
import { resetAgentTabRulesForTests } from '../../../platform/extensions/agentTabRules.ts';
import { Icon } from '../../../styles/Icons.tsx';

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

const renderRail = (ui: React.ReactElement, entry = '/agents/demo_tools') => {
  const client = createFakeHubClient({ transport: 'http' });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  return render(
    <PlatformQueryProvider client={client} queryClient={queryClient}>
      <ThemeProvider>
        <UiStateProvider>
          <MemoryRouter initialEntries={[entry]}>{ui}</MemoryRouter>
        </UiStateProvider>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
};

beforeEach(() => {
  window.localStorage.clear();
  resetNavRailWidth();
  resetAgentTabRulesForTests();
  resetAccModeForTests();
  setAccMode('builder');
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  resetNavRailWidth();
  resetAgentTabRulesForTests();
  resetAccModeForTests();
});

describe('NavRail responsive clamping, 0px vertical icon alignment, and motion', () => {
  it('computes viewport-aware max width leaving at least 420px for content', () => {
    expect(navRailMaxForViewport(1440)).toBe(480);
    expect(navRailMaxForViewport(760)).toBe(340);
    expect(navRailMaxForViewport(500)).toBe(NAV_RAIL_MIN_WIDTH);
  });

  it('keeps identical ModeNav group-header slot structure (h-[32px] + pt-3.5) and shows [data-nav-group-divider] when collapsed', () => {
    renderRail(<ModeNav isNavExpanded />);
    const expandedGroups = [...document.querySelectorAll<HTMLElement>('[data-acc-mode-group]')];
    const labeledCount = expandedGroups.filter((g) => g.getAttribute('aria-label')).length;
    expect(labeledCount).toBeGreaterThan(0);

    for (const group of expandedGroups) {
      if (!group.getAttribute('aria-label')) continue;
      const gapWrapper = group.firstElementChild as HTMLElement;
      expect(gapWrapper.className).toContain('pt-3.5');
      expect(gapWrapper.querySelector('.h-\\[32px\\]')).toBeTruthy();
      const divider = gapWrapper.querySelector<HTMLElement>('[data-nav-group-divider]');
      expect(divider).toBeTruthy();
      expect(divider!.className).toContain('opacity-0');
    }

    cleanup();
    renderRail(<ModeNav isNavExpanded={false} />);
    const collapsedGroups = [...document.querySelectorAll<HTMLElement>('[data-acc-mode-group]')];
    expect(collapsedGroups.filter((g) => g.getAttribute('aria-label')).length).toBe(labeledCount);

    for (const group of collapsedGroups) {
      if (!group.getAttribute('aria-label')) continue;
      const gapWrapper = group.firstElementChild as HTMLElement;
      expect(gapWrapper.className).toContain('pt-3.5');
      expect(gapWrapper.querySelector('.h-\\[32px\\]')).toBeTruthy();
      const divider = gapWrapper.querySelector<HTMLElement>('[data-nav-group-divider]');
      expect(divider).toBeTruthy();
      expect(divider!.className).toContain('opacity-100');
      expect(divider!.className).toContain('motion-reduce:transition-none');
      expect(divider!.className).toContain('motion-reduce:delay-0');
    }
  });

  it('includes motion-reduce:transition-none on <nav>, row pill, label container, and group divider', () => {
    renderRail(
      <NavRail isExpanded resizable headerTitle={null} showHeader={false} onToggleExpand={() => {}}>
        <NavRailListItem
          data-nav-row="sample"
          headline="Sample"
          leadingContent={<Icon className="text-[20px]">home</Icon>}
          navCollapsed={false}
        />
        <ModeNav isNavExpanded />
      </NavRail>,
    );

    const nav = document.querySelector<HTMLElement>('nav.nav-rail-preload-exempt')!;
    expect(nav.className).toContain('motion-reduce:transition-none');
    const row = document.querySelector<HTMLElement>('[data-nav-row="sample"]')!;
    expect(row.className).toContain('motion-reduce:transition-none');
    const labelWrap = row.querySelector<HTMLElement>('.whitespace-nowrap')!;
    expect(labelWrap.className).toContain('motion-reduce:transition-none');
    expect(labelWrap.className).toContain('motion-reduce:delay-0');
    const divider = document.querySelector<HTMLElement>('[data-nav-group-divider]')!;
    expect(divider.className).toContain('motion-reduce:transition-none');
    expect(divider.className).toContain('motion-reduce:delay-0');
  });

  it('does not call onExpandedChange(false) when a drag starts collapsed and ends collapsed', async () => {
    setNavRailWidth(300);
    const onExpandedChange = vi.fn();
    renderRail(
      <NavRail
        isExpanded={false}
        resizable
        headerTitle={null}
        showHeader={false}
        onToggleExpand={() => {}}
        onExpandedChange={onExpandedChange}
      >
        <ModeNav isNavExpanded={false} />
      </NavRail>,
    );
    const edge = screen.getByRole('separator');
    await act(async () => {
      fireEvent.pointerDown(edge, { button: 0, clientX: 52, pointerId: 1 });
      fireEvent.pointerMove(window, { clientX: 140, pointerId: 1 });
      await nextFrame();
      fireEvent.pointerMove(window, { clientX: 60, pointerId: 1 });
      await nextFrame();
      fireEvent.pointerUp(window, { clientX: 60, pointerId: 1 });
    });
    expect(onExpandedChange).not.toHaveBeenCalled();
    expect(getNavRailWidth()).toBe(300);
  });
});

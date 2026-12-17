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

// Guards the breadcrumb, its Back, its depth and the logo's link home in the unified chrome band:
// - Second-level pages render 2-level breadcrumbs (`Home / <agent>`, `Home / <detail>`, `Home / <Page>`); a drill-down
//   names its page, then adds +1 level per step (`Home / <agent> / <Page> / <subview>`), and Back names the crumb it goes up to.
// - Plain `<a href>` link crumbs (zero hover fill/underline, 216px cap), 36x36 Back button, and `#acc-bar-lockup` always
//   linking to Home on every non-Home page with `MascotLockupInk` (never swapping to a sidebar collapse glyph on hover).
import React, { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HashRouter, MemoryRouter, useLocation, useNavigate, useNavigationType, useSearchParams, type NavigateOptions } from 'react-router-dom';
import { ThemeProvider } from '../../../../contexts/ThemeContext.tsx';
import { ROUTES } from '../../../../routes.ts';
import { createFakeHubClient } from '../../../../hub/testing/index.ts';
import { PlatformQueryProvider, type HubClient } from '../../../../platform/query/index.ts';
import { BreadcrumbBand } from '../../../../app/shell/BreadcrumbBand.tsx';
import { PageFrame } from '../../../../platform/shared/PageFrame.tsx';
import { ACC_HOME_HERO_FOLD_SCROLL_PX } from '../../../../app/shell/BarStart.tsx';
import { useBreadcrumbSubview, type BreadcrumbSubviewParent } from '../breadcrumbSubview.ts';
import { ACC_PANEL_OPEN_STATE, resetAccCameFrom } from '../../../../platform/navigation/cameFrom.ts';
import { resetAccModeForTests, setAccMode } from '../../../../platform/shared/mode.ts';
import { setAccShownPage } from '../../../../platform/navigation/shownPage.ts';
import {
  getAccExtensionsDrawerState,
  noteExtensionsHostMounted,
  resetAccExtensionsDrawerStore,
} from '../../../../platform/extensions/drawerStore.ts';
import {
  ACC_NAV_EXTENSIONS_FOOT,
  ACC_CRUMB_HOME,
  ACC_CRUMB_NAV,
  ACC_ONB_PRODUCT,
  accBarLockupTop,
  ADK_NAV_DATASETS,
  ADK_NAV_EVAL_RUNS,
  ADK_NAV_HOME,
  BUTTON_BACK,
  accCrumbBack,
} from '../../../../copy.ts';

const Where: React.FC = () => {
  const location = useLocation();
  const navType = useNavigationType();
  return <output data-testid="where" data-nav={navType}>{location.pathname + decodeURIComponent(location.search)}</output>;
};

const SubviewPage: React.FC<{
  label: string;
  parents?: readonly BreadcrumbSubviewParent[];
  onBack: () => void;
}> = ({ label, parents, onBack }) => {
  useBreadcrumbSubview({ label, parents, onBack });
  return null;
};

let testHubClient: HubClient | undefined;

const renderAt = (entry: string, page?: React.ReactNode) =>
  render(
    <PlatformQueryProvider client={testHubClient}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[`${entry}`]}>
          <BreadcrumbBand end={null} />
          {page}
          <Where />
        </MemoryRouter>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );

const where = () => screen.getByTestId('where').textContent;
const trail = () => screen.queryByRole('navigation', { name: ACC_CRUMB_NAV });
const crumbs = () => within(trail()!).getAllByRole('listitem').map((li) => li.textContent?.replace(/^\//, ''));

const nav: { go: (to: string, options?: NavigateOptions) => void } = { go: () => undefined };
const Nav: React.FC = () => {
  const navigate = useNavigate();
  useEffect(() => {
    nav.go = (to, options) => navigate(`${to}`, options);
  }, [navigate]);
  return null;
};

const panelGo = (to: string) => nav.go(to, { state: ACC_PANEL_OPEN_STATE });

const InPlacePage: React.FC<{ param: string; value?: string }> = ({ param, value = '' }) => {
  const [params, setParams] = useSearchParams();
  const open = params.get(param);
  const set = (next: string) =>
    setParams(
      (prev) => {
        const query = new URLSearchParams(prev);
        if (next) query.set(param, next);
        else query.delete(param);
        return query;
      },
      { replace: true },
    );
  useBreadcrumbSubview(open ? { label: open, onBack: () => set('') } : null);
  return <button type="button" data-testid="open-in-place" onClick={() => set(value)} />;
};

const renderInHistory = (entry: string, page?: React.ReactNode) => {
  window.history.replaceState(null, '', `#${entry}`);
  return render(
    <PlatformQueryProvider client={testHubClient}>
      <ThemeProvider>
        <HashRouter>
          <BreadcrumbBand end={null} />
          {page}
          <Where />
          <Nav />
        </HashRouter>
      </ThemeProvider>
    </PlatformQueryProvider>,
  );
};

const backButton = () => document.getElementById('acc-breadcrumb-back');
const historyIndex = () => (window.history.state as { idx?: number } | null)?.idx;

beforeEach(() => {
  resetAccModeForTests();
  resetAccCameFrom();
  setAccShownPage(null);
  testHubClient = createFakeHubClient({ transport: 'http' });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  testHubClient = undefined;
  resetAccModeForTests();
  window.history.replaceState(null, '');
});

describe('AccAgentBreadcrumb', () => {
  it('draws 2-level `Home / agent` on second-level agent pages, ending on the current span crumb', () => {
    renderAt(`/agents/address_validator${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`);
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'address_validator']);
    const current = trail()!.querySelector('[aria-current="page"]')!;
    expect(current.textContent).toBe('address_validator');
    expect(current.tagName).toBe('SPAN');
    expect(document.getElementById('acc-crumb-home')!.getAttribute('href')).toBe(`${ROUTES.DEV_TOOLS_ADK_HOME}`);
  });

  it('lets every crumb shrink on a phone so the trail never overruns the end cluster', () => {
    renderAt(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`);
    // Desktop: the agent and subview crumbs truncate; a page's name keeps its width. A phone shows only the last crumb,
    // and that one gives way whatever it names.
    for (const li of trail()!.querySelectorAll('li')) expect(li.className).toContain('max-sm:[&:last-child]:min-w-0');
    expect(document.querySelector('[data-acc-crumb="agent"]')!.className).toContain('min-w-0 shrink');
  });

  it('shows only the last crumb on a phone: Back and the lockup already go up and Home', () => {
    renderAt(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`);
    const items = [...trail()!.querySelectorAll('li')];
    for (const li of items) expect(li.className).toContain('max-sm:[&:not(:last-child)]:hidden');
    for (const sep of trail()!.querySelectorAll('li > span[aria-hidden]')) expect(sep.className).toContain('max-sm:hidden');
  });

  it('opens the mode landing with ?app= cleared via PUSH navigation when clicking the Home crumb or top-bar logo', () => {
    renderAt(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);
    expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'billing_assistant']);
    act(() => {
      fireEvent.click(document.getElementById('acc-crumb-home')!);
    });
    expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(screen.getByTestId('where').getAttribute('data-nav')).toBe('PUSH');
    expect(trail()).toBeNull();
    cleanup();

    renderAt(`/agents/address_validator${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`);
    act(() => {
      fireEvent.click(document.getElementById('acc-bar-lockup')!);
    });
    expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(screen.getByTestId('where').getAttribute('data-nav')).toBe('PUSH');
    expect(trail()).toBeNull();
  });

  it('names the page a drill-down opens from, ends on the subview (capped at 216px), and hands the page crumb & Back to its onBack', () => {
    const onBack = vi.fn();
    renderAt(
      `/agents/checkout_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}?experiment=checkout_faq`,
      <SubviewPage label="checkout_faq" onBack={onBack} />,
    );
    expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'checkout_assistant', ADK_NAV_EVAL_RUNS, 'checkout_faq']);
    const current = trail()!.querySelector('[aria-current="page"]')!;
    expect(current.id).toBe('acc-crumb-subview');
    expect(current.className).toContain('max-w-[216px]');
    expect(document.getElementById('acc-crumb-agent')!.getAttribute('href')).toBe(
      `/agents/checkout_assistant`,
    );
    expect(document.getElementById('acc-crumb-page')!.getAttribute('href')).toBe(
      `/agents/checkout_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`,
    );
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: accCrumbBack(ADK_NAV_EVAL_RUNS) }));
    });
    act(() => {
      fireEvent.click(document.getElementById('acc-crumb-page')!);
    });
    expect(onBack).toHaveBeenCalledTimes(2);
    expect(where()).toBe(`/agents/checkout_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}?experiment=checkout_faq`);
    act(() => {
      fireEvent.click(document.getElementById('acc-crumb-agent')!);
    });
    expect(where()).toBe(`/agents/checkout_assistant`);
  });

  it('is the one way up: a page with a sub-view draws no back link, and the bar’s Back takes its way (`[one way up]`)', () => {
    const experiment = 'promo_rules';
    const onBack = vi.fn();
    renderAt(
      `/agents/promo_code_agent${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}?experiment=${experiment}`,
      <PageFrame id="adk-eval-runs" title={experiment} back={{ onClick: onBack }}>
        <p />
      </PageFrame>,
    );
    expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'promo_code_agent', ADK_NAV_EVAL_RUNS, experiment]);
    expect(document.getElementById('adk-eval-runs-back')).toBeNull();
    expect(screen.getAllByRole('button', { name: /back/i })).toEqual([backButton()]);
    expect(backButton()!.getAttribute('aria-label')).toBe(accCrumbBack(ADK_NAV_EVAL_RUNS));
    act(() => {
      fireEvent.click(backButton()!);
    });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('supports intermediate subview parents (Home / agent / Evaluations / experiment / run / case) and delegates each step', () => {
    const onFolderBack = vi.fn();
    const onRunBack = vi.fn();
    const onCaseBack = vi.fn();
    renderAt(
      `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}?experiment=billing_faq&exp=r1&case=refund`,
      <SubviewPage
        label="refund"
        parents={[
          { label: 'billing_faq', onBack: onFolderBack },
          { label: 'run-r1', onBack: onRunBack },
        ]}
        onBack={onCaseBack}
      />,
    );
    expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'billing_assistant', ADK_NAV_EVAL_RUNS, 'billing_faq', 'run-r1', 'refund']);
    expect(backButton()!.getAttribute('aria-label')).toBe(accCrumbBack('run-r1'));
    const [folder, run] = [...trail()!.querySelectorAll('[data-acc-crumb="subpage"] a')];
    act(() => {
      fireEvent.click(run);
    });
    expect(onCaseBack).toHaveBeenCalledTimes(1);
    expect(onRunBack).not.toHaveBeenCalled();
    act(() => {
      fireEvent.click(folder);
    });
    expect(onFolderBack).toHaveBeenCalledTimes(1);
  });

  it("names an extension panel's item page `Home / <agent> / <panel> / <item>`, the panel crumb and Back opening the panel", () => {
    const onBack = vi.fn();
    const itemTitle = 'calls file_expense with a category the policy does not allow';
    renderAt(
      `/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/fakefleet/insights?item=ins-1`,
      <PageFrame
        id="adk-agent-panel"
        title={itemTitle}
        wrapTitle="unclamped"
        back={{ onClick: onBack }}
        subviewParents={[{ label: 'Insights', onBack }]}
      >
        <p />
      </PageFrame>,
    );

    expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'ivy', 'Insights', itemTitle]);
    expect(backButton()!.getAttribute('aria-label')).toBe(accCrumbBack('Insights'));
    expect(document.getElementById('acc-crumb-agent')!.getAttribute('href')).toBe('/agents/ivy');
    expect(screen.getAllByRole('button', { name: /back/i })).toEqual([backButton()]);
    act(() => {
      fireEvent.click(backButton()!);
    });
    act(() => {
      fireEvent.click(within(trail()!).getByRole('link', { name: 'Insights' }));
    });
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it("names the panel on Back after a row of the panel's own list opened the item page, and steps back to that list", async () => {
    const ItemPage: React.FC = () => {
      const [params] = useSearchParams();
      const item = params.get('item');
      useBreadcrumbSubview(item ? { label: 'Slow replies', parents: [{ label: 'Insights', onBack: () => undefined }], onBack: () => undefined } : null);
      return null;
    };
    const list = `/agents/ivy${ROUTES.DEV_TOOLS_ADK_EXT}/fakefleet/insights`;
    renderInHistory(list, <ItemPage />);
    act(() => nav.go(`${list}?item=ins-1`));

    expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'ivy', 'Insights', 'Slow replies']);
    expect(backButton()!.dataset.accBack).toBe('history');
    expect(backButton()!.getAttribute('aria-label')).toBe(accCrumbBack('Insights'));
    act(() => {
      fireEvent.click(backButton()!);
    });
    await waitFor(() => expect(where()).toBe(list));
  });

  it('uses plain cursor-pointer link crumbs with zero hover fill or underline, while keeping focus rings', () => {
    renderAt(
      `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_DATASETS}?dataset=core`,
      <SubviewPage label="core" onBack={() => undefined} />,
    );
    const noLayer = (el: Element) => !/\bhover:bg-|\bactive:bg-|\bgroup-hover:|underline/.test(el.className);
    for (const id of ['acc-crumb-home', 'acc-crumb-agent', 'acc-crumb-page']) {
      const link = document.getElementById(id)!;
      expect(link.tagName).toBe('A');
      expect(link.classList.contains('cursor-pointer')).toBe(true);
      expect(noLayer(link)).toBe(true);
      expect(link.className).toContain('focus-visible:outline');
    }
    const current = trail()!.querySelector('[aria-current="page"]')!;
    expect(current.classList.contains('cursor-pointer')).toBe(false);
    expect(noLayer(current)).toBe(true);
    expect(backButton()!.className).toContain('ui-state-layer');
    expect(backButton()!.hasAttribute('data-icon-fx-host')).toBe(true);
    expect(backButton()!.querySelector('[data-icon-fx]')?.getAttribute('data-icon-fx')).toBe('story');
    expect(backButton()!.querySelector('[data-icon-fx]')?.getAttribute('data-icon-fx-glyph')).toBe('arrow_back');
  });

  it('hides breadcrumb and scroll-reveals Home lockup past fold, and keeps lockup as a Home link with mascot hover on both top and agent pages', () => {
    const lockup = () => document.getElementById('acc-bar-lockup');
    renderAt(
      ROUTES.DEV_TOOLS_ADK_HOME,
      <div data-acc-zoom-scroller="">
        <h1 data-adk-page-hero="">
          <span data-acc-hero-mark="" />
        </h1>
      </div>,
    );
    expect(trail()).toBeNull();
    expect(document.querySelector('[data-acc-bar-toggle-slot]')).toBeNull();
    expect(lockup()!.getAttribute('data-acc-bar-lockup-shown')).toBe('false');
    expect(lockup()!.getAttribute('aria-hidden')).toBe('true');
    expect(lockup()!.getAttribute('aria-label')).toBe(accBarLockupTop(ACC_ONB_PRODUCT));
    const scroller = document.querySelector<HTMLElement>('[data-acc-zoom-scroller]')!;
    scroller.scrollTop = ACC_HOME_HERO_FOLD_SCROLL_PX;
    act(() => {
      fireEvent.scroll(scroller);
    });
    expect(lockup()!.getAttribute('data-acc-bar-lockup-shown')).toBe('true');
    expect(lockup()!.hasAttribute('aria-hidden')).toBe(false);
    // C2: Home's bar holds the compact search right after the lockup, hidden while the page has no hero search above
    // the fold; it is out of the tab order and the accessibility tree until it shows.
    const barSearch = document.querySelector<HTMLElement>('[data-acc-bar-search]')!;
    // The lockup sits in its reveal slot (`data-acc-home-lockup-slot`); the bar search is the slot's next sibling.
    expect((lockup()!.closest('[data-acc-home-lockup-slot]') ?? lockup()!).nextElementSibling).toBe(barSearch);
    expect(barSearch.getAttribute('data-acc-bar-search-shown')).toBe('false');
    expect(barSearch.hasAttribute('inert')).toBe(true);
    expect(barSearch.getAttribute('aria-hidden')).toBe('true');
    cleanup();

    const hero = (
      <div data-acc-zoom-scroller="">
        <h1 data-adk-page-hero="">
          <span data-acc-hero-mark="" />
        </h1>
      </div>
    );
    renderAt(ROUTES.DEV_TOOLS_ADK_HOME, hero);
    const boxScroller = document.querySelector<HTMLElement>('[data-acc-zoom-scroller]')!;
    const heroMark = document.querySelector<HTMLElement>('[data-acc-hero-mark]')!;
    let markBottom = 189;
    vi.spyOn(boxScroller, 'getBoundingClientRect').mockImplementation(
      () => ({ top: 53, bottom: 910, left: 0, right: 1512, width: 1512, height: 857, x: 0, y: 53, toJSON: () => ({}) }) as DOMRect,
    );
    vi.spyOn(heroMark, 'getBoundingClientRect').mockImplementation(
      () => ({ top: markBottom - 112, bottom: markBottom, left: 700, right: 812, width: 112, height: 112, x: 700, y: markBottom - 112, toJSON: () => ({}) }) as DOMRect,
    );
    markBottom = 54;
    act(() => fireEvent.scroll(boxScroller));
    expect(lockup()!.getAttribute('data-acc-bar-lockup-shown')).toBe('false');
    markBottom = 53;
    act(() => fireEvent.scroll(boxScroller));
    expect(lockup()!.getAttribute('data-acc-bar-lockup-shown')).toBe('true');
    cleanup();

    for (const page of [ROUTES.DEV_TOOLS_ADK_PLAYGROUND, `/agents/address_validator${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`]) {
      renderAt(page);
      const bandRow = document.querySelector('[data-acc-top-bar] > div')!;
      expect(bandRow.classList.contains('pl-2'), page).toBe(true);
      expect(bandRow.classList.contains('pr-4'), page).toBe(true);
      expect(document.querySelector('[data-acc-tab-strip-tabs]')!.classList.contains('gap-1'), page).toBe(true);
      expect(document.querySelector('[data-acc-bar-toggle-slot], #acc-nav-toggle'), page).toBeNull();
      expect(lockup()!.tagName, page).toBe('A');
      expect(lockup()!.getAttribute('data-acc-bar-lockup'), page).toBe('link');
      expect(document.querySelector('[data-acc-bar-search]'), page).toBeNull();
      expect(lockup()!.getAttribute('href'), page).toBe(`${ROUTES.DEV_TOOLS_ADK_HOME}`);
      expect(lockup()!.classList.contains('min-w-9'), page).toBe(true);
      expect(lockup()!.firstElementChild?.classList.contains('w-5'), page).toBe(true);
      expect(lockup()!.firstElementChild?.classList.contains('min-w-5'), page).toBe(true);
      const linkMascot = lockup()!.querySelector<SVGSVGElement>('svg[data-acc-brand-mascot]')!;
      expect(linkMascot, page).not.toBeNull();
      fireEvent.pointerEnter(lockup()!, { pointerType: 'mouse' });
      expect(linkMascot.getAttribute('data-mascot-state'), page).toBe('hover');
      expect(lockup()!.querySelector('[class*="symbols"]'), page).toBeNull();
      expect([...trail()!.classList].some((c) => /^gap-/.test(c)), page).toBe(false);
      expect(backButton()!.classList.contains('w-[36px]'), page).toBe(true);
      expect(backButton()!.classList.contains('h-[36px]'), page).toBe(true);
      expect(backButton()!.querySelector<HTMLElement>('[class*="symbols"]')?.style.fontSize, page).toBe('20px');
      expect(document.getElementById('acc-crumb-home')!.classList.contains('px-1'), page).toBe(true);
      const list = trail()!.querySelector('ol')!;
      expect([...list.classList].some((c) => /^(ps|pl|px|ms|ml|mx)-/.test(c))).toBe(false);
      cleanup();
    }
  });

  it('climbs directly to Home on Back when opened at a second-level agent URL', () => {
    renderAt(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`);
    expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'billing_assistant']);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: accCrumbBack(ACC_CRUMB_HOME) }));
    });
    expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(backButton()).toBeNull();
  });

  it('transfers focus to Home lockup after keyboard Back activation and ignores modified clicks on crumbs', () => {
    renderAt(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`);
    // The Home href is `/` now, so jsdom would follow an unhandled modified click and reset its history.
    document.addEventListener('click', (e) => e.preventDefault(), { once: true });
    act(() => {
      fireEvent.click(document.getElementById('acc-crumb-home')!, { ctrlKey: true });
    });
    expect(where()).toBe(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`);

    const back = screen.getByRole('button', { name: accCrumbBack(ACC_CRUMB_HOME) });
    back.focus();
    act(() => {
      fireEvent.click(back, { detail: 0 });
    });
    expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(document.activeElement).toBe(document.getElementById('acc-bar-lockup'));
  });

  it('renders 2-level `Home / <agent>` on Manager agent pages and backs directly up to unified Home', () => {
    setAccMode('manager');
    renderAt(`/agents/inventory_agent${ROUTES.DEV_TOOLS_ADK_TRACES}`);
    expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'inventory_agent']);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: accCrumbBack(ACC_CRUMB_HOME) }));
    });
    expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
  });

  it('draws Home / Extensions in the global top bar on Extensions', () => {
    renderAt(ROUTES.DEV_TOOLS_ADK_EXTENSIONS);
    expect(crumbs()).toEqual([ACC_CRUMB_HOME, ACC_NAV_EXTENSIONS_FOOT]);
    expect(document.querySelector('[data-acc-tab-strip]')).toBeTruthy();
  });
});

describe('Back history & panel navigation (`accCameFrom`)', () => {
  let clock = 1_000_000;
  beforeEach(() => {
    clock = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
  });

  it('steps back across levels to the originating page and clears Back at index 0', async () => {
    renderInHistory(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(backButton()).toBeNull();
    act(() => nav.go(`/agents/inventory_agent${ROUTES.DEV_TOOLS_ADK_TRACES}`));
    expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'inventory_agent']);
    expect(backButton()!.getAttribute('aria-label')).toBe(accCrumbBack(ADK_NAV_HOME));
    expect(backButton()!.dataset.accBack).toBe('history');
    expect(historyIndex()).toBe(1);
    act(() => {
      fireEvent.click(backButton()!);
    });
    await waitFor(() => expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME));
    expect(historyIndex()).toBe(0);
    expect(backButton()).toBeNull();
  });

  it('falls back to bare Back label when no cameFrom record exists yet steps back in history', async () => {
    renderInHistory(ROUTES.DEV_TOOLS_ADK_HOME);
    act(() => nav.go(`/agents/inventory_agent${ROUTES.DEV_TOOLS_ADK_TRACES}`));
    act(() => resetAccCameFrom());
    expect(backButton()!.getAttribute('aria-label')).toBe(BUTTON_BACK);
    expect(backButton()!.dataset.accBack).toBe('history');
    act(() => {
      fireEvent.click(backButton()!);
    });
    await waitFor(() => expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME));
  });

  it('uses page onBack for an in-place detail, then steps back in browser history', async () => {
    renderInHistory(
      `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`,
      <InPlacePage param="dataset" value="billing-core" />,
    );
    act(() => nav.go(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_DATASETS}`));
    expect(backButton()!.getAttribute('aria-label')).toBe(accCrumbBack(ADK_NAV_EVAL_RUNS));
    clock += 1000;
    act(() => {
      fireEvent.click(screen.getByTestId('open-in-place'));
    });
    expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'billing_assistant', ADK_NAV_DATASETS, 'billing-core']);
    expect(backButton()!.dataset.accBack).toBe('page');
    expect(backButton()!.getAttribute('aria-label')).toBe(accCrumbBack(ADK_NAV_DATASETS));
    clock += 1000;
    act(() => {
      fireEvent.click(backButton()!);
    });
    expect(where()).toBe(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_DATASETS}`);
    expect(backButton()!.dataset.accBack).toBe('history');
    act(() => {
      fireEvent.click(backButton()!);
    });
    await waitFor(() => expect(where()).toBe(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`));
  });

  describe('a sub-view opened from its own list by a push (same path)', () => {
    const StepPage: React.FC<{ param: string; label: string; parents?: readonly string[] }> = ({ param, label, parents }) => {
      const [params] = useSearchParams();
      useBreadcrumbSubview(
        params.get(param) ? { label, parents: parents?.map((p) => ({ label: p, onBack: () => undefined })), onBack: () => undefined } : null,
      );
      return null;
    };

    it('still names the page the list belongs to (Datasets detail)', async () => {
      const list = `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_DATASETS}`;
      renderInHistory(list, <StepPage param="dataset" label="billing-core" />);
      act(() => nav.go(`${list}?dataset=billing-core`));

      expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'billing_assistant', ADK_NAV_DATASETS, 'billing-core']);
      expect(backButton()!.dataset.accBack).toBe('history');
      expect(backButton()!.getAttribute('aria-label')).toBe(accCrumbBack(ADK_NAV_DATASETS));
      act(() => {
        fireEvent.click(backButton()!);
      });
      await waitFor(() => expect(where()).toBe(list));
    });

    it('names the list Back goes to, not an intermediate step, for a deeper step', async () => {
      const list = `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`;
      renderInHistory(list, <StepPage param="case" label="refund" parents={['billing_faq', 'run-r1']} />);
      act(() => nav.go(`${list}?case=refund`));

      expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'billing_assistant', ADK_NAV_EVAL_RUNS, 'billing_faq', 'run-r1', 'refund']);
      expect(backButton()!.dataset.accBack).toBe('history');
      expect(backButton()!.getAttribute('aria-label')).toBe(accCrumbBack(ADK_NAV_EVAL_RUNS));
      act(() => {
        fireEvent.click(backButton()!);
      });
      await waitFor(() => expect(where()).toBe(list));
    });
  });

  it('guards against double-click stepping and preserves labels across a reload', async () => {
    renderInHistory(ROUTES.DEV_TOOLS_ADK_HOME);
    act(() => nav.go(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`));
    act(() => nav.go(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_TRACES}`));
    const savedState: unknown = window.history.state;
    cleanup();
    window.history.replaceState(savedState, '');
    render(
      <PlatformQueryProvider client={testHubClient}>
        <ThemeProvider>
          <HashRouter>
            <BreadcrumbBand end={null} />
            <Where />
          </HashRouter>
        </ThemeProvider>
      </PlatformQueryProvider>,
    );
    expect(backButton()!.getAttribute('aria-label')).toBe(accCrumbBack(ADK_NAV_EVAL_RUNS));
    const go = vi.spyOn(window.history, 'go');
    act(() => {
      fireEvent.click(backButton()!);
      fireEvent.click(backButton()!);
    });
    expect(go).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(where()).toBe(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`));
  });

  it('holds fading labels via AccShownPage until route transition settles', async () => {
    renderInHistory(ROUTES.DEV_TOOLS_ADK_HOME);
    act(() => nav.go(`/agents/inventory_agent${ROUTES.DEV_TOOLS_ADK_TRACES}`));
    act(() => setAccShownPage({ pathname: `/agents/inventory_agent${ROUTES.DEV_TOOLS_ADK_TRACES}`, search: '' }));
    act(() => {
      fireEvent.click(backButton()!);
    });
    await waitFor(() => expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME));
    expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'inventory_agent']);
    expect(backButton()!.getAttribute('aria-label')).toBe(accCrumbBack(ADK_NAV_HOME));
    act(() => setAccShownPage({ pathname: `${ROUTES.DEV_TOOLS_ADK_HOME}`, search: '' }));
    expect(backButton()).toBeNull();
  });

  it('ascends the 2-level breadcrumb directly to Home on left-panel opens instead of stepping back to the previous section', () => {
    renderInHistory(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_EVAL_RUNS}`);
    act(() => panelGo(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_DEPLOYMENTS}`));
    expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'billing_assistant']);
    expect(backButton()!.getAttribute('aria-label')).toBe(accCrumbBack(ACC_CRUMB_HOME));
    expect(backButton()!.dataset.accBack).toBe('parent');
    act(() => {
      fireEvent.click(backButton()!);
    });
    expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME);
    expect(backButton()).toBeNull();
  });

  it('ascends directly to unified Home when Manager opens agent monitoring from the panel', async () => {
    setAccMode('manager');
    renderInHistory(ROUTES.DEV_TOOLS_ADK_FLEET);
    act(() => panelGo(`/agents/inventory_agent${ROUTES.DEV_TOOLS_ADK_MONITORING}`));
    expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'inventory_agent']);
    expect(backButton()!.getAttribute('aria-label')).toBe(accCrumbBack(ACC_CRUMB_HOME));
    act(() => {
      fireEvent.click(backButton()!);
    });
    await waitFor(() => expect(where()).toBe(ROUTES.DEV_TOOLS_ADK_HOME));
  });

  it('opens the Extensions drawer in place when clicking Extensions in Home / Extensions / Harbor', () => {
    const unmountHost = noteExtensionsHostMounted();
    try {
      renderAt('/extensions/harbor');
      expect(crumbs()).toEqual([ACC_CRUMB_HOME, 'Extensions', 'Harbor']);
      const extCrumb = document.getElementById('acc-crumb-page');
      expect(extCrumb?.textContent).toBe('Extensions');
      fireEvent.click(extCrumb!);
      expect(getAccExtensionsDrawerState().open).toBe(true);
      expect(where()).toBe('/extensions/harbor');
    } finally {
      unmountHost();
      resetAccExtensionsDrawerStore();
    }
  });

  it('places the vertical divider and Search box after the breadcrumb on subpages and keeps the Level 2 agent crumb a standard non-interactive span', async () => {
    renderAt(
      ROUTES.DEV_TOOLS_ADK_HOME,
      <div data-acc-zoom-scroller="">
        <h1 data-adk-page-hero="">
          <span data-acc-hero-mark="" />
        </h1>
      </div>,
    );
    const homeSlot = document.querySelector('[data-acc-home-lockup-slot]')!;
    const homeLockup = document.getElementById('acc-bar-lockup')!;
    expect(homeSlot.getAttribute('data-acc-home-lockup-slot')).toBe('hidden');
    // Pure opacity fade in place: no horizontal grid-cols slide on the slot and no vertical translate on the lockup.
    expect(homeSlot.className).not.toContain('grid-cols-');
    expect(homeLockup.className).toContain('transition-opacity');
    expect(homeLockup.className).not.toContain('translate-y-');
    expect(homeLockup.className).toContain('opacity-0');
    // Every Home tab holds the inline agent search, so the bar draws no Search button and no divider there: past the
    // fold its search is the compact Home search (`HomeBarSearch`, C2), right after the lockup's slot.
    expect(homeSlot.querySelector('[data-acc-search-divider]')).toBeNull();
    expect(document.getElementById('acc-nav-search')).toBeNull();
    expect(homeSlot.nextElementSibling?.hasAttribute('data-acc-bar-search')).toBe(true);

    const scroller = document.querySelector<HTMLElement>('[data-acc-zoom-scroller]')!;
    scroller.scrollTop = ACC_HOME_HERO_FOLD_SCROLL_PX;
    act(() => {
      fireEvent.scroll(scroller);
    });
    expect(homeSlot.getAttribute('data-acc-home-lockup-slot')).toBe('shown');
    expect(homeSlot.className).not.toContain('grid-cols-');
    expect(homeLockup.className).toContain('opacity-100');
    expect(document.getElementById('acc-nav-search')).toBeNull();
    cleanup();

    // Level 2 agent page: vertical divider sits before the search box, and agent crumb stays a standard non-pill span.
    renderAt(`/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}`);
    const level2Divider = document.querySelector('[data-acc-search-divider]')!;
    expect(level2Divider).toBeTruthy();
    const agentCrumb = document.getElementById('acc-crumb-agent')!;
    expect(agentCrumb.tagName).toBe('SPAN');
    expect(agentCrumb.className).not.toContain('rounded-full');
    expect(agentCrumb.className).not.toContain('hover:bg-ui-state-hover');
    expect(document.querySelector('[data-home-search-panel="bar"]')).toBeNull();
    fireEvent.click(agentCrumb);
    expect(document.querySelector('[data-home-search-panel="bar"]')).toBeNull();
    cleanup();

    // Level 3+ subview drill-down: agent crumb links back to Overview and divider + Search follow the trail.
    renderAt(
      `/agents/billing_assistant${ROUTES.DEV_TOOLS_ADK_PLAYGROUND}?session=s1`,
      <SubviewPage label="s1" onBack={vi.fn()} />,
    );
    expect(document.getElementById('acc-crumb-agent-switch')).toBeNull();
    expect(document.getElementById('acc-crumb-agent')!.tagName).toBe('A');
    const divider = document.querySelector('[data-acc-search-divider]')!;
    const search = document.getElementById('acc-nav-search')!;
    expect(trail()!.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(divider.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

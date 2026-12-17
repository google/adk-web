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

// A page's sub-tab strip on the ACC UI SDK's roving focus: `checkPattern('tabs')` passes on the real strip
// with the panel a page draws, and the keys hold: one Tab stop on the open tab, Left and Right open and wrap (swapped
// in right-to-left text), Home and End open the ends, and a strip with no open tab still has one Tab stop. The optional
// slots (Home's view tabs): the underline look, a trailing control per tab
// outside the tablist that reveals on hover and keyboard focus without moving a label, and an end control.
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SubTabs, subTabId, subTabPanelProps, type SubTab } from '../SubTabs.tsx';
import { checkPattern } from '../../../sdk/testing/checkPattern.ts';
import { formatReport } from '../../../sdk/testing/engine.ts';
import { press } from '../../../sdk/testing/input.ts';
import { resetInputTracking } from '../../../sdk/core/kernel/inputSource.ts';

const run = (step: () => Promise<void>) => act(step);

// Test fixtures, not product copy.
const T = { label: 'Fleet pages', overview: 'Overview', agents: 'Agents', costs: 'Costs', alerts: 'Alerts', add: 'New' };
const TABS: readonly SubTab[] = [
  { key: 'overview', title: T.overview },
  { key: 'agents', title: T.agents },
  { key: 'costs', title: T.costs },
  { key: 'alerts', title: T.alerts },
];
const ID = 'fleet-page';

/** The strip and the panel under it, as `FleetGroupPage` draws them. */
const Harness: React.FC<{ start?: string | null; onOpen?: (key: string) => void }> = ({ start = 'overview', onOpen }) => {
  const [key, setKey] = useState<string | null>(start);
  const current = TABS.find((tab) => tab.key === key);
  return (
    <>
      <SubTabs
        id={ID}
        label={T.label}
        tabs={TABS}
        current={current}
        onOpen={(tab) => {
          onOpen?.(tab.key);
          setKey(tab.key);
        }}
      />
      <div id={`${ID}-tabpanel`} role="tabpanel" aria-labelledby={current ? subTabId(ID, current) : undefined}>
        {current?.title}
      </div>
    </>
  );
};

const tabs = () => screen.getAllByRole('tab');
const selected = () => tabs().findIndex((t) => t.getAttribute('aria-selected') === 'true');
const focused = () => tabs().indexOf(document.activeElement as HTMLElement);

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('dir');
});

describe('SubTabs passes checkPattern("tabs")', () => {
  it('passes every rule of the WAI-ARIA tabs pattern', async () => {
    render(
      <React.StrictMode>
        <Harness />
      </React.StrictMode>,
    );
    const list = screen.getByRole('tablist', { name: T.label });
    const report = await checkPattern(list, 'tabs', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    const statuses = Object.fromEntries(report.results.map((r) => [r.id, r.status]));
    for (const id of ['present', 'items', 'panels', 'stop-on-active', 'name', 'references', 'one-tab-stop', 'arrow-keys', 'wraps', 'home-end', 'activation']) {
      expect(statuses[`tabs/${id}`], id).toBe('pass');
    }
  });
});

describe('keys', () => {
  it('has one Tab stop on the open tab; Right and Left open the next tab and wrap', async () => {
    render(<Harness />);
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1, -1]);
    act(() => tabs()[0].focus());
    await press(document, 'ArrowRight', run);
    expect([focused(), selected()]).toEqual([1, 1]);
    await press(document, 'ArrowLeft', run);
    await press(document, 'ArrowLeft', run);
    expect([focused(), selected()]).toEqual([3, 3]);
    await press(document, 'ArrowRight', run);
    expect([focused(), selected()]).toEqual([0, 0]);
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1, -1]);
  });

  it('opens the first and last tab on Home and End (new on the SDK)', async () => {
    render(<Harness start="agents" />);
    act(() => tabs()[1].focus());
    await press(document, 'End', run);
    expect([focused(), selected()]).toEqual([3, 3]);
    await press(document, 'Home', run);
    expect([focused(), selected()]).toEqual([0, 0]);
  });

  it('swaps Left and Right in right-to-left text', async () => {
    document.documentElement.setAttribute('dir', 'rtl');
    render(<Harness />);
    act(() => tabs()[0].focus());
    await press(document, 'ArrowLeft', run);
    expect([focused(), selected()]).toEqual([1, 1]);
    await press(document, 'ArrowRight', run);
    expect([focused(), selected()]).toEqual([0, 0]);
  });

  it('leaves Up and Down alone: the strip is horizontal', async () => {
    const opened: string[] = [];
    render(<Harness onOpen={(k) => opened.push(k)} />);
    act(() => tabs()[0].focus());
    await press(document, 'ArrowDown', run);
    await press(document, 'ArrowUp', run);
    expect(focused()).toBe(0);
    expect(opened).toEqual([]);
  });

  it('keeps one Tab stop when no tab is open yet (the first tab), where it had none before', () => {
    render(<Harness start={null} />);
    expect(selected()).toBe(-1);
    expect(tabs().map((t) => t.tabIndex)).toEqual([0, -1, -1, -1]);
  });

  it('marks the list and its tabs as built on the SDK', () => {
    render(<Harness />);
    expect(screen.getByRole('tablist')).toHaveAttribute('data-sdk-part', 'sub-tabs');
    for (const t of tabs()) expect(t).toHaveAttribute('data-sdk-part', 'sub-tabs-tab');
  });
});

// The roving focus once put the first paint's Tab stop on the first tab, not the open one,
// unless the host passed `claims`. The strip claims the stop for its open tab, on the first paint too.
describe('the sub-tab strip on its first paint', () => {
  it('puts the one Tab stop on the open tab, not the first', () => {
    render(<Harness start="costs" />);
    const stops = screen.getAllByRole('tab').filter((t) => t.tabIndex === 0);
    expect(stops.map((t) => t.id)).toEqual([subTabId(ID, { key: 'costs' })]);
  });
});

// One tab, no strip. The owner holds it for every page: one tab draws no strip, only the body, and the body is no tab panel and names
// no tab that is not drawn; a second tab brings the strip back.
describe('one tab draws no strip (`[one tab no strip]`)', () => {
  const FIX = 'SubTabs draws its strip from two tabs only; with one tab the page shows the body alone, through subTabPanelProps (rules/page-title.md [one tab no strip])';
  const Page: React.FC<{ tabs: readonly SubTab[] }> = ({ tabs: list }) => (
    <>
      <SubTabs id={ID} label={T.label} tabs={list} current={list[0]} onOpen={() => undefined} />
      <div data-testid="body" {...subTabPanelProps(ID, list, list[0])}>
        {list[0].title}
      </div>
    </>
  );

  it('draws no tablist and no tab for one tab, and shows the body as no tab panel', () => {
    render(<Page tabs={TABS.slice(0, 1)} />);
    expect(screen.queryByRole('tablist'), FIX).toBeNull();
    expect(screen.queryAllByRole('tab'), FIX).toEqual([]);
    const body = screen.getByTestId('body');
    expect(body.textContent).toBe(T.overview);
    expect(body.getAttribute('role'), FIX).toBeNull();
    expect(body.getAttribute('aria-labelledby'), FIX).toBeNull();
    expect(screen.queryByRole('tabpanel')).toBeNull();
  });

  it('draws the strip from two tabs, the body the panel its open tab labels', () => {
    render(<Page tabs={TABS.slice(0, 2)} />);
    expect(screen.getByRole('tablist', { name: T.label })).toBeTruthy();
    expect(tabs()).toHaveLength(2);
    const panel = screen.getByRole('tabpanel');
    expect(panel.id).toBe(`${ID}-tabpanel`);
    expect(panel.getAttribute('aria-labelledby')).toBe(subTabId(ID, TABS[0]));
    expect(tabs()[0].getAttribute('aria-controls')).toBe(panel.id);
  });

  it('gives the panel props only while the strip shows', () => {
    expect(subTabPanelProps(ID, TABS.slice(0, 1), TABS[0])).toEqual({});
    expect(subTabPanelProps(ID, [], undefined)).toEqual({});
    expect(subTabPanelProps(ID, TABS, TABS[1])).toEqual({ id: `${ID}-tabpanel`, role: 'tabpanel', 'aria-labelledby': subTabId(ID, TABS[1]) });
  });
});

describe('optional slots: look, trailing and end (Home view tabs; off by default)', () => {
  /** The strip with every slot, as `features/views/ViewTabs.tsx` draws it. */
  const Slotted: React.FC<{ look?: 'fill' | 'underline' }> = ({ look }) => {
    const [key, setKey] = useState('overview');
    const current = TABS.find((tab) => tab.key === key);
    return (
      <>
        <SubTabs
          id={ID}
          label={T.label}
          tabs={TABS}
          current={current}
          onOpen={(tab) => setKey(tab.key)}
          look={look}
          trailing={(tab) => <button type="button">{`More ${tab.title}`}</button>}
          end={<button type="button">{T.add}</button>}
        />
        <div id={`${ID}-tabpanel`} role="tabpanel" aria-labelledby={current ? subTabId(ID, current) : undefined}>
          {current?.title}
        </div>
      </>
    );
  };
  const slotOf = (title: string) => screen.getByRole('button', { name: `More ${title}` }).parentElement!;
  const row = () => document.querySelector<HTMLElement>('[data-sdk-part="sub-tabs-row"]')!;

  it('keeps every rule of the WAI-ARIA tabs pattern with a trailing control per tab and an end control', async () => {
    render(<Slotted look="underline" />);
    const list = screen.getByRole('tablist', { name: T.label });
    const report = await checkPattern(list, 'tabs', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    // The tablist holds tabs only; the trailing and end controls are its siblings.
    expect(list.querySelectorAll('button:not([role="tab"])')).toHaveLength(0);
    const more = screen.getByRole('button', { name: `More ${T.agents}` });
    expect(list.contains(more)).toBe(false);
    expect(list.contains(screen.getByRole('button', { name: T.add }))).toBe(false);
  });

  it('gives the tablist a real box: a subgrid over the tab columns, never `display: contents`', () => {
    render(<Slotted look="underline" />);
    const list = screen.getByRole('tablist', { name: T.label });
    const FIX = 'the tablist must lay out as a box (rendered strip measured 0x0 with `contents`, coordinator 2026-12-04)';
    expect(list.className.split(/\s+/), FIX).not.toContain('contents');
    expect(list.className.split(/\s+/)).toEqual(expect.arrayContaining(['grid', 'grid-cols-subgrid']));
    expect(list.style.gridColumn).toBe(`1 / span ${TABS.length}`);
    expect(row().style.gridTemplateColumns).toBe(`repeat(${TABS.length + 1}, max-content)`);
  });

  it('keeps room in the scroll row for the focus ring of the controls beside the tabs, and rounds the tab ring (UI review finding 4)', () => {
    render(<Slotted look="underline" />);
    // The scroll row clips its overflow: 4px above and below (taken back by a negative margin) fit a 2px ring 2px out.
    const scroll = row().parentElement!.parentElement!;
    expect(getComputedStyle(scroll).overflowX === 'auto' || scroll.className.includes('overflow-x-auto')).toBe(true);
    expect(scroll.className.split(/\s+/)).toEqual(expect.arrayContaining(['-my-1', 'py-1']));
    // The tab's keyboard ring follows its pill's corners.
    const tab = screen.getByRole('tab', { name: T.agents });
    expect(tab.className.split(/\s+/)).toEqual(expect.arrayContaining(['rounded-medium', 'before:rounded-medium']));
  });

  it('puts each trailing control in its tab’s column at the label’s end, and the end control in the last column', () => {
    render(<Slotted />);
    TABS.forEach((tab, i) => {
      const slot = slotOf(tab.title);
      expect(slot.style.gridColumn, tab.key).toBe(String(i + 1));
      expect(slot.style.gridRow, tab.key).toBe('1');
      // End-aligned in the column and 32px past it, filling the 32px column gap: the 36px control starts 8px after the
      // label (inside the tab's 12px end padding), so its hover circle never touches the label.
      expect(slot.className.split(/\s+/)).toEqual(expect.arrayContaining(['justify-self-end', '-me-8']));
      expect(slot.className.split(/\s+/)).not.toContain('-me-6');
    });
    expect(row().className.split(/\s+/)).toContain('gap-x-8');
    const end = screen.getByRole('button', { name: T.add }).parentElement!;
    expect(end.style.gridColumn).toBe(String(TABS.length + 1));
  });

  it('rests every trailing control hidden, takes no room for it, and reveals it on hover without moving a label', () => {
    render(<Slotted look="underline" />);
    const slot = slotOf(T.costs);
    const before = tabs().map((t) => `${t.className}|${t.style.cssText}`);
    expect(screen.getAllByRole('button').filter((b) => b.closest('[data-sdk-part="sub-tabs-trailing"]')?.hasAttribute('data-shown'))).toEqual([]);
    expect(slot.className.split(/\s+/)).toContain('opacity-0');
    fireEvent.pointerEnter(tabs()[2]);
    expect(slot.hasAttribute('data-shown')).toBe(true);
    expect(slot.className.split(/\s+/)).toContain('data-[shown]:opacity-100');
    // Only the opacity changes: the control is placed in its column at rest too, and the tabs keep their classes,
    // except the hovered tab's state layer (`data-hot`), which is paint.
    expect(slot.className).not.toMatch(/(?:^|\s)(?:hidden|w-0|invisible)(?:\s|$)/);
    expect(tabs().map((t) => `${t.className}|${t.style.cssText}`)).toEqual(before);
    expect(tabs()[2].hasAttribute('data-hot')).toBe(true);
    // A hidden control is inert (no press, no Tab stop); the shown one is live.
    expect(slot.inert || slot.hasAttribute('inert')).toBe(false);
    expect(slotOf(T.agents).hasAttribute('inert')).toBe(true);
    fireEvent.pointerLeave(row());
    expect(slot.hasAttribute('data-shown')).toBe(false);
    expect(tabs()[2].hasAttribute('data-hot')).toBe(false);
  });

  it('reveals the control of the tab that takes keyboard focus, and not after a plain focus', async () => {
    render(<Slotted look="underline" />);
    // No key pressed lately (earlier tests pressed keys): this focus is a pointer's or a script's.
    resetInputTracking();
    act(() => tabs()[0].focus());
    expect(slotOf(T.overview).hasAttribute('data-shown'), 'a programmatic or pointer focus reveals nothing').toBe(false);
    await press(document, 'ArrowRight', run);
    expect(document.activeElement).toBe(tabs()[1]);
    expect(slotOf(T.agents).hasAttribute('data-shown')).toBe(true);
    expect(slotOf(T.overview).hasAttribute('data-shown')).toBe(false);
    // Focus inside the control keeps it shown, whatever the pointer does.
    act(() => screen.getByRole('button', { name: `More ${T.agents}` }).focus());
    fireEvent.pointerEnter(tabs()[3]);
    expect(slotOf(T.agents).hasAttribute('data-shown')).toBe(true);
    expect(slotOf(T.alerts).hasAttribute('data-shown')).toBe(true);
    fireEvent.pointerLeave(row());
    act(() => (document.activeElement as HTMLElement).blur());
    expect(slotOf(T.agents).hasAttribute('data-shown')).toBe(false);
  });

  it('takes Tab from a tab to that tab’s own control, then past the strip to the end control', async () => {
    render(<Slotted look="underline" />);
    act(() => tabs()[0].focus());
    await press(document, 'ArrowRight', run);
    await press(document, 'ArrowRight', run);
    expect(document.activeElement).toBe(tabs()[2]);
    await press(document, 'Tab', run);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: `More ${T.costs}` }));
    expect(slotOf(T.costs).hasAttribute('data-shown')).toBe(true);
    await press(document, 'Tab', run);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: T.add }));
    expect(slotOf(T.costs).hasAttribute('data-shown')).toBe(false);
    await press(document, 'Shift+Tab', run);
    expect(document.activeElement?.id || document.activeElement?.textContent).toBe(tabs()[2].id);
  });

  it('keeps the control live while focus moves from its tab to it, and while its menu holds focus', async () => {
    render(<Slotted look="underline" />);
    act(() => tabs()[0].focus());
    await press(document, 'ArrowRight', run);
    expect(document.activeElement).toBe(tabs()[1]);
    const more = screen.getByRole('button', { name: `More ${T.agents}` });
    // A browser blurs the tab before it focuses the control: the control must not turn inert in between, or focus falls
    // to the page (Tab from the Manager tab landed on <body>).
    fireEvent.blur(tabs()[1], { relatedTarget: more });
    expect(slotOf(T.agents).hasAttribute('inert')).toBe(false);
    expect(slotOf(T.agents).hasAttribute('data-shown')).toBe(true);
    // The control opened its menu and the menu took focus: the control stays live, so the menu can hand focus back.
    act(() => more.focus());
    more.setAttribute('aria-expanded', 'true');
    fireEvent.blur(more, { relatedTarget: document.body });
    expect(slotOf(T.agents).hasAttribute('inert')).toBe(false);
    // Once the menu is closed, leaving the control hides it again.
    more.setAttribute('aria-expanded', 'false');
    fireEvent.focus(more);
    fireEvent.blur(more, { relatedTarget: document.body });
    expect(slotOf(T.agents).hasAttribute('inert')).toBe(true);
  });

  it('marks each tab with its look and primary ink; the fill look stays the default', () => {
    const { unmount } = render(<Slotted />);
    expect(tabs().every((t) => t.getAttribute('data-look') === 'fill')).toBe(true);
    expect(tabs().every((t) => t.className.split(/\s+/).includes('text-ui-on-surface'))).toBe(true);
    expect(tabs().every((t) => !t.className.split(/\s+/).includes('text-ui-on-surface-variant'))).toBe(true);
    expect(tabs()[0].className).toContain('bg-ui-surface-dim');
    unmount();
    render(<Slotted look="underline" />);
    expect(tabs().every((t) => t.getAttribute('data-look') === 'underline')).toBe(true);
  });
});

// The underline look: plain labels, the open tab marked by an
// underline in ink. A selected mark only: no fill at rest, no underline on hover or focus, and no state changes the type.
describe('the underline look', () => {
  const Underlined: React.FC = () => {
    const [key, setKey] = useState('overview');
    return <SubTabs id={ID} label={T.label} tabs={TABS} current={TABS.find((t) => t.key === key)} onOpen={(t) => setKey(t.key)} look="underline" />;
  };
  const classes = (el: Element) => el.className.split(/\s+/).filter(Boolean);
  const MARK = 'after:bg-ui-on-surface';

  it('draws plain labels in primary ink with no fill, and the ink underline under the open tab only', () => {
    render(<Underlined />);
    for (const t of tabs()) {
      expect(classes(t).some((c) => /^bg-/.test(c)), t.id).toBe(false);
      expect(classes(t).includes(MARK), t.id).toBe(t.getAttribute('aria-selected') === 'true');
      expect(classes(t), t.id).toContain('text-ui-on-surface');
      expect(classes(t), t.id).not.toContain('text-ui-on-surface-variant');
    }
    expect(classes(tabs()[0])).toEqual(expect.arrayContaining(['text-ui-on-surface', 'after:h-0.5', 'after:inset-x-3', 'after:bottom-0']));
  });

  it('moves the underline with the open tab, and changes only the mark, never the ink or type', () => {
    render(<Underlined />);
    const typeOf = (el: Element) => classes(el).filter((c) => !/^after:/.test(c));
    const rest = typeOf(tabs()[1]);
    fireEvent.click(tabs()[1]);
    expect(classes(tabs()[1])).toContain(MARK);
    expect(classes(tabs()[0])).not.toContain(MARK);
    // Same classes in both states except the mark: every tab keeps primary ink and its type, so its width.
    expect(typeOf(tabs()[1])).toEqual(rest);
    expect(typeOf(tabs()[0])).toEqual(rest);
    expect(classes(tabs()[1]).some((c) => /font-|emphasized|tracking-/.test(c))).toBe(false);
  });

  it('never underlines on hover or focus: hover and focus paint the state layer', () => {
    render(<Underlined />);
    for (const t of tabs()) {
      const states = classes(t).filter((c) => /^(?:hover|focus|focus-visible|active|data-\[hot\]|group-hover):/.test(c));
      expect(states.filter((c) => /underline|after:/.test(c)), t.id).toEqual([]);
    }
    expect(classes(tabs()[1])).toEqual(expect.arrayContaining(['data-[hot]:before:bg-ui-state-hover', 'active:before:bg-ui-state-pressed']));
  });
});

describe('the control after the text, at rest on the open tab, and a tab’s detail (Home view tabs; Phil, 2026-12-05)', () => {
  const Inline: React.FC<{ details?: Record<string, string> }> = ({ details = {} }) => {
    const [key, setKey] = useState('overview');
    const tabs = TABS.map((tab) => ({ ...tab, detail: details[tab.key] }));
    const current = tabs.find((tab) => tab.key === key);
    return (
      <SubTabs
        id={ID}
        label={T.label}
        tabs={tabs}
        current={current}
        onOpen={(tab) => setKey(tab.key)}
        look="underline"
        trailing={(tab) => <button type="button">{`More ${tab.title}`}</button>}
        trailingAt="label"
        trailingAtRest={(tab) => tab.key === key}
        end={<button type="button">{T.add}</button>}
      />
    );
  };
  const slotOf = (title: string) => screen.getByRole('button', { name: `More ${title}` }).parentElement!;
  const cls = (el: Element) => el.className.split(/\s+/);
  const row = () => document.querySelector<HTMLElement>('[data-sdk-part="sub-tabs-row"]')!;

  it('puts the control over the tab’s end padding, right after the text, and ends the pill 12px past it', () => {
    render(<Inline />);
    for (const tab of screen.getAllByRole('tab')) {
      expect(cls(tab)).toContain('before:-end-2.5');
      // The tab's keyboard ring follows the pill, around the control too, so it never cuts through the glyph.
      expect(cls(tab)).toEqual(expect.arrayContaining(['focus-visible:before:outline', 'focus-visible:before:outline-2']));
      expect(cls(tab)).not.toContain('focus-visible:outline');
    }
    expect(cls(slotOf(T.agents))).toEqual(expect.arrayContaining(['justify-self-end', '-me-1.5']));
    expect(cls(slotOf(T.agents))).not.toContain('-me-8');
  });

  it('shows the open tab’s control at rest, live, and moves it with the open tab; the others rest hidden and inert', () => {
    render(<Inline />);
    const first = TABS[0].title;
    expect(slotOf(first).hasAttribute('data-shown')).toBe(true);
    expect(slotOf(first).hasAttribute('inert')).toBe(false);
    expect(slotOf(T.agents).hasAttribute('data-shown')).toBe(false);
    expect(slotOf(T.agents).hasAttribute('inert')).toBe(true);
    fireEvent.click(screen.getAllByRole('tab')[1]);
    expect(slotOf(T.agents).hasAttribute('data-at-rest')).toBe(true);
    expect(slotOf(first).hasAttribute('data-shown')).toBe(false);
  });

  it('lights and shows the pair only for the pointer or keyboard focus: focus a press left behind keeps the control live', () => {
    render(<Inline />);
    resetInputTracking();
    const more = screen.getByRole('button', { name: `More ${T.agents}` });
    // A pointer on the tab lights it and shows its control.
    fireEvent.pointerEnter(screen.getAllByRole('tab')[1]);
    act(() => more.focus());
    fireEvent.pointerLeave(row());
    // The pointer left: no lit pill and no shown glyph, but the focused control stays live (never inert under focus).
    expect(screen.getAllByRole('tab')[1].hasAttribute('data-hot')).toBe(false);
    expect(slotOf(T.agents).hasAttribute('data-shown')).toBe(false);
    expect(slotOf(T.agents).hasAttribute('inert')).toBe(false);
    // Keyboard focus inside shows it (`:focus-visible`), not any focus.
    expect(cls(slotOf(T.agents))).toContain('has-[:focus-visible]:opacity-100');
    expect(cls(slotOf(T.agents))).not.toContain('focus-within:opacity-100');
    act(() => more.blur());
    expect(slotOf(T.agents).hasAttribute('inert')).toBe(true);
  });

  it('draws a tab’s detail after its title in muted ink, the same type, and names the tab "<title>, <detail>"', () => {
    render(<Inline details={{ [TABS[1].key]: 'Production' }} />);
    const tab = screen.getByRole('tab', { name: `${T.agents}, Production` });
    const detail = tab.querySelector('[data-sdk-part="sub-tabs-detail"]')!;
    expect(detail.textContent).toBe('Production');
    expect(cls(detail)).toEqual(['text-ui-on-surface-variant']);
    // The underline is the tab's own mark, so it runs under the title and the detail.
    fireEvent.click(tab);
    expect(cls(tab)).toContain('after:inset-x-3');
    expect(tab.contains(detail)).toBe(true);
  });
});

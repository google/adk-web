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

// checkPattern's popup rule sets (dialog, alertdialog, tooltip, hovercard, menubar): every rule passes on the gallery
// demos built on createPopup, and named rules fail on hand-rolled copies that break them.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { resetHoverForTests } from '../../core/popups/hover.ts';
import { DialogDemo } from '../../gallery/demos/dialog.demo.tsx';
import { HoverCardDemo } from '../../gallery/demos/hoverCard.demo.tsx';
import { PopoverDemo } from '../../gallery/demos/popover.demo.tsx';
import { TooltipDemo } from '../../gallery/demos/tooltip.demo.tsx';
import { checkPattern, supportedPatterns } from '../checkPattern.ts';
import { formatReport, type PatternReport } from '../engine.ts';
import { press } from '../input.ts';

const run = (step: () => Promise<void>) => act(step);

beforeEach(() => resetHoverForTests());
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
});

const demo = (name: string) => document.querySelector(`[data-demo="${name}"]`) as HTMLElement;
const failedIds = (report: PatternReport) => report.failures.map((result) => result.id);
const ids = (report: PatternReport) => report.results.map((result) => result.id);

async function openWithEnter(trigger: HTMLElement) {
  await act(async () => trigger.focus());
  await press(document, 'Enter', run);
}

describe('popup rule sets', () => {
  it('are registered by their files', () => {
    expect(supportedPatterns()).toEqual(expect.arrayContaining(['dialog', 'alertdialog', 'tooltip', 'hovercard', 'menubar']));
  });
});

describe('checkPattern("dialog")', () => {
  it('passes every rule on the dialogPreset demo', async () => {
    render(<DialogDemo />);
    const trigger = demo('dialog-trigger');
    await openWithEnter(trigger);
    const report = await checkPattern(document.body, 'dialog', { run, trigger });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(ids(report)).toEqual([
      'dialog/open',
      'dialog/name',
      'dialog/aria-modal',
      'dialog/references',
      'dialog/focus-inside',
      'dialog/page-inert',
      'dialog/tab-wraps',
      'dialog/escape-closes',
      'dialog/focus-kept',
    ]);
  });

  it('names the rules a hand-rolled dialog breaks: no name, no aria-modal, focus outside, a live page, Tab escapes, Escape does nothing', async () => {
    document.body.innerHTML = `
      <button id="opener" aria-controls="dlg">Open</button>
      <div id="dlg" role="dialog"><button>One</button><button>Two</button></div>
      <button id="after">After</button>`;
    const trigger = document.getElementById('opener') as HTMLElement;
    trigger.focus();
    const report = await checkPattern(document.body, 'dialog', { run, trigger });
    expect(failedIds(report)).toEqual(expect.arrayContaining(['dialog/name', 'dialog/aria-modal', 'dialog/focus-inside', 'dialog/page-inert', 'dialog/escape-closes']));
    // Tab escaping needs focus inside first.
    (document.querySelector('#dlg button') as HTMLElement).focus();
    const second = await checkPattern(document.body, 'dialog', { run, trigger });
    expect(failedIds(second)).toContain('dialog/tab-wraps');
  });
});

describe('checkPattern("alertdialog")', () => {
  it('passes every rule on the alertDialogPreset demo', async () => {
    render(<DialogDemo />);
    const trigger = demo('alert-trigger');
    await openWithEnter(trigger);
    // The least destructive answer takes focus first.
    expect(document.activeElement?.textContent).toBe('Cancel');
    const report = await checkPattern(document.body, 'alertdialog', { run, trigger });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(ids(report)).toContain('alertdialog/description');
  });

  it('fails a modal alert dialog with no description', async () => {
    document.body.innerHTML = `
      <main inert><button id="opener" aria-controls="alert">Delete</button></main>
      <div id="alert" role="alertdialog" aria-modal="true" aria-labelledby="t"><h2 id="t">Delete?</h2><button>Cancel</button></div>`;
    (document.querySelector('#alert button') as HTMLElement).focus();
    const report = await checkPattern(document.body, 'alertdialog', { run, trigger: document.getElementById('opener'), skip: ['alertdialog/escape-closes'] });
    expect(failedIds(report)).toEqual(['alertdialog/description']);
  });
});

describe('checkPattern("tooltip")', () => {
  // The product chose its tooltip canon over WCAG 1.4.13 hoverable: a plain
  // tip takes no pointer and leaves with the pointer, so `tooltip/hoverable` fails by design and is left out here.
  it('passes every rule but hoverable on the tooltipPreset demo, and hoverable fails by design', async () => {
    render(<TooltipDemo />);
    const full = await checkPattern(demo('tip-pin'), 'tooltip', { run });
    expect(failedIds(full)).toEqual(['tooltip/hoverable']);
    cleanup();
    resetHoverForTests();
    render(<TooltipDemo />);
    const report = await checkPattern(demo('tip-pin'), 'tooltip', { run, skip: ['tooltip/hoverable'] });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(ids(report)).toEqual([
      'tooltip/trigger',
      'tooltip/closed-at-rest',
      'tooltip/focus-opens',
      'tooltip/describes',
      'tooltip/not-hidden',
      'tooltip/no-focusable-content',
      'tooltip/persistent',
      'tooltip/escape-dismisses',
      'tooltip/hover-opens',
      'tooltip/hoverable',
      'tooltip/leave-closes',
      'tooltip/focus-kept',
    ]);
  });

  it("fails today's kit-style tooltip: pointer-events none, closes on leave, Escape does nothing", async () => {
    document.body.innerHTML = '<button id="t">Pin</button>';
    const trigger = document.getElementById('t') as HTMLElement;
    let tip: HTMLElement | null = null;
    const show = () => {
      if (tip) return;
      tip = document.createElement('div');
      tip.id = 'tip';
      tip.setAttribute('role', 'tooltip');
      tip.style.pointerEvents = 'none';
      tip.textContent = 'Keeps it at the top';
      document.body.append(tip);
      trigger.setAttribute('aria-describedby', 'tip');
    };
    const hide = () => {
      tip?.remove();
      tip = null;
      trigger.removeAttribute('aria-describedby');
    };
    trigger.addEventListener('focus', show);
    trigger.addEventListener('blur', hide);
    trigger.addEventListener('pointerenter', show);
    trigger.addEventListener('pointerleave', hide);
    const report = await checkPattern(trigger, 'tooltip', { run });
    expect(failedIds(report)).toEqual(expect.arrayContaining(['tooltip/escape-dismisses', 'tooltip/hoverable']));
    expect(failedIds(report)).not.toContain('tooltip/focus-opens');
  });
});

describe('checkPattern("hovercard")', () => {
  it('passes every rule on the hoverCardPreset demo', async () => {
    render(<HoverCardDemo />);
    const report = await checkPattern(demo('card-pass'), 'hovercard', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(ids(report)).toEqual([
      'hovercard/trigger',
      'hovercard/focus-opens',
      'hovercard/exposed',
      'hovercard/role-name',
      'hovercard/trigger-link',
      'hovercard/references',
      'hovercard/tab-enters',
      'hovercard/escape-closes',
      'hovercard/tab-out-closes',
      'hovercard/hover-opens',
      'hovercard/hoverable',
      'hovercard/leave-closes',
      'hovercard/focus-kept',
    ]);
  });

  it("fails today's kit-style hover card: aria-hidden, no role or name, Escape and leaving do nothing", async () => {
    document.body.innerHTML = '<button id="t">Pass rate</button><button id="next">Next</button>';
    const trigger = document.getElementById('t') as HTMLElement;
    let card: HTMLElement | null = null;
    const show = () => {
      if (card) return;
      card = document.createElement('div');
      card.id = 'card';
      card.setAttribute('aria-hidden', 'true');
      card.setAttribute('data-hovercard', '');
      card.innerHTML = '<p>Runs that met every check.</p><button>Open runs</button>';
      document.body.append(card);
      trigger.setAttribute('aria-details', 'card');
    };
    trigger.addEventListener('focus', show);
    trigger.addEventListener('pointerenter', show);
    const report = await checkPattern(trigger, 'hovercard', { run });
    expect(failedIds(report)).toEqual(expect.arrayContaining(['hovercard/exposed', 'hovercard/role-name', 'hovercard/escape-closes', 'hovercard/leave-closes']));
    // Its card is appended after the next control, so Tab from the trigger never reaches the card's button. (Whether
    // the rule fails or finds no control depends on whether `aria-hidden` counts as unfocusable; it never passes.)
    expect(report.results.find((result) => result.id === 'hovercard/tab-enters')?.status).not.toBe('pass');
  });
});

// The demos are what a developer's agent copies, so each follows the product canon: no close X on
// a dialog, the float glow on its panel, a plain tip with no pointer, and a hover card built from the kit's one
// header, body and foot.
describe('the popup demos follow the canon', () => {
  it('the dialogs draw no close X and carry the float glow', async () => {
    render(<DialogDemo />);
    for (const [trigger, content] of [
      ['dialog-trigger', 'dialog'],
      ['alert-trigger', 'alertdialog'],
    ] as const) {
      await openWithEnter(demo(trigger));
      const panel = demo(content);
      const closeX = [...panel.querySelectorAll('button')].filter(
        (button) => /^close$/i.test(button.getAttribute('aria-label') ?? '') || /^close$/i.test(button.textContent?.trim() ?? ''),
      );
      expect(closeX).toEqual([]);
      expect(panel.className.split(/\s+/)).toContain('shadow-ui-1');
      await press(document, 'Escape', run);
      await act(async () => new Promise((resolve) => setTimeout(resolve, 40)));
    }
  });

  it('the tooltip takes no pointer, and the hover card uses the kit header, body and foot', async () => {
    render(
      <>
        <TooltipDemo />
        <HoverCardDemo />
      </>,
    );
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', bubbles: true }));
      demo('tip-pin').focus();
    });
    expect(demo('tip-pin-content').style.pointerEvents).toBe('none');
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', bubbles: true }));
      demo('card-pass').focus();
    });
    const card = demo('card-pass-content');
    expect(card.querySelector('[data-hover-header]')).not.toBeNull();
    expect(card.querySelector('[data-hover-body]')).not.toBeNull();
    expect(card.querySelectorAll('[data-hover-foot] [data-hover-action]').length).toBeLessThanOrEqual(2);
  });
});

describe('checkPattern("menubar")', () => {
  it('passes every rule on the menubar in the popover demo', async () => {
    render(<PopoverDemo />);
    const report = await checkPattern(demo('menubar'), 'menubar', { run });
    expect(report.failures, formatReport(report)).toEqual([]);
    expect(ids(report)).toEqual([
      'menubar/present',
      'menubar/name',
      'menubar/items',
      'menubar/references',
      'menubar/one-tab-stop',
      'menubar/arrow-keys',
      'menubar/home-end',
      'menubar/haspopup',
      'menubar/down-opens',
      'menubar/escape-closes',
      'menubar/focus-kept',
    ]);
  });

  it('fails a row of buttons dressed as a menubar: no name, every item a Tab stop, no arrows, no menus', async () => {
    document.body.innerHTML = `
      <div role="menubar" id="bar">
        <button role="menuitem">File</button><button role="menuitem">Edit</button><button role="menuitem" aria-haspopup="menu">View</button>
      </div>`;
    const report = await checkPattern(document.getElementById('bar') as HTMLElement, 'menubar', { run });
    expect(failedIds(report)).toEqual(expect.arrayContaining(['menubar/name', 'menubar/one-tab-stop', 'menubar/arrow-keys', 'menubar/haspopup']));
  });
});

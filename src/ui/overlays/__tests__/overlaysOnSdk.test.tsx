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

// The kit Dialog, Sheet and the dialogs under `dialogs/` on the SDK popup: the SDK's own pattern
// checks pass on each, the popup core's three blockers hold on the migrated owners (author
// labels kept, focus return for a controlled `open`, stacked modals), and the owner's rules hold: no close
// X and the float shadow, Cancel first in a destructive confirm, the rendered footer rule, focus return when a
// caller unmounts an open dialog, and the scroll lock.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { checkPattern } from '../../../sdk/testing/checkPattern.ts';
import { formatReport } from '../../../sdk/testing/engine.ts';
import { press } from '../../../sdk/testing/input.ts';
import { resetHoverForTests } from '../../../sdk/core/popups/hover.ts';
import { Button } from '../../foundation/Button.tsx';
import { Dialog } from '../Dialog.tsx';
import { Sheet } from '../Sheet.tsx';
import { dialogFooterFaults } from '../dialogFooter.ts';
import { DeleteConfirmDialog } from '../dialogs/DeleteConfirmDialog.tsx';
import { RenameDialog } from '../dialogs/RenameDialog.tsx';
import { Menu } from '../../menu/Menu.tsx';
import { MenuItem } from '../../menu/MenuItem.tsx';
import { Tooltip } from '../../tooltip/Tooltip.tsx';
import { ThemeProvider } from '../../../contexts/ThemeContext.tsx';

const run = (step: () => Promise<void>) => act(step);
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

beforeEach(() => resetHoverForTests());
afterEach(async () => {
  cleanup();
  await wait(20);
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
});

// Test fixtures, not product copy.
const T = { open: 'Open', title: 'Title', body: 'Body', one: 'One', two: 'Two', save: 'Save', cancel: 'Cancel', del: 'Delete', name: 'Name', inner: 'Inner', field: 'Field' };

type Overlay = (props: { open: boolean; onClose: () => void }) => React.ReactElement;

/** A trigger and the overlay it opens, controlled by state. */
const Harness: React.FC<{ overlay: Overlay }> = ({ overlay }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-t="" onClick={() => setOpen(true)}>
        {T.open}
      </button>
      {overlay({ open, onClose: () => setOpen(false) })}
    </>
  );
};

async function openIt(overlay: Overlay) {
  render(<Harness overlay={overlay} />);
  const trigger = document.querySelector<HTMLElement>('[data-t]')!;
  await act(async () => trigger.focus());
  await press(document, 'Enter', run);
  await wait(30);
  return trigger;
}

const basic: Overlay = ({ open, onClose }) => (
  <Dialog open={open} onClose={onClose} title={T.title} animation="fade" actions={<Button variant="on-surface" size="ui-small" onClick={onClose}>{T.cancel}</Button>}>
    <button type="button">{T.one}</button>
    <button type="button">{T.two}</button>
  </Dialog>
);
const scale: Overlay = ({ open, onClose }) => (
  <Dialog open={open} onClose={onClose} title={T.title}>
    <button type="button">{T.one}</button>
    <button type="button">{T.two}</button>
  </Dialog>
);
const sheet: Overlay = ({ open, onClose }) => (
  <Sheet open={open} onClose={onClose} title={T.title} footer={<Button variant="tonal-dialog" size="ui-small" onClick={onClose}>{T.save}</Button>}>
    <button type="button">{T.one}</button>
  </Sheet>
);
const rename: Overlay = ({ open, onClose }) => <RenameDialog open={open} onClose={onClose} currentName={T.name} onRename={() => {}} animation="fade" />;
const remove: Overlay = ({ open, onClose }) => <DeleteConfirmDialog open={open} onClose={onClose} onConfirm={() => {}} animation="fade" />;

describe('gate 1: the SDK pattern checks pass on the migrated overlays', () => {
  const dialogs: [string, Overlay][] = [
    ['Dialog (fade)', basic],
    ['Dialog (scale)', scale],
    ['Sheet', sheet],
    ['RenameDialog', rename],
  ];
  for (const [name, overlay] of dialogs) {
    it(`checkPattern('dialog'): ${name}`, async () => {
      const trigger = await openIt(overlay);
      const report = await checkPattern(document.body, 'dialog', { run, trigger });
      expect(report.failures, formatReport(report)).toEqual([]);
      expect(report.results.length).toBeGreaterThanOrEqual(8);
    });
  }

  it("checkPattern('alertdialog'): DeleteConfirmDialog", async () => {
    const trigger = await openIt(remove);
    const report = await checkPattern(document.body, 'alertdialog', { run, trigger });
    expect(report.failures, formatReport(report)).toEqual([]);
  });
});

describe('the wave 2 popup blockers on the migrated owners', () => {
  it("XG-01: a caller's aria-labelledby is kept (Sheet ariaLabelledBy, a Dialog's titleId as FormDialog passes it)", async () => {
    render(
      <>
        <h2 id="caller-title">{T.title}</h2>
        <Sheet open onClose={() => {}} ariaLabelledBy="caller-title">
          <button type="button">{T.one}</button>
        </Sheet>
        <Dialog open onClose={() => {}} title={T.title} hideHeader fullWidthContent titleId="caller-dialog-title">
          <h2 id="caller-dialog-title">{T.title}</h2>
        </Dialog>
      </>,
    );
    await wait(30);
    const sheetPanel = document.querySelector('[data-ui-sheet]')!;
    expect(sheetPanel.getAttribute('aria-labelledby')).toBe('caller-title');
    const dialogPanel = [...document.querySelectorAll('[role=dialog]')].find((el) => !el.hasAttribute('data-ui-sheet'))!;
    expect(dialogPanel.getAttribute('aria-labelledby')).toBe('caller-dialog-title');
  });

  it('XG-02: a controlled Dialog and Sheet closed by the app (no key) return focus to what opened them', async () => {
    for (const overlay of [basic, sheet]) {
      const trigger = await openIt(overlay);
      expect(document.querySelector('[role=dialog]')!.contains(document.activeElement)).toBe(true);
      // The app closes it: the footer's own button sets `open` false.
      const close = [...document.querySelectorAll<HTMLElement>('[role=dialog] footer button')][0];
      if (close) await act(async () => close.click());
      else await press(document, 'Escape', run);
      await wait(400);
      expect(document.activeElement).toBe(trigger);
      cleanup();
      document.body.innerHTML = '';
    }
  });

  it('XG-03: a dialog over a sheet holds the page alone; each Escape closes the top one and focus walks back', async () => {
    const Stack: React.FC = () => {
      const [s, setS] = useState(false);
      const [d, setD] = useState(false);
      return (
        <>
          <button type="button" data-open-sheet="" onClick={() => setS(true)}>{T.open}</button>
          <Sheet open={s} onClose={() => setS(false)} title={T.title}>
            <button type="button" data-open-dialog="" onClick={() => setD(true)}>{T.inner}</button>
          </Sheet>
          <Dialog open={d} onClose={() => setD(false)} title={T.title}>
            <button type="button" data-in-dialog="">{T.one}</button>
          </Dialog>
        </>
      );
    };
    render(<Stack />);
    const openSheet = document.querySelector<HTMLElement>('[data-open-sheet]')!;
    await act(async () => openSheet.focus());
    await press(document, 'Enter', run);
    await wait(30);
    const openDialog = document.querySelector<HTMLElement>('[data-open-dialog]')!;
    await act(async () => openDialog.focus());
    await press(document, 'Enter', run);
    await wait(30);
    const sheetPanel = document.querySelector<HTMLElement>('[data-ui-sheet]')!;
    const dialogPanel = document.querySelector<HTMLElement>('[data-in-dialog]')!.closest<HTMLElement>('[role=dialog]')!;
    // The top modal is live and holds focus; the sheet under it is inert with the page. Neither marks the other back.
    expect(dialogPanel.closest('[inert]')).toBeNull();
    expect(sheetPanel.closest('[inert]')).not.toBeNull();
    expect(dialogPanel.contains(document.activeElement)).toBe(true);
    await press(document, 'Escape', run);
    await wait(400);
    expect(document.querySelector('[data-in-dialog]')).toBeNull();
    expect(sheetPanel.isConnected).toBe(true);
    expect(sheetPanel.closest('[inert]')).toBeNull();
    expect(document.activeElement).toBe(openDialog);
    await press(document, 'Escape', run);
    await wait(700);
    expect(document.querySelector('[data-ui-sheet]')).toBeNull();
    expect(document.activeElement).toBe(openSheet);
  });
});

describe('mixed cases', () => {
  it('a dialog opened from a menu row: the menu closes, the dialog holds the page, Escape closes it and focus goes back to the menu trigger', async () => {
    const FromMenu: React.FC = () => {
      const [anchor, setAnchor] = useState<HTMLElement | null>(null);
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" data-menu-t="" onClick={(e) => setAnchor(e.currentTarget)}>{T.open}</button>
          <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
            <MenuItem headline={T.del} onClick={() => { setAnchor(null); setOpen(true); }} />
          </Menu>
          <Dialog open={open} onClose={() => setOpen(false)} title={T.title} animation="fade">
            <button type="button" data-in-dialog="">{T.one}</button>
          </Dialog>
        </>
      );
    };
    render(<FromMenu />);
    const trigger = document.querySelector<HTMLElement>('[data-menu-t]')!;
    await act(async () => trigger.focus());
    await press(document, 'Enter', run);
    await wait(30);
    await press(document, 'Enter', run);
    await wait(300);
    expect(screen.queryByRole('menu')).toBeNull();
    const panel = document.querySelector('[data-in-dialog]')!.closest('[role=dialog]')!;
    expect(panel.contains(document.activeElement)).toBe(true);
    expect(trigger.closest('[inert]')).not.toBeNull();
    await press(document, 'Escape', run);
    await wait(300);
    expect(document.querySelector('[data-in-dialog]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  // The kit Tooltip is not an SDK layer yet (its own window Escape listener): one Escape closes the tip and the dialog
  // together, as before the move. The tip shows over the modal and stays live.
  it('a tooltip in a dialog: its trigger shows it above the modal, live', async () => {
    render(
      <ThemeProvider>
        <Dialog open onClose={() => {}} title={T.title}>
          <Tooltip content={T.body}>
            <button type="button" data-tip-t="">{T.one}</button>
          </Tooltip>
        </Dialog>
      </ThemeProvider>,
    );
    await wait(30);
    const tipTrigger = document.querySelector<HTMLElement>('[data-tip-t]')!;
    // The kit Tooltip opens on mouseenter (its own tests drive it so).
    fireEvent.mouseEnter(tipTrigger);
    const tip = document.querySelector('[role=tooltip]');
    expect(tip).not.toBeNull();
    expect(tip!.closest('[inert]')).toBeNull();
  });
});

describe('the dialog owner', () => {
  it('draws no close X on a basic or left-aligned dialog, whatever hideCloseButton says, and floats with the dialog shadow (F-04)', async () => {
    render(
      <>
        <Dialog open onClose={() => {}} title={T.title} hideCloseButton={false}>{T.body}</Dialog>
        <Dialog open onClose={() => {}} title={T.title} variant="left-aligned" animation="fade">{T.body}</Dialog>
      </>,
    );
    await wait(30);
    const panels = [...document.querySelectorAll<HTMLElement>('[role=dialog]')];
    expect(panels).toHaveLength(2);
    for (const panel of panels) {
      expect(panel.querySelectorAll('button')).toHaveLength(0);
      expect(panel.className.split(/\s+/)).toContain('shadow-ui-1');
    }
  });

  it('puts the first focus on Cancel in a destructive confirm, also over a call site that autofocuses the destructive button', async () => {
    const trigger = await openIt(remove);
    expect(trigger).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Cancel');
    cleanup();
    document.body.innerHTML = '';
    await openIt(({ open, onClose }) => (
      <Dialog
        open={open}
        onClose={onClose}
        title={T.title}
        animation="fade"
        actions={
          <>
            <Button variant="on-surface" size="ui-small" onClick={onClose}>{T.cancel}</Button>
            <Button variant="destructive" size="ui-small" autoFocus>{T.del}</Button>
          </>
        }
      >
        {T.body}
      </Dialog>
    ));
    expect(document.activeElement?.textContent).toBe(T.cancel);
  });

  it('keeps the first focus on the panel when nothing in the footer destroys', async () => {
    await openIt(basic);
    expect(document.activeElement?.getAttribute('role')).toBe('dialog');
  });

  it('reads the rendered footer: the kit dialogs pass, and a lone text action or a confirm before Cancel fails', async () => {
    for (const overlay of [rename, remove]) {
      await openIt(overlay);
      const panel = document.querySelector<HTMLElement>('[role=dialog],[role=alertdialog]')!;
      expect(dialogFooterFaults(panel), overlay.name).toEqual([]);
      cleanup();
      document.body.innerHTML = '';
    }
    render(
      <>
        <Dialog open onClose={() => {}} title={T.title} actions={<Button variant="on-surface" size="ui-small">{T.cancel}</Button>}>{T.body}</Dialog>
        <Dialog open onClose={() => {}} title={T.title} actions={<><Button variant="tonal-dialog" size="ui-small">{T.save}</Button><Button variant="on-surface" size="ui-default">{T.cancel}</Button></>}>{T.body}</Dialog>
      </>,
    );
    await wait(30);
    const [lone, flipped] = [...document.querySelectorAll<HTMLElement>('[role=dialog]')];
    expect(dialogFooterFaults(lone)).toEqual([`a lone "${T.cancel}" is not tonal`]);
    expect(dialogFooterFaults(flipped)).toEqual(expect.arrayContaining([`"${T.save}" is a confirm before the end of the footer`, `"${T.cancel}" is not 36px`]));
  });

  it('returns focus to the opener when a caller unmounts the dialog while it is open', async () => {
    const MountedWhileOpen: React.FC = () => {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" data-t="" onClick={() => setOpen(true)}>{T.open}</button>
          {open ? (
            <Dialog open onClose={() => setOpen(false)} title={T.title}>
              <button type="button">{T.one}</button>
            </Dialog>
          ) : null}
        </>
      );
    };
    render(<MountedWhileOpen />);
    const trigger = document.querySelector<HTMLElement>('[data-t]')!;
    await act(async () => trigger.focus());
    await press(document, 'Enter', run);
    await wait(30);
    expect(document.querySelector('[role=dialog]')!.contains(document.activeElement)).toBe(true);
    await press(document, 'Escape', run);
    await wait(30);
    expect(document.querySelector('[role=dialog]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('locks the page scroll while open, stops a wheel on the page scroller behind it, and puts both back on close', async () => {
    const Page: React.FC = () => {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <div data-scroller="" style={{ overflowY: 'auto', height: 100 }}>
            <button type="button" data-t="" onClick={() => setOpen(true)}>{T.open}</button>
          </div>
          <Dialog open={open} onClose={() => setOpen(false)} title={T.title}>
            <button type="button">{T.one}</button>
          </Dialog>
        </div>
      );
    };
    render(<Page />);
    const trigger = document.querySelector<HTMLElement>('[data-t]')!;
    await act(async () => trigger.focus());
    await press(document, 'Enter', run);
    await wait(30);
    expect(document.documentElement.style.overflow).toBe('hidden');
    const wheel = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
    document.querySelector('[data-scroller]')!.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    await press(document, 'Escape', run);
    await wait(400);
    expect(document.documentElement.style.overflow).toBe('');
    const after = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
    document.querySelector('[data-scroller]')!.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it('a press on the scrim closes a dialog, and an alert dialog stays', async () => {
    await openIt(basic);
    fireEvent.click(document.querySelector('[role=dialog]')!.parentElement!.previousElementSibling!);
    await wait(300);
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    document.body.innerHTML = '';
    await openIt(remove);
    fireEvent.click(document.querySelector('[role=alertdialog]')!.parentElement!.previousElementSibling!);
    await wait(300);
    expect(screen.queryByRole('alertdialog')).not.toBeNull();
  });
});

describe('one modal behavior', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const SRC = path.resolve(here, '../../..');
  const OWNED = [
    'ui/overlays/Dialog.tsx',
    'ui/overlays/Sheet.tsx',
    'ui/overlays/dialogs/DeleteConfirmDialog.tsx',
    'ui/overlays/dialogs/RenameDialog.tsx',
    'app/CompactShell.tsx',
    'features/ask/CommandBar.tsx',
    'features/onboarding/ModeOnboarding.tsx',
  ];
  // Code, not comments: a comment may name what the file no longer does.
  const code = (file: string) =>
    fs
      .readFileSync(path.join(SRC, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');

  it('no owned modal keeps a window or document key listener', () => {
    for (const file of OWNED) {
      expect(code(file), file).not.toMatch(/(window|document|ownerDocument)\.addEventListener\(\s*['"]key(down|up)['"]/);
    }
  });

  it('no owned modal keeps a hand-built Tab loop (a Tab key test that moves focus through a query of its controls)', () => {
    for (const file of OWNED) {
      const src = code(file);
      const tabTest = /key\s*[!=]==\s*['"]Tab['"]/.test(src);
      const loop = /querySelectorAll[^;]*(button|tabindex|a\[href\])/.test(src);
      expect(tabTest && loop, file).toBe(false);
    }
  });

  it('the guard sees the shape it bans', () => {
    const banned = "if (e.key !== 'Tab') return; const all = root.querySelectorAll('button, [tabindex]'); all[0].focus();";
    expect(/key\s*[!=]==\s*['"]Tab['"]/.test(banned) && /querySelectorAll[^;]*(button|tabindex|a\[href\])/.test(banned)).toBe(true);
    expect(/(window|document|ownerDocument)\.addEventListener\(\s*['"]key(down|up)['"]/.test("document.addEventListener('keydown', onKey);")).toBe(true);
  });
});

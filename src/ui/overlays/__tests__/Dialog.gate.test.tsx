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

import React, { useEffect, useRef, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Dialog } from '../Dialog.tsx';
import { Menu } from '../../menu/Menu.tsx';
import { MenuItem } from '../../menu/MenuItem.tsx';
import { CompactNavSheet, useCompactSheet } from '../../../app/CompactShell.tsx';

afterEach(cleanup);
const tab = (shiftKey = false) => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey });
const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
const settle = (ms = 400) => new Promise((r) => setTimeout(r, ms));

const T = 'Title';
const PICK = 'pick';
const A1 = 'a1';
const A2 = 'a2';
const OPEN_A = 'openA';
const NEXT = 'next';
const OPENER = 'opener';
const FIELD = 'field';

describe('Dialog focus gate cases', () => {
  it('Escape in a Menu inside a Dialog closes only the menu', async () => {
    function H() {
      const [open, setOpen] = useState(true);
      const [anchor, setAnchor] = useState<HTMLElement | null>(null);
      return (
        <Dialog open={open} onClose={() => setOpen(false)} title={T}>
          <button onClick={(e) => setAnchor(e.currentTarget)}>{PICK}</button>
          <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
            <MenuItem headline="one" />
          </Menu>
        </Dialog>
      );
    }
    render(<H />);
    fireEvent.click(await screen.findByText(PICK));
    await screen.findByRole('menu');
    escape();
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await settle();
    expect(screen.queryByText(PICK)).not.toBeNull();
  });

  it('Escape in a Dialog over the phone nav sheet leaves the sheet open', async () => {
    function Inner() {
      const sheet = useCompactSheet();
      const [d, setD] = useState(false);
      return (
        <>
          <button onClick={sheet.show}>menu</button>
          <CompactNavSheet sheet={sheet}>
            <button onClick={() => setD(true)}>cloud</button>
            <Dialog open={d} onClose={() => setD(false)} title={T}><button>inC</button></Dialog>
          </CompactNavSheet>
        </>
      );
    }
    render(<MemoryRouter><Inner /></MemoryRouter>);
    fireEvent.click(screen.getByText('menu'));
    const cloud = await screen.findByText('cloud');
    cloud.focus();
    fireEvent.click(cloud);
    await screen.findByText('inC');
    escape();
    await waitFor(() => expect(screen.queryByText('inC')).toBeNull());
    expect(screen.queryByText('cloud')).not.toBeNull();
  });

  it('keeps an autoFocus field when one dialog closes as another opens', async () => {
    function H() {
      const [step, setStep] = useState<'a' | 'b' | null>(null);
      return (
        <>
          <button onClick={() => setStep('a')}>{OPEN_A}</button>
          <Dialog animation="fade" open={step === 'a'} onClose={() => setStep(null)} title={T}><button onClick={() => setStep('b')}>{NEXT}</button></Dialog>
          <Dialog animation="fade" open={step === 'b'} onClose={() => setStep(null)} title={T}><input aria-label={FIELD} autoFocus /></Dialog>
        </>
      );
    }
    render(<H />);
    const openA = screen.getByText(OPEN_A);
    openA.focus();
    fireEvent.click(openA);
    const next = await screen.findByText(NEXT);
    next.focus();
    fireEvent.click(next);
    const input = await screen.findByLabelText(FIELD);
    await settle(100);
    expect(document.activeElement).toBe(input);
  });

  // The page behind a modal is inert until the close commits, so a caller moves focus out a frame after closing (as
  // ExtensionDialog and ExtensionsHubView do). Focus return then leaves it there.
  it('leaves focus where the caller put it when the dialog closes', async () => {
    function H() {
      const [open, setOpen] = useState(true);
      const ref = useRef<HTMLInputElement>(null);
      return (
        <>
          <input aria-label="target" ref={ref} />
          <Dialog open={open} onClose={() => setOpen(false)} title={T}>
            <button onClick={() => { setOpen(false); requestAnimationFrame(() => ref.current?.focus()); }}>save</button>
          </Dialog>
        </>
      );
    }
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    render(<H />);
    fireEvent.click(await screen.findByText('save'));
    await settle(100);
    expect(document.activeElement).toBe(screen.getByLabelText('target'));
    opener.remove();
  });

  it('keeps the trap when a wrapper stops Tab from bubbling past React (action dialogs)', async () => {
    render(
      <>
        <button>behind</button>
        <div onKeyDown={(e) => e.key !== 'Escape' && e.key !== 'Tab' && e.stopPropagation()}>
          <Dialog open onClose={() => {}} title={T}><button>{A1}</button><button>{A2}</button></Dialog>
        </div>
      </>,
    );
    const a2 = await screen.findByText(A2);
    a2.focus();
    expect(tab()).toBe(false);
    expect(document.activeElement).not.toBe(a2);
  });

  // The SDK trap enters a radio group on its checked radio and treats the group as one stop (`tabEdges.ts`).
  it('skips tabindex=-1 controls and unchecked radios of a checked group at the edges', async () => {
    render(
      <Dialog open onClose={() => {}} title={T} hideCloseButton>
        <input type="radio" name="r" aria-label="r1" />
        <input type="radio" name="r" aria-label="r2" defaultChecked />
        <button>ok</button>
        <button tabIndex={-1}>roving</button>
      </Dialog>,
    );
    const ok = await screen.findByText('ok');
    ok.focus();
    expect(tab()).toBe(false);
    expect(document.activeElement).toBe(screen.getByLabelText('r2'));
    expect(tab(true)).toBe(false);
    expect(document.activeElement).toBe(ok);
  });

  it('keeps an autoFocus field across re-renders, a new onClose and late content', async () => {
    function H() {
      const [n, setN] = useState(0);
      const [loaded, setLoaded] = useState(false);
      useEffect(() => {
        const t = setTimeout(() => setLoaded(true), 30);
        const i = setInterval(() => setN((x) => x + 1), 5);
        return () => { clearTimeout(t); clearInterval(i); };
      }, []);
      return (
        <Dialog open onClose={() => setN(n + 1)} title={T}>
          <input aria-label={FIELD} autoFocus />
          {loaded && <button>late</button>}
        </Dialog>
      );
    }
    render(<H />);
    const f = await screen.findByLabelText(FIELD);
    await screen.findByText('late');
    await settle(50);
    expect(document.activeElement).toBe(f);
  });

  it('focuses the dialog below when the opener unmounted', async () => {
    function H() {
      const [outer, setOuter] = useState(true);
      const [inner, setInner] = useState(false);
      return (
        <>
          <Dialog open={outer} onClose={() => setOuter(false)} title={T}>
            {!inner && <button onClick={() => setInner(true)}>{OPENER}</button>}
          </Dialog>
          <Dialog open={inner} onClose={() => setInner(false)} title={T}><button>x</button></Dialog>
        </>
      );
    }
    render(<H />);
    const o = await screen.findByText(OPENER);
    o.focus();
    fireEvent.click(o);
    await screen.findByText('x');
    escape();
    await waitFor(() => expect(screen.queryByText('x')).toBeNull());
    await settle();
    const dialogs = screen.getAllByRole('dialog');
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0].contains(document.activeElement)).toBe(true);
  });

  it('StrictMode: a dialog mounted open keeps its autoFocus field', async () => {
    function H() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>{OPENER}</button>
          {open && <Dialog animation="fade" open onClose={() => setOpen(false)} title={T}><input aria-label={FIELD} autoFocus /></Dialog>}
        </>
      );
    }
    render(<React.StrictMode><H /></React.StrictMode>);
    const o = screen.getByText(OPENER);
    o.focus();
    fireEvent.click(o);
    const f = await screen.findByLabelText(FIELD);
    await settle(50);
    expect(document.activeElement).toBe(f);
  });

  it('StrictMode: restores to the opener after close', async () => {
    function H() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>{OPENER}</button>
          <Dialog open={open} onClose={() => setOpen(false)} title={T}><button>x</button></Dialog>
        </>
      );
    }
    render(<React.StrictMode><H /></React.StrictMode>);
    const o = screen.getByText(OPENER);
    o.focus();
    fireEvent.click(o);
    await screen.findByText('x');
    escape();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await settle(50);
    expect(document.activeElement).toBe(o);
  });
});

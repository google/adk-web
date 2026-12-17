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

// The page-level contract audit on the whole gallery, as `run-treatments.cjs` runs it in a browser: every contract that
// a pattern folder exports (`patterns/<name>/treatment.ts`, each export with `pattern` and `parts`) goes through
// `auditTreatments` on the rendered gallery, and the page must show no failing contract, no root that no contract
// covers and no hand-built copy. A contract speaks only for the roots of its own look (`treatmentApplies`), so a
// contract that applies to another look's root fails here (the error state's two looks, the section header's fold
// ability). A contract whose root shows only in a state is audited again with that state opened by the input helpers
// of `sdk/testing`. CSS facts skip in jsdom; the browser run computes them.
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SdkGalleryPage from '../SdkGalleryPage.tsx';
import { ToastHost } from '../../patterns/toast/Toast.tsx';
import { toast } from '../../patterns/toast/toastStore.ts';
import { resetHoverForTests } from '../../core/popups/hover.ts';
import { resetTooltipsForTests } from '../../../ui/tooltip/tooltipWarmth.ts';
import { auditTreatments, type TreatmentContract, type TreatmentPageReport } from '../../testing/treatment.ts';
import { drag, hover, pointer, press, type StepRunner } from '../../testing/input.ts';

const modules = import.meta.glob<Record<string, unknown>>('../../patterns/*/treatment.ts', { eager: true });
const isContract = (value: unknown): value is TreatmentContract =>
  !!value && typeof value === 'object' && 'pattern' in value && 'parts' in value;
const CONTRACTS = Object.values(modules).flatMap((module) =>
  Object.entries(module)
    .filter(([, value]) => isContract(value))
    .map(([name, contract]) => ({ name, contract: contract as TreatmentContract })),
);

const run: StepRunner = (step) => act(step);

/** What a page audit found, in lines a failure message can show. */
const problems = (report: TreatmentPageReport) => [
  ...report.contracts.flatMap((audit) => audit.failures.map((f) => `${audit.name}: ${f.id}: ${f.where ? `${f.where}: ` : ''}${f.message}`)),
  ...report.uncovered.map((u) => `uncovered ${u.pattern}: ${u.where}`),
  ...report.copies.map((c) => `copy ${c.where}: ${c.message}`),
];
const audit = () => auditTreatments(document.body, CONTRACTS);
const checkedBy = (report: TreatmentPageReport, name: string) => report.contracts.find((a) => a.name === name)?.checked ?? 0;

const Page: React.FC = () => (
  <>
    <SdkGalleryPage />
    <ToastHost toaster={toast} />
  </>
);

// The connected board's slots laid out on a row of 400px slots 4px apart (jsdom has no layout), so a held drag lifts.
const rect = (left: number, top: number, width: number, height: number) =>
  ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect;
function layOutSlots() {
  const slotOf = (el: Element | null): HTMLElement | null => (el instanceof HTMLElement ? (el.closest('[data-acc-col]') as HTMLElement | null) : null);
  const indexOf = (slot: Element) => [...slot.parentElement!.children].filter((c) => c.hasAttribute('data-acc-col')).indexOf(slot);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.hasAttribute('data-acc-columns')) return rect(300, 500, 1212, 300);
    const slot = slotOf(this);
    return slot ? rect(300 + indexOf(slot) * 404, 500, 400, 300) : rect(0, 0, 0, 0);
  });
  Object.assign(Element.prototype, {
    animate: () => ({ cancel: () => undefined, onfinish: null, addEventListener: () => undefined, finished: Promise.resolve(), playState: 'running' }),
    getAnimations: () => [],
    setPointerCapture: () => undefined,
    releasePointerCapture: () => undefined,
    hasPointerCapture: () => true,
  });
}

/**
 * How to open each state a contract's root needs. A state the gallery shows at rest needs no entry; a contract that
 * finds no root and has no entry here fails the test.
 */
const OPENERS: Record<string, (report: (r: TreatmentPageReport) => void) => Promise<void>> = {
  // An owner's name in the hover-card demo: the pointer rests on it and the card opens.
  hoverCardTreatment: async (take) => {
    await hover(document.querySelector('[data-demo^="owner-"]')!, {}, run);
    take(audit());
  },
  // A select trigger: a press opens its listbox.
  selectPopupTreatment: async (take) => {
    const trigger = document.querySelector<HTMLElement>('[data-sdk-pattern="select"][aria-haspopup="listbox"], [data-sdk-pattern="select"] [aria-haspopup="listbox"]')!;
    await pointer(trigger, {}, run);
    take(audit());
    await press(document, 'Escape', run);
  },
  // The toast demo's Remove: the row leaves and the surface toast says so with Undo.
  toastSurfaceTreatment: async (take) => {
    await pointer(document.querySelector('[id^="sdk-demo-toast-remove-"]')!, {}, run);
    take(audit());
  },
  // The toast demo's Run: the inverse toast over the content.
  toastInverseTreatment: async (take) => {
    await pointer(document.getElementById('sdk-demo-toast-inverse')!, {}, run);
    take(audit());
  },
  // The connected board's card lift: a card held in a pointer drag floats as a whole copy (`ghost="card"`).
  connectedCardsLiftTreatment: async (take) => {
    layOutSlots();
    const grip = document.querySelector<HTMLElement>('#sdk-demo-connected-board [data-acc-col-grip]')!;
    let taken = false;
    const holding: StepRunner = async (step) => {
      await act(step);
      if (!taken && document.querySelector('[data-sdk-variant="lift"]')) {
        taken = true;
        take(audit());
      }
    };
    await drag(grip, [{ x: 340, y: 520 }, { x: 350, y: 522 }, { x: 600, y: 540 }], {}, holding);
  },
};

beforeEach(() => {
  resetHoverForTests();
  resetTooltipsForTests();
  localStorage.clear();
});
afterEach(() => {
  act(() => void toast.dismiss());
  cleanup();
  vi.restoreAllMocks();
  for (const key of ['animate', 'getAnimations', 'setPointerCapture', 'releasePointerCapture', 'hasPointerCapture']) Reflect.deleteProperty(Element.prototype, key);
  document.body.innerHTML = '';
  localStorage.clear();
});

// The whole gallery renders per case: give it room on a loaded machine.
describe('the gallery under every pattern contract (auditTreatments, as the browser runner)', { timeout: 30_000 }, () => {
  it('finds the contracts of every pattern folder', () => {
    expect(CONTRACTS.length).toBeGreaterThanOrEqual(30);
    expect(new Set(CONTRACTS.map((c) => c.contract.pattern))).toEqual(new Set(Object.keys(modules).map((path) => path.split('/').at(-2))));
  });

  it('at rest: no failing contract, no uncovered root, no hand-built copy', () => {
    render(<Page />);
    const report = audit();
    expect(problems(report)).toEqual([]);
    // Every contract either finds its root at rest or has a state that opens it.
    const missing = report.contracts.filter((a) => a.checked === 0).map((a) => a.name);
    expect(missing.filter((name) => !(name in OPENERS))).toEqual([]);
  });

  it.each(Object.keys(OPENERS))('in the state that shows its root: %s', async (name) => {
    render(<Page />);
    let report: TreatmentPageReport | null = null;
    await OPENERS[name]!((r) => {
      report = r;
    });
    expect(report, `the state of ${name} did not open`).not.toBeNull();
    expect(checkedBy(report!, name), `${name} found no root in its state`).toBeGreaterThan(0);
    expect(problems(report!)).toEqual([]);
  });
});

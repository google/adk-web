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

// The metric-grid pattern (dom project): its treatment contract, corners by position at rest and the card corner all
// round while held, a pointer drag that hit-tests the pointer and lands, Escape, touch refused, keys with focus kept
// on the grip and the live region, and the gallery demo.
import React, { useState } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "../../../../contexts/ThemeContext.tsx";
import { checkTreatment } from "../../../testing/treatment.ts";
import { demo } from "../../../gallery/demos/metricGrid.demo.tsx";
import {
  MetricGrid,
  metricGridFillOf,
  type MetricGridItem,
} from "../MetricGrid.tsx";
import { metricGridTreatment } from "../treatment.ts";

const ITEMS: MetricGridItem[] = [
  { id: "tokens", label: "Tokens this month" },
  { id: "spend", label: "Spend this month" },
  { id: "active", label: "Active deployments" },
];

const Host: React.FC<{ onReorder?: (ids: string[]) => void }> = ({
  onReorder,
}) => {
  const [order, setOrder] = useState(ITEMS.map((item) => item.id));
  return (
    <ThemeProvider>
      <MetricGrid
        items={order.map((id) => ITEMS.find((item) => item.id === id)!)}
        onReorder={(ids) => {
          onReorder?.(ids);
          setOrder(ids);
        }}
        renderCell={(item, cell) => (
          <div id={item.id} className={cell.corners ?? "rounded-card"}>
            {item.label}
            {cell.handle}
          </div>
        )}
        renderGhost={(item) => <div className="rounded-card">{item.label}</div>}
      />
    </ThemeProvider>
  );
};

const SLOT = 304;
const indexOf = (el: Element) =>
  [...(el.parentElement?.children ?? [])].indexOf(el);
const order = () =>
  [...document.querySelectorAll("[data-acc-status-item]")].map((li) =>
    li.getAttribute("data-acc-status-item"),
  );
const grip = (id: string) => document.getElementById(`${id}-move`)!;
const live = () =>
  document.querySelector("[data-acc-status-live]")!.textContent;
const pointer = { pointerId: 1, pointerType: "mouse", button: 0 };
const flushFrames = () =>
  act(
    () =>
      new Promise<void>((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r())),
      ),
  );

beforeEach(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const li = this.closest("[data-acc-status-item]");
      const x = li ? indexOf(li) * SLOT : 0;
      const w = li ? 300 : 0;
      return {
        x,
        y: 0,
        left: x,
        top: 0,
        width: w,
        height: li ? 150 : 0,
        right: x + w,
        bottom: li ? 150 : 0,
        toJSON: () => ({}),
      } as DOMRect;
    },
  );
  Object.assign(Element.prototype, {
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
    hasPointerCapture: vi.fn(() => true),
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.documentElement.className = "";
});

describe("metric-grid", () => {
  it("meets its treatment contract and draws each cell’s corners by position", () => {
    const { container } = render(<Host />);
    const report = checkTreatment(container, metricGridTreatment);
    expect(report.failures.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
    ITEMS.forEach((item, i) =>
      expect(document.getElementById(item.id)!.className).toBe(
        metricGridFillOf(ITEMS.length).cellCorners(i),
      ),
    );
  });

  it("lifts on 6px of pointer travel, holds every cell at the card corner, follows the pointer, and lands the drop", async () => {
    const onReorder = vi.fn();
    render(<Host onReorder={onReorder} />);
    // The grip sits at the first card's top end (280, 20).
    fireEvent.pointerDown(grip("tokens"), {
      ...pointer,
      clientX: 280,
      clientY: 20,
    });
    fireEvent.pointerMove(grip("tokens"), {
      ...pointer,
      clientX: 283,
      clientY: 21,
    });
    expect(document.querySelector("[data-acc-status-ghost]")).toBeNull();
    fireEvent.pointerMove(grip("tokens"), {
      ...pointer,
      clientX: 290,
      clientY: 20,
    });
    const ghost = document.querySelector<HTMLElement>(
      "[data-acc-status-ghost]",
    )!;
    expect(ghost.parentElement).toBe(document.body);
    expect(ghost.className).toContain("z-[30100]");
    expect(ghost.style.transform).toMatch(
      /^translate3d\(10px, 0px, 0\) rotate\(/,
    );
    expect(document.documentElement.classList.contains("cursor-grabbing")).toBe(
      true,
    );
    expect(
      document
        .querySelector("[data-acc-status-grid]")!
        .getAttribute("data-acc-held"),
    ).toBe("true");
    for (const item of ITEMS)
      expect(document.getElementById(item.id)!.className).toBe("rounded-card");
    // A short pull toward the next card swaps (the pointer, not the card centre, finds the slot).
    fireEvent.pointerMove(document.body, {
      ...pointer,
      clientX: 340,
      clientY: 20,
    });
    await flushFrames();
    expect(order()).toEqual(["spend", "tokens", "active"]);
    fireEvent.pointerUp(document.body, {
      ...pointer,
      clientX: 340,
      clientY: 20,
    });
    expect(onReorder).toHaveBeenCalledWith(["spend", "tokens", "active"]);
    expect(live()).toBe("Tokens this month moved to 2 of 3");
    await flushFrames();
    await flushFrames();
    expect(document.querySelector("[data-acc-status-ghost]")).toBeNull();
    expect(document.documentElement.classList.contains("cursor-grabbing")).toBe(
      false,
    );
    ["spend", "tokens", "active"].forEach((id, i) =>
      expect(document.getElementById(id)!.className).toBe(
        metricGridFillOf(3).cellCorners(i),
      ),
    );
  });

  it("puts the cards back on Escape and refuses a touch drag", async () => {
    const onReorder = vi.fn();
    render(<Host onReorder={onReorder} />);
    fireEvent.pointerDown(grip("spend"), {
      ...pointer,
      clientX: SLOT + 280,
      clientY: 20,
    });
    fireEvent.pointerMove(document.body, {
      ...pointer,
      clientX: 100,
      clientY: 20,
    });
    await flushFrames();
    expect(order()).toEqual(["spend", "tokens", "active"]);
    fireEvent.keyDown(window, { key: "Escape" });
    await flushFrames();
    await flushFrames();
    expect(order()).toEqual(["tokens", "spend", "active"]);
    fireEvent.pointerDown(grip("spend"), {
      ...pointer,
      pointerType: "touch",
      clientX: SLOT + 280,
      clientY: 20,
    });
    fireEvent.pointerMove(document.body, {
      ...pointer,
      pointerType: "touch",
      clientX: 100,
      clientY: 20,
    });
    expect(document.querySelector("[data-acc-status-ghost]")).toBeNull();
    expect(onReorder).not.toHaveBeenCalled();
  });

  it("moves a card with arrows, Home and End, keeping focus on its grip and saying where it went", () => {
    render(<Host />);
    act(() => grip("tokens").focus());
    fireEvent.keyDown(grip("tokens"), { key: "ArrowRight" });
    expect(order()).toEqual(["spend", "tokens", "active"]);
    expect(document.activeElement).toBe(grip("tokens"));
    expect(live()).toBe("Tokens this month moved to 2 of 3");
    fireEvent.keyDown(grip("tokens"), { key: "End" });
    expect(order()).toEqual(["spend", "active", "tokens"]);
    fireEvent.keyDown(grip("tokens"), { key: "Home" });
    expect(order()).toEqual(["tokens", "spend", "active"]);
    expect(document.activeElement).toBe(grip("tokens"));
  });

  it("renders the gallery demo with the pattern root", () => {
    const { container } = render(<demo.Component />);
    expect(
      container.querySelector('[data-sdk-pattern="metric-grid"]'),
    ).not.toBeNull();
  });
});

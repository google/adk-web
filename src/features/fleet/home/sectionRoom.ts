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

/**
 * The stack's room movement (smooth and fluid vertical
 * movement): a section that leaves closes its room, one that joins opens it, and everything under
 * it glides to its new place, in one movement on `ACC_SECTION_ROOM`.
 *
 * It is a FLIP that the compositor plays, so a busy main thread can neither freeze it nor cut it short:
 * 1. Before React changes the page (`captureRoom`), it reads where every mover stands (each stack section and the add
 *    slot's box) and copies each leaving section (a `cloneNode`, no React, no listeners).
 * 2. After the commit (`playRoom`), the page has its end layout. Each mover is put back where it stood by a
 *    `translateY` and glides to its place; a leaving section's copy stands where the section stood, inside a window that
 *    closes from its foot as the content under it rises, and fades; a joining section's window opens from its head as
 *    the content under it moves down, and the section fades in. Every part is a Web Animations keyframe pair on
 *    `transform` or `opacity` with the same duration and curve, so they stay in step on the compositor.
 * 3. At the end nothing is left on the page: no inline transform, no fixed height, no clip;
 *    a copy is removed.
 *
 * A window is two transforms: the outer box (`overflow: clip`) slides by `o`, its content by `i - o`, so the content
 * stands still while the box's edge passes over it. Both are linear in the curve's progress, so a keyframe pair holds.
 *
 * The band's ground (`WaveGround`, the first child of the section that stands on it: Builder's Agents) is no mover of
 * its own: it moves with its section. When that section leaves or joins through a window, the window clips its content
 * but never its ground: a stand-in of the ground (a copy, inert) stands where the ground shows, outside the window and
 * under every section, follows the section's head, and fades out with the leaving section, or in with the joining one,
 * on the same clock; the joining section's own ground shows again in the frame its stand-in goes.
 * Measuring the start from the shown boxes (`getBoundingClientRect`, transforms included) makes an interruption (Undo
 * during the close, a second delete) start from what the person sees.
 *
 * The page's end: a leave can make the page shorter than the scroll position needs, and the browser would pull the
 * scroll back at once (every line above jumping down). So before the commit the page's foot holds the leaving room
 * (`padding-bottom`), after it the foot keeps just what the scroll needs, and the whole page glides down by that much
 * with the rest of the movement; at its end the foot and the glide go in the same frame, and the browser's pull lands
 * exactly where the glide ended. On a page that ends shorter than the window, the foot also holds the window's slack
 * (the page's box keeps the window's height), but the glide stops where the scroll will rest: at 0. No script writes
 * `scrollTop`. The foot is the innermost box that clips the page's
 * block overflow (`RoomTargets.foot`: a view's canvas, which cuts the band's ground at its foot): held anywhere above
 * it, the room stood outside the clip, and everything still gliding up from under the canvas's new foot (the add
 * control, the ground) was cut there until the movement ended.
 */
import { ACC_SECTION_ROOM, sectionRoomMs } from '../../../ui/shared/canvasMotion.ts';

/** The Web Animations id of every part of the movement. */
export const SECTION_ROOM_ANIMATION_ID = 'acc-section-room';
/** Marks a leaving section's copy (inert, hidden from assistive technology). */
export const SECTION_ROOM_GHOST_ATTR = 'data-section-room-ghost';
/** Marks the stand-in of a band's ground while its section leaves or joins (inert, hidden from assistive technology). */
export const SECTION_ROOM_GROUND_ATTR = 'data-section-room-ground';
/** The band's ground a section draws as its first child (`WaveGround`). */
const GROUND_OF = ':scope > [data-acc-wave-ground]';

/** What the room reads on the page: the scroller, the copies' host, the movers by key, and a section's element. */
export interface RoomTargets {
  scroller: HTMLElement | null;
  /** Positioned, scrolls with the content: the leaving sections' copies go here (the stack). */
  host: HTMLElement;
  /** The elements that glide, by a key that survives a remount (`s:<id>`, `band`, `slot`). */
  movers: () => Map<string, HTMLElement>;
  /** A section's element (a stack section, or the band for the band's section). */
  elementOf: (sectionId: string) => HTMLElement | null;
  /**
   * Where the page's foot holds a leaving room: the innermost box around the stack that clips the page's block overflow
   * (a view's canvas, `.acc-wave-ground-canvas`), so what glides under its new foot stays inside its clip. Unset: the
   * scroller's content.
   */
  foot?: HTMLElement | null;
}

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface Leaving {
  id: string;
  copy: HTMLElement;
  rect: Box;
  /** The opacity the section showed (a join's fade in flight), where its copy's fade starts. */
  opacity: number;
  /** The band's ground the section stood on: a stand-in, where it showed, and the opacity it showed. */
  ground?: { copy: HTMLElement; rect: Box; opacity: number };
}

/** The page before the commit. */
export interface RoomSnapshot {
  scrollTop: number;
  /** The scroller's content, which glides down by the room the scroll still needs (null when nothing leaves). */
  page: HTMLElement | null;
  /** The box whose foot holds the leaving room while it closes (`RoomTargets.foot`, else `page`; null with `page`). */
  foot: HTMLElement | null;
  hostTop: number;
  hostLeft: number;
  tops: Map<string, number>;
  leaving: Leaving[];
}

interface Ghost {
  outer: HTMLElement;
  parts: Animation[];
  /** The stand-in of the band's ground under the leaving section. */
  ground?: HTMLElement;
}

/** A joining section's ground, hidden while its stand-in shows outside the window. */
interface JoinGround {
  real: HTMLElement;
  standIn: HTMLElement;
}

const translate = (px: number) => `translateY(${Math.round(px * 100) / 100}px)`;

/** How far an element shows moved down now (its computed transform, an animation in flight included): 0 at rest. */
function shownShift(el: HTMLElement): number {
  const t = getComputedStyle(el).transform;
  if (!t || t === 'none') return 0;
  const m3 = /^matrix3d\(([^)]+)\)$/.exec(t);
  if (m3) return Number.parseFloat(m3[1].split(',')[13] ?? '0') || 0;
  const m = /^matrix\(([^)]+)\)$/.exec(t);
  if (m) return Number.parseFloat(m[1].split(',')[5] ?? '0') || 0;
  const y = /translateY\((-?[\d.]+)px\)/.exec(t);
  return y ? Number.parseFloat(y[1]) || 0 : 0;
}

/** Pages whose foot holds room: the inline `padding-bottom` to put back, its resting value, and the room held now. */
const feet = new Map<HTMLElement, { inline: string; base: number; held: number }>();

function holdFoot(page: HTMLElement, px: number): void {
  let foot = feet.get(page);
  if (!foot) {
    foot = { inline: page.style.paddingBottom, base: Number.parseFloat(getComputedStyle(page).paddingBottom) || 0, held: 0 };
    feet.set(page, foot);
  }
  foot.held = Math.max(0, px);
  page.style.paddingBottom = `${foot.base + foot.held}px`;
}

function releaseFoot(page: HTMLElement): void {
  const foot = feet.get(page);
  if (!foot) return;
  page.style.paddingBottom = foot.inline;
  feet.delete(page);
}

const heldFoot = (page: HTMLElement) => feet.get(page)?.held ?? 0;

/** A snapshot that will not be played (its stack unmounted with no successor): its page's foot rests again. */
export function releaseRoom(snap: RoomSnapshot): void {
  if (snap.foot) releaseFoot(snap.foot);
}

/**
 * The hooks that page code queries (with ids): a copy carries none of them, so no query finds a section that has left.
 * Styling keys stay (`data-section-card`, `data-acc-table-card`, `data-acc-table-foot`, `data-acc-scrollx`,
 * `data-sdk-part`, `data-section-title-row`...): the card CSS is keyed on them, and without them the copy's content
 * changed its layout as the exit started (a table card lost its header band and its pull; code review M1).
 */
const HOOK_ATTR = /^data-(home-group|home-agents-band|home-rail|view-add-section|view-section-preview|add-section|inline-delete|reorder|sdk-reorder|testid)(-|$)/;

function stripped(el: HTMLElement): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement;
  const strip = (node: Element) => {
    // An id inside a chart's SVG names its gradients and clip paths: the copy keeps them (the original leaves the page).
    if (node.id && !node.closest('svg')) node.removeAttribute('id');
    for (const a of [...node.attributes]) if (HOOK_ATTR.test(a.name)) node.removeAttribute(a.name);
  };
  strip(copy);
  copy.querySelectorAll('*').forEach(strip);
  return copy;
}

function copyOf(el: HTMLElement, rect: DOMRect): HTMLElement {
  const copy = stripped(el);
  // The band's ground leaves the window through its own stand-in (`groundCopyOf`): the window never cuts it.
  copy.querySelector(GROUND_OF)?.remove();
  Object.assign(copy.style, { margin: '0', height: `${rect.height}px`, width: `${rect.width}px`, transform: 'none' });
  return copy;
}

/**
 * A stand-in of a band's ground: the ground's look at the box it showed, placed by the host (the stack) in its own
 * coordinates, painted under every section (first in the host, no stacking of its own), inert.
 */
function groundCopyOf(ground: HTMLElement, id: string): HTMLElement {
  const copy = stripped(ground);
  copy.removeAttribute('data-acc-wave-ground');
  copy.setAttribute(SECTION_ROOM_GROUND_ATTR, id);
  copy.setAttribute('aria-hidden', 'true');
  copy.inert = true;
  copy.style.removeProperty('visibility');
  Object.assign(copy.style, { position: 'absolute', margin: '0', zIndex: 'auto', transform: 'none', pointerEvents: 'none' });
  return copy;
}

const boxOf = (r: DOMRect): Box => ({ top: r.top, left: r.left, width: r.width, height: r.height });

/**
 * Puts a ground's stand-in first in the host, at `box` in the host's content coordinates (the host scrolls with the
 * page), so every section paints over it.
 */
function placeGround(host: HTMLElement, standIn: HTMLElement, box: Box): void {
  Object.assign(standIn.style, { top: `${box.top}px`, left: `${box.left}px`, width: `${box.width}px`, height: `${box.height}px` });
  host.insertBefore(standIn, host.firstChild);
}

const opacityOf = (el: Element | null | undefined): number => {
  const value = el ? Number.parseFloat(getComputedStyle(el).opacity) : Number.NaN;
  return Number.isFinite(value) ? value : 1;
};

/** Reads the page before React changes it: the movers' tops and a copy of each leaving section. */
export function captureRoom(t: RoomTargets, leavingIds: readonly string[]): RoomSnapshot {
  const hostBox = t.host.getBoundingClientRect();
  const tops = new Map<string, number>();
  for (const [key, el] of t.movers()) tops.set(key, el.getBoundingClientRect().top);
  const leaving: Leaving[] = [];
  for (const id of leavingIds) {
    const el = t.elementOf(id);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.height <= 0) continue;
    const opacity = opacityOf(el);
    const groundEl = el.querySelector<HTMLElement>(GROUND_OF);
    // A ground whose section is still joining shows through its stand-in: the stand-in's opacity is the one shown.
    const joining = groundEl ? t.host.querySelector<HTMLElement>(`:scope > [${SECTION_ROOM_GROUND_ATTR}="${CSS.escape(id)}"]`) : null;
    const ground = groundEl
      ? { copy: groundCopyOf(groundEl, id), rect: boxOf(groundEl.getBoundingClientRect()), opacity: joining ? opacityOf(joining) : opacity * opacityOf(groundEl) }
      : undefined;
    leaving.push({ id, copy: copyOf(el, r), rect: boxOf(r), opacity, ground });
  }
  // The page's foot holds the leaving room through the commit, so the browser has no reason to pull the scroll back. The
  // page loses more than the sections' boxes (the gap they owned, the foot of the section above): hold a viewport more;
  // `play` keeps only what the scroll position needs, before the first frame.
  const page = leaving.length > 0 ? ((t.scroller?.firstElementChild as HTMLElement | null) ?? null) : null;
  const foot = page ? (t.foot ?? page) : null;
  if (foot) holdFoot(foot, heldFoot(foot) + leaving.reduce((sum, l) => sum + l.rect.height, 0) + (t.scroller?.clientHeight ?? 0));
  return { scrollTop: t.scroller?.scrollTop ?? 0, page, foot, hostTop: hostBox.top, hostLeft: hostBox.left, tops, leaving };
}

/**
 * One stack's movements: plays a snapshot after its commit, retargets from what shows when a new one starts, and
 * cleans up after itself.
 */
export class RoomPlayer {
  private ghosts = new Map<string, Ghost>();
  private joinGrounds = new Map<string, JoinGround>();
  private running = new Set<Animation>();
  private clipped = new Set<HTMLElement>();
  private shown = new Set<HTMLElement>();
  private anchor: HTMLElement | null = null;
  /** The page gliding down by the room its foot (`foot`) still holds. */
  private page: { glide: HTMLElement; foot: HTMLElement } | null = null;

  /**
   * Turns scroll anchoring off before the commit, so the browser moves nothing on its own while the room changes; on
   * again once the movement ends. `adopt`: a stack that unmounted turned it off for this one, which turns it on again.
   */
  holdAnchor(scroller: HTMLElement | null, adopt = false): void {
    if (!scroller || this.anchor) return;
    if (!adopt && scroller.style.overflowAnchor === 'none') return;
    scroller.style.overflowAnchor = 'none';
    this.anchor = scroller;
  }

  private releaseAnchor(): void {
    this.anchor?.style.removeProperty('overflow-anchor');
    this.anchor = null;
  }

  /** The page's glide is over (or stopped): its foot and its transform go in the same frame. */
  private settlePage(): void {
    if (!this.page) return;
    releaseFoot(this.page.foot);
    this.page = null;
  }

  /** A joining section's ground shows again, and its stand-in goes, in one task (one frame). */
  private settleJoinGround(id: string): void {
    const g = this.joinGrounds.get(id);
    if (!g) return;
    this.joinGrounds.delete(id);
    g.standIn.remove();
    g.real.style.removeProperty('visibility');
  }

  /** Stops the movers and the joining windows (they restart from what shows); leaving copies run on. */
  private stopMovers(): void {
    for (const a of this.running) a.cancel();
    this.running.clear();
    for (const id of [...this.joinGrounds.keys()]) this.settleJoinGround(id);
    // The page's glide stops with them; its foot stays for the new movement to keep or release.
    this.page = null;
    for (const el of this.clipped) el.style.removeProperty('overflow');
    this.clipped.clear();
  }

  private idle(): void {
    if (this.running.size > 0) return;
    // At rest a section clips nothing: its focus rings, hover cards and menus show whole.
    for (const el of this.clipped) el.style.removeProperty('overflow');
    this.clipped.clear();
    if (this.ghosts.size > 0) return;
    for (const el of this.shown) el.style.removeProperty('display');
    this.shown.clear();
    this.releaseAnchor();
  }

  private track(a: Animation): Animation {
    this.running.add(a);
    const done = () => {
      this.running.delete(a);
      this.idle();
    };
    a.addEventListener('finish', done);
    a.addEventListener('cancel', () => this.running.delete(a));
    return a;
  }

  private removeGhost(id: string): number {
    const g = this.ghosts.get(id);
    if (!g) return 0;
    const opacity = Number.parseFloat(getComputedStyle(g.outer).opacity);
    for (const a of g.parts) a.cancel();
    g.outer.remove();
    g.ground?.remove();
    this.ghosts.delete(id);
    return Number.isFinite(opacity) ? opacity : 0;
  }

  /**
   * Plays the movement for the commit that just happened: `snap` is the page before it (null when nothing leaves and
   * nothing was read: a mount), `joining` the sections that came in with the enter movement.
   */
  play(t: RoomTargets, snap: RoomSnapshot | null, joining: readonly string[], reduce: boolean): void {
    const leaving = snap?.leaving ?? [];
    if (leaving.length === 0 && joining.length === 0) {
      this.idle();
      return;
    }
    if (typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function' || reduce) {
      // No movement: the page takes its new layout at once (the browser pulls the scroll back if it must).
      if (snap) releaseRoom(snap);
    }
    if (typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') {
      this.idle();
      return;
    }
    if (reduce) {
      // No travel: the page takes its new layout at once, a joining section fades in where it stands.
      for (const id of joining) {
        const el = t.elementOf(id);
        if (!el) continue;
        const from = this.removeGhost(id);
        this.track(el.animate([{ opacity: from }, { opacity: 1 }], { duration: ACC_SECTION_ROOM.fadeMs, easing: ACC_SECTION_ROOM.easing, id: SECTION_ROOM_ANIMATION_ID }));
      }
      this.idle();
      return;
    }

    // A page glide in flight (an Undo or a second delete during a page-end delete): read how far it shows before it
    // stops, so the page goes on from there and its foot is kept or released below. Without
    // this, the Undo's snapshot (nothing leaves, so no page) left the foot holding its room under the add control and
    // dropped the glide in one frame.
    const prior = this.page;
    const priorShift = prior ? shownShift(prior.glide) : 0;
    this.stopMovers();
    // The page's foot: keep what the scroll position needs, and glide the page down by that much (see the file comment).
    let footGlide = 0;
    const page = snap?.page ?? prior?.glide ?? null;
    const foot = snap?.foot ?? prior?.foot ?? page;
    if (prior && prior.foot !== foot) releaseFoot(prior.foot);
    if (page && foot && t.scroller) {
      const sc = t.scroller;
      // The scroll's end with no room held. Below 0 the page is shorter than the window by that much: the page's box
      // (`min-h-full`) keeps the window's height, so the held room first fills that slack, and the scroll's true resting
      // place is 0, not below it.
      const end = sc.scrollHeight - heldFoot(foot) - sc.clientHeight;
      // The foot holds what keeps the scroll where it stands (slack included); the page glides by what the scroll will
      // fall at the hand-over, so the browser's pull lands where the glide ended (without it, a glide by the
      // held room overshot by the slack, then the page jumped back up in one frame).
      const from = snap?.scrollTop ?? sc.scrollTop;
      const need = from - end;
      const glide = from - Math.max(0, end);
      if (glide > 0.5) {
        holdFoot(foot, need);
        footGlide = glide;
      } else {
        releaseFoot(foot);
      }
    }
    // Until the page's glide starts again, the page shows where its stopped glide stood (after the foot's reads above: a
    // transform adds to the scroll's height), so every box read below is the one the person sees, and the movers' starts
    // leave the page's own part to the page's glide.
    const resume = page !== null && prior?.glide === page && Math.abs(priorShift) > 0.5;
    const pageInline = page?.style.transform ?? '';
    if (resume && page) page.style.transform = translate(priorShift);
    const scrollNow = t.scroller?.scrollTop ?? 0;
    // Anything else that moved the scroll during the commit: what stood above moved by that much, and glides there.
    const pulled = snap ? snap.scrollTop - scrollNow : 0;
    const moverEls = t.movers();
    const now = new Map<string, number>();
    for (const [key, el] of moverEls) now.set(key, el.getBoundingClientRect().top);
    const deltas = new Map<string, number>();
    if (snap) for (const [key, top] of now) if (snap.tops.has(key)) deltas.set(key, snap.tops.get(key)! - top);

    // The joining sections, as they stand now; the startup of their windows needs the movers around them.
    const all = [...moverEls].map(([key, el]) => ({ key, el, top: now.get(key)!, old: snap?.tops.get(key) }));
    // A joining section with content under it opens a window; the page's last one (the band) has nothing to push, so
    // it fades in where it stands, and a mover inside it (the add slot) glides into it from where it stood.
    const joins = joining
      .map((id) => ({ id, el: t.elementOf(id) }))
      .filter((j): j is { id: string; el: HTMLElement } => !!j.el && j.el.getBoundingClientRect().height > 0)
      .map((j) => {
        const box = j.el.getBoundingClientRect();
        const outside = all.filter((m) => m.el !== j.el && !j.el.contains(m.el));
        const next = outside.filter((m) => m.top > box.top + 0.5).sort((a, b) => a.top - b.top)[0];
        const prev = outside.filter((m) => m.top < box.top - 0.5).sort((a, b) => b.top - a.top)[0];
        return { ...j, box, next, prev };
      });
    const inside = (el: HTMLElement) => joins.some((j) => j.next && j.el !== el && j.el.contains(el));
    const order = all.filter((m) => !inside(m.el));

    let travel = 0;
    for (const d of deltas.values()) travel = Math.max(travel, Math.abs(d));
    for (const l of leaving) travel = Math.max(travel, l.rect.height);
    for (const j of joins) travel = Math.max(travel, j.el.getBoundingClientRect().height);
    const timing: KeyframeAnimationOptions = { duration: sectionRoomMs(travel), easing: ACC_SECTION_ROOM.easing, id: SECTION_ROOM_ANIMATION_ID };

    // Leaving: the copy stands where the section stood; its window's foot follows the next mover's head.
    for (const l of leaving) {
      this.removeGhost(l.id);
      const oldTop = l.rect.top;
      const oldBottom = oldTop + l.rect.height;
      const next = order
        .filter((m) => m.old !== undefined && m.old > oldTop + 0.5)
        .sort((a, b) => a.old! - b.old!)[0];
      const prev = order
        .filter((m) => m.old !== undefined && m.old < oldTop - 0.5)
        .sort((a, b) => b.old! - a.old!)[0];
      // The head of the content above: it moves as the mover above does (or as the pulled scroll does).
      const aboveShift = prev ? prev.top - prev.old! : pulled;
      if (getComputedStyle(t.host).display === 'none') {
        t.host.style.display = 'flex';
        this.shown.add(t.host);
      }
      const hostBox = t.host.getBoundingClientRect();
      const outer = document.createElement('div');
      outer.setAttribute(SECTION_ROOM_GHOST_ATTR, l.id);
      outer.setAttribute('aria-hidden', 'true');
      outer.inert = true;
      // Where the section stood, in the host's content coordinates (the host scrolls with the page).
      const top = oldTop - snap!.hostTop;
      Object.assign(outer.style, {
        position: 'absolute',
        top: `${top}px`,
        left: `${l.rect.left - snap!.hostLeft}px`,
        width: `${l.rect.width}px`,
        height: `${l.rect.height}px`,
        overflow: 'clip',
        pointerEvents: 'none',
      });
      const inner = document.createElement('div');
      inner.appendChild(l.copy);
      outer.appendChild(inner);
      t.host.appendChild(outer);
      const outerTop = hostBox.top + top;
      // The window's foot: the next mover's head less the gap it kept under the section, from its old place to its new.
      const gap = next ? next.old! - oldBottom : 0;
      const foot0 = oldBottom;
      const foot1 = next ? next.top - gap : oldTop + aboveShift;
      const o0 = foot0 - l.rect.height - outerTop;
      const o1 = foot1 - l.rect.height - outerTop;
      const head0 = oldTop;
      const head1 = oldTop + aboveShift;
      const i0 = head0 - outerTop - o0;
      const i1 = head1 - outerTop - o1;
      const parts = [
        outer.animate([{ transform: translate(o0), opacity: l.opacity }, { transform: translate(o1), opacity: 0 }], { ...timing, fill: 'forwards' }),
        inner.animate([{ transform: translate(i0) }, { transform: translate(i1) }], { ...timing, fill: 'forwards' }),
      ];
      // The band's ground it stood on: outside the window, under every section, it follows the section's head (what
      // stood above it) and fades out on the same clock, so it is never cut to the section's box nor gone before it.
      let ground: HTMLElement | undefined;
      if (l.ground) {
        ground = l.ground.copy;
        const g = l.ground.rect;
        const gTop = g.top - snap!.hostTop;
        placeGround(t.host, ground, { top: gTop, left: g.left - snap!.hostLeft, width: g.width, height: g.height });
        // Where it showed before the commit, then as far as the section's head goes.
        const g0 = g.top - (hostBox.top + gTop);
        parts.push(
          ground.animate([{ transform: translate(g0), opacity: l.ground.opacity }, { transform: translate(g0 + aboveShift), opacity: 0 }], { ...timing, fill: 'forwards' }),
        );
      }
      const ghost: Ghost = { outer, parts, ground };
      this.ghosts.set(l.id, ghost);
      parts[0].addEventListener('finish', () => {
        if (this.ghosts.get(l.id) !== ghost) return;
        this.ghosts.delete(l.id);
        outer.remove();
        ground?.remove();
        this.idle();
      });
    }

    // Joining: the section's window opens from its head as the content under it moves down; the section fades in.
    for (const j of joins) {
      const from = this.removeGhost(j.id);
      const { box, next, prev } = j;
      if (!next) {
        // Nothing under it: it fades in where it stands, all but the movers inside it.
        const keep = order.filter((m) => m.el !== j.el && j.el.contains(m.el)).map((m) => m.el);
        const fade = (el: HTMLElement) =>
          this.track(el.animate([{ opacity: from }, { opacity: 1 }], timing));
        const visit = (node: HTMLElement) => {
          for (const child of [...node.children] as HTMLElement[]) {
            if (keep.includes(child)) continue;
            if (keep.some((k) => child.contains(k))) visit(child);
            else fade(child);
          }
        };
        if (keep.length === 0) fade(j.el);
        else visit(j.el);
        continue;
      }
      const nextShift = deltas.get(next.key) ?? -(box.height + (next.top - box.bottom));
      const prevShift = prev ? (deltas.get(prev.key) ?? 0) : -pulled;
      // The window starts closed: its foot at the next mover's old head, less its gap.
      const o0 = nextShift;
      const i0 = prevShift - nextShift;
      // The band's ground it stands on: the window clips the section's content, never its ground. A stand-in shows the
      // ground outside the window, under every section, following the section's head (`prevShift`, as its content
      // does) and fading in with it; the ground itself shows again in the frame the stand-in goes.
      const real = j.el.querySelector<HTMLElement>(GROUND_OF);
      if (real) {
        const standIn = groundCopyOf(real, j.id);
        const g = real.getBoundingClientRect();
        const hostBox = t.host.getBoundingClientRect();
        placeGround(t.host, standIn, { top: g.top - hostBox.top, left: g.left - hostBox.left, width: g.width, height: g.height });
        real.style.visibility = 'hidden';
        this.joinGrounds.set(j.id, { real, standIn });
        const fade = this.track(
          standIn.animate([{ transform: translate(prevShift), opacity: from }, { transform: translate(0), opacity: 1 }], { ...timing, fill: 'forwards' }),
        );
        fade.addEventListener('finish', () => {
          if (this.joinGrounds.get(j.id)?.standIn === standIn) this.settleJoinGround(j.id);
        });
      }
      j.el.style.overflow = 'clip';
      this.clipped.add(j.el);
      this.track(j.el.animate([{ transform: translate(o0), opacity: from }, { transform: translate(0), opacity: 1 }], timing));
      for (const child of [...j.el.children] as HTMLElement[]) {
        if (child === real) continue;
        this.track(child.animate([{ transform: translate(i0) }, { transform: translate(0) }], timing));
      }
    }

    if (page && foot && (footGlide > 0 || resume)) {
      const held = { glide: page, foot };
      this.page = held;
      const glide = this.track(page.animate([{ transform: translate(priorShift) }, { transform: translate(footGlide) }], { ...timing, fill: 'forwards' }));
      glide.addEventListener('finish', () => {
        if (this.page !== held) return;
        glide.cancel();
        this.settlePage();
      });
    }
    if (resume && page) page.style.transform = pageInline;

    // The movers: each glides from where it showed to its place.
    const moving = order.filter((m) => Math.abs(deltas.get(m.key) ?? 0) > 0.5 && !joins.some((j) => j.el === m.el));
    for (const m of moving) {
      if (moving.some((o) => o !== m && o.el.contains(m.el))) continue;
      this.track(m.el.animate([{ transform: translate(deltas.get(m.key)!) }, { transform: translate(0) }], timing));
    }
    this.idle();
  }

  /** The stack unmounts: its copies go with it; a mover keeps its animation (its element leaves the page too). */
  dispose(): void {
    if (this.page) {
      for (const a of this.page.glide.getAnimations()) if (a.id === SECTION_ROOM_ANIMATION_ID) a.cancel();
      this.settlePage();
    }
    for (const id of [...this.ghosts.keys()]) this.removeGhost(id);
    for (const id of [...this.joinGrounds.keys()]) this.settleJoinGround(id);
    for (const el of this.clipped) el.style.removeProperty('overflow');
    this.clipped.clear();
    for (const el of this.shown) el.style.removeProperty('display');
    this.shown.clear();
    this.releaseAnchor();
  }
}

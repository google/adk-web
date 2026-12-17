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
 * The welcome's backdrop as a WebGL shader: the veil, the four corner fields of the UI kit glow-blue mesh, the pointer's pool and sparks, and the
 * post-pick unified radial wipe (`meshShader.ts`). In the same RAF tick it drives `.acc-load-reveal` (`wipeRef`, sitting
 * directly underneath in the root stacking context at z 29985) with the exact same radial wave geometry (`meshWipeGeometry`),
 * so the mesh gradient and the ink-tinting gradient wipe move and clear as one single continuous gradient. The glow-blue
 * palette is read with the theme, and again when it changes.
 */
import React, { useEffect, useRef } from 'react';
import { usePresence } from 'framer-motion';
import { ONB_CLOCK } from '../onboardMotion.ts';
import { bindFullscreenQuad, createMeshContext, createMeshProgram, fitMeshCanvas, loseMeshContext } from './meshGl.ts';
import { MESH_FIELDS, meshFieldVar, readMeshPalette } from './meshPalette.ts';
import { MESH_FRAGMENT, MESH_VERTEX } from './meshShader.ts';
import {
  MESH_LAND_DEADLINE,
  advanceLandClock,
  leaveMeshPointer,
  meshEntranceAt,
  meshEntranceDone,
  meshLandingAt,
  meshLandingEnded,
  meshPointerSettled,
  meshWipeGeometry,
  moveMeshPointer,
  newMeshPointer,
  settleMeshPointer,
  stepMeshPointer,
} from './meshTimeline.ts';

/** The commit cue: when (`performance.now()`) and optional mode (`ready === false` holds the wipe until the card fade finishes). */
export type MeshLandingCue = { at: number; x: number; y: number; mode?: 'builder' | 'manager'; ready?: boolean };

/** What a probe can read on `window.__accWelcomeShader` (mutated in place; no React state per frame). */
type ShaderStats = { frames: number; t: number; wipe: number; tint: number; landedAt: number | null; dpr: number; wake: number; pool: number; idle: boolean };

const UNIFORMS = ['u_res', 'u_dpr', 'u_time', 'u_field', 'u_veil', 'u_pool', 'u_spark', 'u_poolPeak', 'u_in', 'u_ptr', 'u_ptrVel', 'u_reveal', 'u_wipe'] as const;

const VEIL_PROBE = 'color-mix(in srgb, var(--sys-color-surface) var(--acc-welcome-veil), transparent)';

export const WelcomeShader: React.FC<{
  startedAt: number;
  prelude: number;
  landing: React.RefObject<MeshLandingCue | null>;
  panel: React.RefObject<HTMLElement | null>;
  /** Sibling `.acc-load-reveal` element in the root stacking context (`z-index: 29985`), driven on the same wave clock. */
  wipe?: React.RefObject<HTMLDivElement | null>;
  onFail: () => void;
}> = ({ startedAt, prelude, landing: landingRef, panel: panelRef, wipe: wipeRef, onFail }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const failRef = useRef(onFail);
  const [isPresent, safeToRemove] = usePresence();
  const presence = useRef({ isPresent, safeToRemove, removed: false, landed: false });
  const kickRef = useRef<() => void>(() => {});
  useEffect(() => {
    failRef.current = onFail;
    presence.current.isPresent = isPresent;
    presence.current.safeToRemove = safeToRemove;
  });

  // The exit: if the modal left without a commit cue (a reset elsewhere), land from the panel's centre. The loop ends the
  // presence when the landing's clock ends; a timer is the backstop for a hidden tab.
  useEffect(() => {
    if (isPresent) return undefined;
    const pres = presence.current;
    const remove = () => {
      if (pres.removed) return;
      pres.removed = true;
      pres.safeToRemove?.();
    };
    if (pres.landed) {
      remove();
      return undefined;
    }
    if (!landingRef.current) {
      const r = panelRef.current?.getBoundingClientRect();
      landingRef.current = {
        at: performance.now(),
        x: r ? r.left + r.width / 2 : window.innerWidth / 2,
        y: r ? r.top + r.height / 2 : window.innerHeight / 2,
      };
    }
    kickRef.current();
    const timer = window.setTimeout(remove, (MESH_LAND_DEADLINE + ONB_CLOCK.exit.wipeDelay + 0.35) * 1000);
    return () => window.clearTimeout(timer);
  }, [isPresent, landingRef, panelRef]);

  const mountConfigRef = useRef({ startedAt, prelude, landingRef, wipeRef });

  useEffect(() => {
    const { startedAt: initStartedAt, prelude: initPrelude, landingRef: initLandingRef, wipeRef: initWipeRef } = mountConfigRef.current;
    const host = hostRef.current;
    if (!host) return undefined;
    const canvas = document.createElement('canvas');
    canvas.className = 'acc-welcome-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(canvas);
    const context = createMeshContext(canvas);
    const prog = context ? createMeshProgram(context, MESH_VERTEX, MESH_FRAGMENT) : null;
    const quad = context && prog ? bindFullscreenQuad(context, prog) : null;
    if (!context || !prog || !quad) {
      loseMeshContext(context);
      canvas.remove();
      failRef.current();
      return undefined;
    }
    // Its own name, so `frame` below (a hoisted function, which narrowing does not reach) sees a context that is never null.
    const gl = context;
    gl.useProgram(prog);
    gl.disable(gl.BLEND);
    const loc = Object.fromEntries(UNIFORMS.map((u) => [u, gl.getUniformLocation(prog, u)])) as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
    const fields = new Float32Array(MESH_FIELDS.length * 4);

    let raf = 0;
    let last = performance.now();
    let stopped = false;
    const kick = () => {
      if (!raf && !stopped && !document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };

    // The mesh stops, read from the CSS custom properties, and read again when the theme flips.
    let theme = readMeshPalette(host);
    const themeObserver = new MutationObserver(() => {
      theme = readMeshPalette(host);
      kick();
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });

    let cssW = window.innerWidth;
    let cssH = window.innerHeight;
    let dpr = 1;
    const resize = () => {
      cssW = window.innerWidth;
      cssH = window.innerHeight;
      dpr = fitMeshCanvas(canvas, gl, cssW, cssH);
      kick();
    };
    resize();
    window.addEventListener('resize', resize);

    // The pointer, from the window.
    const ptr = newMeshPointer();
    const onMove = (e: PointerEvent) => {
      moveMeshPointer(ptr, e.clientX, e.clientY, performance.now() / 1000);
      kick();
    };
    const onLeave = () => {
      leaveMeshPointer(ptr);
      kick();
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);

    const stats: ShaderStats = { frames: 0, t: 0, wipe: 0, tint: 0, landedAt: null, dpr, wake: 0, pool: 0, idle: false };
    (window as unknown as { __accWelcomeShader?: ShaderStats }).__accWelcomeShader = stats;
    let landE = 0;
    let landWall = 0;

    function frame(nowMs: number) {
      raf = 0;
      if (stopped) return;
      const now = nowMs / 1000;
      const dt = Math.min(0.1, Math.max(0, (nowMs - last) / 1000));
      last = nowMs;
      const t = (nowMs - initStartedAt) / 1000;

      const cue = initLandingRef.current;
      let wipe = [0, 0, -1, 0];
      const wEl = initWipeRef?.current ?? null;
      if (cue && cue.ready !== false && nowMs >= cue.at) {
        const wall = (nowMs - cue.at) / 1000;
        landE = advanceLandClock(landE, wall, wall - landWall);
        landWall = wall;
        const L = meshLandingAt(landE);
        stats.wipe = L.wipe;
        stats.tint = L.tint;
        if (meshLandingEnded(landE, wall)) {
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          canvas.style.display = 'none';
          if (wEl) wEl.style.display = 'none';
          stats.landedAt = nowMs;
          const pres = presence.current;
          pres.landed = true;
          if (!pres.isPresent && !pres.removed) {
            pres.removed = true;
            pres.safeToRemove?.();
          }
          return;
        }
        const G = meshWipeGeometry(L.wipe, cssW, cssH);
        wipe = [G.cx * dpr, G.cy * dpr, G.r100 * dpr, L.tint];
        if (wEl) {
          wEl.style.opacity = String(L.tint);
          wEl.style.transform = `translateY(${G.ty}px) scale(${G.scale})`;
        }
      }

      stepMeshPointer(ptr, now, dt);
      const settled = meshPointerSettled(ptr, now);
      if (settled) settleMeshPointer(ptr);
      theme.fields.forEach((f, i) => fields.set(f, i * 4));

      gl.uniform2f(loc.u_res, canvas.width, canvas.height);
      gl.uniform1f(loc.u_dpr, dpr);
      gl.uniform1f(loc.u_time, t);
      gl.uniform4fv(loc.u_field, fields);
      gl.uniform4f(loc.u_veil, theme.surface[0], theme.surface[1], theme.surface[2], theme.veil);
      gl.uniform3f(loc.u_pool, theme.pool[0], theme.pool[1], theme.pool[2]);
      gl.uniform4f(loc.u_spark, theme.spark[0], theme.spark[1], theme.spark[2], theme.sparkAlpha);
      gl.uniform1f(loc.u_poolPeak, theme.poolPeak);
      gl.uniform1f(loc.u_in, meshEntranceAt(t, initPrelude));
      gl.uniform4f(loc.u_ptr, ptr.x * dpr, ptr.y * dpr, ptr.pool, ptr.wake);
      gl.uniform2f(loc.u_ptrVel, ptr.vx * dpr, ptr.vy * dpr);
      gl.uniform1f(loc.u_reveal, Math.max(150, 0.2 * Math.min(cssW, cssH)));
      gl.uniform4f(loc.u_wipe, wipe[0], wipe[1], wipe[2], wipe[3]);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      stats.frames += 1;
      stats.t = t;
      stats.dpr = dpr;
      stats.wake = ptr.wake;
      stats.pool = ptr.pool;

      // Draw on demand: keep going only while something still changes.
      const busy = !!cue || !meshEntranceDone(t, initPrelude) || !settled;
      stats.idle = !busy;
      if (busy && !document.hidden) raf = requestAnimationFrame(frame);
    }
    kickRef.current = kick;
    const onVisible = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
        raf = 0;
      } else kick();
    };
    document.addEventListener('visibilitychange', onVisible);
    const onLost = (e: Event) => {
      e.preventDefault();
      stopped = true;
      cancelAnimationFrame(raf);
      failRef.current();
    };
    canvas.addEventListener('webglcontextlost', onLost);
    kick();

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      kickRef.current = () => {};
      document.removeEventListener('visibilitychange', onVisible);
      canvas.removeEventListener('webglcontextlost', onLost);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      themeObserver.disconnect();
      const w = window as unknown as { __accWelcomeShader?: ShaderStats };
      if (w.__accWelcomeShader === stats) delete w.__accWelcomeShader;
      gl.deleteBuffer(quad);
      gl.deleteProgram(prog);
      // Out of the DOM first, then the context goes: a lost context on a mounted canvas can present one blank frame.
      canvas.remove();
      loseMeshContext(gl);
    };
    // One loop per mount: every prop it reads goes through a ref.
  }, []);

  return (
    <div ref={hostRef} className="acc-welcome-shader">
      {/* The values, as hidden probes the loop reads with getComputedStyle (`meshPalette.ts`); the hex values live in root
          `index.css`, on `.acc-welcome-mesh`, which this canvas sits in. */}
      <span hidden data-acc-wm-surface="" style={{ color: 'var(--sys-color-surface)' }} />
      <span hidden data-acc-wm-veil="" style={{ color: VEIL_PROBE }} />
      {MESH_FIELDS.map((f) => (
        <span key={f} hidden data-acc-wm-field={f} style={{ color: `var(${meshFieldVar(f)})` }} />
      ))}
      <span hidden data-acc-wm-pool="" style={{ color: 'var(--acc-welcome-pool)' }} />
      <span hidden data-acc-wm-spark="" style={{ color: 'var(--sys-color-accent-fixed)' }} />
    </div>
  );
};

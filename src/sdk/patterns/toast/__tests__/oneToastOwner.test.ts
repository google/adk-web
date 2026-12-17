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

// Guards the one toast owner: the words for an act just done go
// in the product's toast, drawn only by the toast pattern (`src/sdk/patterns/toast/`). No other file draws the surface
// snackbar, portals a toast of its own, keeps a toast store, or exports a toast or snackbar of its own; the hosts that
// existed stay as adapters with their old names. The eval run's old snackbar and store are gone.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC, UI_KIT_ROOTS, sourceFiles } from '../../../../../test/sourceIndex.ts';

const stripComments = (code: string) =>
  code.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_m, str?: string) => str ?? '');

const OWNER = 'src/sdk/patterns/toast/';
/** Dev-only pages that render the box statically, never as a toast. */
const DEMO = (p: string) => p.includes('/sdk/gallery/') || p.includes('/library/');
const files = sourceFiles(SRC).filter((f) => !f.path.startsWith(OWNER) && !DEMO(f.path));

/** An export whose name says toast or snackbar: a toast system of its own (the adoption counter's `defining`). */
const TOAST_EXPORT = /export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class|interface|type)\s+(\w*(?:Toast|Snackbar)\w*)/g;
/** The adapters and the box, each with the names it may export. A name missing here fails. */
const ADAPTER_EXPORTS: Record<string, readonly string[]> = {
  'src/contexts/SnackbarContext.tsx': ['ShowSnackbarOptions', 'SnackbarProvider', 'useOptionalSnackbar', 'useSnackbar'],
  'src/features/extensions/extRemovedToast.tsx': ['ExtensionRemovedToastHost', 'clearExtensionRemovedToast', 'showExtensionRemovedToast'],
  'src/ui/feedback/Snackbar.tsx': ['SnackbarSlotAttrs', 'SnackbarSurface'],
};

describe('one toast owner', () => {
  it('draws the surface snackbar only from the toast pattern', () => {
    const found = files.filter((f) => /<SnackbarSurface\b/.test(stripComments(f.text))).map((f) => f.path);
    expect(found).toEqual([]);
    const owner = fs.readFileSync(path.join(SRC, 'sdk/patterns/toast/Toast.tsx'), 'utf8');
    expect(owner).toMatch(/<SnackbarSurface\b/);
  });

  it('keeps no toast store or toast portal outside the owner', () => {
    const named = (f: { path: string }) => /(toast|snackbar)/i.test(path.basename(f.path));
    const portals = files.filter((f) => named(f) && /createPortal\(/.test(stripComments(f.text))).map((f) => f.path);
    expect(portals).toEqual([]);
    const stores = files.filter((f) => named(f) && /useSyncExternalStore\(/.test(stripComments(f.text))).map((f) => f.path);
    expect(stores).toEqual([]);
  });

  it('exports toast and snackbar names only from the adapters', () => {
    const found: Record<string, string[]> = {};
    for (const f of files) {
      if (f.path.startsWith('src/copy')) continue;
      const names = [...stripComments(f.text).matchAll(TOAST_EXPORT)].map((m) => m[1]!);
      if (names.length) found[f.path] = names.sort();
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(ADAPTER_EXPORTS).map(([k, v]) => [k, [...v].sort()])));
  });

  it('retired the eval run snackbar and its store', () => {
    expect(fs.existsSync(path.join(SRC, 'features/evals/dialogs/EvalSnackbar.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(SRC, 'features/evals/dialogs/evalSnackbarStore.ts'))).toBe(false);
  });

  it('mounts the one host in SnackbarProvider, once, at the root', () => {
    const provider = stripComments(fs.readFileSync(path.join(SRC, 'contexts/SnackbarContext.tsx'), 'utf8'));
    expect(provider.match(/<ToastHost\b/g)).toHaveLength(1);
    const main = stripComments(fs.readFileSync(path.join(SRC, 'main.tsx'), 'utf8'));
    expect(main.match(/<SnackbarProvider>/g)).toHaveLength(1);
    const hosts = files.filter((f) => /<ToastHost\b/.test(stripComments(f.text))).map((f) => f.path).sort();
    // The extension adapter's host is the fallback where no provider is mounted (tests); it draws nothing beside it.
    expect(hosts).toEqual(['src/contexts/SnackbarContext.tsx', 'src/features/extensions/extRemovedToast.tsx']);
  });

  const BOTTOM_FLOAT = /\bfixed\b[^'"`\n]*\bbottom-(?:\d|\[)|position:\s*['"]fixed['"][^}]*\bbottom\s*:/;
  const BOTTOM_FLOAT_ALLOWED: Record<string, string> = {
    'src/features/onboarding/ModeOnboarding.tsx': 'the full-page onboarding stepper and arrows, not a toast',
    'src/ui/feedback/ConfettiBurst.tsx': "the provider's one-shot celebration burst around the toast, not a toast itself",
  };
  const productFiles = sourceFiles(UI_KIT_ROOTS).filter((f) => !DEMO(f.path));

  it('pins no other float to the bottom of the window', () => {
    expect(BOTTOM_FLOAT.test("className='fixed bottom-6 right-6 z-50'")).toBe(true);
    expect(BOTTOM_FLOAT.test('className="fixed bottom-[24px] left-1/2 z-[40000] -translate-x-1/2"')).toBe(true);
    expect(BOTTOM_FLOAT.test("style={{ position: 'fixed', bottom: 24, left: '50%' }}")).toBe(true);
    expect(BOTTOM_FLOAT.test("style={{ position: 'fixed', left: 0, top: 0 }}")).toBe(false);
    const found = productFiles.filter((f) => BOTTOM_FLOAT.test(stripComments(f.text))).map((f) => f.path);
    expect(found.filter((f) => !(f in BOTTOM_FLOAT_ALLOWED))).toEqual([]);
  });

  it('shows the trace Copy JSON note in the product toast', () => {
    const code = stripComments(fs.readFileSync(path.join(SRC, 'features/traces/trajectory/TrajectoryPage.tsx'), 'utf8'));
    expect(code).toMatch(/useOptionalSnackbar\(\)/);
    expect(code).toMatch(/showSnackbar\(/);
  });

  it('removes an extension on the details page through the shell host', () => {
    const code = stripComments(fs.readFileSync(path.join(SRC, 'features/extensions/details/ExtensionDetailsPage.tsx'), 'utf8'));
    expect(code).toMatch(/showExtensionRemovedToast\(/);
    expect(code).not.toMatch(/createPortal/);
  });
});

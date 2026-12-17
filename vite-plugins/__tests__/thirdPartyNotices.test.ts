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

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import {
  NOTICES_FILENAME,
  collectBundledPackageDirs,
  formatThirdPartyNotices,
  readAssetNotices,
  readPackageNotice,
  resolvePackageRootFromModuleId,
  thirdPartyNoticesPlugin,
  type BundleMapLike,
} from '../thirdPartyNotices.ts';

type HookFn = (...args: unknown[]) => unknown;
const hookOf = (plugin: Plugin, name: keyof Plugin) => plugin[name] as unknown as HookFn;

const tempDirs: string[] = [];

function makeTempProject(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-notices-'));
  tempDirs.push(dir);
  fs.mkdirSync(path.join(dir, 'node_modules'), { recursive: true });
  return dir;
}

function writeFakePkg(
  rootDir: string,
  name: string,
  opts: { version?: string; license?: string | null; licenseText?: string | null; homepage?: string },
): string {
  const pkgDir = path.join(rootDir, 'node_modules', ...name.split('/'));
  fs.mkdirSync(pkgDir, { recursive: true });
  const pkgJson: Record<string, unknown> = {
    name,
    version: opts.version ?? '1.0.0',
  };
  if (opts.license !== null) pkgJson.license = opts.license ?? 'MIT';
  if (opts.homepage) pkgJson.homepage = opts.homepage;
  fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify(pkgJson, null, 2));
  if (opts.licenseText !== null) {
    fs.writeFileSync(
      path.join(pkgDir, 'LICENSE'),
      opts.licenseText ??
        `MIT License\n\nCopyright (c) 2026 ${name} authors\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software.`,
    );
  }
  return pkgDir;
}

function writeRegister(rootDir: string, assets: unknown[]): void {
  fs.writeFileSync(path.join(rootDir, 'asset-register.json'), JSON.stringify({ schemaVersion: 1, assets }, null, 2));
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('thirdPartyNotices Vite plugin', () => {
  it('resolves regular, scoped, nested, and query-suffixed node_modules package roots', () => {
    expect(resolvePackageRootFromModuleId('/repo/ui/node_modules/react/index.js')).toBe('/repo/ui/node_modules/react');
    expect(resolvePackageRootFromModuleId('/repo/ui/node_modules/@tanstack/react-query/build/index.js')).toBe(
      '/repo/ui/node_modules/@tanstack/react-query',
    );
    expect(resolvePackageRootFromModuleId('\0/repo/ui/node_modules/a/node_modules/b/index.js?commonjs-exports')).toBe(
      '/repo/ui/node_modules/a/node_modules/b',
    );
    expect(resolvePackageRootFromModuleId('/repo/ui/src/App.tsx')).toBeNull();
  });

  it('includes only tree-shaken surviving modules (renderedLength > 0) and deduplicates identical licence bodies', () => {
    const root = makeTempProject();
    const alphaDir = writeFakePkg(root, 'alpha-pkg', {
      version: '2.1.0',
      license: 'MIT',
      licenseText:
        'MIT License\n\nCopyright (c) 2024 Alpha Inc.\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software.',
    });
    const betaDir = writeFakePkg(root, '@scope/beta', {
      version: '3.0.0',
      license: 'MIT',
      licenseText:
        'The MIT License (MIT)\n\nCopyright (c) 2025 Beta LLC\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software.',
    });
    const shakenDir = writeFakePkg(root, 'shaken-out', {
      version: '0.1.0',
      license: 'GPL-3.0-only',
    });
    writeFakePkg(root, 'tailwindcss', {
      version: '3.4.19',
      license: 'MIT',
      licenseText:
        'MIT License\n\nCopyright (c) Tailwind Labs, Inc.\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software.',
    });

    fs.mkdirSync(path.join(root, 'public', 'fonts'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'public', 'fonts', 'OFL.txt'),
      'Copyright 2026 Font Authors\n\nSIL OPEN FONT LICENSE Version 1.1\nPermission is hereby granted.',
    );
    writeRegister(root, [
      {
        path: 'public/fonts/demo-latin.woff2',
        sha256: 'a'.repeat(64),
        kind: 'font',
        description: 'Demo Latin font',
        license: 'OFL-1.1',
        licenseFile: 'public/fonts/OFL.txt',
        copyright: 'Copyright 2026 Font Authors',
        source: 'https://example.com/fonts',
        noticeGroup: 'Demo Sans',
        status: 'ok',
      },
      {
        path: 'public/fonts/demo-ext.woff2',
        sha256: 'b'.repeat(64),
        kind: 'font',
        description: 'Demo Ext font',
        license: 'OFL-1.1',
        licenseFile: 'public/fonts/OFL.txt',
        copyright: 'Copyright 2026 Font Authors',
        source: 'https://example.com/fonts',
        noticeGroup: 'Demo Sans',
        status: 'ok',
      },
      {
        path: 'public/images/avatars/dropped.png',
        sha256: 'c'.repeat(64),
        kind: 'image',
        description: 'Dropped avatar',
        license: 'Apache-2.0',
        source: 'demo',
        noticeGroup: 'Demo Avatars',
        status: 'ok',
      },
    ]);

    const bundle: BundleMapLike = {
      'assets/index.js': {
        type: 'chunk',
        fileName: 'assets/index.js',
        modules: {
          [path.join(alphaDir, 'index.js')]: { renderedLength: 120 },
          [path.join(betaDir, 'dist', 'index.js')]: { renderedLength: 45 },
          [path.join(shakenDir, 'index.js')]: { renderedLength: 0 },
        },
      },
      'assets/index.css': {
        type: 'asset',
        fileName: 'assets/index.css',
        source: '*,:before,:after{--tw-border-spacing-x:0}',
      },
    };

    const plugin = thirdPartyNoticesPlugin({ droppedPublicDirs: ['images/avatars'] });
    hookOf(plugin, 'configResolved')({ root } as unknown as ResolvedConfig);

    const emitted: Array<{ type: string; fileName: string; source: string }> = [];
    hookOf(plugin, 'generateBundle').call(
      { emitFile: (file: { type: string; fileName: string; source: string }) => emitted.push(file) },
      {},
      bundle,
    );

    expect(emitted).toHaveLength(1);
    expect(emitted[0].fileName).toBe(NOTICES_FILENAME);

    const text = emitted[0].source;
    expect(text).toContain('@scope/beta 3.0.0');
    expect(text).toContain('alpha-pkg 2.1.0');
    expect(text).toContain('tailwindcss 3.4.19');
    expect(text).toContain('Copyright (c) 2024 Alpha Inc.');
    expect(text).toContain('Copyright (c) 2025 Beta LLC');
    expect(text).toContain('Copyright (c) Tailwind Labs, Inc.');
    expect(text).not.toContain('shaken-out');
    expect(text).toContain('Demo Sans');
    expect(text).toContain('Files (2): fonts/demo-ext.woff2, fonts/demo-latin.woff2');
    expect(text).not.toContain('Demo Avatars');

    // All three MIT packages share one deduplicated MIT license text block.
    const mitBlocks = text.match(/=== License #\d+: MIT ===/g) ?? [];
    expect(mitBlocks).toHaveLength(1);
    const oflBlocks = text.match(/=== License #\d+: OFL-1\.1 ===/g) ?? [];
    expect(oflBlocks).toHaveLength(1);
  });

  it('fails the build when a bundled package has an unknown or disallowed licence', () => {
    const root = makeTempProject();
    const unknownDir = writeFakePkg(root, 'mystery-pkg', {
      version: '1.2.3',
      license: 'UNLICENSED-PROPRIETARY',
    });
    writeRegister(root, []);

    const plugin = thirdPartyNoticesPlugin();
    hookOf(plugin, 'configResolved')({ root } as unknown as ResolvedConfig);

    const bundle: BundleMapLike = {
      'assets/index.js': {
        type: 'chunk',
        fileName: 'assets/index.js',
        modules: { [path.join(unknownDir, 'index.js')]: { renderedLength: 10 } },
      },
    };

    expect(() =>
      hookOf(plugin, 'generateBundle').call({ emitFile: () => {} }, {}, bundle),
    ).toThrow(/disallowed license "UNLICENSED-PROPRIETARY"/);
  });

  it('fails the build when a bundled package is missing its licence field or LICENSE file', () => {
    const root = makeTempProject();
    const noFieldDir = writeFakePkg(root, 'no-field', { license: null });
    const noFileDir = writeFakePkg(root, 'no-file', { license: 'MIT', licenseText: null });

    expect(() => readPackageNotice(noFieldDir)).toThrow(/no license field/);
    expect(() => readPackageNotice(noFileDir)).toThrow(/no LICENSE file/);
  });

  it('accepts all six allow-listed licences (MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD)', () => {
    const root = makeTempProject();
    const licenses = ['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', '0BSD'];
    const dirs = licenses.map((lic, idx) =>
      writeFakePkg(root, `pkg-${idx}`, {
        license: lic,
        licenseText: `Copyright (c) 2026 Holder ${idx}\n\nTerms for ${lic}.`,
      }),
    );
    const records = dirs.map((d) => readPackageNotice(d));
    const formatted = formatThirdPartyNotices(records, []);
    for (const lic of licenses) {
      expect(formatted).toContain(`License: ${lic}`);
    }
  });

  it('collects vite core licence only when the preload helper virtual module survives', () => {
    const root = makeTempProject();
    writeFakePkg(root, 'vite', {
      version: '6.4.3',
      license: 'MIT',
      licenseText:
        '# Vite core license\nVite is released under the MIT license:\n\nMIT License\n\nCopyright (c) 2019-present, VoidZero Inc.\n\nPermission is hereby granted.\n\n# Licenses of bundled dependencies\nHuge Node-only bundle list that must not appear.',
    });

    const dirs = collectBundledPackageDirs(root, {
      'assets/index.js': {
        type: 'chunk',
        fileName: 'assets/index.js',
        modules: { '\0vite/preload-helper.js': { renderedLength: 42 } },
      },
    });
    expect(dirs).toHaveLength(1);
    const notice = readPackageNotice(dirs[0]);
    expect(notice.licenseBody).not.toContain('Huge Node-only bundle list');
    expect(notice.copyrights).toContain('Copyright (c) 2019-present, VoidZero Inc.');
  });

  it('reads ok and explicitly noticed bundled assets from the real ui/asset-register.json without error', () => {
    const uiRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
    const assets = readAssetNotices(uiRoot, 'asset-register.json');
    const byGroup = new Map(assets.map((a) => [a.group, a]));
    expect([...byGroup.keys()]).not.toContain('Google Sans');
    expect([...byGroup.keys()]).toContain('Google Sans Code');
    expect([...byGroup.keys()]).toContain('Google Sans Flex');
    expect([...byGroup.keys()]).toContain('ADK Logo');
    expect([...byGroup.keys()].some((k) => k.includes('screenshot-'))).toBe(false);

    const materialSymbols = byGroup.get('Material Symbols Rounded');
    expect(materialSymbols).toBeDefined();
    expect(materialSymbols?.license).toBe('Apache-2.0');
    expect(materialSymbols?.licenseBody).toContain('Apache License');
    expect(materialSymbols?.paths).toEqual(['fonts/material-symbols/MaterialSymbolsRounded-Subset.woff2']);

    // Extension emblems and heroes are clean-room Apache-2.0 originals authored in this repo.
    expect(byGroup.get('Example Extension Logo')).toBeUndefined();
  });

  it('emits notices for needs-decision assets only when includeInNotices is true and never emits restricted assets', () => {
    const root = makeTempProject();
    fs.writeFileSync(path.join(root, 'LICENSE'), 'Apache License\nVersion 2.0\n');
    writeRegister(root, [
      {
        path: 'src/platform/extensions/catalog/sample-ext/ui/logo.png',
        sha256: 'a'.repeat(64),
        kind: 'logo',
        description: 'Bundled Apache-2.0 logo awaiting trademark clearance',
        license: 'Apache-2.0',
        licenseFile: 'LICENSE',
        source: 'https://github.com/example/sample-ext',
        noticeGroup: 'Sample Logo',
        includeInNotices: true,
        status: 'needs-decision',
      },
      {
        path: 'src/platform/extensions/catalog/other/ui/logo.svg',
        sha256: 'b'.repeat(64),
        kind: 'logo',
        description: 'Unlicensed third-party trademark awaiting decision',
        license: 'Third-Party Trademark',
        source: 'https://example.com',
        status: 'needs-decision',
      },
      {
        path: 'public/fonts/bad.woff2',
        sha256: 'c'.repeat(64),
        kind: 'font',
        description: 'Restricted proprietary font',
        license: 'Apache-2.0',
        source: 'internal',
        noticeGroup: 'Should Never Emit',
        includeInNotices: true,
        status: 'restricted',
      },
    ]);

    const records = readAssetNotices(root, 'asset-register.json');
    expect(records.map((r) => r.group)).toEqual(['Sample Logo']);
    expect(records[0].paths).toEqual(['src/platform/extensions/catalog/sample-ext/ui/logo.png']);
  });

  it('includes src/sdk/NOTICE.md attribution when present', () => {
    const root = makeTempProject();
    writeRegister(root, []);
    fs.mkdirSync(path.join(root, 'src', 'sdk'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'sdk', 'NOTICE.md'), '# Notice\n\nVercel Labs UI SDK attribution.\n');

    const plugin = thirdPartyNoticesPlugin();
    hookOf(plugin, 'configResolved')({ root } as unknown as ResolvedConfig);

    const emitted: Array<{ type: string; fileName: string; source: string }> = [];
    hookOf(plugin, 'generateBundle').call(
      { emitFile: (file: { type: string; fileName: string; source: string }) => emitted.push(file) },
      {},
      {},
    );

    expect(emitted).toHaveLength(1);
    expect(emitted[0].source).toContain('UI SDK ATTRIBUTION');
    expect(emitted[0].source).toContain('Vercel Labs UI SDK attribution.');
  });
});

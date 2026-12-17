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
 * Generates THIRD_PARTY_NOTICES.txt for production builds with zero external
 * dependencies.
 *
 * In generateBundle, inspects every module that survived tree-shaking
 * (renderedLength > 0), maps node_modules paths to their package directories,
 * validates package licences against ALLOWED_LICENSES, collects bundled
 * build-time runtimes (Tailwind CSS preflight/utilities and Vite's preload
 * helper when present), appends bundled font and artwork notices from
 * ui/asset-register.json, deduplicates identical licence bodies, and emits
 * THIRD_PARTY_NOTICES.txt into the bundle.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

export const NOTICES_FILENAME = 'THIRD_PARTY_NOTICES.txt';
export const DEFAULT_ASSET_REGISTER = 'asset-register.json';

export const ALLOWED_LICENSES: ReadonlySet<string> = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  '0BSD',
]);

export const ALLOWED_ASSET_LICENSES: ReadonlySet<string> = new Set([
  ...ALLOWED_LICENSES,
  'OFL-1.1',
  'CC0-1.0',
]);

export interface ThirdPartyNoticesOptions {
  /** Path to the asset register relative to Vite's project root. Defaults to `asset-register.json`. */
  assetRegisterPath?: string;
  /** Folders under `public/` dropped from this build (omitted from bundled asset notices). */
  droppedPublicDirs?: readonly string[];
  /** Custom allow-list of SPDX licence identifiers for npm packages (defaults to ALLOWED_LICENSES). */
  allowedLicenses?: ReadonlySet<string>;
}

interface PackageJsonShape {
  name?: unknown;
  version?: unknown;
  license?: unknown;
  homepage?: unknown;
  repository?: unknown;
}

interface AssetRegisterEntry {
  path: string;
  sha256: string;
  kind: string;
  description: string;
  license: string;
  licenseFile?: string;
  copyright?: string;
  source: string;
  noticeGroup?: string;
  includeInNotices?: boolean;
  status: 'ok' | 'restricted' | 'needs-decision';
}

interface AssetRegisterFile {
  assets?: AssetRegisterEntry[];
}

export interface PackageNoticeRecord {
  name: string;
  version: string;
  license: string;
  source?: string;
  copyrights: string[];
  licenseBody: string;
  noticeText?: string;
}

export interface AssetNoticeRecord {
  group: string;
  license: string;
  source: string;
  copyrights: string[];
  paths: string[];
  licenseBody?: string;
}

interface OutputChunkLike {
  type: 'chunk';
  fileName: string;
  modules: Record<string, { renderedLength: number }>;
}

interface OutputAssetLike {
  type: 'asset';
  fileName: string;
  source: string | Uint8Array;
}

export type BundleMapLike = Record<string, OutputChunkLike | OutputAssetLike>;

const LICENSE_FILE_RE = /^(?:licen[cs]e|copying)(?:\.[^/]+)?$/i;
const NOTICE_FILE_RE = /^notice(?:\.[^/]+)?$/i;
const COPYRIGHT_LINE_RE = /^copyright\b/i;
const MIT_TITLE_RE = /^(?:#.*|vite is released under the mit license:?|\(?the\s+)?mit\s+licen[cs]e(?:\s*\(mit\))?\)?\.?:?$/i;

function toPosix(filePath: string): string {
  return filePath.split(path.sep).join('/');
}

/** Strips Rollup virtual-module markers and query strings, then extracts the nearest node_modules package root. */
export function resolvePackageRootFromModuleId(moduleId: string): string | null {
  const cleaned = moduleId.replace(/^\0/, '').split('?')[0];
  const posix = toPosix(cleaned);
  const marker = '/node_modules/';
  const idx = posix.lastIndexOf(marker);
  if (idx < 0) return null;

  const after = posix.slice(idx + marker.length);
  const parts = after.split('/').filter(Boolean);
  if (parts.length === 0) return null;

  const pkgRel = parts[0].startsWith('@')
    ? parts.length >= 2
      ? `${parts[0]}/${parts[1]}`
      : null
    : parts[0];
  if (!pkgRel) return null;

  const prefix = cleaned.slice(0, idx + marker.length);
  return path.join(prefix, ...pkgRel.split('/'));
}

function extractLicenseField(raw: unknown): string | null {
  if (typeof raw === 'string' && raw.trim().length > 0) return raw.trim();
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const maybeType = (raw as { type?: unknown }).type;
    if (typeof maybeType === 'string' && maybeType.trim().length > 0) return maybeType.trim();
  }
  return null;
}

function extractSourceUrl(pkg: PackageJsonShape): string | undefined {
  if (typeof pkg.homepage === 'string' && pkg.homepage.trim().length > 0) {
    return pkg.homepage.trim();
  }
  if (typeof pkg.repository === 'string' && pkg.repository.trim().length > 0) {
    return pkg.repository.trim();
  }
  if (pkg.repository && typeof pkg.repository === 'object' && !Array.isArray(pkg.repository)) {
    const url = (pkg.repository as { url?: unknown }).url;
    if (typeof url === 'string' && url.trim().length > 0) {
      return url.trim().replace(/^git\+/, '');
    }
  }
  return undefined;
}

function findMatchingFile(dir: string, pattern: RegExp): string | null {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const names = entries
    .filter((entry) => entry.isFile() && pattern.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
  return names.length > 0 ? path.join(dir, names[0]) : null;
}

/**
 * Separates leading copyright lines from the reusable licence body so each
 * package keeps its exact copyright attribution while identical licence texts
 * are emitted once.
 */
export function splitLicenseText(rawText: string, packageName?: string): { copyrights: string[]; body: string } {
  let text = rawText.replace(/\r\n/g, '\n').trim();
  // Vite's LICENSE.md appends its Node build-time dependencies after its core MIT license.
  if (packageName === 'vite') {
    const bundledIdx = text.indexOf('\n# Licenses of bundled dependencies');
    if (bundledIdx >= 0) {
      text = text.slice(0, bundledIdx).trim();
    }
  }

  const lines = text.split('\n').map((line) => line.replace(/[ \t]+$/g, ''));
  const copyrights: string[] = [];
  const bodyLines: string[] = [];
  let inHeader = true;

  for (const line of lines) {
    const trimmed = line.trim();
    if (inHeader) {
      if (trimmed === '') continue;
      if (COPYRIGHT_LINE_RE.test(trimmed)) {
        copyrights.push(trimmed);
        continue;
      }
      if (MIT_TITLE_RE.test(trimmed) || /^# Vite core license$/i.test(trimmed) || /^Vite is released under/i.test(trimmed)) {
        continue;
      }
      inHeader = false;
    }
    bodyLines.push(line);
  }

  const body = bodyLines.join('\n').trim();
  return {
    copyrights,
    body: body.length > 0 ? body : text,
  };
}

/** Reads and validates one npm package directory against the allow-list. */
export function readPackageNotice(
  pkgDir: string,
  allowedLicenses: ReadonlySet<string> = ALLOWED_LICENSES,
): PackageNoticeRecord {
  const pkgJsonPath = path.join(pkgDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) {
    throw new Error(`thirdPartyNotices: missing package.json in ${pkgDir}`);
  }

  const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')) as PackageJsonShape;
  const name = typeof pkg.name === 'string' && pkg.name.trim() ? pkg.name.trim() : path.basename(pkgDir);
  const version = typeof pkg.version === 'string' && pkg.version.trim() ? pkg.version.trim() : 'unknown';
  const license = extractLicenseField(pkg.license);

  if (!license) {
    throw new Error(`thirdPartyNotices: package "${name}@${version}" has no license field in package.json`);
  }
  if (!allowedLicenses.has(license)) {
    throw new Error(
      `thirdPartyNotices: package "${name}@${version}" uses disallowed license "${license}"` +
        ` (allowed: ${[...allowedLicenses].join(', ')})`,
    );
  }

  const licenseFilePath = findMatchingFile(pkgDir, LICENSE_FILE_RE);
  if (!licenseFilePath) {
    throw new Error(`thirdPartyNotices: package "${name}@${version}" (${license}) has no LICENSE file in ${pkgDir}`);
  }

  const rawLicense = fs.readFileSync(licenseFilePath, 'utf8');
  if (rawLicense.trim().length === 0) {
    throw new Error(`thirdPartyNotices: package "${name}@${version}" has an empty LICENSE file (${licenseFilePath})`);
  }

  const { copyrights, body } = splitLicenseText(rawLicense, name);
  const noticeFilePath = findMatchingFile(pkgDir, NOTICE_FILE_RE);
  const noticeText =
    noticeFilePath && noticeFilePath !== licenseFilePath
      ? fs.readFileSync(noticeFilePath, 'utf8').trim() || undefined
      : undefined;

  return {
    name,
    version,
    license,
    source: extractSourceUrl(pkg),
    copyrights,
    licenseBody: body,
    noticeText,
  };
}

function isDroppedPublicAsset(relPath: string, droppedPublicDirs: readonly string[]): boolean {
  if (!relPath.startsWith('public/')) return false;
  const sub = relPath.slice('public/'.length);
  return droppedPublicDirs.some((dir) => {
    const clean = toPosix(dir).replace(/^\/+|\/+$/g, '');
    return clean.length > 0 && (sub === clean || sub.startsWith(`${clean}/`));
  });
}

/** Reads bundled font and artwork notice groups from ui/asset-register.json. */
export function readAssetNotices(
  rootDir: string,
  assetRegisterPath: string,
  droppedPublicDirs: readonly string[] = [],
): AssetNoticeRecord[] {
  const absRegister = path.resolve(rootDir, assetRegisterPath);
  if (!fs.existsSync(absRegister)) {
    throw new Error(`thirdPartyNotices: asset register not found at ${absRegister}`);
  }

  const parsed = JSON.parse(fs.readFileSync(absRegister, 'utf8')) as AssetRegisterFile;
  const assets = Array.isArray(parsed.assets) ? parsed.assets : [];

  const groups = new Map<
    string,
    {
      license: string;
      source: string;
      copyrights: Set<string>;
      paths: Set<string>;
      licenseFile?: string;
    }
  >();

  for (const entry of assets) {
    if (entry.status === 'restricted') continue;
    if (entry.includeInNotices === false) continue;
    const explicitNotice = entry.includeInNotices === true;
    if (entry.status !== 'ok' && !explicitNotice) continue;
    if (!entry.path.startsWith('public/') && !explicitNotice) continue;
    if (isDroppedPublicAsset(entry.path, droppedPublicDirs)) continue;

    if (!ALLOWED_ASSET_LICENSES.has(entry.license)) {
      throw new Error(
        `thirdPartyNotices: asset "${entry.path}" uses disallowed license "${entry.license}"` +
          ` (allowed: ${[...ALLOWED_ASSET_LICENSES].join(', ')})`,
      );
    }

    const groupName = entry.noticeGroup?.trim() || entry.path;
    const bundledPath = entry.path.startsWith('public/') ? entry.path.slice('public/'.length) : entry.path;
    const existing = groups.get(groupName);
    if (existing) {
      existing.paths.add(bundledPath);
      if (entry.copyright) existing.copyrights.add(entry.copyright.trim());
      if (!existing.licenseFile && entry.licenseFile) existing.licenseFile = entry.licenseFile;
    } else {
      const copyrights = new Set<string>();
      if (entry.copyright) copyrights.add(entry.copyright.trim());
      groups.set(groupName, {
        license: entry.license,
        source: entry.source,
        copyrights,
        paths: new Set([bundledPath]),
        licenseFile: entry.licenseFile,
      });
    }
  }

  const records: AssetNoticeRecord[] = [];
  for (const group of [...groups.keys()].sort((a, b) => a.localeCompare(b))) {
    const info = groups.get(group)!;
    let licenseBody: string | undefined;
    if (info.licenseFile) {
      const licAbs = path.resolve(rootDir, info.licenseFile);
      if (!fs.existsSync(licAbs)) {
        throw new Error(`thirdPartyNotices: licenseFile "${info.licenseFile}" for "${group}" does not exist`);
      }
      const split = splitLicenseText(fs.readFileSync(licAbs, 'utf8'));
      licenseBody = split.body;
      if (info.copyrights.size === 0) {
        for (const c of split.copyrights) info.copyrights.add(c);
      }
    }

    records.push({
      group,
      license: info.license,
      source: info.source,
      copyrights: [...info.copyrights].sort((a, b) => a.localeCompare(b)),
      paths: [...info.paths].sort((a, b) => a.localeCompare(b)),
      licenseBody,
    });
  }

  return records;
}

/** Formats the complete THIRD_PARTY_NOTICES.txt with deduplicated licence texts. */
export function formatThirdPartyNotices(
  packages: readonly PackageNoticeRecord[],
  assets: readonly AssetNoticeRecord[],
  sdkNotice?: string,
): string {
  const sortedPackages = [...packages].sort((a, b) =>
    a.name === b.name ? a.version.localeCompare(b.version) : a.name.localeCompare(b.name),
  );
  const sortedAssets = [...assets].sort((a, b) => a.group.localeCompare(b.group));

  const licenseIdByKey = new Map<string, { id: number; spdx: string; body: string }>();
  const registerLicenseBody = (spdx: string, body: string): number => {
    const key = body.replace(/\s+/g, ' ').trim();
    const existing = licenseIdByKey.get(key);
    if (existing) return existing.id;
    const id = licenseIdByKey.size + 1;
    licenseIdByKey.set(key, { id, spdx, body });
    return id;
  };

  const lines: string[] = [
    'THIRD-PARTY SOFTWARE AND ASSET NOTICES',
    '======================================',
    '',
    'This bundle includes third-party open-source packages, fonts, and artwork.',
    'Duplicate licence texts are deduplicated in the LICENSE TEXTS section below.',
    '',
    '------------------------------------------------------------------------',
    'THIRD-PARTY PACKAGES',
    '------------------------------------------------------------------------',
    '',
  ];

  if (sortedPackages.length === 0) {
    lines.push('(none)', '');
  } else {
    for (const pkg of sortedPackages) {
      const licId = registerLicenseBody(pkg.license, pkg.licenseBody);
      lines.push(`${pkg.name} ${pkg.version}`);
      lines.push(`  License: ${pkg.license} (see License #${licId} below)`);
      if (pkg.source) lines.push(`  Source: ${pkg.source}`);
      for (const c of pkg.copyrights) lines.push(`  ${c}`);
      if (pkg.noticeText) {
        lines.push('  Notice:');
        for (const nLine of pkg.noticeText.split('\n')) {
          lines.push(`    ${nLine}`);
        }
      }
      lines.push('');
    }
  }

  if (sdkNotice) {
    lines.push(
      '------------------------------------------------------------------------',
      'UI SDK ATTRIBUTION',
      '------------------------------------------------------------------------',
      '',
      sdkNotice,
      '',
    );
  }

  if (sortedAssets.length > 0) {
    lines.push(
      '------------------------------------------------------------------------',
      'BUNDLED FONTS AND ARTWORK',
      '------------------------------------------------------------------------',
      '',
    );
    for (const asset of sortedAssets) {
      const licRef = asset.licenseBody
        ? ` (see License #${registerLicenseBody(asset.license, asset.licenseBody)} below)`
        : '';
      lines.push(`${asset.group}`);
      lines.push(`  License: ${asset.license}${licRef}`);
      lines.push(`  Source: ${asset.source}`);
      for (const c of asset.copyrights) lines.push(`  ${c}`);
      lines.push(`  Files (${asset.paths.length}): ${asset.paths.join(', ')}`);
      lines.push('');
    }
  }

  lines.push(
    '------------------------------------------------------------------------',
    'LICENSE TEXTS',
    '------------------------------------------------------------------------',
    '',
  );

  for (const entry of licenseIdByKey.values()) {
    lines.push(`=== License #${entry.id}: ${entry.spdx} ===`, '', entry.body, '');
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

/** Collects bundled third-party package directories from Rollup's output bundle. */
export function collectBundledPackageDirs(rootDir: string, bundle: BundleMapLike): string[] {
  const pkgDirs = new Set<string>();
  let hasViteRuntimeHelper = false;
  let hasTailwindCss = false;

  for (const item of Object.values(bundle)) {
    if (item.type === 'chunk') {
      for (const [moduleId, info] of Object.entries(item.modules)) {
        if (!info || info.renderedLength <= 0) continue;
        if (moduleId.startsWith('\0vite/')) {
          hasViteRuntimeHelper = true;
          continue;
        }
        const pkgDir = resolvePackageRootFromModuleId(moduleId);
        if (pkgDir) pkgDirs.add(pkgDir);
      }
    } else if (item.type === 'asset' && item.fileName.endsWith('.css')) {
      const cssText = typeof item.source === 'string' ? item.source : Buffer.from(item.source).toString('utf8');
      if (cssText.includes('--tw-')) {
        hasTailwindCss = true;
      }
    }
  }

  if (hasTailwindCss) {
    const twDir = path.join(rootDir, 'node_modules', 'tailwindcss');
    if (fs.existsSync(path.join(twDir, 'package.json'))) {
      pkgDirs.add(twDir);
    }
  }

  if (hasViteRuntimeHelper) {
    const viteDir = path.join(rootDir, 'node_modules', 'vite');
    if (fs.existsSync(path.join(viteDir, 'package.json'))) {
      pkgDirs.add(viteDir);
    }
  }

  return [...pkgDirs].sort((a, b) => a.localeCompare(b));
}

export function thirdPartyNoticesPlugin(options: ThirdPartyNoticesOptions = {}): Plugin {
  const assetRegisterPath = options.assetRegisterPath ?? DEFAULT_ASSET_REGISTER;
  const droppedPublicDirs = options.droppedPublicDirs ?? [];
  const allowedLicenses = options.allowedLicenses ?? ALLOWED_LICENSES;
  let rootDir = process.cwd();

  return {
    name: 'acc-third-party-notices',
    apply: 'build',
    configResolved(config) {
      rootDir = config.root;
    },
    generateBundle(_outputOptions, bundle) {
      const pkgDirs = collectBundledPackageDirs(rootDir, bundle as unknown as BundleMapLike);
      const packages = pkgDirs.map((dir) => readPackageNotice(dir, allowedLicenses));
      const assets = readAssetNotices(rootDir, assetRegisterPath, droppedPublicDirs);
      const sdkNoticePath = path.join(rootDir, 'src', 'sdk', 'NOTICE.md');
      const sdkNotice = fs.existsSync(sdkNoticePath)
        ? fs.readFileSync(sdkNoticePath, 'utf8').replace(/\r\n/g, '\n').trim() || undefined
        : undefined;
      const source = formatThirdPartyNotices(packages, assets, sdkNotice);

      this.emitFile({
        type: 'asset',
        fileName: NOTICES_FILENAME,
        source,
      });
    },
  };
}

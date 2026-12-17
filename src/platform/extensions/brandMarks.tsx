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
 * Declarative extension content marks (`ExtensionMark`, supporting `/brand/extensions/<ext>/icons/<id>?v=...(&dark=...)`
 * and `symbol:<name>` Material Symbols).
 */
import React from 'react';
import { useOptionalTheme } from '../../contexts/ThemeContext.tsx';
import { Icon } from '../../styles/Icons.tsx';
import { hasMaterialSymbol } from '../../styles/materialSymbolsSubset.ts';

const EXT_ICON_RE =
  /^\/brand\/extensions\/([a-z0-9][a-z0-9._-]{0,63})\/icons\/([a-z0-9][a-z0-9_-]{0,63})\?v=([0-9a-f]{8,64})(?:&dark=([0-9a-f]{8,64}))?$/;
const SYMBOL_PREFIX = 'symbol:';

/** Returns the bundled Material Symbol name for a `symbol:<name>` ref, else null. */
function bundledSymbolOf(icon: string): string | null {
  if (!icon.startsWith(SYMBOL_PREFIX)) return null;
  const name = icon.slice(SYMBOL_PREFIX.length);
  return hasMaterialSymbol(name) ? name : null;
}

/** True when `icon` is a safe same-origin extension icon URL or a bundled `symbol:<name>`. */
export function isSafeExtensionMark(icon: string): boolean {
  if (bundledSymbolOf(icon) !== null) return true;
  const urlMatch = EXT_ICON_RE.exec(icon);
  return Boolean(urlMatch && !urlMatch[2].endsWith('-dark'));
}

export const ExtensionMark: React.FC<{ icon: string; size?: number }> = ({ icon, size = 18 }) => {
  const theme = useOptionalTheme();
  const isDark =
    theme !== null
      ? theme.mode === 'dark'
      : typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

  const symbolName = bundledSymbolOf(icon);
  if (symbolName) {
    return (
      <Icon size={size} aria-hidden className="shrink-0" data-extension-mark={symbolName}>
        {symbolName}
      </Icon>
    );
  }

  const urlMatch = EXT_ICON_RE.exec(icon);
  if (!urlMatch || urlMatch[2].endsWith('-dark')) return null;
  const [, extName, iconId, digest, darkDigest] = urlMatch;
  const src =
    isDark && darkDigest
      ? `/brand/extensions/${extName}/icons/${iconId}-dark?v=${darkDigest}`
      : `/brand/extensions/${extName}/icons/${iconId}?v=${digest}`;
  return (
    <img
      src={src}
      alt=""
      aria-hidden
      width={size}
      height={size}
      data-extension-mark={iconId}
      className="shrink-0 object-contain"
    />
  );
};

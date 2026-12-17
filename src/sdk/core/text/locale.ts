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

// The page's and the person's language as tags `Intl` accepts. Browsers and systems hand out tags every `Intl`
// constructor rejects with a RangeError: `lang="en_US"` in markup, `en-US@posix` from headless Chromium on Linux,
// `de_DE.UTF-8@euro` from a POSIX shell. Nothing here reads the DOM or `navigator` until it is called.

/** No real language tag is this long; longer input is refused before `Intl` sees it, so the cost stays bounded. */
const MAX_TAG_LENGTH = 255;

/**
 * A language tag `Intl` accepts, read from a BCP 47 tag or a POSIX locale (`en_US`, `de_DE.UTF-8@euro`), or
 * undefined for none or one it can't repair. Linear in the input: one scan, no backtracking pattern.
 */
export function toLocale(tag: string | null | undefined): string | undefined {
  if (!tag) return undefined;
  let end = tag.length;
  for (let index = 0; index < tag.length; index++) {
    const char = tag.charCodeAt(index);
    // A POSIX locale's encoding (`.UTF-8`) and modifier (`@euro`) go.
    if (char === 46 /* . */ || char === 64 /* @ */) {
      end = index;
      break;
    }
  }
  const trimmed = tag.slice(0, end).trim();
  if (!trimmed || trimmed.length > MAX_TAG_LENGTH) return undefined;
  try {
    return Intl.getCanonicalLocales(trimmed.split('_').join('-'))[0];
  } catch {
    return undefined;
  }
}

type NavigatorLike = { languages?: readonly string[]; language?: string };

/**
 * The person's language, which their typing is in: the first of `navigator.languages` that `Intl` accepts (an
 * unusable first entry falls through to the next), else `navigator.language`. Undefined without a navigator.
 */
export function userLocale(nav: NavigatorLike | undefined = typeof navigator === 'undefined' ? undefined : navigator): string | undefined {
  if (!nav) return undefined;
  for (const tag of nav.languages ?? []) {
    const locale = toLocale(tag);
    if (locale) return locale;
  }
  return toLocale(nav.language);
}

/**
 * The language of the page around an element, or of the whole page: the nearest `lang` that `Intl` accepts. An
 * unusable `lang` (`en_US!`) defers to the next ancestor's; an empty `lang=""` means "unknown" in HTML, so it stops
 * the walk. Falls back to `userLocale()`. Undefined without a document.
 */
export function pageLocale(el?: Element | null): string | undefined {
  if (typeof document === 'undefined' && !el) return undefined;
  const start = el ?? document.documentElement;
  for (let node: Element | null = start.closest('[lang]'); node; node = node.parentElement?.closest('[lang]') ?? null) {
    const lang = node.getAttribute('lang') ?? '';
    if (!lang.trim()) break;
    const locale = toLocale(lang);
    if (locale) return locale;
  }
  return userLocale();
}

/**
 * What a component formats and matches in: its own `locale` option when `Intl` accepts it, else the page's
 * language around `el`, else `en-US` (so markup never depends on the machine's own language).
 */
export function localeOf(explicit?: string | null, el?: Element | null): string {
  return toLocale(explicit) ?? (el || typeof document !== 'undefined' ? pageLocale(el) : undefined) ?? 'en-US';
}

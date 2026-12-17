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
 * Strips HTML comments (`<!-- ... -->`) and CSS block comments inside inline
 * `<style>` blocks from the built `index.html`, leaving the source `index.html`
 * (and its generator sentinel comments) untouched.
 *
 * Inline `<script>` blocks and quoted strings inside CSS rules or HTML tag
 * attributes are preserved verbatim.
 */

import type { Plugin } from 'vite';

const WORD_CHAR_RE = /[\w-]/;

/** Removes CSS block comments while preserving single- and double-quoted strings. */
export function stripCssComments(css: string): string {
  let out = '';
  let i = 0;
  const len = css.length;

  while (i < len) {
    const ch = css[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < len) {
        if (css[j] === '\\' && j + 1 < len) {
          j += 2;
          continue;
        }
        if (css[j] === quote) {
          j += 1;
          break;
        }
        j += 1;
      }
      out += css.slice(i, j);
      i = j;
      continue;
    }

    if (ch === '/' && i + 1 < len && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      const nextIdx = end === -1 ? len : end + 2;
      const prevChar = out.length > 0 ? out[out.length - 1] : '';
      const nextChar = nextIdx < len ? css[nextIdx] : '';
      if (WORD_CHAR_RE.test(prevChar) && WORD_CHAR_RE.test(nextChar)) {
        out += ' ';
      }
      i = nextIdx;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out.replace(/^[ \t]*\r?\n/gm, (match, offset: number) => (offset === 0 ? match : '')).replace(/\n{3,}/g, '\n\n');
}

const SCRIPT_OPEN_RE = /^<script\b[^>]*>/i;
const SCRIPT_CLOSE_RE = /<\/script\s*>/i;
const STYLE_OPEN_RE = /^<style\b[^>]*>/i;
const STYLE_CLOSE_RE = /<\/style\s*>/i;

/** Removes HTML comments and CSS comments inside inline `<style>` blocks without altering `<script>` blocks. */
export function stripHtmlAndStyleComments(html: string): string {
  let out = '';
  let i = 0;
  const len = html.length;

  while (i < len) {
    if (html[i] === '<') {
      // HTML comment outside tags/scripts/styles.
      if (html.startsWith('<!--', i)) {
        const end = html.indexOf('-->', i + 4);
        i = end === -1 ? len : end + 3;
        continue;
      }

      // Preserve inline <script>...</script> verbatim.
      const scriptMatch = SCRIPT_OPEN_RE.exec(html.slice(i));
      if (scriptMatch) {
        const bodyStart = i + scriptMatch[0].length;
        const closeMatch = SCRIPT_CLOSE_RE.exec(html.slice(bodyStart));
        const end = closeMatch ? bodyStart + closeMatch.index + closeMatch[0].length : len;
        out += html.slice(i, end);
        i = end;
        continue;
      }

      // Strip CSS comments inside <style>...</style>.
      const styleMatch = STYLE_OPEN_RE.exec(html.slice(i));
      if (styleMatch) {
        const openTag = styleMatch[0];
        const bodyStart = i + openTag.length;
        const closeMatch = STYLE_CLOSE_RE.exec(html.slice(bodyStart));
        if (closeMatch) {
          const innerCss = html.slice(bodyStart, bodyStart + closeMatch.index);
          const closeTag = closeMatch[0];
          out += `${openTag}${stripCssComments(innerCss)}${closeTag}`;
          i = bodyStart + closeMatch.index + closeTag.length;
          continue;
        }
      }

      // Copy normal HTML tag respecting quoted attribute values.
      let j = i + 1;
      let quote: string | null = null;
      while (j < len) {
        const c = html[j];
        if (quote) {
          if (c === quote) quote = null;
        } else if (c === '"' || c === "'") {
          quote = c;
        } else if (c === '>') {
          j += 1;
          break;
        }
        j += 1;
      }
      out += html.slice(i, j);
      i = j;
      continue;
    }

    out += html[i];
    i += 1;
  }

  return out.replace(/\n[ \t]*\n/g, '\n');
}

export function stripHtmlCommentsPlugin(): Plugin {
  return {
    name: 'acc-strip-html-comments',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return stripHtmlAndStyleComments(html);
      },
    },
  };
}

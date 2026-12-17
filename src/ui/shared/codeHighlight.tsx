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

import React from 'react';

/**
 * Syntax colour for the code blocks.
 * A small tokenizer, not a grammar: enough for the Java, JavaScript-like, Python, shell and JSON
 * samples the pages show, tolerant of half-written code (an unclosed string or comment colours
 * to the end, so code being typed in reads right on every frame).
 *
 * Colours are the product's code palette roles, as the CodeMirror theme maps them
 * (`code/codeEditorTheme.ts`): keywords purple, strings green, comments grey italic, numbers and
 * types yellow, functions and JSON keys pink, punctuation grey. On the white block they use the
 * light palette (`code-light-*`, every one AA on white); in dark mode the always-dark `code-*`.
 */

type Tone = 'keyword' | 'string' | 'comment' | 'number' | 'type' | 'function' | 'property' | 'punctuation';

const TONE: Record<Tone, string> = {
  keyword: 'text-[color:var(--sys-color-code-light-purple-text)] dark:text-[color:var(--sys-color-code-purple-text)]',
  string: 'text-[color:var(--sys-color-code-light-green-text)] dark:text-[color:var(--sys-color-code-green-text)]',
  comment: 'italic text-[color:var(--sys-color-code-light-grey-text)] dark:text-[color:var(--sys-color-code-grey-text)]',
  number: 'text-[color:var(--sys-color-code-light-yellow-text)] dark:text-[color:var(--sys-color-code-yellow-text)]',
  type: 'text-[color:var(--sys-color-code-light-yellow-text)] dark:text-[color:var(--sys-color-code-yellow-text)]',
  function: 'text-[color:var(--sys-color-code-light-pink-text)] dark:text-[color:var(--sys-color-code-pink-text)]',
  property: 'text-[color:var(--sys-color-code-light-pink-text)] dark:text-[color:var(--sys-color-code-pink-text)]',
  punctuation: 'text-[color:var(--sys-color-code-light-grey-text)] dark:text-[color:var(--sys-color-code-grey-text)]',
};

interface Token {
  text: string;
  tone?: Tone;
}

const C_KEYWORDS = new Set(
  'abstract assert break case catch class const continue default do else enum export extends final finally for function if implements import in instanceof interface let new package private protected public return static super switch this throw throws try var while yield async await of from true false null undefined'.split(
    ' ',
  ),
);
const C_TYPES = new Set('boolean byte char double float int long short void string number any'.split(' '));

/** C-family (Java, JavaScript, TypeScript, Kotlin, Go, C#): one pass of a sticky regex. */
function tokenizeCLike(code: string): Token[] {
  const re =
    /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|("(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?|`(?:[^`\\]|\\.)*`?)|(@[A-Za-z_]\w*)|(\b\d+(?:\.\d+)?[fFdDlL]?\b)|([A-Za-z_$][\w$]*)|([{}()[\];,.<>+\-*/%=!&|?:^~]+)|(\s+|[\s\S])/gy;
  const out: Token[] = [];
  // The last punctuation seen, so an object key (`{ role: …`, `, parts: …`) reads as a property.
  let lastPunct = '';
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    const [all, comment, string, annotation, number, word, punct] = m;
    if (comment) out.push({ text: all, tone: 'comment' });
    else if (string) out.push({ text: all, tone: 'string' });
    else if (annotation) out.push({ text: all, tone: 'type' });
    else if (number) out.push({ text: all, tone: 'number' });
    else if (word) {
      const rest = code.slice(re.lastIndex);
      const tone: Tone | undefined = C_KEYWORDS.has(word)
        ? 'keyword'
        : C_TYPES.has(word) || /^[A-Z]/.test(word)
          ? 'type'
          : /^\s*\(/.test(rest)
            ? 'function'
            : /[{,]$/.test(lastPunct) && /^\s*:(?!:)/.test(rest)
              ? 'property'
              : undefined;
      out.push({ text: all, tone });
    } else if (punct) out.push({ text: all, tone: 'punctuation' });
    else out.push({ text: all });
    if (word || punct) lastPunct = punct ?? '';
    if (re.lastIndex === m.index) re.lastIndex++;
  }
  return out;
}

const PY_KEYWORDS = new Set(
  'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(
    ' ',
  ),
);
const PY_TYPES = new Set('bool bytes dict float int list object set str tuple'.split(' '));

/** Python: keyword arguments (`role="user"`) read as properties, like a JSON key. */
function tokenizePython(code: string): Token[] {
  const re =
    /(#[^\n]*)|([rRbBfFuU]{0,2}(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?))|(@[A-Za-z_][\w.]*)|(\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?j?\b)|([A-Za-z_]\w*)|([{}()[\];,.:<>+\-*/%=!&|^~]+)|(\s+|[\s\S])/gy;
  const out: Token[] = [];
  let depth = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    const [all, comment, string, decorator, number, word, punct] = m;
    if (comment) out.push({ text: all, tone: 'comment' });
    else if (string) out.push({ text: all, tone: 'string' });
    else if (decorator) out.push({ text: all, tone: 'type' });
    else if (number) out.push({ text: all, tone: 'number' });
    else if (word) {
      const rest = code.slice(re.lastIndex);
      const tone: Tone | undefined = PY_KEYWORDS.has(word)
        ? 'keyword'
        : PY_TYPES.has(word) || /^[A-Z]/.test(word)
          ? 'type'
          : /^\s*\(/.test(rest)
            ? 'function'
            : depth > 0 && /^\s*=(?!=)/.test(rest)
              ? 'property'
              : undefined;
      out.push({ text: all, tone });
    } else if (punct) {
      for (const ch of punct) depth += '([{'.includes(ch) ? 1 : ')]}'.includes(ch) ? -1 : 0;
      depth = Math.max(0, depth);
      out.push({ text: all, tone: 'punctuation' });
    } else out.push({ text: all });
    if (re.lastIndex === m.index) re.lastIndex++;
  }
  return out;
}

const SHELL_BUILTINS = new Set('alias cd echo eval exec export set source unset'.split(' '));

/** A double-quoted shell string: green, with any `$VAR` / `${VAR}` inside it in the variable tone. */
function shellString(text: string): Token[] {
  return text
    .split(/(\$\{[^}]*\}?|\$[A-Za-z_]\w*)/)
    .filter(Boolean)
    .map((part): Token => ({ text: part, tone: part.startsWith('$') ? 'type' : 'string' }));
}

/**
 * Shell (install steps, curl): the command word pink (builtins such as `export` purple), strings
 * green, variables yellow, line continuations grey. A single-quoted JSON body (`-d '{…}'`) is
 * coloured as JSON.
 */
function tokenizeShell(code: string): Token[] {
  const re =
    /((?:^|(?<=\s))#[^\n]*)|('[^']*'?)|("(?:[^"\\]|\\.)*"?)|(\$\{[^}]*\}?|\$[A-Za-z_]\w*)|(\\\n)|([A-Za-z_]\w*=)|(\n)|(&&|\|\||[|;()<>&]+)|(\s+)|([^\s'"$\\;|&()<>]+|[\s\S])/gy;
  const out: Token[] = [];
  let atCommand = true;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    const [all, comment, single, double, variable, continuation, assign, newline, operator, space] = m;
    if (comment) out.push({ text: all, tone: 'comment' });
    else if (single) {
      const closed = single.length > 1 && single.endsWith("'");
      const body = single.slice(1, closed ? -1 : undefined);
      if (/^\s*[{[]/.test(body)) {
        out.push({ text: "'", tone: 'punctuation' }, ...tokenizeJson(body));
        if (closed) out.push({ text: "'", tone: 'punctuation' });
      } else out.push({ text: all, tone: 'string' });
      atCommand = false;
    } else if (double) {
      out.push(...shellString(all));
      atCommand = false;
    } else if (variable) {
      out.push({ text: all, tone: 'type' });
      atCommand = false;
    } else if (continuation) out.push({ text: '\\', tone: 'punctuation' }, { text: '\n' });
    else if (assign) out.push({ text: all.slice(0, -1), tone: 'property' }, { text: '=', tone: 'punctuation' });
    else if (newline) {
      out.push({ text: all });
      atCommand = true;
    } else if (operator) {
      out.push({ text: all, tone: 'punctuation' });
      atCommand = true;
    } else if (space) out.push({ text: all });
    else {
      out.push({ text: all, tone: atCommand ? (SHELL_BUILTINS.has(all) ? 'keyword' : 'function') : undefined });
      atCommand = false;
    }
    if (re.lastIndex === m.index) re.lastIndex++;
  }
  return out;
}

/** JSON: keys pink, string values green, numbers and literals yellow, punctuation grey. */
function tokenizeJson(code: string): Token[] {
  const re = /("(?:[^"\\\n]|\\.)*"?)(\s*:)?|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b|\btrue\b|\bfalse\b|\bnull\b)|([{}[\],:]+)|(\s+|[^\s"{}[\],:]+)/gy;
  const out: Token[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    const [all, string, colon, literal, punct] = m;
    if (string) {
      out.push({ text: string, tone: colon ? 'property' : 'string' });
      if (colon) out.push({ text: colon, tone: 'punctuation' });
    } else if (literal) out.push({ text: all, tone: 'number' });
    else if (punct) out.push({ text: all, tone: 'punctuation' });
    else out.push({ text: all });
    if (re.lastIndex === m.index) re.lastIndex++;
  }
  return out;
}

const C_LIKE = new Set(['java', 'javascript', 'js', 'node.js', 'typescript', 'ts', 'tsx', 'jsx', 'kotlin', 'go', 'c', 'c++', 'cpp', 'c#', 'csharp', 'swift', 'dart']);
const PYTHON = new Set(['python', 'py']);
const SHELL = new Set(['shell', 'bash', 'sh', 'zsh', 'console', 'terminal', 'curl', 'rest']);

const tokenizerFor = (language: string): ((code: string) => Token[]) | null => {
  const lang = language.trim().toLowerCase();
  if (lang === 'json') return tokenizeJson;
  if (PYTHON.has(lang)) return tokenizePython;
  if (SHELL.has(lang)) return tokenizeShell;
  if (C_LIKE.has(lang)) return tokenizeCLike;
  return null;
};

/** Whether `language` (a block's label, e.g. "Java", "Python", "Shell") gets syntax colour. */
export const canHighlight = (language: string) => tokenizerFor(language) !== null;

/** `code` as coloured lines: one array of spans per line, so a block can number and lay out rows. */
export function highlightLines(code: string, language: string): React.ReactNode[][] {
  const tokens = (tokenizerFor(language) ?? tokenizeCLike)(code);
  const lines: React.ReactNode[][] = [[]];
  let key = 0;
  for (const token of tokens) {
    token.text.split('\n').forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part) {
        lines[lines.length - 1].push(
          token.tone ? (
            <span key={key++} className={TONE[token.tone]}>
              {part}
            </span>
          ) : (
            <React.Fragment key={key++}>{part}</React.Fragment>
          ),
        );
      }
    });
  }
  return lines;
}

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
 * The YAML subset the extension files use (`agents-cli-extension.yaml` and `catalog.yaml`), read and written without a YAML
 * dependency. Reading is strict: anything outside the subset throws instead of guessing, so a file that loads here
 * reads the same under PyYAML (agents-cli's `yaml.safe_load`).
 *
 * The subset: `#` comments; block mappings (`key: value`, `key:` then an indented block); block sequences (`- value`,
 * `- key: value`); one-line flow sequences (`[a, "b"]`) and flow mappings (`{ a: b, c: [d] }`); double- and
 * single-quoted strings; plain scalars, where `true`/`false`, `null`/`~` and decimal numbers are typed and anything
 * else is a string.
 *
 * Rejected: anchors, aliases and tags; block scalars (`|`, `>`); documents (`---`); tabs; duplicate keys; and plain
 * scalars YAML reads differently from how they look (one starting with `@`, `` ` ``, `%`, `>`, `|`; the YAML 1.1
 * booleans `yes`/`no`/`on`/`off`, which PyYAML reads as true/false). Quote those.
 */

export type YamlValue = string | number | boolean | null | YamlValue[] | { [key: string]: YamlValue };

export class YamlError extends Error {}

interface Line {
  /** 1-based, for messages. */
  no: number;
  indent: number;
  text: string;
}

/** The text before a comment: a `#` at the start or after a space, outside quotes. */
function stripComment(text: string): string {
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\' && quote === '"') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      if (i === 0 || /[\s[{,:]/.test(text[i - 1])) quote = c;
    } else if (c === '#' && (i === 0 || /\s/.test(text[i - 1]))) {
      return text.slice(0, i);
    }
  }
  return text;
}

function lines(src: string): Line[] {
  const out: Line[] = [];
  src.split(/\r?\n/).forEach((raw, i) => {
    const no = i + 1;
    const lead = /^[ \t]*/.exec(raw)![0];
    if (lead.includes('\t')) throw new YamlError(`line ${no}: indent with spaces, not tabs`);
    const text = stripComment(raw).trimEnd();
    if (!text.trim()) return;
    if (/^(---|\.\.\.)(\s|$)/.test(text)) throw new YamlError(`line ${no}: one document per file (no "---")`);
    if (/^%/.test(text)) throw new YamlError(`line ${no}: directives are not supported`);
    out.push({ no, indent: lead.length, text: text.slice(lead.length) });
  });
  return out;
}

const YAML11_BOOL = /^(y|Y|yes|Yes|YES|n|N|no|No|NO|on|On|ON|off|Off|OFF)$/;
const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?$/;
/** Plain scalars PyYAML (YAML 1.1) types differently from this reader: octal, hex, `+1`, `.5`, `1_000`, `.inf`, sexagesimal `1:20`, dates. */
const YAML11_TYPED = /^([-+]?0\d|[-+]?0[xo]|\+\d|[-+]?\.\d|[-+]?\d[\d_]*_|[-+]?\.(inf|nan)$|\d+(:[0-5]?\d)+(\.\d*)?$|\d{4}-\d\d?-\d\d?)/i;

/** A plain (unquoted) scalar. */
function plain(text: string, no: number): YamlValue {
  const s = text.trim();
  const quoteIt = (why: string) => new YamlError(`line ${no}: quote ${JSON.stringify(s)} (${why})`);
  if (/^[&*!|>@`%]|^[-?:](\s|$)/.test(s)) throw quoteIt('it starts with a YAML indicator');
  if (/:(\s|$)|\s#/.test(s)) throw quoteIt('": " and " #" end a plain scalar');
  if (YAML11_BOOL.test(s)) throw quoteIt('YAML 1.1 reads it as a boolean');
  if (!NUMBER.test(s) && YAML11_TYPED.test(s)) throw quoteIt('YAML 1.1 reads it as a number or a date');
  if (s === 'true' || s === 'True' || s === 'TRUE') return true;
  if (s === 'false' || s === 'False' || s === 'FALSE') return false;
  if (s === '' || s === '~' || s === 'null' || s === 'Null' || s === 'NULL') return null;
  if (NUMBER.test(s)) return Number(s);
  return s;
}

/** Reads one quoted string at `text[0]`; returns it and the rest. */
function quoted(text: string, no: number): [string, string] {
  const q = text[0];
  let out = '';
  for (let i = 1; i < text.length; i++) {
    const c = text[i];
    if (q === "'" && c === "'") {
      if (text[i + 1] === "'") {
        out += "'";
        i++;
        continue;
      }
      return [out, text.slice(i + 1)];
    }
    if (q === '"' && c === '"') return [out, text.slice(i + 1)];
    if (q === '"' && c === '\\') {
      const e = text[++i];
      const map: Record<string, string> = { n: '\n', t: '\t', '"': '"', '\\': '\\', '/': '/', r: '\r', '0': '\0' };
      if (e === 'u') {
        out += String.fromCharCode(parseInt(text.slice(i + 1, i + 5), 16));
        i += 4;
      } else if (e in map) out += map[e];
      else throw new YamlError(`line ${no}: unsupported escape \\${e}`);
      continue;
    }
    out += c;
  }
  throw new YamlError(`line ${no}: unterminated string`);
}

/** A whole-line scalar: quoted, flow, or plain. */
function scalarOrFlow(text: string, no: number): YamlValue {
  const s = text.trim();
  if (s.startsWith('[') || s.startsWith('{')) {
    const [value, rest] = flow(s, no);
    if (rest.trim()) throw new YamlError(`line ${no}: unexpected ${JSON.stringify(rest.trim())} after a flow collection`);
    return value;
  }
  if (s.startsWith('"') || s.startsWith("'")) {
    const [value, rest] = quoted(s, no);
    if (rest.trim()) throw new YamlError(`line ${no}: unexpected ${JSON.stringify(rest.trim())} after a string`);
    return value;
  }
  return plain(s, no);
}

/** Reads one flow value at the start of `text`; returns it and the rest. */
function flow(text: string, no: number): [YamlValue, string] {
  let s = text.trimStart();
  if (s.startsWith('[')) {
    const out: YamlValue[] = [];
    s = s.slice(1).trimStart();
    if (s.startsWith(']')) return [out, s.slice(1)];
    for (;;) {
      const [item, rest] = flow(s, no);
      out.push(item);
      s = rest.trimStart();
      if (s.startsWith(',')) s = s.slice(1).trimStart();
      else if (s.startsWith(']')) return [out, s.slice(1)];
      else throw new YamlError(`line ${no}: expected "," or "]" in a flow sequence`);
    }
  }
  if (s.startsWith('{')) {
    const out: Record<string, YamlValue> = {};
    s = s.slice(1).trimStart();
    if (s.startsWith('}')) return [out, s.slice(1)];
    for (;;) {
      let key: string;
      if (s.startsWith('"') || s.startsWith("'")) [key, s] = quoted(s, no);
      else {
        const m = /^([^:,{}[\]]+?):(\s|$)/.exec(s);
        if (!m) throw new YamlError(`line ${no}: expected "key: value" in a flow mapping`);
        key = String(plain(m[1], no));
        s = s.slice(m[1].length);
      }
      s = s.trimStart();
      if (!s.startsWith(':')) throw new YamlError(`line ${no}: expected ":" after ${JSON.stringify(key)}`);
      if (key in out) throw new YamlError(`line ${no}: duplicate key ${JSON.stringify(key)}`);
      const [value, rest] = flow(s.slice(1), no);
      out[key] = value;
      s = rest.trimStart();
      if (s.startsWith(',')) s = s.slice(1).trimStart();
      else if (s.startsWith('}')) return [out, s.slice(1)];
      else throw new YamlError(`line ${no}: expected "," or "}" in a flow mapping`);
    }
  }
  if (s.startsWith('"') || s.startsWith("'")) return quoted(s, no);
  const m = /^[^,\]}]*/.exec(s)!;
  return [plain(m[0], no), s.slice(m[0].length)];
}

/** A block mapping key at the start of a line's text, and the text after its `:`; null when it isn't one. */
function keyOf(text: string, no: number): [string, string] | null {
  if (text.startsWith('"') || text.startsWith("'")) {
    const [key, rest] = quoted(text, no);
    const m = /^\s*:(\s|$)/.exec(rest);
    return m ? [key, rest.slice(m[0].length)] : null;
  }
  const m = /^([^\s"'[\]{},#][^:]*?|[^\s"'[\]{},#]):(\s|$)/.exec(text);
  if (!m) return null;
  const key = plain(m[1], no);
  return [String(key), text.slice(m[0].length)];
}

class Parser {
  private i = 0;
  constructor(private readonly ls: Line[]) {}

  parse(): YamlValue {
    if (!this.ls.length) return null;
    const value = this.block(this.ls[0].indent);
    if (this.i < this.ls.length) throw new YamlError(`line ${this.ls[this.i].no}: unexpected indentation`);
    return value;
  }

  /** The block (mapping, sequence or scalar) whose lines start at `indent`. */
  private block(indent: number): YamlValue {
    const first = this.ls[this.i];
    if (first.text === '-' || first.text.startsWith('- ')) return this.sequence(indent);
    if (keyOf(first.text, first.no)) return this.mapping(indent);
    this.i++;
    return scalarOrFlow(first.text, first.no);
  }

  /** The value after `key:` or `- `: inline text, or the indented block on the next lines. */
  private valueAfter(inline: string, parentIndent: number, no: number): YamlValue {
    if (inline.trim()) return scalarOrFlow(inline, no);
    const next = this.ls[this.i];
    // A sequence may sit at its key's own indent (`key:\n- a`), as PyYAML allows.
    if (next && (next.indent > parentIndent || (next.indent === parentIndent && (next.text === '-' || next.text.startsWith('- '))))) {
      return this.block(next.indent);
    }
    return null;
  }

  private mapping(indent: number): YamlValue {
    const out: Record<string, YamlValue> = {};
    while (this.i < this.ls.length) {
      const line = this.ls[this.i];
      if (line.indent < indent) break;
      if (line.indent > indent) throw new YamlError(`line ${line.no}: unexpected indentation`);
      const kv = keyOf(line.text, line.no);
      if (!kv) break;
      const [key, rest] = kv;
      if (key in out) throw new YamlError(`line ${line.no}: duplicate key ${JSON.stringify(key)}`);
      this.i++;
      out[key] = this.valueAfter(rest, indent, line.no);
    }
    return out;
  }

  private sequence(indent: number): YamlValue {
    const out: YamlValue[] = [];
    while (this.i < this.ls.length) {
      const line = this.ls[this.i];
      if (line.indent !== indent || !(line.text === '-' || line.text.startsWith('- '))) {
        if (line.indent > indent) throw new YamlError(`line ${line.no}: unexpected indentation`);
        break;
      }
      const rest = line.text.slice(1);
      const offset = rest.length - rest.trimStart().length;
      const inner = rest.trimStart();
      if (inner && keyOf(inner, line.no)) {
        // `- key: value` opens a mapping whose keys align with `key`.
        this.ls[this.i] = { no: line.no, indent: indent + 1 + offset, text: inner };
        out.push(this.mapping(indent + 1 + offset));
      } else {
        this.i++;
        out.push(this.valueAfter(inner, indent, line.no));
      }
    }
    return out;
  }
}

/** Parses a document in the subset (module comment); throws `YamlError` on anything outside it. */
export function parseYaml(src: string): YamlValue {
  return new Parser(lines(src)).parse();
}

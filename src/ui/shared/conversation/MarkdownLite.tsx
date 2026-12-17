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

// Markdown-lite renderer for streamed agent text: **bold**, *italic*, `code`,
// "- " / "* " bullet lists, "1. " numbered lists, paragraphs and line breaks,
// fenced code blocks (```lang, drawn as the product's code snippet) and GFM tables,
// and person mentions, {{mention:person:<id>:<name>}} (the token the UI kit
// Prompt uses), drawn as an inline Prompt chip with the person's photo.
// Tolerant of half-streamed input (an unclosed ** simply renders as text, and
// a half-streamed mention token stays hidden until it closes); a reply streaming in
// passes `cursor` instead, so the whole text is parsed and only what has arrived renders.
import React from 'react';
import { Chip } from '../../foundation/chips/Chips.tsx';
import { getPerson } from './people.data.ts';
import { PersonAvatar, cn } from './threadParts.tsx';
import { ACC_WORD_IN_CLASS, streamWords } from '../useStream.tsx';
import { CHAT_TEXT } from '../chatStyles.ts';
import { GetCodeSnippet } from '../GetCodeSnippet.tsx';
import { DataTableCell, DataTableHeaderCell, DataTableRow } from '../../data-display/DataTable.tsx';
import { MARKDOWN_CODE_LABEL } from '../../../copy.ts';

/**
 * The type classes pin `font-variation-settings: 'wght' 400`, which inherits and
 * overrides `font-weight`, so a plain `font-medium` renders at 400. Set the
 * UI kit emphasized axis (540) explicitly.
 */
const EMPHASIS_STYLE: React.CSSProperties = { fontWeight: 540, fontVariationSettings: "'wdth' 92, 'wght' 540" };

/** Photo size in a mention chip: the Chip's 16px leading slot. */
const MENTION_AVATAR = 16;

/**
 * A person named in agent text: the UI kit Prompt chip (on-surface-low pill,
 * 20px, Body M, the photo inset 2px), so it sits on the text's line.
 */
const PersonMention: React.FC<{ id: string; label: string; className?: string }> = ({ id, label, className }) => {
  const person = __ACC_DEMO__ ? getPerson(id) : undefined;
  // The chip is exactly one Body M line (20px); top-aligned so it never grows the line box
  // (the Chip's own align-middle adds ~1px per line in running text).
  return (
    <span className={cn('inline-flex align-top', className)} data-person-mention={id}>
      <Chip
        label={person?.name ?? label}
        leading={<PersonAvatar person={person} fallback={id} size={MENTION_AVATAR} />}
        surface="on-surface-low"
        startInset="sm"
        interactive={false}
      />
    </span>
  );
};

const MENTION_PREFIX = '{{mention:';

/**
 * Inline content. `at` is where `text` starts in the reply; with a `cursor` (a reply streaming in,
 * `useAccStream`) only what starts before it renders, word by word, each word fading in. Inline
 * code and mention chips have their own fill, so they arrive whole.
 */
function renderInline(
  text: string,
  keyPrefix: string,
  at: number,
  cursor?: number,
  codeClassName?: string,
): React.ReactNode[] {
  const plain = (slice: string, from: number) => (cursor === undefined ? [slice] : streamWords(slice, from, cursor));
  const out: React.ReactNode[] = [];
  // A mention token still streaming in has no closing braces yet: hold it back.
  const open = text.lastIndexOf('{{');
  if (open !== -1 && text.indexOf('}}', open) === -1) text = text.slice(0, open);
  const re = /(\{\{mention:[^}\n]+\}\}|\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g;
  let last = 0;
  let idx = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(...plain(text.slice(last, m.index), at + last));
    if (cursor !== undefined && at + m.index >= cursor) return out;
    const tok = m[0];
    const key = `${keyPrefix}-${idx++}`;
    if (tok.startsWith(MENTION_PREFIX)) {
      const [type, id, ...label] = tok.slice(MENTION_PREFIX.length, -2).split(':');
      out.push(
        type === 'person' ? (
          <PersonMention key={key} id={id} label={label.join(':')} className={cursor !== undefined ? ACC_WORD_IN_CLASS : undefined} />
        ) : (
          label.join(':')
        ),
      );
    } else if (tok.startsWith('**')) {
      out.push(
        // Bold can hold code or italics ("**`notes.md`**"): its content is inline markdown too.
        <strong key={key} className="text-ui-on-surface" style={EMPHASIS_STYLE}>
          {renderInline(tok.slice(2, -2), key, at + m.index + 2, cursor, codeClassName)}
        </strong>,
      );
    } else if (tok.startsWith('`')) {
      out.push(
        <code
          key={key}
          className={cn(
            'rounded-extra-small bg-ui-surface-dim px-1 font-google-code text-ui-on-surface',
            codeClassName ?? 'body-medium',
            cursor !== undefined && ACC_WORD_IN_CLASS,
          )}
        >
          {tok.slice(1, -1)}
        </code>,
      );
    } else {
      out.push(
        <em key={key} className="italic">
          {plain(tok.slice(1, -1), at + m.index + 1)}
        </em>,
      );
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(...plain(text.slice(last), at + last));
  return out;
}

/** A line of a block: its content and where that starts in the reply. */
interface Line {
  text: string;
  at: number;
}

/** Inline content with single newlines rendered as line breaks. */
function renderLines(lines: Line[], keyPrefix: string, cursor?: number): React.ReactNode[] {
  const shown = cursor === undefined ? lines : lines.filter((l) => l.at < cursor);
  return shown.flatMap((line, i) => {
    const nodes = renderInline(line.text, `${keyPrefix}-${i}`, line.at, cursor);
    return i < shown.length - 1 ? [...nodes, <br key={`${keyPrefix}-br-${i}`} />] : nodes;
  });
}

const BULLET_RE = /^\s*[-*]\s+/;
const NUMBER_RE = /^\s*(\d+)[.)]\s+/;

/** A list item: its marker, nesting (from the line's indent) and lines (the item, then indented continuation lines). */
interface Item {
  marker: 'ul' | 'ol';
  /** The number a model wrote ("3."), kept so a list split by a paragraph doesn't restart at 1. */
  num?: number;
  depth: number;
  lines: Line[];
}

type Block =
  | { type: 'p'; lines: Line[] }
  | { type: 'ul' | 'ol'; items: Item[] }
  /** A fenced code block: its language (as written after the fence) and its lines, fences left out. */
  | { type: 'code'; language: string; at: number; lines: Line[] }
  /** A GFM table: the header cells, then each row's cells. */
  | { type: 'table'; at: number; header: Line[]; rows: Line[][] };

/** A fence that opens or closes a code block: three or more backticks or tildes, then the language. */
const FENCE_RE = /^\s*(`{3,}|~{3,})\s*([^`\s]*)/;
/** A table's divider row: `| --- | :--: |`. */
const TABLE_DIVIDER_RE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const isTableRow = (line: string) => line.trim().startsWith('|') || (line.includes('|') && line.trim().length > 1);

/** A table row's cells, each with where it starts in the reply. */
function tableCells(line: string, at: number): Line[] {
  const cells: Line[] = [];
  let start = 0;
  let body = line;
  const lead = line.indexOf('|');
  if (line.trim().startsWith('|')) {
    start = lead + 1;
    body = line.slice(start);
  }
  if (body.trimEnd().endsWith('|')) body = body.trimEnd().slice(0, -1);
  let offset = start;
  for (const raw of body.split('|')) {
    const pad = raw.length - raw.trimStart().length;
    cells.push({ text: raw.trim(), at: at + offset + pad });
    offset += raw.length + 1;
  }
  return cells;
}

const indentOf = (line: string) => line.length - line.trimStart().length;
/** 2–4 spaces nest one level (under "1. " models indent 3), more nest two. */
const depthOf = (indent: number) => (indent < 2 ? 0 : indent <= 4 ? 1 : 2);
const firstAt = (block: Block) =>
  (block.type === 'p' ? block.lines[0]?.at : block.type === 'code' || block.type === 'table' ? block.at : block.items[0]?.lines[0]?.at) ?? 0;
const isEmpty = (block: Block) =>
  block.type === 'p' ? block.lines.length === 0 : block.type === 'code' || block.type === 'table' ? false : block.items.length === 0;

/** Splits the reply into paragraphs and lists; a list keeps nested items and indented lines under its items. */
function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let lineAt = 0;
  // The open fence ("```", "~~~~"), while inside a code block.
  let fence: string | null = null;
  const all = text.split('\n');
  for (let li = 0; li < all.length; li++) {
    const line = all[li];
    const at = lineAt;
    lineAt += line.length + 1;
    const last = blocks[blocks.length - 1];
    const fenced = FENCE_RE.exec(line);
    if (fence !== null) {
      // Inside a code block: everything is code until a fence of the same kind, at least as long, closes it.
      if (fenced && fenced[1][0] === fence[0] && fenced[1].length >= fence.length && !fenced[2]) {
        fence = null;
        continue;
      }
      (last as Extract<Block, { type: 'code' }>).lines.push({ text: line, at });
      continue;
    }
    if (fenced) {
      fence = fenced[1];
      blocks.push({ type: 'code', language: fenced[2], at, lines: [] });
      continue;
    }
    // A table: a row of cells, then a divider row, then rows until a line without a pipe.
    if (last?.type === 'table') {
      if (line.trim() !== '' && isTableRow(line)) {
        last.rows.push(tableCells(line, at));
        continue;
      }
    } else if (isTableRow(line) && li + 1 < all.length && TABLE_DIVIDER_RE.test(all[li + 1]) && all[li + 1].includes('-')) {
      blocks.push({ type: 'table', at, header: tableCells(line, at), rows: [] });
      lineAt += all[li + 1].length + 1;
      li += 1;
      continue;
    }
    if (line.trim() === '') {
      blocks.push({ type: 'p', lines: [] });
      continue;
    }
    const bullet = BULLET_RE.exec(line);
    const number = bullet ? null : NUMBER_RE.exec(line);
    // The list this line can join: the last block, or the one before a blank line.
    const list = last?.type !== 'p' ? last : isEmpty(last) && blocks[blocks.length - 2]?.type !== 'p' ? blocks[blocks.length - 2] : undefined;
    const joinList = (l: Block) => {
      if (l !== last) blocks.pop();
      return l as Extract<Block, { items: Item[] }>;
    };
    if (bullet || number) {
      const marker = bullet ? 'ul' : 'ol';
      const depth = depthOf(indentOf(line));
      const item: Item = { marker, num: number ? Number(number[1]) : undefined, depth, lines: [{ text: line.slice((bullet ?? number)![0].length), at: at + (bullet ?? number)![0].length }] };
      // Same kind of list, or an item nested under one, continues it; otherwise a new list starts.
      if (list && list.type !== 'p' && (list.type === marker || depth > 0)) joinList(list).items.push(item);
      else blocks.push({ type: marker, items: [item] });
      continue;
    }
    const content = { text: line.trim(), at: at + indentOf(line) };
    // An indented line under a list item belongs to that item.
    if (indentOf(line) >= 2 && list && list.type !== 'p') {
      const items = joinList(list).items;
      items[items.length - 1].lines.push(content);
      continue;
    }
    if (last?.type === 'p' && last.lines.length > 0) last.lines.push({ text: line, at });
    else blocks.push({ type: 'p', lines: [{ text: line, at }] });
  }
  return blocks;
}

export interface InlineMarkdownProps {
  text: string;
  className?: string;
  codeClassName?: string;
}

/** Single-line/inline markdown (**bold**, *italic*, `code`) without chat-thread block spacing. */
export const InlineMarkdown: React.FC<InlineMarkdownProps> = ({ text, className, codeClassName }) => (
  <span className={className}>{renderInline(text, 'inline', 0, undefined, codeClassName)}</span>
);

export interface MarkdownLiteProps {
  text: string;
  className?: string;
  /** Rendered inline after the last block (e.g. a streaming caret). */
  trailing?: React.ReactNode;
  /**
   * While the reply streams in (`useAccStream`): how many characters of `text` have arrived.
   * The whole text is parsed, so half-streamed markdown never shows its markers; only the words
   * that start before the cursor render, and blocks past it don't take room yet.
   */
  cursor?: number;
}

export const MarkdownLite: React.FC<MarkdownLiteProps> = ({ text, className, trailing, cursor }) => {
  const blocks = parseBlocks(text);
  const visible = blocks.filter((b) => !isEmpty(b) && (cursor === undefined || firstAt(b) < cursor));

  return (
    <div className={cn(CHAT_TEXT, 'flex flex-col gap-3 break-words', className)}>
      {visible.length === 0 && trailing}
      {visible.map((block, bi) => {
        const isLast = bi === visible.length - 1;
        const tail = isLast ? trailing : null;
        const blockKey = `${block.type}:${firstAt(block)}`;
        if (block.type === 'p') {
          return (
            <p key={blockKey}>
              {renderLines(block.lines, blockKey, cursor)}
              {tail}
            </p>
          );
        }
        if (block.type === 'code') {
          // While streaming, only the lines that have arrived; the snippet arrives whole, as inline code does.
          const lines = cursor === undefined ? block.lines : block.lines.filter((l) => l.at < cursor);
          return (
            <div key={blockKey} data-markdown-code={block.language || ''} className={cn('min-w-0', cursor !== undefined && ACC_WORD_IN_CLASS)}>
              <GetCodeSnippet
                code={lines.map((l) => l.text).join('\n')}
                language={block.language}
                label={block.language || MARKDOWN_CODE_LABEL}
                bounded
              />
              {tail}
            </div>
          );
        }
        if (block.type === 'table') {
          const rows = cursor === undefined ? block.rows : block.rows.filter((r) => (r[0]?.at ?? 0) < cursor);
          return (
            <div key={blockKey} data-markdown-table="" className={cn('min-w-0 overflow-x-auto', cursor !== undefined && ACC_WORD_IN_CLASS)}>
              {/* The product's one table style (`DataTable`): rows that do nothing take no hover layer. */}
              <table className="w-full border-collapse">
                <thead>
                  <DataTableRow hoverLayer={false} divider={false}>
                    {block.header.map((cell, ci) => (
                      <DataTableHeaderCell key={cell.at}>{renderInline(cell.text, `t${bi}-h${ci}`, cell.at)}</DataTableHeaderCell>
                    ))}
                  </DataTableRow>
                </thead>
                <tbody>
                  {rows.map((row, ri) => (
                    <DataTableRow key={row[0]?.at ?? ri} hoverLayer={false} divider={ri < rows.length - 1}>
                      {block.header.map((head, ci) => (
                        <DataTableCell key={head.at} className="h-auto py-2 align-top">
                          {row[ci] ? renderInline(row[ci].text, `t${bi}-${ri}-${ci}`, row[ci].at) : null}
                        </DataTableCell>
                      ))}
                    </DataTableRow>
                  ))}
                </tbody>
              </table>
              {tail}
            </div>
          );
        }
        const ListTag = block.type === 'ul' ? 'ul' : 'ol';
        return (
          <ListTag key={blockKey} className="flex flex-col gap-1.5 pl-6">
            {block.items.map((item, li) =>
              cursor !== undefined && item.lines[0].at >= cursor ? null : (
                // While streaming, the marker fades in with the item's first word. Numbers are the
                // model's own (`value`); a nested bullet draws a circle, 24px further in.
                <li
                  key={item.lines[0].at}
                  value={block.type === 'ol' && item.marker === 'ol' ? item.num : undefined}
                  className={cn('pl-1 marker:text-ui-on-surface-variant', cursor !== undefined && ACC_WORD_IN_CLASS)}
                  style={{
                    listStyleType: item.marker === 'ol' ? 'decimal' : item.depth > 0 ? 'circle' : 'disc',
                    marginLeft: item.depth ? item.depth * 24 : undefined,
                  }}
                >
                  {renderLines(item.lines, `l${blockKey}-${item.lines[0].at}`, cursor)}
                  {li === block.items.length - 1 && tail}
                </li>
              ),
            )}
          </ListTag>
        );
      })}
    </div>
  );
};

/** The blinking caret at the end of streaming text (the character stream). */
export const StreamingCaret: React.FC = () => (
  <span
    aria-hidden
    className="ml-0.5 inline-block h-[1.1em] w-[2px] translate-y-[3px] rounded-full bg-[var(--sys-color-accent-fixed)] animate-blink-caret motion-reduce:animate-none"
  />
);

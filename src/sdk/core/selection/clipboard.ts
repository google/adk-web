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

// Cells as text, in the format spreadsheets copy and paste: tabs between cells, newlines between rows, and a cell
// that holds a tab, a newline or a double quote wrapped in double quotes with its quotes doubled.

const NEEDS_QUOTES = /[\t\n\r"]/;

/** Rows of cells as tab-separated text. A value with a tab, newline or quote is quoted, so it reads back whole. */
export function cellsToText(rows: readonly (readonly string[])[]): string {
  const quote = (value: string) => (NEEDS_QUOTES.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
  return rows.map((row) => row.map(quote).join('\t')).join('\n');
}

/**
 * Tab-separated text, as spreadsheets copy it, read into rows of cells. Reads LF, CRLF and CR line ends, quoted cells
 * (with doubled quotes, tabs and line breaks inside), and drops the one trailing line end a copied range carries.
 * A quote in the middle of an unquoted cell is kept as a character, as spreadsheets do.
 */
export function textToCells(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  // Inside a quoted cell; once its quote closes, any text after it still belongs to the cell.
  let quoted = false;
  let i = 0;
  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  while (i < text.length) {
    const char = text[i] as string;
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        continue;
      }
      cell += char;
      i += 1;
      continue;
    }
    if (char === '"' && cell === '') {
      quoted = true;
      i += 1;
    } else if (char === '\t') {
      endCell();
      i += 1;
    } else if (char === '\r' || char === '\n') {
      endRow();
      i += char === '\r' && text[i + 1] === '\n' ? 2 : 1;
    } else {
      cell += char;
      i += 1;
    }
  }
  // The text ended with a line end: that is the end of the last row, not an empty row after it.
  const endedOnBreak = text.length > 0 && (text.endsWith('\n') || text.endsWith('\r')) && !quoted && row.length === 0 && cell === '';
  if (!endedOnBreak) endRow();
  return rows.length ? rows : [['']];
}
